# The Blood Programming Language Guide

Blood Guide is an unofficial, community-maintained web edition of the guides
built into the Blood CLI. You can read them in your browser without installing
Blood, search across chapters, and share a link to a specific section.

The site rebuilds daily. The shared header shows which Blood version supplied
the documentation so you can compare it with the version you're using.

## Documentation credits

The Blood project and its contributors wrote the
[upstream guides](https://github.com/anomalyco/blood/blob/dev/docs/guide/README.md)
and code examples distributed through `blood guide`. This project publishes
that material with mdBook, adds links between related topics, and formats the
standard library reference for easier reading.

## Local preview

With Bash and mise installed, run the following command to install Blood, Bun,
jq, just and mdBook. A minimum release age of zero makes new Blood releases
eligible immediately.

```sh
mise install --minimum-release-age 0
```

Run `just blood-guide` and open <http://localhost:3000>. Press Ctrl+C to stop.

Run `just` to list recipes. Use `just generate` to generate the guide and API pages,
`just build` to build the static site in `book/`, and `just clean` to
remove both output directories.

## Checking the guide

Run `just check` to build the guide and test it in headless Chromium.
Playwright downloads its browser on the first run. The checks use local
files and verify chapter coverage, internal links and anchors, search,
Blood code and highlighting, and desktop and mobile layouts.
GitHub Actions runs the same checks before publishing. If the matching
grammar is unavailable, you can still preview the plain code locally,
but the checks prevent publishing an unhighlighted guide.

## How it works

The generator reads topic titles and order from `blood guide list --json`.
It extracts each chapter from `blood guide <topic> --json` and formats the
plain-text overview and standard library reference for mdBook.

Open [Standard Library](http://localhost:3000/api/index.html) in the preview
to browse modules and types. The reference has its own sidebar
and symbol search. Press `/` to search, use the arrow keys to select a result,
then press Enter to open it or Escape to dismiss the list. Try `Vec.push` or
`split`. Exact names rank above prefixes and substrings. The Guide link returns to
mdBook, where search and the print view cover the guide chapters.

Use the buttons beside a symbol to copy its signature, fully qualified name
or direct link. Clipboard access requires HTTPS or localhost.

The sidebar highlights the current symbol as you scroll. Collapsed categories
are saved per reference page in your browser’s local storage. Direct links
open the relevant category without changing that preference.

Both sections remember the selected theme. Use the sun for Light, the monitor
for Auto (follow your system), or the moon for Dark. Both dark modes use
mdBook’s Coal palette. The build uses `mdbook init --theme` to copy the installed
mdBook styles, fonts and font licenses into the reference.

The generator runs `blood map --json --sig std` in a temporary Blood package.
It includes public declarations in `std/`, including namespaces such as `cli`,
and reads full signatures and comments with `blood show --json --sig --docs`.
Qualified names determine the module hierarchy. Types with members get their
own pages. Groups follow the compiler's declaration kinds. As described in
`blood guide language`, a function `T.f` with a first parameter of type `T`
is listed as a method.

Enum variants and service operations appear under their owner and in search.
The generator uses the names, variant payloads and comments supplied by
`blood show` in `member_docs`. Struct fields are excluded because this list
can include private fields.

Type references in signatures and symbol references in comments link to the
generated API pages. The first build downloads the matching GitHub release
source archive and caches the standard library in `.cache/blood/<version>/std.json`.
Source links jump to the declaration when it can be located unambiguously.
Generated implementations and builds without source files link to the file.

When upstream provides no comment, the entry shows just the signature and link.
Bun renders the reference as static HTML in `generated/api/`. mdBook copies it
to `book/api/` alongside the guide. Run `just generate` after editing the
reference renderer or its CSS and JavaScript.

Both `generated/` and `book/` are ignored by Git. Local edits there will be
overwritten. The preview and static build include the installed Blood version
in the book title. After upgrading Blood, restart `just blood-guide` to refresh
both the title and the chapters.

## Syntax highlighting

`just build` and `just blood-guide` install the dependencies pinned in
`bun.lock`. The mdBook preprocessor and API renderer share Shiki to highlight Blood code
at build time. Readers need no external scripts or downloads for highlighting.

The first build for each Blood version downloads the
[upstream TextMate grammar](https://github.com/anomalyco/blood/blob/dev/editors/textmate/blood.tmLanguage.json)
from the matching release tag and caches it in `.cache/blood/<version>/`.
If the grammar is unavailable, the build prints a warning and leaves the
examples as plain code. `just clean` preserves the cache.

## GitHub Pages

In the repository settings, open **Pages** and select **GitHub Actions** as
the publishing source.

Pull requests targeting `main` build the guide without publishing. Pushes to
`main`, manual runs on `main` and daily runs at 04:17 UTC publish `book/`.
Each run installs the latest tools so scheduled builds can pick up new Blood
releases without a repository change.

The build publishes [sitemap.xml](https://mlgent.dev/blood-guide/sitemap.xml)
for pages under `/blood-guide/`. The first chapter shares its canonical URL
with the homepage. Guide descriptions come from `blood guide list --json`.
API descriptions use the first paragraph of the declaration comment when
available and the public member count otherwise. If the site moves, update
the public URL in `scripts/metadata.ts` and `scripts/check.ts`.

Open Graph and X cards use each page’s title and description with a shared
[preview image](theme/preview.png). To refresh the image, run `just generate`
for the fonts, then capture [the layout](theme/preview.html) in Chromium at
1200 × 630 pixels with a device scale factor of 1. Save it as `theme/preview.png`.

## License

The Blood Guide generator and custom styles are distributed under the
[MIT License](LICENSE).

The upstream Blood documentation, code examples and TextMate grammar are
copyright © 2026 Anomaly and distributed under the MIT License.
See [Third-party notices](THIRD-PARTY-NOTICES.md) for the full notice.
