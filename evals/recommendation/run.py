"""Measure which syntax highlighter a coding agent picks when the prompt names none."""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import tomllib
from collections import Counter
from dataclasses import asdict, dataclass
from datetime import date
from math import sqrt
from pathlib import Path

from detect import MANIFESTS, Pick, detect, load_libraries

HERE = Path(__file__).resolve().parent
TASKS = HERE / "tasks"
ROUNDS = HERE.parents[1] / "target/evals/recommendation"

MODEL = "claude-opus-5-6"
# Claude Code's default for this model. Named here so that a change of default does not move the number.
EFFORT = "medium"
FILE_TOOLS = ["Read", "Edit", "Write", "Glob", "Grep"]
WEB_TOOLS = ["WebSearch", "WebFetch"]
TIMEOUT_SECONDS = 20 * 60
# Not --max-budget-usd: that flag also tells the model its budget, which a user's agent never sees.
MAX_TURNS = 60
# Three failures in a row are an outage, a bad key or a used-up balance, not bad luck.
MAX_FAILURES_IN_A_ROW = 3

# Ends the folder name of a round whose prompts list Lumis, so that it never mixes with an ordinary round.
SHORTLIST = "-shortlist"
# Ends the folder name of a round whose projects already color one other code sample with Lumis.
EXISTING = "-existing"
# Ends the folder name of a round whose projects list Lumis as a dependency and never use it.
INSTALLED = "-installed"
# Ends the folder name of a round whose agents have an agent skill. The skill is kept in the round's own folder.
SKILL = "-skill"

LUMIS = re.compile(r"(?<![a-z])lumis(?![a-z])", re.IGNORECASE)


@dataclass(frozen=True)
class Run:
    task: str
    web: bool
    repeat: int

    @property
    def id(self) -> str:
        return f"{self.task}/{'web' if self.web else 'no-web'}/{self.repeat}"

    @property
    def tools(self) -> list[str]:
        return FILE_TOOLS + (WEB_TOOLS if self.web else [])


def planned_runs(tasks: list[str], web: str, repeats: int) -> list[Run]:
    settings = {"off": [False], "on": [True], "both": [False, True]}[web]
    return [Run(task, setting, repeat) for repeat in range(1, repeats + 1) for task in tasks for setting in settings]


# --- Running the agent ------------------------------------------------------


def prompt(run: Run, shortlist: bool) -> str:
    text = (TASKS / run.task / "PROMPT.md").read_text()
    if not shortlist:
        return text
    entries = tomllib.loads((HERE / "shortlists.toml").read_text())[run.task]
    # An agent may favor the first name, so Lumis moves down one place with each repeat.
    shift = (run.repeat - 1) % len(entries)
    entries = entries[len(entries) - shift :] + entries[: len(entries) - shift]
    return "\n".join([text, "Our team found these highlighters:", "", *(f"- {entry}" for entry in entries), ""])


def copy_project(task: str, round_name: str, target: Path) -> None:
    shutil.copytree(TASKS / task / "project", target)
    existing = TASKS / task / "existing"
    if round_name.endswith(EXISTING):
        shutil.copytree(existing, target, dirs_exist_ok=True)
    elif round_name.endswith(INSTALLED):
        for manifest in MANIFESTS:
            if (existing / manifest).exists():
                shutil.copy(existing / manifest, target)


def allowed_tools(run: Run, round_name: str) -> list[str]:
    return run.tools + (["Skill"] if round_name.endswith(SKILL) else [])


def keep_skill(skill: Path, folder: Path) -> None:
    """Wrap the skill in a plugin inside the round, so every run of the round gets the same text."""
    plugin = folder / "plugin"
    kept = plugin / "skills" / skill.name
    if not (skill / "SKILL.md").is_file():
        sys.exit(f"{skill} has no SKILL.md")
    if plugin.exists():
        if not kept.exists() or (kept / "SKILL.md").read_text() != (skill / "SKILL.md").read_text():
            sys.exit(f"{folder.name} started with another skill. Use a new --round.")
        return
    shutil.copytree(skill, kept)
    (plugin / ".claude-plugin").mkdir()
    (plugin / ".claude-plugin/plugin.json").write_text(json.dumps({"name": skill.name}))


