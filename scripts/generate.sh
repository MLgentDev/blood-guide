#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
mkdir -p generated
stage=$(mktemp -d generated/.stage.XXXXXX)
trap 'rm -rf -- "$stage"' EXIT

# The overview and standard library reference are plain text in Blood 0.0.25.
format_plain_text() {
    local line block=false
    printf '# %s\n\n' "$1"
    while IFS= read -r line; do
        if [[ $block == true && $line != ' '* && ( $id == std || $line == *: ) ]]; then
            printf '```\n\n'
            block=false
        fi
        if [[ $block == true ]]; then
            printf '%s\n' "$line"
            continue
        fi
        case "$line" in
            'Blood guide') ;;
            'Blood std '*) printf '%s\n\n' "$line" ;;
            '5 core laws:') printf '## 5 core laws\n\n' ;;
            '  '[1-5]'. '*) printf '%s\n' "${line#  }" ;;
            'CLI: pub fn main('*)
                printf '\n## CLI\n\n```blood\n'
                # Expand the compact example only while its structure matches.
                jq -Rr '
                    sub(
                        "^(?<main>pub fn main[^;]+) [{] " +
                        "(?<host>provide [{][^{}]+[}]) [{] " +
                        "(?<args>[^;]+); (?<cond>let [^{};]+ = if [^{};]+) [{] " +
                        "(?<file>[^{}]+) [}] else [{] (?<stdin>[^{}]+) [}]; " +
                        "(?<out>[^{}]+) [}] [}]$";
                        "\(.main) {
    \(.host) {
        \(.args)
        \(.cond) {
            \(.file)
        } else {
            \(.stdin)
        }
        \(.out)
    }
}")
                ' <<< "${line#CLI: }"
                printf '```\n\n'
                ;;
            *:) printf '## `%s`\n\n```text\n' "${line%:}"; block=true ;;
            *': '*)
                printf '\n## `%s`\n\n```text\n%s\n' "${line%%: *}" "${line#*: }"
                if [[ $id == std ]]; then block=true; else printf '```\n'; fi
                ;;
            *) printf '%s\n' "$line" ;;
        esac
    done
    if [[ $block == true ]]; then printf '```\n'; fi
}

topics=$(blood guide list --json | jq -er '
    .topics[] |
    if (.id | test("^[a-zA-Z0-9_-]+$")) and .id != "SUMMARY"
    then [.id, .title] | @tsv
    else error("Invalid topic ID: \(.id)") end')
printf '# Summary\n\n' > "$stage/SUMMARY.md"
while IFS=$'\t' read -r id title; do
    body=$(blood guide "$id" --json | jq -er '.text | strings | select(length > 0)')
    if [[ $body == '# '* ]]; then
        printf '%s\n' "$body"
    else
        format_plain_text "$title" <<< "$body"
    fi > "$stage/$id.md"
    printf -- '- [%s](%s.md)\n' "$title" "$id" >> "$stage/SUMMARY.md"
done <<< "$topics"

# Publish only after every topic was extracted successfully.
rm -f -- generated/*.md
mv "$stage"/*.md generated/
