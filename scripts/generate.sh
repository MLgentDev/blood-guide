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
        if [[ $block == true && $line != ' '* && $line == *: ]]; then
            printf '```\n\n'
            block=false
        fi
        if [[ $block == true ]]; then
            printf '%s\n' "$line"
            continue
        fi
        case "$line" in
            'Blood guide') ;;
            'Workflow ('*'):')
                line=${line#'Workflow ('}
                printf '## Workflow\n\n%s\n\n```text\n' "${line%'):'}"
                block=true
                ;;
            '5 core laws:') printf '## 5 core laws\n\n' ;;
            '  '[1-5]'. '*) printf '%s\n' "${line#  }" ;;
            'CLI: pub fn main('*)
                printf '\n## CLI\n\n```blood\n'
                jq -L scripts -Rr 'include "cli"; format_cli' <<< "${line#CLI: }"
                printf '```\n\n'
                ;;
            *.blood:) printf '## `%s`\n\n```blood\n' "${line%:}"; block=true ;;
            *:) printf '## %s\n\n```text\n' "${line%:}"; block=true ;;
            *': '*)
                printf '\n## %s\n\n```text\n%s\n' "${line%%: *}" "${line#*: }"
                printf '```\n'
                ;;
            *) printf '%s\n' "$line" ;;
        esac
    done
    if [[ $block == true ]]; then printf '```\n'; fi
}

version=$(blood --version --json | jq -er '.version | strings | select(length > 0)')
printf 'Generating guide for Blood %s\n' "$version"
blood guide list --json > "$stage/topics.json"
topics=$(jq -er '
    .topics[] |
    if (.id | test("^[a-zA-Z0-9_-]+$")) and .id != "SUMMARY"
    then [.id, .title] | @tsv
    else error("Invalid topic ID: \(.id)") end' "$stage/topics.json")
topic_ids=$(cut -f1 <<< "$topics" | paste -sd '|')
printf '# Summary\n\n# Language Guide\n\n' > "$stage/SUMMARY.md"
while IFS=$'\t' read -r id title; do
    body=$(blood guide "$id" --json | jq -er '.text | strings | select(length > 0)')
    if [[ $body == '# '* ]]; then
        printf '%s\n' "$body"
    elif [[ $id == std ]]; then
        jq -L scripts -Rrs --arg title "$title" -f scripts/std.jq <<< "$body"
    else
        format_plain_text "$title" <<< "$body"
    fi | jq -Rnr --arg ids "$topic_ids" --arg topic "$id" --arg version "$version" \
        -f scripts/links.jq > "$stage/$id.md"
    printf -- '- [%s](%s.md)\n' "$title" "$id" >> "$stage/SUMMARY.md"
done <<< "$topics"

bun scripts/render.ts "$stage" "$version"
# Reuse the installed mdBook styles and bundled fonts in the static reference.
mdbook init --theme --force --title Blood "$stage/mdbook" >/dev/null
theme="$stage/mdbook/theme"
cp "$theme"/css/{variables,general,chrome}.css "$stage/api/"
# Reuse mdBook's embedded clipboard artwork for the decorative action group icon.
sed -i 's/^pre > \.buttons button\.clip-button::before {/.copy-icon::before, &/' "$stage/api/chrome.css"
cp -R "$theme/fonts" "$stage/api/"
# Static pages bypass mdBook's resource helper. Resolve the local font URLs.
sed -E 's@[{][{] resource "fonts/([^"]+)" [}][}]@\1@g' "$theme/fonts/fonts.css" > "$stage/api/fonts/fonts.css"
cp theme/code.css theme/favicon.{svg,png} "$stage/api/"
cp theme/shared/navigation.{css,js} "$stage/api/"

# Replace mdBook's book-wide description with per-chapter tags in the head partial.
mkdir -p .cache/mdbook-theme
sed '/<meta name="description"/d' "$theme/index.hbs" > .cache/mdbook-theme/index.hbs
cp "$stage/head.hbs" theme/favicon.{svg,png} .cache/mdbook-theme/

# Keep the upstream notice in the web and print editions without numbering it.
cp THIRD-PARTY-NOTICES.md "$stage/THIRD-PARTY-NOTICES.md"
printf '\n[Third-party notices](THIRD-PARTY-NOTICES.md)\n' >> "$stage/SUMMARY.md"

# Publish only after every topic was extracted successfully.
rm -rf -- generated/api
mv "$stage/api" generated/api
mv "$stage/sitemap.xml" generated/
mv "$stage/guide-links.json" .cache/
cp theme/preview.png generated/
rm -f -- generated/*.md
mv "$stage"/*.md generated/
printf '%s\n' "$version" > generated/.blood-version