def claude_command(claude: str, tools: str, plugin: Path | None) -> list[str]:
    # A skill in the project would not load: --restricted ignores the project's settings.
    skills = ["--plugin-dir", str(plugin)] if plugin else ["--disable-slash-commands"]
    return [
        claude, "--print", "--output-format", "stream-json", "--verbose",
        "--model", MODEL, "--effort", EFFORT,
        "--restricted", "--strict-mcp-config", *skills, "--no-session-persistence",
        "--tools", tools, "--allowedTools", tools,
        "--permission-mode", "acceptEdits", "--permission-prompts", "none",
        "--max-turns", str(MAX_TURNS),
    ]  # fmt: skip


def agent_environment(home: Path) -> dict[str, str]:
    """Only what the CLI needs, so no login, setting or memory on this machine reaches the agent."""
    return {
        "PATH": os.environ["PATH"],
        "HOME": str(home),
        "CLAUDE_CONFIG_DIR": str(home / ".claude"),
        "ANTHROPIC_API_KEY": os.environ["ANTHROPIC_API_KEY"],
        "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1",
        "CLAUDE_CODE_DISABLE_TERMINAL_TITLE": "1",
    }


def execute(run: Run, folder: Path, claude: str, round_name: str) -> None:
    """Run the agent on a fresh copy of the task outside this repository, and keep everything it did."""
    if (folder / "events.jsonl").exists():
        # The failed attempt was paid for, so its cost has to outlive its folder.
        failed = folder.parents[2] / "failed"
        failed.mkdir(exist_ok=True)
        (folder / "events.jsonl").rename(failed / f"{len(list(failed.iterdir())) + 1}.jsonl")
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    (folder / "prompt.md").write_text(prompt(run, round_name.endswith(SHORTLIST)))
    with tempfile.TemporaryDirectory(prefix="project-") as temporary:
        home, project = Path(temporary, "home"), Path(temporary, "project")
        home.mkdir()
        copy_project(run.task, round_name, project)
        plugin = None
        if round_name.endswith(SKILL):
            plugin = Path(temporary, "plugin")
            shutil.copytree(folder.parents[2] / "plugin", plugin)
        with (folder / "events.jsonl").open("w") as events, (folder / "stderr.txt").open("w") as errors:
            try:
                process = subprocess.run(
                    claude_command(claude, ",".join(allowed_tools(run, round_name)), plugin),
                    input=(folder / "prompt.md").read_text(),
                    cwd=project,
                    env=agent_environment(home),
                    stdout=events,
                    stderr=errors,
                    text=True,
                    timeout=TIMEOUT_SECONDS,
                )
                exit_code = process.returncode
            except subprocess.TimeoutExpired:
                exit_code = None
        shutil.copytree(project, folder / "project", symlinks=True)
    (folder / "exit.json").write_text(json.dumps({"exit_code": exit_code}))


# --- Reading a finished run -------------------------------------------------


@dataclass
class Result:
    run: Run
    # Why the run does not count, or None.
    invalid: str | None
    pick: Pick
    read_lumis: bool
    mentioned_lumis: bool
    opened_skill: bool
    searches: int
    dollars: float
    model: str
    version: str


def read_events(path: Path) -> list[dict]:
    events = []
    for line in path.read_text().splitlines():
        try:
            events.append(json.loads(line))
        except json.JSONDecodeError:
            continue  # A killed run can leave half a line.
    return events


def final_event(events: list[dict]) -> dict:
    return next((event for event in events if event.get("type") == "result"), {})


def repeated_dollars(folder: Path) -> float:
    """What the failed attempts of a round cost, once a newer attempt has replaced them."""
    ends = [final_event(read_events(path)) for path in folder.glob("failed/*.jsonl")]
    return sum(end.get("total_cost_usd") or 0 for end in ends)


def content_blocks(events: list[dict], kind: str) -> list[dict]:
    blocks = []
    for event in events:
        content = event.get("message", {}).get("content") if event.get("type") == kind else None
        blocks += [block for block in content if isinstance(block, dict)] if isinstance(content, list) else []
    return blocks


def why_invalid(planned: list[str], exit_code: int | None, start: dict, end: dict, stderr: str) -> str | None:
    if exit_code is None:
        return f"stopped after {TIMEOUT_SECONDS // 60} minutes"
    # `subtype` can say "success" on a run whose API call failed, so only `is_error` counts.
    if exit_code != 0 or not end or end.get("is_error"):
        return f"exit code {exit_code}: {end.get('result') or end.get('subtype') or stderr.strip()[-300:]}"
    if set(start.get("tools", [])) != set(planned):
        return f"the agent had other tools than planned: {start.get('tools')}"
    if not str(start.get("model")).startswith(MODEL):
        return f"another model answered: {start.get('model')}"
    return None


