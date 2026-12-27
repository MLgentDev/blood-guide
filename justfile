[private]
default:
    @just --list

# Generate and serve the guide locally
blood-guide: (_mdbook "serve")

# Generate the guide and standalone standard library reference
generate:
    bun install --frozen-lockfile --ignore-scripts
    bash scripts/generate.sh

# Generate the guide and build static HTML
build: (_mdbook "build")

# Build and validate the generated site in headless Chromium
check: build
    bun --bun playwright install --only-shell chromium
    bun scripts/check.ts

_mdbook command: generate
    @title=$(sed -En 's/^title = "(.*)"$/\1/p' book.toml); \
    MDBOOK_BOOK__TITLE="$title · v$(cat generated/.blood-version)" mdbook {{command}}

# Remove generated Markdown and HTML
clean:
    mdbook clean
    rm -rf -- generated
