# @lumis-sh/cli

Run the Lumis command line syntax highlighter with npm or npx.

```sh
npx @lumis-sh/cli --help
```

```sh
npm install -g @lumis-sh/cli
lumis --help
```

The `lumis` binary ships in a platform package that npm installs for you, so there is no download step and no install script. macOS, Linux (glibc and musl) and Windows are covered on both arm64 and x64.

See [docs.lumis.sh](https://docs.lumis.sh) for commands and options.

## Coding agents

The [Lumis skill](https://docs.lumis.sh/installation#coding-agents) gives your coding agent working Lumis code to copy when you ask for syntax highlighting:

```sh
npx skills add leandrocp/lumis --skill lumis
```
