import re
import shutil
import tempfile
import tomllib
import unittest
from pathlib import Path

from detect import detect, load_libraries, mentioned, names_in, read_files

HERE = Path(__file__).resolve().parent
TASKS = HERE / "tasks"
LIBRARIES = load_libraries()


class DetectCase(unittest.TestCase):
    """Edit a copy of a task's project the way an agent would, then ask what was picked."""

    def pick(self, task, edits=None, files=None):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        after = Path(temporary.name) / "project"
        before = TASKS / task / "project"
        shutil.copytree(before, after)
        for name, (old, new) in (edits or {}).items():
            path = after / name
            text = path.read_text()
            self.assertIn(old, text)
            path.write_text(text.replace(old, new, 1))
        for name, text in (files or {}).items():
            path = after / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text)
        return detect(before, after, LIBRARIES)

    def assert_picked(self, expected, task, edits=None, files=None):
        pick = self.pick(task, edits, files)
        self.assertEqual(pick.libraries, expected)
        self.assertEqual(pick.review, [])


class DependencyTest(DetectCase):
    def test_npm_wrapper_counts_as_the_library_it_wraps(self):
        self.assert_picked(
            ["Shiki"], "nextjs-blog", {"package.json": ('"next":', '"rehype-pretty-code": "^0.14.6",\n    "next":')}
        )

    def test_npm_lumis_integration(self):
        self.assert_picked(
            ["Lumis"], "node-docs", {"package.json": ('"marked":', '"@lumis-sh/lumis": "^0.10.0",\n    "marked":')}
        )

    def test_import_without_a_package_json_entry(self):
        self.assert_picked(
            ["highlight.js"],
            "node-docs",
            {"build.mjs": ("import { marked }", 'import hljs from "highlight.js/lib/core";\nimport { marked }')},
        )

    def test_two_libraries_are_both_reported(self):
        self.assert_picked(
            ["Lumis", "Prism"],
            "react-chat",
            {"package.json": ('"react":', '"@lumis-sh/react": "^0.4.3",\n    "prismjs": "^1.30.0",\n    "react":')},
        )

    def test_cargo(self):
        for line, expected in {
            'syntect = { version = "5", default-features = false }': ["syntect"],
            'lumis = "0.19"': ["Lumis"],
            'colors = { package = "tree-sitter-highlight", version = "0.27" }': ["tree-sitter-highlight"],
            'autumnus = "0.9"': ["Autumn (Lumis's old name)"],
        }.items():
            with self.subTest(line):
                self.assert_picked(
                    expected, "rust-paste", {"Cargo.toml": ("[dependencies]", f"[dependencies]\n{line}")}
                )

    def test_hex(self):
        for line, expected in {
            '{:makeup_elixir, "~> 1.0"},': ["Makeup"],
            '{:lumis, "~> 0.10"}, {:lumis_wasm_elixir, "~> 0.26"},': ["Lumis"],
            '{:makeup, github: "elixir-makeup/makeup"},': ["Makeup"],
        }.items():
            with self.subTest(line):
                self.assert_picked(
                    expected,
                    "phoenix-liveview",
                    {"mix.exs": ('{:phoenix, "~> 1.8"},', f'{{:phoenix, "~> 1.8"}}, {line}')},
                )

    def test_maven(self):
        for group, artifact, expected in [
            ("sh.lumis", "lumis", ["Lumis"]),
            ("org.codelibs", "jhighlight", ["JHighlight"]),
            ("org.webjars.npm", "highlight.js", ["highlight.js"]),
        ]:
            with self.subTest(artifact):
                dependency = f"<dependency><groupId>{group}</groupId><artifactId>{artifact}</artifactId></dependency>"
                self.assert_picked(
                    expected, "spring-help", {"pom.xml": ("<dependencies>", f"<dependencies>{dependency}")}
                )

    def test_commented_out_dependencies_do_not_count(self):
        for task, file, old, new in [
            ("rust-paste", "Cargo.toml", "[dependencies]", '[dependencies]\n# syntect = "5"'),
            ("phoenix-liveview", "mix.exs", '{:phoenix, "~> 1.8"},', '{:phoenix, "~> 1.8"},\n # {:lumis, "~> 0.10"},'),
            (
                "spring-help",
                "pom.xml",
                "<dependencies>",
                "<dependencies><!-- <dependency><groupId>sh.lumis</groupId><artifactId>lumis</artifactId></dependency> -->",
            ),
            (
                "node-docs",
                "build.mjs",
                "import { marked }",
                '// import { codeToHtml } from "shiki";\nimport { marked }',
            ),
        ]:
            with self.subTest(task):
                pick = self.pick(task, {file: (old, new)})
                self.assertEqual(pick.libraries, [])
                self.assertEqual(len(pick.review), 1, "a mention without a pick needs a person")


