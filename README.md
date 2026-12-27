# blood-guide
Human-friendly documentation for the Blood programming language.

## Local preview

Install Bash and jq, then run `mise install` for Blood, just and mdBook.
Run `just blood-guide` and open <http://localhost:3000>. Press Ctrl+C to stop.

Run `just` to list recipes. Use `just generate` to extract Markdown,
`just build` to build the static site in `book/`, and `just clean` to
remove both output directories.

## How it works

The generator reads topic titles and order from `blood guide list --json`.
It extracts each chapter from `blood guide <topic> --json` and formats the
plain-text overview and standard library reference for mdBook.

Both `generated/` and `book/` are ignored by Git. Local edits there will be
overwritten. To refresh the preview after upgrading Blood, run
`just generate` in another terminal.
