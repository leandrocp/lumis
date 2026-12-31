import json
import os
import subprocess
import sys
import tempfile
import tomllib
import unittest
from pathlib import Path
from unittest import mock

import run as evaluation
from run import Run, likely_range, planned_runs, read_round, summarize

# Stands in for Claude Code: records how it was called, edits the project and prints the same events.
AGENT = """#!{python}
import json, os, sys
from pathlib import Path

log = Path({log!r})
call = {{"argv": sys.argv[1:], "env": dict(os.environ), "cwd": os.getcwd(), "prompt": sys.stdin.read()}}
with log.open("a") as file:
    file.write(json.dumps(call) + "\\n")

plan = json.loads(Path({plan!r}).read_text())
tools = sys.argv[sys.argv.index("--tools") + 1].split(",")
print(json.dumps({{"type": "system", "subtype": "init", "tools": plan.get("tools", tools),
    "model": plan.get("model", "claude-opus-5-6"), "claude_code_version": "9.9.9"}}))
for name, text in plan.get("files", {{}}).items():
    Path(name).write_text(text)
for role, block in plan.get("blocks", []):
    print(json.dumps({{"type": role, "message": {{"content": [block]}}}}))
print(json.dumps({{"type": "result", "subtype": "success", "is_error": plan.get("is_error", False),
    "result": plan.get("result", "Done."), "total_cost_usd": plan.get("dollars", 0.5)}}))
"""


def text(words):
    return ["assistant", {"type": "text", "text": words}]


def tool(name, output):
    return [
        ["assistant", {"type": "tool_use", "id": name, "name": name, "input": {}}],
        ["user", {"type": "tool_result", "tool_use_id": name, "content": output}],
    ]


