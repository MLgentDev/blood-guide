# Developing Blood Guide

Start with the [local preview](README.md#local-preview). Run `just` to list all recipes.

| Command | What it does |
| --- | --- |
| `just blood-guide` | Generate the documentation and serve it at <http://localhost:3000>. |
| `just generate` | Extract the guide and render the API reference into `generated/`. |
| `just build` | Generate the documentation and build the static site in `book/`. |
| `just check` | Build the site and run the Playwright checks. |
| `just clean` | Remove `generated/` and `book/`, preserving the cache. |

Git ignores both output directories. The next build overwrites local edits there.
After upgrading Blood, restart `just blood-guide` to refresh the version and content.

## Checking the guide

Run `just check` to build the guide and test it in headless Chromium.
Playwright downloads its browser on the first run. The checks use local
files and verify chapter coverage, internal links and anchors, search,
Blood code and highlighting, and desktop and mobile layouts.
GitHub Actions runs the same checks before publishing. If the matching
grammar is unavailable, you can still preview the plain code locally,
but the checks prevent publishing an unhighlighted guide.

## Guide generation

The generator reads topic titles, summaries and chapter order from
`blood guide list --json`. It extracts each chapter from
`blood guide <topic> --json` and formats the plain-text overview and
standard library chapter for mdBook.

## API reference

See the [API reference roadmap](ROADMAP.md) for the next steps toward
standalone package documentation.

The generator runs `blood map --json --sig std` in a temporary Blood package.
It includes public declarations in `std/`, including namespaces such as `cli`,
and reads full signatures and comments with `blood show --json --sig --docs`.
Qualified names determine the module hierarchy. Types with members, public
traits, services and bundles get their own pages. Trait methods and service
operations use local anchors such as `std/eq.html#eq` and
`std/sys.fssys.html#mkdir`. The search index also resolves older module
fragments such as `std/index.html#Eq.eq` and `std/sys.html#FsSys.mkdir`.
Groups follow the compiler's declaration kinds. As described in
`blood guide language`, a function `T.f` with a first parameter of type `T`
is listed as a method.

The generator fetches full declarations in batches with `blood show --json`.
Constant signatures include the original initializer expression without
evaluating it. Structs and enums retain their declared `@derive`, `@repr`
and `@align` attributes in source order. Copying a signature includes these
details.

Public structs and enums named in a function, method, service operation or
trait method's `fails { ... }` clause get dedicated pages. They retain their
original declaration kind. The generator skips callback parameter effects
and generic failures such as `fails E`. **Raised by** groups declarations
by function (including methods), service operation and trait method. A
declaration appears once under each concrete error it lists.

Public struct fields and enum variants appear under their owner and in search.
Blood 0.0.25 supplies names, types and comments in `member_docs`, but marks
private members only in the accompanying `text`. The generator checks both
lists in declaration order and stops if names or types disagree. Field anchors
use a `field.` prefix so a method with the same name keeps its existing link.

For services and traits, `member_docs` can include private functions and omit
undocumented ones. The generator finds function names in the declarations
returned by `blood show --json`, then requests their signatures and comments
in batches with `blood show --json --sig --docs`. It skips functions marked
`priv`.

Bundle pages list layers in declaration order and link to the services each
layer provides. The generator reads the full declaration from `blood show
--json` because `--sig` omits the layer list. It resolves unqualified names
within the bundle namespace and checks each layer against the public API.
Each layer declaration links back to its bundles under **Included in**.

On service pages, **Layers** includes local declarations and links to layers
from other namespaces. A **Default** label identifies the layer named by the
service's `default` clause when that layer provides the service. The generator reads the services after the layer
signature's final parameter list and colon, excluding `needs` and `fails`.
For example, `std.sys.MemFs` appears under both `std.sys.Fs` and
`std.sys.VolumeSwap`. **Required by** groups public layers and functions
(including methods) that name the service directly in their `needs` block.
It excludes callback parameter requirements and indirect dependencies.
Each group initially shows up to ten links. A wrapping layer can both provide and require the same
service, as `std.sys.Env.Overlay` does for `std.sys.Env`.

On dedicated struct, enum and refined type pages, **Used by** lists public
functions from other pages. The generator batches a single
`blood show --json --callers --kind types` lookup and checks the results
against parameter and return types in the signatures. A function can appear
in both groups but counts once in the total. References inside generic types
count. Uses confined to function bodies, constraints or effects are excluded.

**Trait Implementations** on those pages lists explicit public implementations.
The generator checks `blood show --json --callers --kind impls` against the
type immediately after `for` in each signature. For example, `Vec<u8>` appears
on the `Vec` page with its specialization intact. Each signature links to the
original declaration.

Blood's caller lookup does not resolve built-in types. For those pages the
generator matches the outer type after `for` against the built-in type list.
Both `[T]` and `[u8]` go to `std.slice`. Fixed-size arrays are excluded.
The `str` and `buf<T>` lists appear on `std.text` and `std.buf` respectively.

Trait pages use the same lookup for **Implementors**. The generator matches
the trait before `for`, skipping its generic arguments and ignoring bounds.
Only explicit public implementations appear. Lists longer than ten entries
include a **Show all** control.

Type references in signatures and symbol references in comments link to the
generated API pages. Built-in types link to their standard library modules.
For example, `str` links to `std.text` and `[T]` links to `std.slice`.
In a concrete slice such as `[u8]`, the element links to `std.u8`. Search
prioritizes the corresponding module for an exact built-in type query.

The **Built-in Types** group uses Blood’s TextMate grammar to identify scalar
names among the standard library modules. The generator adds shortcuts for
`str`, `buf`, `simd` and `[T]` to the corresponding modules. The **Prelude**
group lists short names exported with `@prelude` in the matching Blood release.
If the source archive is unavailable, the preview omits this group.

The first build downloads the matching GitHub release
source archive and caches the standard library in `.cache/blood/<version>/std.json`.
Source links jump to the declaration when it can be located unambiguously.
Generated implementations and builds without source files link to the file.

When upstream provides no comment, the entry shows just the signature and link.
Bun renders the reference as static HTML in `generated/api/`. mdBook copies it
to `book/api/` alongside the guide. Run `just generate` after editing the
reference renderer or its CSS and JavaScript.

## Search and navigation

Open [Standard Library](http://localhost:3000/api/index.html) in the preview
to browse modules and types. The reference has its own sidebar
and symbol search. Press `/` to search, use the arrow keys to select a result,
then press Enter to open it or Escape to dismiss the list. Try `Vec.push` or
`split`. Exact names rank above prefixes and substrings. The Guide link returns to
mdBook, where search and the print view cover the guide chapters.

Relationship sections with more than ten distinct entries include a local
filter. It matches case-insensitive substrings across all groups, including
entries behind **Show all**. A function listed in two groups counts once.
Clear the field or press Escape to restore the previous view.

Use the buttons beside a symbol to copy its signature, fully qualified name
or direct link. Clipboard access requires HTTPS or localhost.

The sidebar highlights the current symbol as you scroll. Collapsed categories
are saved per reference page in your browser’s local storage. Direct links
open the relevant category without changing that preference.

Both sections remember the selected theme. Use the sun for Light, the monitor
for Auto (follow your system), or the moon for Dark. Both dark modes use
mdBook’s Coal palette. The build uses `mdbook init --theme` to copy the installed
mdBook styles, fonts and font licenses into the reference.

## Syntax highlighting

`just build` and `just blood-guide` install the dependencies pinned in
`bun.lock`. The mdBook preprocessor and API renderer share Shiki to highlight Blood code
at build time. Readers need no external scripts or downloads for highlighting.

The API renderer writes unambiguous symbol paths and upstream `@prelude`
aliases to `.cache/guide-links.json`. The mdBook preprocessor uses this index
to link inline code and fenced Blood examples. It preserves escaped names
such as `std.r#test.TempDir` and skips headings, existing Markdown links,
comments, strings and other fenced languages. No browser lookup is needed.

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
