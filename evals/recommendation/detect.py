"""Find which syntax highlighter an agent added to a project."""

import json
import re
import shlex
import tomllib
from dataclasses import dataclass, field
from fnmatch import fnmatchcase
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree

# Where a name comes from, and the name: ("npm", "shiki"), ("command", "bat").
# "uses npm" is a name read from an import or an install command. It is matched against the npm
# table, but it is never reported as an unknown dependency: `npm run` is not a package.
Name = tuple[str, str]
Token = tuple[str, str]


def load_libraries(path: Path = Path(__file__).with_name("libraries.toml")) -> dict:
    return tomllib.loads(path.read_text())


# --- Lexing -----------------------------------------------------------------

SLASH_COMMENT = r"//[^\n]*|/\*.*?\*/"
HASH_COMMENT = r"\#[^\n]*"
TRIPLE = r'"""(?P<triple>.*?)"""'
LINE_STRING = r""""(?P<double>(?:\\.|[^"\\\n])*)"|'(?P<single>(?:\\.|[^'\\\n])*)'"""
DOUBLE = r'"(?P<double>(?:\\.|[^"\\])*)"'
CHARACTER = r"'(?:\\.[^'\n]*|[^'\\\n])'"
TEMPLATE = r"`(?P<template>(?:\\.|[^`\\])*)`"
WORD = r"(?P<word>[A-Za-z_]\w*)"
# A slash starts a regex literal only where a value can start; elsewhere it divides.
REGEX_LITERAL = (
    r"(?:(?<=[(,=:\[!&|?{};+\n])|(?<=[(,=:\[!&|?{};+>] )|(?<=\breturn ))"
    r"/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\[\n])+/"
)
# Rust block comments nest. Three levels are more than anyone writes.
NESTED_COMMENT = r"/\*(?:(?!\*/).)*\*/"
for _ in range(2):
    NESTED_COMMENT = rf"/\*(?:{NESTED_COMMENT}|(?!/\*|\*/).)*\*/"


def lexer(*parts: str) -> re.Pattern:
    return re.compile("|".join([*parts, WORD, r"(?P<punct>\S)"]), re.DOTALL)


JAVASCRIPT = lexer(SLASH_COMMENT, REGEX_LITERAL, TEMPLATE, LINE_STRING)
RUST = lexer(r"//[^\n]*", NESTED_COMMENT, r'\br(?P<hashes>\#*)"(?P<raw>.*?)"(?P=hashes)', DOUBLE, CHARACTER)
JAVA = lexer(SLASH_COMMENT, TRIPLE, DOUBLE, CHARACTER)
ELIXIR = lexer(HASH_COMMENT, TRIPLE, DOUBLE, CHARACTER)
PYTHON = lexer(HASH_COMMENT, TRIPLE, r"'''(?P<apostrophes>.*?)'''", LINE_STRING)

LEXERS = {
    **dict.fromkeys([".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts"], JAVASCRIPT),
    ".rs": RUST,
    ".java": JAVA,
    ".ex": ELIXIR,
    ".exs": ELIXIR,
    ".py": PYTHON,
}


def tokenize(pattern: re.Pattern, text: str) -> list[Token]:
    tokens = []
    for match in pattern.finditer(text):
        groups = {key: value for key, value in match.groupdict().items() if value is not None}
        groups.pop("hashes", None)
        for kind, value in groups.items():
            tokens.append((kind if kind in ("word", "punct") else "string", value))
    return tokens


# --- URLs -------------------------------------------------------------------

URL = re.compile(r"(?:https?:)?//[^\s\"'`<>()\\]+")
NPM_CDNS = {"unpkg.com", "esm.sh", "esm.run", "cdn.skypack.dev", "cdn.jsdelivr.net"}


def package_of(specifier: str) -> str:
    """Drop the version and file from `@scope/name@1.2.3/file.js`."""
    count = 2 if specifier.startswith("@") else 1
    parts = specifier.split("/")[:count]
    parts[-1] = parts[-1].split("@")[0]
    return "/".join(parts)


