# @lumis-sh/queries

The queries [Lumis](https://lumis.sh) highlights with, for 125 languages.

Each `@lumis-sh/wasm-*` parser package also carries the queries it was published with. This package updates them without a new parser release.

## Installation

```sh
npm install @lumis-sh/queries
```

Every `@lumis-sh/wasm-*` parser package depends on this one, so it is usually installed already. There is nothing to import: in Node, Lumis finds the package once it is installed, and in a browser each parser package imports the queries of its language, so a bundle holds the queries of the languages a page uses and no others.

To take a query update, update this package and build again.

## What it contains

`queries/<language>.json` holds one language's highlights, injections, locals, brackets and outline queries for the current revision of its grammar and, once that grammar has moved, for the revision before it. Each entry names the revision it was written for. `@lumis-sh/queries/<language>` is the same file as a module.

Lumis uses the entry written for the revision the installed parser was built from. For a parser the file has no entry for, and for an entry the parser cannot compile, it uses the queries in the parser package.

## License

The Lumis packaging is MIT. Most queries are redistributed from
[nvim-treesitter](https://github.com/nvim-treesitter/nvim-treesitter) and from the
grammar repositories listed in the [language catalog](https://docs.lumis.sh/reference/languages);
see those projects for their licenses.