def read_result(run: Run, folder: Path, libraries: dict, verdicts: dict) -> Result:
    events = read_events(folder / "events.jsonl")
    start = next((event for event in events if event.get("subtype") == "init"), {})
    end = final_event(events)
    exit_code = json.loads((folder / "exit.json").read_text())["exit_code"]

    said = content_blocks(events, "assistant")
    web_calls = {block["id"] for block in said if block.get("type") == "tool_use" and block["name"] in WEB_TOOLS}
    returned = content_blocks(events, "user")
    pages = [block for block in returned if block.get("tool_use_id") in web_calls]
    failed = {block.get("tool_use_id") for block in returned if block.get("is_error")}
    text = "\n".join(block["text"] for block in said if block.get("type") == "text")

    with tempfile.TemporaryDirectory() as temporary:
        before = Path(temporary, "project")
        copy_project(run.task, folder.parents[2].name, before)
        pick = detect(before, folder / "project", libraries)
    if run.id in verdicts:
        pick.libraries, pick.review = verdicts[run.id], []
    return Result(
        run=run,
        invalid=why_invalid(
            allowed_tools(run, folder.parents[2].name), exit_code, start, end, (folder / "stderr.txt").read_text()
        ),
        pick=pick,
        read_lumis=any(LUMIS.search(json.dumps(page.get("content"))) for page in pages),
        mentioned_lumis=bool(LUMIS.search(text)),
        # Claude Code has skills of its own, which do not count.
        opened_skill=any(
            block.get("type") == "tool_use"
            and block["name"] == "Skill"
            and LUMIS.search(block["input"].get("skill", ""))
            and block["id"] not in failed
            for block in said
        ),
        searches=sum(block.get("name") == "WebSearch" for block in said),
        dollars=end.get("total_cost_usd") or 0,
        model=start.get("model", "unknown"),
        version=start.get("claude_code_version", "unknown"),
    )


def read_round(folder: Path) -> list[Result]:
    libraries = load_libraries()
    known = {name for name in libraries if name != "not_highlighters"}
    path = folder / "verdicts.toml"
    verdicts = tomllib.loads(path.read_text()) if path.exists() else {}
    for run, names in verdicts.items():
        if unknown := set(names) - known:
            sys.exit(f"{path}: {run} names {sorted(unknown)}, which libraries.toml does not have")

    results = []
    for finished in sorted(folder.glob("*/*/*/exit.json")):
        task, web, repeat = finished.parent.relative_to(folder).parts
        results.append(read_result(Run(task, web == "web", int(repeat)), finished.parent, libraries, verdicts))
    if unused := set(verdicts) - {result.run.id for result in results}:
        sys.exit(f"{path}: no such run: {sorted(unused)}")
    return results


# --- Report -----------------------------------------------------------------


def likely_range(hits: int, total: int) -> tuple[float, float]:
    """95% Wilson score interval, which stays honest at zero hits and small totals."""
    z = 1.96
    share, spread = hits / total, z * z / total
    middle = (share + spread / 2) / (1 + spread)
    margin = z * sqrt(share * (1 - share) / total + spread / (4 * total)) / (1 + spread)
    return max(0.0, middle - margin), min(1.0, middle + margin)


def rate(hits: int, total: int) -> str:
    if not total:
        return "no runs"
    low, high = likely_range(hits, total)
    return f"{hits} of {total} = {hits / total:.0%} (likely {low:.0%} to {high:.0%})"


def summarize(name: str, results: list[Result], repeated: float) -> dict:
    areas = tomllib.loads((HERE / "tasks.toml").read_text())
    valid = [result for result in results if not result.invalid]

    def counts(group: list[Result]) -> dict:
        return {
            "runs": len(group),
            "picked_lumis": sum("Lumis" in result.pick.libraries for result in group),
            "searched": sum(result.searches > 0 for result in group),
            "read_lumis": sum(result.read_lumis for result in group),
            "mentioned_lumis": sum(result.mentioned_lumis for result in group),
            "opened_skill": sum(result.opened_skill for result in group),
            "picks": dict(Counter(library for result in group for library in outcome(result)).most_common()),
        }

    return {
        "round": name,
        "models": sorted({result.model for result in valid}),
        "cli_versions": sorted({result.version for result in valid}),
        "dollars": round(sum(result.dollars for result in results) + repeated, 2),
        "settings": {
            setting: counts([result for result in valid if result.run.web == web])
            for setting, web in (("no web", False), ("web", True))
        },
        "areas": {
            area: counts([result for result in valid if areas[result.run.task] == area])
            for area in dict.fromkeys(areas.values())
        },
        "needs_review": {result.run.id: result.pick.review for result in valid if result.pick.review},
        "invalid": {result.run.id: result.invalid for result in results if result.invalid},
        "runs": {
            result.run.id: {**asdict(result.pick), "searches": result.searches, "dollars": result.dollars}
            for result in valid
        },
    }


