# Expand the compact CLI example only while its structure matches.
def format_cli:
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
}");