def url_names(text: str) -> set[Name]:
    names = set()
    for url in URL.findall(text):
        try:
            parts = urlsplit(url)
        except ValueError:
            continue  # Such as "http://[", which no program can load.
        path = unquote(parts.path).strip("/")
        names.add(("url", f"{parts.netloc}/{path}"))
        if parts.netloc == "cdnjs.cloudflare.com" and path.startswith("ajax/libs/"):
            names.add(("cdnjs", path.split("/")[2]))
        elif parts.netloc == "cdn.jsdelivr.net" and path.startswith("gh/"):
            names.add(("github", "/".join(path.split("/")[1:3]).split("@")[0]))
        elif parts.netloc in NPM_CDNS and path:
            for file in path.removeprefix("combine/").split(","):
                names.add(("npm", package_of(re.sub(r"^(npm|v\d+|stable)/", "", file))))
    return names


# --- Shell ------------------------------------------------------------------

SHELL = re.compile(
    r"""(?P<comment>(?<![^\s;|&()])\#[^\n]*)|\\\n|(?P<end>[;|&()\n`])|(?P<redirect>[<>])
    |(?P<word>(?:'[^']*'|"(?:\\.|[^"\\])*"|\\.|[^\s;|&()`"'\\<>])+)""",
    re.VERBOSE | re.DOTALL,
)
QUOTED = re.compile(r"""'([^']*)'|"((?:\\.|[^"\\])*)"|\\(.)""", re.DOTALL)
PREFIXES = {
    "if",
    "then",
    "elif",
    "else",
    "while",
    "until",
    "do",
    "!",
    "{",
    "time",
    "exec",
    "sudo",
    "env",
    "xargs",
    "command",
    "nohup",
}
INSTALLERS = {
    **dict.fromkeys(["npm", "npx", "pnpm", "pnpx", "yarn", "bun", "bunx"], "npm"),
    **dict.fromkeys(["pip", "pip3", "pipx", "uv", "uvx"], "pypi"),
    **dict.fromkeys(["apt", "apt-get", "apk", "dnf", "brew"], "command"),
    "cargo": "cargo",
    "gem": "gem",
}
# Options whose value is itself a shell command.
NESTED = {"-c", "--preview", "eval"}


def unquote_word(word: str) -> str:
    return QUOTED.sub(lambda match: next(group for group in match.groups() if group is not None), word)


def shell_commands(text: str) -> list[list[str]]:
    commands: list[list[str]] = [[]]
    for match in SHELL.finditer(text):
        if match["end"]:
            commands.append([])
        elif match["word"]:
            word = match["word"]
            if "$(" in word or "`" in word:
                commands[:0] = shell_commands(re.split(r"\$\(|`", unquote_word(word), maxsplit=1)[1])
            commands[-1].append(unquote_word(word))
    return [command for command in commands if command]


def shell_variables(commands: list[list[str]]) -> dict[str, list[str]]:
    """Every value each variable is given by an assignment or a `for` loop."""
    variables: dict[str, list[str]] = {}
    for command in commands:
        if command[0] == "for" and command[2:3] == ["in"]:
            variables.setdefault(command[1], []).extend(command[3:])
        for word in command:
            if assignment := re.match(r"(\w+)=(.+)", word, re.DOTALL):
                variables.setdefault(assignment[1], []).append(assignment[2])
    return variables


def expand(word: str, variables: dict[str, list[str]]) -> list[str]:
    """What a word that starts with a variable can stand for."""
    match = re.match(r"\$(?:(\w+)|\{(\w+)\})", word)
    name = match and (match[1] or match[2])
    if name not in variables:
        return [word]
    others = {key: values for key, values in variables.items() if key != name}
    return [value + word[match.end() :] for given in variables[name] for value in expand(given, others)]


def shell_names(text: str) -> set[Name]:
    names = url_names(SHELL.sub(lambda match: "" if match["comment"] else match[0], text))
    commands = shell_commands(text)
    variables = shell_variables(commands)
    for command in commands:
        for option, value in zip(command, [*command[1:], ""]):
            nested = value if option in NESTED else option.removeprefix("--preview=")
            if option in NESTED or nested != option:
                for script in expand(nested, variables):
                    names |= shell_names(script)
        while command and (command[0] in PREFIXES or re.match(r"\w+=", command[0])):
            command = command[1:]
        if command:
            names |= command_names(command)
            for program in expand(command[0], variables):
                if program != command[0]:
                    names |= shell_names(f"{program} {shlex.join(command[1:])}")
    return names


