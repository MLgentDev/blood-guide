# Upstream paths start at docs/guide/ in the matching Blood release.
def upstream_links:
    gsub("\\]\\((?<parent>\\.\\./(?:\\.\\./)?)(?<path>[^() ]+)\\)";
        (if .parent == "../" then "docs/" else "" end) as $dir |
        "](https://github.com/anomalyco/blood/blob/v\($version)/\($dir)\(.path))");

if $topic == "overview" then
    input, "",
    "An unofficial web edition of `blood guide` for [Blood](https://blood-lang.org/) (pre-alpha).",
    "",
    ([$ids | split("|")[] | select(. == "language" or . == "ownership" or . == "effects") |
        "[\(.[0:1] | ascii_upcase)\(.[1:])](\(.).md)"] +
        ["[Blood on GitHub](https://github.com/anomalyco/blood)"] | join(" · "))
else empty end,

# Link standalone inline commands for known topics. Leave fenced examples alone.
("(?<![\\[`])`blood guide (?<id>" + $ids + ")`(?![`\\]])") as $command |
foreach inputs as $line (
    null;
    if . == null then ($line | capture("^ {0,3}(?<f>`{3,}|~{3,})").f // null)
    elif . as $f | $line | test("^ {0,3}" + $f + $f[0:1] + "*[[:space:]]*$") then null
    else . end;
    if . == null then
        $line | upstream_links | gsub($command; "[`blood guide \(.id)`](\(.id).md)")
    else $line end
)
