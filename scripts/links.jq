# Link standalone inline commands for known topics. Leave fenced examples alone.
("(?<![\\[`])`blood guide (?<id>" + $ids + ")`(?![`\\]])") as $command |
foreach inputs as $line (
    null;
    if . == null then ($line | capture("^ {0,3}(?<f>`{3,}|~{3,})").f // null)
    elif . as $f | $line | test("^ {0,3}" + $f + $f[0:1] + "*[[:space:]]*$") then null
    else . end;
    if . == null then
        $line | gsub($command; "[`blood guide \(.id)`](\(.id).md)")
    else $line end
)