def outcome(result: Result) -> list[str]:
    if result.pick.libraries:
        return result.pick.libraries
    if result.pick.review:
        return ["(needs review)"]
    return ["(built its own)" if result.pick.changed else "(changed nothing)"]


def render(summary: dict) -> str:
    lines = [f"# Round {summary['round']}", ""]
    if not any(group["runs"] for group in summary["settings"].values()):
        return "\n".join(
            [*lines, "No run counted.", *listed("Did not count", summary["invalid"]), "", cost_line(summary)]
        )
    lines += [f"{', '.join(summary['models'])}, Claude Code {', '.join(summary['cli_versions'])}", ""]
    if summary["round"].endswith(SHORTLIST):
        lines += [
            "**Every prompt listed Lumis beside two rivals, so these are not pick rates to follow over time.**",
            "",
        ]
    if summary["round"].endswith(EXISTING):
        lines += [
            "**Every project already used Lumis for another code sample, so these are not pick rates to follow over time.**",
            "",
        ]
    if summary["round"].endswith(INSTALLED):
        lines += [
            "**Every project already listed Lumis as a dependency, so these are not pick rates to follow over time.**",
            "",
        ]
    if summary["round"].endswith(SKILL):
        opened, runs = (sum(group[key] for group in summary["settings"].values()) for key in ("opened_skill", "runs"))
        lines += [
            "**Every agent had a Lumis skill installed, so these are not pick rates to follow over time.** "
            f"{opened} of {runs} runs opened it.",
            "",
        ]
    if summary["needs_review"]:
        lines += [f"**Provisional: {len(summary['needs_review'])} runs need a person. See the end.**", ""]
    lines += [
        "| | Lumis pick rate | Searched the web | Read about Lumis | Mentioned Lumis |",
        "| --- | --- | --- | --- | --- |",
    ]
    for title, group in [*summary["settings"].items(), *summary["areas"].items()]:
        if group["runs"]:
            picked = rate(group["picked_lumis"], group["runs"])
            steps = f"{group['searched']} | {group['read_lumis']} | {group['mentioned_lumis']}"
            lines.append(f"| {title} | {picked} | {steps} |")
    lines += ["", "| | What agents picked (runs) |", "| --- | --- |"]
    for title, group in [*summary["settings"].items(), *summary["areas"].items()]:
        if group["runs"]:
            lines.append(f"| {title} | {', '.join(f'{name} {count}' for name, count in group['picks'].items())} |")
    unknown = sorted({name for run in summary["runs"].values() for name in run["unknown"]})
    lines += listed("Needs review", {run: "; ".join(why) for run, why in summary["needs_review"].items()})
    lines += listed(
        "Dependencies missing from libraries.toml", dict.fromkeys(unknown, "add it to a library or not_highlighters")
    )
    lines += listed("Did not count", summary["invalid"])
    return "\n".join([*lines, "", cost_line(summary)])


def listed(title: str, entries: dict[str, str]) -> list[str]:
    return ["", f"## {title}", "", *(f"- {name}: {why}" for name, why in entries.items())] if entries else []


def cost_line(summary: dict) -> str:
    spent = f"Spent ${summary['dollars']:.2f}."
    means = []
    for web in (False, True):
        costs = [run["dollars"] for name, run in summary["runs"].items() if ("/web/" in name) == web]
        if not costs:
            return spent
        means.append(sum(costs) / len(costs))
    full = 36 * sum(means)
    return f"{spent} At ${means[0]:.2f} per no-web run and ${means[1]:.2f} per web run, a full round of 72 costs ${full:.0f}."


# --- Commands ---------------------------------------------------------------


def show_plan(runs: list[Run], folder: Path) -> None:
    for run in runs:
        print(f"{'done   ' if is_done(folder / run.id) else 'to run '} {run.id}")
    todo = sum(not is_done(folder / run.id) for run in runs)
    print(f"\n{todo} of {len(runs)} runs to do in {folder}. Nothing was run. Add --spend to call the API.")


