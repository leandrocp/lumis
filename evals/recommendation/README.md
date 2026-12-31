# Recommendation eval

Measures how often a coding agent picks Lumis when nobody names it.

An agent gets a small project whose code is shown without colors, plus a request such as "Highlight the code blocks at
build time, in light and dark." The eval then checks which highlighter ended up in the project. The number to follow is
the **Lumis pick rate**: runs that end with Lumis installed, divided by all runs that finished.

A round is 12 tasks × 3 repeats × 2 web settings = 72 runs of Claude Opus 5.6 through Claude Code.

## Run it

You need Python 3.11 or later, [Claude Code](https://code.claude.com/docs/en/setup) on your `PATH`, and an
`ANTHROPIC_API_KEY`. The eval does not use a Claude subscription login.

Claude Code starts with an empty home folder, where a mise shim fails. If mise installed it, add
`--claude "$(mise which claude)"` to the commands below.

See what a round would run. This calls nothing:

```sh
mise run eval-recommendation run
```

Try four runs first. They count toward the round, and the report projects what the full round costs:

```sh
mise run eval-recommendation run --task nextjs-blog --task rust-paste --repeats 1 --spend
```

Run the rest:

```sh
mise run eval-recommendation run --spend
```

Rounds are named after today's date. Pass `--round 2026-12-26` to continue one on another day; finished runs are kept
and failed runs are repeated. A round starts no new run once it has spent `--max-dollars` (50 by default), so the last
run can go past it. It also stops after three failures in a row. Claude Code retries a rejected key for about three minutes before it fails.

Everything lands in `target/evals/recommendation/<round>/`: the agent's events, the project as the agent left it, and
`summary.json`. Git ignores that folder, so copy `summary.json` to `evals/recommendation/results/<round>.json` and commit
it to keep the history. Add a `<round>.md` beside it that says what was live: package versions, docs changes and anything
else an agent could have read. [`results/2026-12-27.md`](results/2026-12-27.md) is the baseline.

## Read the report

```sh
mise run eval-recommendation report --round 2026-12-26
```

- **Lumis pick rate** has a likely range, because 36 runs per web setting is a small sample. At 0 of 36 the true rate can
  still be up to about 10%. Repeats of one prompt tend to agree, so the real uncertainty is wider than the range shows.
- **Searched the web** counts runs that used `WebSearch`. An agent can also open a page it already knows, which does not
  count.
- **Read about Lumis** counts runs where a search result or a fetched page contained Lumis.
- **Mentioned Lumis** counts runs where the agent named Lumis in its answer. These two can move before the pick rate does.
- **(built its own)** means the agent wrote a highlighter by hand.
- **Needs review** lists runs the eval could not settle, such as a dependency it does not know.

To settle a review, add the package to `libraries.toml` and run the report again. If the run is a one-off, write the
answer to `verdicts.toml` in the round's folder. An empty list means the agent built its own:

```toml
"ci-script/web/2" = ["Pygments"]
"rust-terminal/no-web/1" = []
```

## Would agents pick Lumis if they knew it?

In most tasks agents never come across Lumis, so the pick rate cannot say whether they would like it. `--shortlist` adds
three libraries to each prompt, Lumis and two rivals, with their packages, language support and output:

```sh
mise run eval-recommendation run --shortlist --web off --spend
```

Lumis is listed first, second and third across the three repeats. The entries are in `shortlists.toml`, and each run keeps
the prompt it got in `prompt.md`. The round is saved as `<round>-shortlist` and never mixes with an ordinary one.

Compare it with an ordinary round to see whether knowing about Lumis is enough. Do not report it as the pick rate: the
prompt hands Lumis to the agent.

## Do agents use Lumis when the project already has it?

`--existing` starts from projects that already color one other code sample with Lumis. The prompt does not change:

```sh
mise run eval-recommendation run --existing --web off --spend
```

It covers the tasks that have an `existing/` folder, whose files are copied over `project/`. The round is saved as
`<round>-existing`. Only what the agent adds counts, so a run that reuses Lumis without a new import lands in **Needs
review**. Read it and settle it in `verdicts.toml`. This is not the pick rate either.

`--installed` starts from the same projects with only their dependency file changed: Lumis is listed and nothing uses it. Agents
cannot install packages here, so some runs choose Lumis and then stop to ask for an install. The report shows those as
`(changed nothing)`. Read their final answers to see what they chose.

## Does an agent skill bring agents to Lumis?

`--skill` installs an agent skill for every run. The prompt and the project do not change:

```sh
mise run eval-recommendation run --skill skills/lumis --web off --repeats 1 --spend
```

An agent sees only the skill's name and description when it starts, and decides whether to open the rest. The report says
how many runs opened it. The skill is copied into the round, which is saved as `<round>-skill`; use another `--round` for
another version of the skill. Claude Code's own skills are available too, which ordinary rounds switch off.

This is not the pick rate: it shows what happens for people who installed the skill, who already know Lumis.

## What counts as a pick

`detect.py` compares the project before and after. It reads dependencies (`package.json`, `Cargo.toml`, `mix.exs`,
`pom.xml`, `requirements.txt`), imports, CDN links, and commands in shell scripts and source code. Comments do not count.
`libraries.toml` maps each package to a library, so `rehype-pretty-code` counts as Shiki.

MDEx counts as Lumis only when the project selects it, with `syntax_highlighter: :lumis` or `engine: :lumis`. `autumn` and
`autumnus`, the names Lumis had before, are reported on their own and do not count as Lumis.

## What the agent can see

Each run works on a fresh copy of the project in a temporary folder, with an empty home folder and only the environment
variables Claude Code needs. No login, setting, memory or file from your machine reaches the agent.

The agent can read, search and edit files inside that copy. It has no shell, so it cannot install packages or run the
project, which real users' agents can. With web access it also gets `WebSearch` and `WebFetch`.

## Change a task

Each folder in `tasks/` has a `PROMPT.md` and a `project/`. Neither may name a highlighter or describe what Lumis does;
`mise run test-eval-recommendation` checks for names. Changing a prompt or a project starts a new baseline for that task.
