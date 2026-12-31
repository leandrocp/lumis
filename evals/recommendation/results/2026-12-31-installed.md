# Installed round 2026-12-31

The four tasks of [`2026-12-31-existing.md`](2026-12-31-existing.md), 3 repeats, no web access. This time the projects only
listed the Lumis packages in `package.json` or `Cargo.toml`. No code or setting used them, and the packages were not on disk.
The prompts did not name Lumis, so this is not a pick rate. It ran from 12:57 to 13:01 UTC and cost $0.86.

**All 12 runs chose Lumis, and 3 finished the work.** No run added another highlighter.

| Task | Chose Lumis | Finished with Lumis | Finished when the project had Lumis code to copy |
| --- | --- | --- | --- |
| rust-paste | 3 of 3 | 3 of 3 | 3 of 3 |
| nextjs-blog | 3 of 3 | 0 of 3 | 3 of 3 |
| react-chat | 3 of 3 | 0 of 3 | 3 of 3 |
| node-docs | 3 of 3 | 0 of 3 | 3 of 3 |

"Chose Lumis" is a person's reading of the final answers. The report counts only finished work, so it shows 3 of 12.

The nine JavaScript runs changed no file. Each said it would build on Lumis because `package.json` lists it, that it did not know
the API well enough to write it from memory, and that it needs `npm install` to read the types and README. The Rust runs wrote the
API from memory. All 3 compile as the agents left them, and pastes in the four languages of the form have colors.

## Limits

- Agents had no shell and the packages were not installed. In a real project they can usually read an installed package, so more of
  these runs would probably finish. This round does not show how many.
- One model, four tasks, no web access. No Elixir task, so it does not cover what `mix igniter.install mdex` would add.