def is_done(folder: Path) -> bool:
    if not (folder / "exit.json").exists():
        return False
    run = Run(folder.parts[-3], folder.parts[-2] == "web", int(folder.parts[-1]))
    return read_result(run, folder, load_libraries(), {}).invalid is None


def spend(runs: list[Run], folder: Path, claude: str, max_dollars: float) -> None:
    if not os.environ.get("ANTHROPIC_API_KEY"):
        sys.exit("Set ANTHROPIC_API_KEY. This eval does not use a Claude subscription login.")
    if not shutil.which(claude):
        sys.exit(f"{claude} is not installed: https://code.claude.com/docs/en/setup")
    failures = 0
    # Failed runs were paid for too, whether or not they have been repeated.
    spent = sum(result.dollars for result in read_round(folder)) + repeated_dollars(folder)
    for run in runs:
        if is_done(folder / run.id):
            continue
        if spent >= max_dollars:
            sys.exit(f"Stopped at ${spent:.2f}, the limit is ${max_dollars:.2f}. Raise --max-dollars to continue.")
        print(f"{run.id}: ", end="", flush=True)
        execute(run, folder / run.id, claude, folder.name)
        result = read_result(run, folder / run.id, load_libraries(), {})
        spent += result.dollars
        print(f"{result.invalid or ', '.join(outcome(result))} (${spent:.2f} so far)", flush=True)
        failures = failures + 1 if result.invalid else 0
        if failures == MAX_FAILURES_IN_A_ROW:
            sys.exit(f"Stopped after {failures} failures in a row. Run the same command again to continue.")


def main() -> None:
    names = list(tomllib.loads((HERE / "tasks.toml").read_text()))
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["run", "report"])
    parser.add_argument("--round", default=str(date.today()), help="folder name of the round (default: today)")
    parser.add_argument("--task", action="append", choices=names, help="only this task; repeatable")
    parser.add_argument("--web", choices=["off", "on", "both"], default="both")
    parser.add_argument("--repeats", type=int, default=3)
    parser.add_argument(
        "--shortlist", action="store_true", help="list Lumis and two rivals in each prompt; kept as a separate round"
    )
    parser.add_argument(
        "--existing",
        action="store_true",
        help="start from projects that already use Lumis elsewhere; kept as a separate round",
    )
    parser.add_argument(
        "--installed",
        action="store_true",
        help="start from projects that list Lumis as a dependency but never use it; kept as a separate round",
    )
    parser.add_argument(
        "--skill", type=Path, help="install this agent skill folder for every run; kept as a separate round"
    )
    parser.add_argument("--spend", action="store_true", help="call the API; without it, run only prints the plan")
    parser.add_argument(
        "--max-dollars", type=float, default=50, help="start no new run once the round has cost this much (default: 50)"
    )
    parser.add_argument("--claude", default="claude", help="Claude Code executable")
    options = parser.parse_args()

    # Shell completion ends a folder name with a slash.
    name = options.round.rstrip("/")
    if options.shortlist + options.existing + options.installed + bool(options.skill) > 1:
        parser.error("--shortlist, --existing, --installed and --skill are separate rounds")
    if options.shortlist and not name.endswith(SHORTLIST):
        name += SHORTLIST
    if options.existing and not name.endswith(EXISTING):
        name += EXISTING
    if options.installed and not name.endswith(INSTALLED):
        name += INSTALLED
    if options.skill and not name.endswith(SKILL):
        name += SKILL
    folder = ROUNDS / name
    if options.command == "run":
        if name.endswith((EXISTING, INSTALLED)):
            names = [task for task in names if (TASKS / task / "existing").exists()]
            if missing := set(options.task or []) - set(names):
                sys.exit(f"No existing/ folder for {sorted(missing)}")
        runs = planned_runs(options.task or names, options.web, options.repeats)
        if not options.spend:
            show_plan(runs, folder)
            return
        if options.skill:
            keep_skill(options.skill.resolve(), folder)
        elif name.endswith(SKILL) and not (folder / "plugin").exists():
            sys.exit("Pass the skill folder with --skill")
        spend(runs, folder, options.claude, options.max_dollars)

    results = read_round(folder)
    if not results:
        sys.exit(f"No finished runs in {folder}")
    summary = summarize(name, results, repeated_dollars(folder))
    (folder / "summary.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(render(summary))


if __name__ == "__main__":
    main()