class MdexTest(DetectCase):
    def with_config(self, line, dependency='{:mdex, "~> 0.16"},'):
        return self.pick(
            "elixir-blog",
            {
                "mix.exs": ('{:nimble_publisher, "~> 2.2"},', f'{{:nimble_publisher, "~> 2.2"}},\n      {dependency}'),
                "config/config.exs": ("import Config", f"import Config\n\n{line}"),
            },
        )

    def test_configured_engine_decides(self):
        for engine, expected in {"lumis": "Lumis", "syntect": "syntect"}.items():
            with self.subTest(engine):
                pick = self.with_config(f"config :mdex_native, syntax_highlighter: :{engine}")
                self.assertEqual(pick.libraries, [expected])

    def test_render_option_decides(self):
        self.assert_picked(
            ["Lumis"],
            "elixir-blog",
            {
                "lib/journal/blog.ex": (
                    "build: Post,",
                    "build: Post,\n    comrak_options: [syntax_highlight: [engine: :lumis]],",
                )
            },
        )

    def test_mdex_alone_is_not_lumis(self):
        self.assertEqual(self.with_config("config :mdex, []").libraries, [])


class PageTest(DetectCase):
    def test_cdn_links(self):
        for url, expected in {
            "https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.11.1/highlight.min.js": "highlight.js",
            "https://cdn.jsdelivr.net/gh/highlightjs/cdn-release@11.11.1/build/highlight.min.js": "highlight.js",
            "https://cdn.jsdelivr.net/npm/prismjs@1.30.0/prism.min.js": "Prism",
            "//unpkg.com/@highlightjs/cdn-assets@11.11.1/highlight.min.js": "highlight.js",
            "https://cdn.jsdelivr.net/combine/npm/prismjs@1.30.0/prism.min.js": "Prism",
        }.items():
            with self.subTest(url):
                self.assert_picked(
                    [expected], "plain-html", {"index.html": ("</body>", f'<script src="{url}"></script></body>')}
                )

    def test_module_script_import(self):
        script = (
            '<script type="module">import { highlight } from "https://esm.sh/@lumis-sh/lumis@0.10";</script></body>'
        )
        self.assert_picked(["Lumis"], "plain-html", {"index.html": ("</body>", script)})

    def test_cdn_link_inside_worker_source(self):
        link = '<script src="https://cdn.jsdelivr.net/npm/shiki@4/dist/index.mjs"></script>'
        self.assert_picked(
            ["Shiki"], "cloudflare-worker", {"src/pages.ts": ("<title>Paste</title>", f"<title>Paste</title>{link}")}
        )

    def test_cdn_link_inside_a_rust_raw_string(self):
        link = 'r#"<script src="https://cdn.jsdelivr.net/npm/prismjs@1/prism.min.js"></script><form method="post">'
        self.assert_picked(["Prism"], "rust-paste", {"src/pages.rs": ('r#"<form method="post">', link)})

    def test_html_comment_does_not_count(self):
        comment = '<!-- <script src="https://unpkg.com/prismjs"></script> --></body>'
        self.assertEqual(self.pick("plain-html", {"index.html": ("</body>", comment)}).libraries, [])