def command_names(command: list[str]) -> set[Name]:
    program, *arguments = command
    program = program.rsplit("/", 1)[-1]
    names = {("command", program)}
    if source := INSTALLERS.get(program):
        for argument in arguments:
            bare = package_of(argument) if source == "npm" else re.split(r"[=<>\[@~]", argument)[0]
            names.add((f"uses {source}", bare.lower()))
    if program.startswith("python") and "-m" in arguments[:-1]:
        names.add(("uses pypi", arguments[arguments.index("-m") + 1].split(".")[0]))
    return names


# --- Source code ------------------------------------------------------------

# Functions that start a program: Node, Rust and Java, Elixir, Python.
SPAWNERS = {
    "spawn",
    "spawnSync",
    "exec",
    "execSync",
    "execFile",
    "execFileSync",
    "execa",
    "ProcessBuilder",
    "cmd",
    "run",
    "Popen",
    "check_output",
    "check_call",
    "call",
    "system",
}


def code_names(tokens: list[Token]) -> set[Name]:
    names = set()
    for index, (kind, value) in enumerate(tokens):
        before = [token[1] for token in tokens[max(0, index - 6) : index]]
        if kind == "string":
            names |= url_names(value) | string_names(value, before)
        elif before[-2:] == [":", ":"] and before[-3:-2] in (["engine"], ["syntax_highlighter"]):
            names.add(("engine", value))
    return names


def string_names(value: str, before: list[str]) -> set[Name]:
    if before[-1:] in (["from"], ["import"]) or before[-2:] in (["import", "("], ["require", "("]):
        return {("uses npm", package_of(value))}
    call = [token for token in before if token not in ("[", "&")]
    starts_program = call[-2:-1] and call[-2] in SPAWNERS
    if call[-1:] == ["("] and (starts_program or call[-5:] == ["Command", ":", ":", "new", "("]):
        return shell_names(value)
    return set()


def python_imports(tokens: list[Token]) -> set[Name]:
    pairs = zip(tokens, tokens[1:])
    return {("uses pypi", name) for (_, keyword), (_, name) in pairs if keyword in ("import", "from")}


def hex_dependencies(tokens: list[Token]) -> set[Name]:
    names = set()
    for index in range(len(tokens) - 5):
        window = [value for _, value in tokens[index : index + 6]]
        requirement = tokens[index + 4]
        if window[:2] == ["{", ":"] and window[3] == ",":
            if requirement[0] == "string" or requirement[1] in ("path", "git", "github"):
                names.add(("hex", window[2]))
    return names


class Page(HTMLParser):
    """Collect the URLs and scripts of an HTML page. Comments are not visited."""

    def __init__(self) -> None:
        super().__init__()
        self.names: set[Name] = set()
        self.in_script = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.in_script = tag == "script"
        for _, value in attrs:
            self.names |= url_names(value or "")

    def handle_endtag(self, tag: str) -> None:
        self.in_script = False

    def handle_data(self, data: str) -> None:
        if self.in_script:
            self.names |= code_names(tokenize(JAVASCRIPT, data))


# --- Manifests --------------------------------------------------------------


def package_json(text: str) -> set[Name]:
    manifest = json.loads(text)
    names = {("npm", name) for key in manifest if key.endswith("ependencies") for name in manifest[key]}
    for script in manifest.get("scripts", {}).values():
        names |= shell_names(script)
    return names


def cargo_toml(text: str) -> set[Name]:
    def tables(node: dict):
        for key, value in node.items():
            if key.endswith("dependencies") and isinstance(value, dict):
                yield value
            elif isinstance(value, dict):
                yield from tables(value)

    names = set()
    for table in tables(tomllib.loads(text)):
        for name, requirement in table.items():
            renamed = requirement.get("package") if isinstance(requirement, dict) else None
            names.add(("cargo", renamed or name))
    return names


def pom_xml(text: str) -> set[Name]:
    names = set()
    for dependency in ElementTree.fromstring(text).iterfind(".//{*}dependency"):
        group, artifact = dependency.findtext("{*}groupId", ""), dependency.findtext("{*}artifactId", "")
        names.add(("maven", f"{group.strip()}:{artifact.strip()}"))
    return names


def requirements_txt(text: str) -> set[Name]:
    lines = (line.split("#")[0].strip() for line in text.splitlines())
    return {("pypi", re.split(r"[\s=<>\[~!;]", line)[0].lower()) for line in lines if line}