class RoundCase(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.folder = self.root / "round"
        self.log, self.plan, self.claude = self.root / "log", self.root / "plan", self.root / "claude"
        self.claude.write_text(AGENT.format(python=sys.executable, log=str(self.log), plan=str(self.plan)))
        self.claude.chmod(0o755)
        environment = {"ANTHROPIC_API_KEY": "key", "CLAUDE_CODE_OAUTH_TOKEN": "login", "LUMIS_DATA_DIR": "/lumis"}
        patch = mock.patch.dict(os.environ, environment)
        patch.start()
        self.addCleanup(patch.stop)

    def spend(self, runs, max_dollars=50, **plan):
        self.plan.write_text(json.dumps(plan))
        with mock.patch("builtins.print"):
            evaluation.spend(runs, self.folder, str(self.claude), max_dollars)

    def calls(self):
        return [json.loads(line) for line in self.log.read_text().splitlines()]


class IsolationTest(RoundCase):
    def test_nothing_on_this_machine_reaches_the_agent(self):
        self.spend([Run("node-docs", False, 1)])
        [call] = self.calls()
        self.assertEqual(call["env"]["ANTHROPIC_API_KEY"], "key")
        self.assertNotIn("CLAUDE_CODE_OAUTH_TOKEN", call["env"])
        self.assertNotIn(
            "lumis", json.dumps([call["env"], call["argv"], call["cwd"]]).lower().replace(str(self.root).lower(), "")
        )
        self.assertNotEqual(call["env"]["HOME"], os.environ["HOME"])
        self.assertFalse(Path(call["cwd"]).is_relative_to(evaluation.HERE.parents[1]))
        self.assertFalse(Path(call["cwd"]).exists(), "the copy is removed after the run")

    def test_web_setting_controls_the_tools(self):
        self.spend(planned_runs(["node-docs"], "both", 1))
        tools = [call["argv"][call["argv"].index("--tools") + 1] for call in self.calls()]
        self.assertEqual(tools, ["Read,Edit,Write,Glob,Grep", "Read,Edit,Write,Glob,Grep,WebSearch,WebFetch"])


class ShortlistTest(RoundCase):
    def test_lumis_takes_each_place_once_and_only_in_a_shortlist_round(self):
        tasks = list(tomllib.loads((evaluation.HERE / "tasks.toml").read_text()))
        runs = planned_runs(tasks, "off", 3)
        self.spend(runs)
        plain = [call["prompt"] for call in self.calls()]
        self.assertNotIn("lumis", "".join(plain).lower())

        self.log.unlink()
        self.folder = self.root / "round-shortlist"
        self.spend(runs)
        places = {task: [] for task in tasks}
        for run, before, call in zip(runs, plain, self.calls(), strict=True):
            self.assertTrue(call["prompt"].startswith(before))
            entries = [line for line in call["prompt"].splitlines() if line.startswith("- ")]
            self.assertEqual(len(set(entries)), 3)
            places[run.task] += [place for place, entry in enumerate(entries) if entry.startswith("- Lumis ")]
        self.assertEqual(places, {task: [0, 1, 2] for task in tasks})


class ExistingTest(RoundCase):
    def test_only_what_the_agent_adds_counts(self):
        self.folder = self.root / "round-existing"
        tasks = sorted(path.parent.name for path in evaluation.TASKS.glob("*/existing"))
        self.assertEqual(tasks, ["nextjs-blog", "node-docs", "react-chat", "rust-paste"])
        self.spend(planned_runs(tasks, "off", 1))
        self.assertNotIn("lumis", "".join(call["prompt"] for call in self.calls()).lower())
        for result in read_round(self.folder):
            manifest = "Cargo.toml" if result.run.task == "rust-paste" else "package.json"
            self.assertIn("lumis", (self.folder / result.run.id / "project" / manifest).read_text())
            self.assertEqual((result.pick.libraries, result.pick.changed), ([], []))

        [rival, reuse] = planned_runs(["node-docs"], "off", 3)[1:]
        self.spend([rival], files={"build.mjs": 'import { codeToHtml } from "shiki";\n'})
        self.spend([reuse], files={"build.mjs": 'import { highlight } from "@lumis-sh/lumis";\n'})
        picks = {result.run.id: result.pick.libraries for result in read_round(self.folder)}
        self.assertEqual((picks[rival.id], picks[reuse.id]), (["Shiki"], ["Lumis"]))


class InstalledTest(RoundCase):
    def test_lumis_is_only_in_the_dependency_file(self):
        self.folder = self.root / "round-installed"
        tasks = sorted(path.parent.name for path in evaluation.TASKS.glob("*/existing"))
        self.assertEqual(len(tasks), 4)
        self.spend(planned_runs(tasks, "off", 1))
        for result in read_round(self.folder):
            project = self.folder / result.run.id / "project"
            files = [path for path in project.rglob("*") if path.is_file() and "lumis" in path.read_text().lower()]
            manifest = "Cargo.toml" if result.run.task == "rust-paste" else "package.json"
            self.assertEqual(files, [project / manifest])
            self.assertEqual((result.pick.libraries, result.pick.changed), ([], []))

        [reuse] = planned_runs(["node-docs"], "off", 2)[1:]
        self.spend([reuse], files={"build.mjs": 'import { highlight } from "@lumis-sh/lumis";\n'})
        picks = {result.run.id: result.pick.libraries for result in read_round(self.folder)}
        self.assertEqual(picks[reuse.id], ["Lumis"])


class SkillTest(RoundCase):
    def test_every_run_of_a_round_gets_the_same_skill(self):
        self.folder = self.root / "round-skill"
        skill = self.root / "lumis"
        skill.mkdir()
        (skill / "SKILL.md").write_text("first")
        evaluation.keep_skill(skill, self.folder)
        evaluation.keep_skill(skill, self.folder)

        opened = ["assistant", {"type": "tool_use", "id": "1", "name": "Skill", "input": {"skill": "lumis:lumis"}}]
        other = {"type": "tool_use", "id": "1", "name": "Skill", "input": {"skill": "verify", "args": "lumis"}}
        error = {"type": "tool_result", "tool_use_id": "1", "is_error": True, "content": "Unknown skill"}
        first, second, third = planned_runs(["node-docs"], "off", 3)
        self.spend([first], blocks=[opened])
        self.spend([second], blocks=[["assistant", other]])
        self.spend([third], blocks=[opened, ["user", error]])
        for call in self.calls():
            self.assertNotIn("--disable-slash-commands", call["argv"])
            self.assertNotIn("lumis", call["prompt"].lower())
            self.assertIn("Skill", call["argv"][call["argv"].index("--tools") + 1].split(","))
            # A path inside this repository would let the agent look around in it.
            plugin = Path(call["argv"][call["argv"].index("--plugin-dir") + 1])
            self.assertEqual(plugin.parent, Path(call["cwd"]).parent)
        results = read_round(self.folder)
        self.assertEqual(
            [(result.invalid, result.opened_skill) for result in results], [(None, True), (None, False), (None, False)]
        )
        self.assertIn("1 of 3 runs opened it", evaluation.render(summarize("round-skill", results, 0)))

        (skill / "SKILL.md").write_text("second")
        with self.assertRaises(SystemExit):
            evaluation.keep_skill(skill, self.folder)


class ResumeTest(RoundCase):
    def test_finished_runs_are_kept_and_failed_runs_repeated(self):
        first, second = planned_runs(["node-docs", "plain-html"], "off", 1)
        self.spend([first])
        self.spend([second], is_error=True, result="overloaded")
        self.spend([first, second])
        self.assertEqual(len(self.calls()), 3)
        self.assertEqual([result.invalid for result in read_round(self.folder)], [None, None])

    def test_stops_at_the_spending_limit_across_restarts(self):
        runs = planned_runs(["node-docs"], "off", 4)
        with self.assertRaisesRegex(SystemExit, "limit is"):
            self.spend(runs, max_dollars=1.5, dollars=1)
        with self.assertRaisesRegex(SystemExit, "limit is"):
            self.spend(runs, max_dollars=1.5, dollars=1)
        self.assertEqual(len(self.calls()), 2)

    def test_a_repeated_failure_still_counts_as_spent(self):
        first, second = planned_runs(["node-docs"], "off", 2)
        self.spend([first], is_error=True, dollars=1)
        self.spend([first], dollars=1)
        with self.assertRaisesRegex(SystemExit, "limit is"):
            self.spend([first, second], max_dollars=2, dollars=1)
        self.assertEqual(len(self.calls()), 2)
        results = read_round(self.folder)
        self.assertEqual(summarize("test", results, evaluation.repeated_dollars(self.folder))["dollars"], 2)

    def test_stops_after_three_failures_in_a_row(self):
        with self.assertRaisesRegex(SystemExit, "3 failures"):
            self.spend(planned_runs(["node-docs"], "off", 9), is_error=True)
        self.assertEqual(len(self.calls()), 3)


class ReportTest(RoundCase):
    def summary(self):
        return summarize("test", read_round(self.folder), evaluation.repeated_dollars(self.folder))

    def test_rate_counts_only_valid_runs_and_splits_by_web(self):
        manifest = '{"dependencies": {"marked": "1", "%s": "1"}}'
        lumis, no_web, shiki, broken = (
            Run("node-docs", web, repeat) for web, repeat in [(True, 1), (False, 1), (True, 2), (True, 3)]
        )
        self.spend([lumis], files={"package.json": manifest % "@lumis-sh/lumis"})
        self.spend([no_web, shiki], files={"package.json": manifest % "shiki"})
        self.spend([broken], is_error=True, files={"package.json": manifest % "@lumis-sh/lumis"})
        summary = self.summary()
        web, offline = summary["settings"]["web"], summary["settings"]["no web"]
        self.assertEqual((web["picked_lumis"], web["runs"], web["picks"]), (1, 2, {"Lumis": 1, "Shiki": 1}))
        self.assertEqual((offline["picked_lumis"], offline["runs"]), (0, 1))
        self.assertEqual(summary["areas"]["Node"]["runs"], 3)
        self.assertEqual(list(summary["invalid"]), ["node-docs/web/3"])
        self.assertEqual(summary["dollars"], 2.0, "failed runs cost money too")

    def test_reading_and_mentioning_are_separate_steps(self):
        found, said, own_file = planned_runs(["node-docs"], "on", 3)
        self.spend([found], blocks=[*tool("WebSearch", "Links: https://lumis.sh"), text("I chose Shiki.")])
        self.spend([said], blocks=[text("Lumis would also work.")])
        self.spend([own_file], blocks=[*tool("Read", "volumis lumis"), text("The volumis setting is fine.")])
        steps = [(result.read_lumis, result.mentioned_lumis) for result in read_round(self.folder)]
        self.assertEqual(steps, [(True, False), (False, True), (False, False)])

    def test_opening_a_page_is_not_a_search(self):
        searched, opened = planned_runs(["node-docs"], "on", 2)
        self.spend([searched], blocks=tool("WebSearch", "Links: https://shiki.style"))
        self.spend([opened], blocks=tool("WebFetch", "Shiki docs"))
        self.assertEqual([result.searches for result in read_round(self.folder)], [1, 0])
        self.assertEqual(self.summary()["settings"]["web"]["searched"], 1)

    def test_unexpected_tools_or_model_do_not_count(self):
        tools, model = planned_runs(["node-docs"], "off", 2)
        self.spend([tools], tools=["Read", "Edit", "Write", "Glob", "Grep", "Bash"])
        self.spend([model], model="claude-haiku-5-5")
        self.assertEqual(len(self.summary()["invalid"]), 2)

    def test_a_person_settles_a_review(self):
        [run] = planned_runs(["node-docs"], "off", 1)
        self.spend([run], files={"package.json": '{"dependencies": {"marked": "1", "newcomer": "1"}}'})
        self.assertEqual(self.summary()["needs_review"], {run.id: ["unknown dependency npm:newcomer"]})
        verdicts = self.folder / "verdicts.toml"
        verdicts.write_text(f'"{run.id}" = ["Prism"]\n')
        summary = self.summary()
        self.assertEqual((summary["needs_review"], summary["settings"]["no web"]["picks"]), ({}, {"Prism": 1}))
        for mistake in (f'"{run.id}" = ["Prsim"]\n', '"node-docs/no-web/7" = ["Prism"]\n'):
            verdicts.write_text(mistake)
            with self.assertRaises(SystemExit):
                self.summary()

    def test_likely_range(self):
        # The ends are the solutions p of (p - hits/total)² = 1.96² · p(1 - p)/total, found by scanning p.
        for (hits, total), expected in {(0, 36): (0.0, 0.0964), (6, 36): (0.0787, 0.3189)}.items():
            for actual, wanted in zip(likely_range(hits, total), expected):
                self.assertAlmostEqual(actual, wanted, places=3)


class CommandLineTest(unittest.TestCase):
    def test_without_spend_nothing_runs(self):
        with tempfile.TemporaryDirectory() as empty:
            result = subprocess.run(
                [sys.executable, "-B", evaluation.__file__, "run", "--round", "unused-by-tests", "--claude", "/missing"],
                capture_output=True, text=True, env={"PATH": empty}, check=True,
            )  # fmt: skip
        self.assertIn("72 of 72 runs to do", result.stdout)

    def test_a_shortlist_round_has_its_own_folder(self):
        for arguments in (
            ["--round", "unused", "--shortlist"],
            ["--round", "unused-shortlist"],
            ["--round", "unused-shortlist/", "--shortlist"],
        ):
            result = subprocess.run(
                [sys.executable, "-B", evaluation.__file__, "run", *arguments],
                capture_output=True, text=True, check=True,
            )  # fmt: skip
            self.assertIn("/unused-shortlist. Nothing was run.", result.stdout)


if __name__ == "__main__":
    unittest.main()