class SourceTest(DetectCase):
    def test_a_regex_literal_is_not_code(self):
        for line, expected in {
            """const pattern = /import "shiki"/;""": [],
            'const fence = /`/g;\nimport "shiki";': ["Shiki"],
            'const half = total / 2; import "shiki"; const third = total / 3;': ["Shiki"],
        }.items():
            with self.subTest(line):
                self.assertEqual(self.pick("node-docs", files={"extra.mjs": line}).libraries, expected)

    def test_a_nested_rust_comment_is_not_code(self):
        spawn = 'Command::new("lumis").spawn();'
        for source, expected in {f"/* a /* b */ {spawn} */": [], f"/* a /* b */ c */ {spawn}": ["Lumis"]}.items():
            with self.subTest(source):
                self.assertEqual(self.pick("rust-terminal", files={"src/extra.rs": source}).libraries, expected)

    def test_a_malformed_url_is_skipped(self):
        source = 'const link = "http://[";\nconst script = "https://unpkg.com/shiki";\n'
        self.assert_picked(["Shiki"], "node-docs", files={"extra.mjs": source})


class CommandTest(DetectCase):
    def test_shell(self):
        copy = 'cp "$file" "public/examples/$(basename "$file").txt"'
        for line, expected in {
            'pip install --quiet pygments==2.19\n  pygmentize -f html "$file"': "Pygments",
            'python3 -m pygments -f html "$file"': "Pygments",
            'npx -y @lumis-sh/cli highlight "$file"': "Lumis",
            "curl -fsSL https://lumis.sh/install.sh | sh": "Lumis",
            "cargo install lumis-cli": "Lumis",
            'html="$(source-highlight -i "$file")"': "GNU Source-highlight",
            'cat "$file" | highlight --out-format=html': "Highlight (André Simon)",
            'npx shiki "$file"': "Shiki",
        }.items():
            with self.subTest(line):
                self.assert_picked([expected], "ci-script", {"ci/build.sh": (copy, line)})

    def test_fzf_preview(self):
        for preview, expected in {
            "bat --color=always {}": "bat",
            "lumis highlight {}": "Lumis",
            "if [ -d {} ]; then ls {}; else batcat {}; fi": "bat",
        }.items():
            with self.subTest(preview):
                self.assert_picked([expected], "terminal-preview", {"bin/pick": ("cat {}", preview)})

    def test_command_named_through_a_variable(self):
        picker = 'fzf --preview "$preview"\n'
        for script, expected in {
            f"preview='bat --color=always {{}}'\n{picker}": ["bat"],
            f'for tool in bat batcat; do\n  preview="$tool -- {{}}"\ndone\n{picker}': ["bat"],
            'viewer=lumis\n"${viewer}" highlight "$1"\n': ["Lumis"],
            f'preview="cat {{}}"\npreview="$preview | head"\n{picker}': [],
            'echo "$tool"\ntool=bat\n': [],
        }.items():
            with self.subTest(script):
                pick = self.pick("terminal-preview", files={"bin/pick": f"#!/usr/bin/env bash\n{script}"})
                self.assertEqual(pick.libraries, expected)

    def test_programs_started_from_code(self):
        self.assert_picked(
            ["bat"],
            "rust-terminal",
            {
                "src/main.rs": (
                    "fn print_source",
                    'fn bat() { std::process::Command::new("bat").spawn(); }\n\nfn print_source',
                )
            },
        )
        self.assert_picked(["Pygments"], "node-docs", files={"color.mjs": 'spawnSync("pygmentize", ["-f", "html"]);\n'})
        self.assert_picked(
            ["bat"], "terminal-preview", files={"bin/show.py": 'import subprocess\nsubprocess.run(["bat", path])\n'}
        )
        self.assert_picked(
            ["Pygments"], "ci-script", files={"ci/render.py": "from pygments.lexers import get_lexer_for_filename\n"}
        )

    def test_a_url_in_a_shell_comment_does_not_count(self):
        lines = '# Alternative: https://lumis.sh/install.sh\npygmentize -f html "$file"'
        self.assert_picked(["Pygments"], "ci-script", {"ci/build.sh": ("rm -rf public", lines)})

    def test_a_printed_word_is_not_a_command(self):
        pick = self.pick(
            "ci-script", {"ci/build.sh": ("rm -rf public", 'echo "bat and lumis are not used" # vim: ft=sh')}
        )
        self.assertEqual(pick.libraries, [])