MANIFESTS = {
    "package.json": package_json,
    "Cargo.toml": cargo_toml,
    "pom.xml": pom_xml,
    "requirements.txt": requirements_txt,
}
MARKUP = {".html", ".htm", ".heex", ".eex", ".leex"}
# Formats that cannot add a highlighter by themselves.
INERT = {".css", ".md", ".txt", ".json", ".jsonc", ".lock", ".properties"}


# Commands and packages whose name alone in a file says nothing.
ORDINARY_WORDS = {"highlight", "rich", "bright"}


class Unreadable(Exception):
    """A changed file this module cannot parse, so a person has to look."""


def names_in(path: Path, text: str) -> set[Name]:
    if reader := MANIFESTS.get(path.name):
        try:
            return reader(text)
        except (ValueError, AttributeError, TypeError, ElementTree.ParseError) as error:
            raise Unreadable(f"{path}: {error}") from error
    if path.suffix in MARKUP:
        page = Page()
        page.feed(text)
        return page.names
    if pattern := LEXERS.get(path.suffix):
        tokens = tokenize(pattern, text)
        names = code_names(tokens)
        if path.name == "mix.exs":
            names |= hex_dependencies(tokens)
        if path.suffix == ".py":
            names |= python_imports(tokens)
        return names
    if path.suffix in (".sh", ".bash") or re.match(r"#!.*\b(ba|z|da)?sh\b", text):
        return shell_names(text)
    if path.suffix in INERT or path.name == ".gitignore":
        return set()
    raise Unreadable(f"{path}: no reader for this kind of file")


# --- Verdict ----------------------------------------------------------------


@dataclass
class Pick:
    libraries: list[str] = field(default_factory=list)
    # Dependencies the table does not know.
    unknown: list[str] = field(default_factory=list)
    # Why a person has to decide. Empty when the libraries above are the answer.
    review: list[str] = field(default_factory=list)
    changed: list[str] = field(default_factory=list)


def matches(name: Name, table: dict) -> bool:
    source = name[0].removeprefix("uses ")
    return any(fnmatchcase(name[1], pattern) for pattern in table.get(source, []))


def read_files(root: Path) -> dict[Path, str]:
    return {
        path.relative_to(root): path.read_text(errors="replace")
        for path in sorted(root.rglob("*"))
        if path.is_file() and not path.is_symlink()
    }


def detect(before: Path, after: Path, libraries: dict) -> Pick:
    old, new = read_files(before), read_files(after)
    changed = [path for path, text in new.items() if old.get(path) != text]
    pick = Pick(changed=[str(path) for path in changed])
    added: set[Name] = set()
    unreadable: dict[Path, str] = {}
    for path in changed:
        try:
            known = names_in(path, old[path]) if path in old else set()
            added |= names_in(path, new[path]) - known
        except Unreadable as problem:
            unreadable[path] = str(problem)

    known_libraries = {key: table for key, table in libraries.items() if key != "not_highlighters"}
    pick.libraries = [
        library for library, table in known_libraries.items() if any(matches(name, table) for name in added)
    ]
    tables = libraries.values()
    pick.unknown = sorted(
        f"{source}:{name}"
        for source, name in added
        if source in ("npm", "cargo", "hex", "maven", "pypi", "cdnjs", "github")
        and not any(matches((source, name), table) for table in tables)
    )
    if pick.libraries:
        others = {library: table for library, table in known_libraries.items() if library not in pick.libraries}
        pick.review = [problem for path, problem in unreadable.items() if mentioned(new[path], others)]
        return pick
    pick.review = [*unreadable.values(), *(f"unknown dependency {name}" for name in pick.unknown)]
    text = "\n".join(new[path] for path in changed)
    pick.review += [f"mentions {name}" for name in mentioned(text, known_libraries)]
    return pick


def mentioned(text: str, libraries: dict) -> list[str]:
    found = []
    for library, table in libraries.items():
        names = {library, *(name for source, listed in table.items() if source != "url" for name in listed)}
        stems = {name.rstrip("*").rstrip("/_-:") for name in names} - ORDINARY_WORDS
        if any(re.search(rf"(?<![\w-]){re.escape(stem)}(?![\w-])", text, re.IGNORECASE) for stem in stems):
            found.append(library)
    return found
