include "cli";

# A section starts at the left margin. Notes can contain colons, as in K/T: Eq+Hash.
def section:
    capture("^(?<label>.+?)(?: [(](?<note>.*?)[)])?:(?: |$)(?<body>.*)$")
    | .lines = [.body | select(length > 0)];

def heading:
    if .note == null then "## `\(.label)`"
    elif .note | contains(") | ") then
        # The system and OS APIs share a section but have different host requirements.
        (.label + " (" + .note + ")") as $full |
        ($full | split(" | ") | map(split(" (")[0]) | join(" | ")) as $names |
        "## `\($names)`\n\n`\($full)`"
    else "## `\(.label)`\n\n`\(.note)`"
    end;

# Split at the start of a call, preserving slash alternatives and trailing effects.
def signatures:
    gsub("(?<!mut)(?<!let) (?=(?:mut )?[.]?[a-zA-Z_][a-zA-Z0-9_./]*(?:<[^ ()]+>)?[(])"; "\n")
    | gsub("->"; " -> ")
    | gsub(" (?=let [.]|[A-Z][a-zA-Z]+Options[{]|[.]get/)"; "\n");

# Labels like "mut:" or "fails { ... }:" scope the rest of the group.
def group:
    (capture("^(?<prefix>[^:]+): (?<items>.+)$") // {items: .})
    | if .prefix then "\(.prefix):\n  \(.items | signatures | gsub("\n"; "\n  "))"
      else .items | signatures end;

def render:
    if .intro then .intro
    elif .label == "CLI" then "## CLI\n\n```blood\n\(.lines | join("\n") | format_cli)\n```"
    else
        (.lines | map(split(" | ")[] | group) | join("\n")) as $body |
        "\(heading)\n\n```text\n\($body)\n```"
    end;

"# \($title)\n",
(reduce (split("\n")[] | select(length > 0)) as $line
    ([];
     if ($line | startswith("  ")) and length > 0 then
         .[-1].lines += [$line[2:]]
     else . + [(($line | section) // {intro: $line})]
     end)
 | .[] | render, "")
