"""Keep the package versions in the Lumis agent skill installable.

The skill spells versions out so that an agent without a shell can write a dependency file. A version is
stale once it leaves the series that this repository releases, such as `^0.10.15` after 0.11.0. Patch
releases stay inside the range, so they change nothing. A Maven version is exact, so it must match.
"""

import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / "skills/lumis/SKILL.md"
INDEX = ROOT / "website/public/.well-known/agent-skills/index.json"
BUNDLES = ROOT / "wasm-bundles.json"

CRATE = "lumis = { version"
JAR = "<artifactId>lumis</artifactId>"
# A package name with a version right after it, in JSON, a URL, TOML, Elixir, XML or prose.
MENTION = re.compile(
    rf"(?P<name>@lumis-sh/[a-z_-]+|(?<!\w):lumis[a-z_]*|{re.escape(CRATE)}|{re.escape(JAR)})"
    r"(?P<between>(?:\s*<version>|[^\w\n]*))(?P<version>\d+(?:\.\d+)+)"
)
# One package per syntax. Losing one means that the pattern above stopped seeing that syntax.
EXPECTED = {"npm-lumis", "hex-lumis", "cargo-lumis", "maven-lumis", "parser"}


def release_package(name: str) -> str:
    """The row of `mise run release-packages` that publishes a name, or `parser` for a language package."""
    if name == CRATE:
        return "cargo-lumis"
    if name == JAR:
        return "maven-lumis"
    registry, package = ("npm", name.removeprefix("@lumis-sh/")) if name.startswith("@") else ("hex", name[1:])
    package = package.removeprefix("lumis_").replace("_", "-")
    return (
        "parser" if package.startswith("wasm-") and not package.startswith("wasm-bundle-") else f"{registry}-{package}"
    )


def released_version(package: str) -> str:
    if package != "parser":
        command = ["mise", "run", "release-version", package]
        return subprocess.run(command, cwd=ROOT, check=True, stdout=subprocess.PIPE, text=True).stdout.strip()
    bundles = json.loads(BUNDLES.read_text())
    [requirement] = {value for bundle in bundles["npm"].values() for value in bundle["dependencies"].values()}
    return requirement.removeprefix("^")


def current(package: str, written: str, released: str) -> str:
    """The version to write: the one already there while it still installs what is released."""
    if package == "maven-lumis":
        return released
    ours, theirs = [int(part) for part in written.split(".")], [int(part) for part in released.split(".")]
    fixed = 2 if theirs[0] == 0 else 1
    if ours[:fixed] == theirs[:fixed] and ours <= theirs:
        return written
    return ".".join(released.split(".")[: len(ours)])


def update(text: str, released) -> tuple[str, list[str]]:
    """The text with current versions, and what changed. `released` maps a release package to its version."""
    versions, stale = {}, []

    def replace(match: re.Match) -> str:
        package = release_package(match["name"])
        if package not in versions:
            versions[package] = released(package)
        version = current(package, match["version"], versions[package])
        if version != match["version"]:
            stale.append(f"{package}: {match['version']} should be {version}")
        return match["name"] + match["between"] + version

    text = MENTION.sub(replace, text)
    if missing := EXPECTED - versions.keys():
        sys.exit(f"{SKILL}: found no version for {', '.join(sorted(missing))}")
    return text, stale


def main() -> None:
    fix = sys.argv[1:] == ["--fix"]
    text, problems = update(SKILL.read_text(), released_version)
    if fix:
        SKILL.write_text(text)

    index = json.loads(INDEX.read_text())
    [entry] = [skill for skill in index["skills"] if skill["name"] == "lumis"]
    digest = f"sha256:{hashlib.sha256(SKILL.read_bytes()).hexdigest()}"
    if entry["digest"] != digest:
        problems.append(f"{INDEX.relative_to(ROOT)} has an old digest of the skill")
        entry["digest"] = digest
        if fix:
            INDEX.write_text(json.dumps(index, indent=2, ensure_ascii=False) + "\n")

    for problem in problems:
        print(f"{'Fixed' if fix else 'Stale'}: {problem}")
    if problems and not fix:
        sys.exit("Run `mise run check-skill-versions --fix`")
    print(f"{SKILL.relative_to(ROOT)} is current")


if __name__ == "__main__":
    main()
