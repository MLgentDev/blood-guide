# The Blood Programming Language Guide

Blood Guide is an unofficial, community-maintained web edition of the guides
built into the Blood CLI. You can read them in your browser without installing
Blood, search across chapters, and share a link to a specific section.

The site rebuilds daily. The book title shows which Blood version supplied
the documentation so you can compare it with the version you're using.

## Documentation credits

The Blood project and its contributors wrote the
[upstream guides](https://github.com/anomalyco/blood/blob/dev/docs/guide/README.md)
and code examples distributed through `blood guide`. This project publishes
that material with mdBook, adds links between related topics, and formats the
standard library reference for easier reading.

## Local preview

With Bash and mise installed, run the following command to install Blood, jq,
just and mdBook. A minimum release age of zero makes new Blood releases
eligible immediately.

```sh
mise install --minimum-release-age 0
```

Run `just blood-guide` and open <http://localhost:3000>. Press Ctrl+C to stop.

Run `just` to list recipes. Use `just generate` to extract Markdown,
`just build` to build the static site in `book/`, and `just clean` to
remove both output directories.

## How it works

The generator reads topic titles and order from `blood guide list --json`.
It extracts each chapter from `blood guide <topic> --json` and formats the
plain-text overview and standard library reference for mdBook.

Both `generated/` and `book/` are ignored by Git. Local edits there will be
overwritten. The preview and static build include the installed Blood version
in the book title. After upgrading Blood, restart `just blood-guide` to refresh
both the title and the chapters.

## GitHub Pages

In the repository settings, open **Pages** and select **GitHub Actions** as
the publishing source.

Pull requests targeting `main` build the guide without publishing. Pushes to
`main`, manual runs on `main` and daily runs at 04:17 UTC publish `book/`.
Each run installs the latest tools so scheduled builds can pick up new Blood
releases without a repository change.