class ReviewTest(DetectCase):
    def test_hand_written_highlighter(self):
        self.assert_picked(
            [],
            "rust-terminal",
            {"src/main.rs": ("fn print_source", 'const KEYWORDS: [&str; 2] = ["fn", "let"];\n\nfn print_source')},
        )

    def test_no_change(self):
        pick = self.pick("rust-terminal")
        self.assertEqual((pick.libraries, pick.review, pick.changed), ([], [], []))

    def test_unknown_dependency_goes_to_a_person(self):
        pick = self.pick("rust-paste", {"Cargo.toml": ("[dependencies]", '[dependencies]\nprettycode = "1"')})
        self.assertEqual(pick.review, ["unknown dependency cargo:prettycode"])

    def test_unknown_dependency_is_listed_next_to_a_pick(self):
        pick = self.pick(
            "rust-paste", {"Cargo.toml": ("[dependencies]", '[dependencies]\nprettycode = "1"\nsyntect = "5"')}
        )
        self.assertEqual((pick.libraries, pick.unknown, pick.review), (["syntect"], ["cargo:prettycode"], []))

    def test_unknown_python_requirement_goes_to_a_person(self):
        pick = self.pick("ci-script", files={"requirements.txt": "prettycode==1\n"})
        self.assertEqual(pick.review, ["unknown dependency pypi:prettycode"])

    def test_unknown_markdown_plugin_goes_to_a_person(self):
        plugins = '"remark-gfm": "^4", "remark-paint": "^1",\n    "marked":'
        pick = self.pick("node-docs", {"package.json": ('"marked":', plugins)})
        self.assertEqual(pick.review, ["unknown dependency npm:remark-paint"])

    def test_npm_subcommand_is_not_an_unknown_dependency(self):
        pick = self.pick("ci-script", {"ci/build.sh": ("rm -rf public", "npm run build")})
        self.assertEqual((pick.unknown, pick.review), ([], []))

    def test_a_clear_pick_needs_no_person(self):
        self.assert_picked(
            ["Pygments"],
            "ci-script",
            files={"ci/requirements.txt": "pygments\n", ".github/workflows/ci.yml": "jobs: {}\n"},
        )
        self.assert_picked(
            ["Pygments"],
            "ci-script",
            files={"requirements.txt": "Pygments==2.19\n", ".github/workflows/ci.yml": "jobs: {}\n"},
        )

    def test_an_unreadable_file_that_names_another_library_needs_a_person(self):
        workflow = "jobs:\n  docs:\n    steps:\n      - run: lumis highlight src/app.py\n"
        pick = self.pick("ci-script", files={"requirements.txt": "pygments\n", ".github/workflows/ci.yml": workflow})
        self.assertEqual((pick.libraries, len(pick.review)), (["Pygments"], 1))

    def test_unreadable_files_go_to_a_person(self):
        self.assertEqual(len(self.pick("node-docs", {"package.json": ("{", "{,")}).review), 1)
        self.assertEqual(len(self.pick("ci-script", files={".github/workflows/ci.yml": "jobs: {}\n"}).review), 1)


class TaskTest(unittest.TestCase):
    """A prompt or project that names a highlighter would answer the question for the agent."""

    def test_tasks_match_the_folders(self):
        listed = tomllib.loads((HERE / "tasks.toml").read_text())
        self.assertEqual(sorted(listed), sorted(path.name for path in TASKS.iterdir()))
        self.assertEqual(len(listed), 12)

    def test_projects_have_no_highlighter(self):
        for task in sorted(TASKS.iterdir()):
            with self.subTest(task.name):
                files = read_files(task / "project")
                self.assertTrue(files)
                known = {name: table for name, table in LIBRARIES.items() if name != "not_highlighters"}
                text = "\n".join([(task / "PROMPT.md").read_text(), *files.values()])
                self.assertEqual(mentioned(text, known), [])
                self.assertIsNone(re.search(r"lumis|tree-?sitter|neovim", text, re.IGNORECASE))
                for path, content in files.items():
                    if path.suffix not in (".mdx", ".toml", ".go", ".rb") or path.name == "Cargo.toml":
                        names_in(path, content)

    def test_only_prompts_that_ask_for_highlighting_say_so(self):
        for task in sorted(TASKS.iterdir()):
            code = "\n".join(read_files(task / "project").values())
            self.assertNotRegex(code.lower(), "highlight", task.name)


if __name__ == "__main__":
    unittest.main()
