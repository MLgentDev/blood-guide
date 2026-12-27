# The Blood Programming Language Guide

[Read the guide](https://mlgent.dev/blood-guide/) · [Browse the standard library](https://mlgent.dev/blood-guide/api/)

Blood Guide is an unofficial, community-maintained web edition of the Blood CLI
documentation. Search chapters, look up API signatures and share direct links
to declarations without installing Blood.

The site rebuilds daily. The header shows the Blood version used for the build.
Press `/` to search the current section.

## Local preview

With Bash and mise installed, run the following commands from the repository root.

```sh
mise install --minimum-release-age 0
just blood-guide
```

Open <http://localhost:3000>. Press Ctrl+C to stop the server.

See [Development](DEVELOPMENT.md) for build commands, testing, documentation
generation, syntax highlighting and GitHub Pages deployment.

## Credits and license

The Blood project and its contributors wrote the
[upstream guides](https://github.com/anomalyco/blood/blob/dev/docs/guide/README.md)
and code examples. The standard library reference comes from the signatures
and comments provided by the Blood CLI.

The Blood Guide generator and custom styles are distributed under the
[MIT License](LICENSE).

The upstream Blood documentation, code examples and TextMate grammar are
copyright © 2026 Anomaly and distributed under the MIT License.
See [Third-party notices](THIRD-PARTY-NOTICES.md) for the full notice.
