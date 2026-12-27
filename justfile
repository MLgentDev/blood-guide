[private]
default:
    @just --list

# Generate and serve the guide locally
blood-guide: generate
    mdbook serve

# Extract chapters and navigation from the installed Blood CLI
generate:
    bash scripts/generate.sh

# Generate the guide and build static HTML
build: generate
    mdbook build

# Remove generated Markdown and HTML
clean:
    mdbook clean
    rm -rf -- generated
