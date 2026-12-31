import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

from check_skill_versions import SKILL, update

RELEASED = {
    "npm-lumis": "0.10.15",
    "npm-themes": "0.4.10",
    "npm-wasm-bundle-common": "0.1.0",
    "parser": "0.26.0",
    "hex-lumis": "0.10.15",
    "hex-wasm-bundle-web-extra": "0.1.0",
    "cargo-lumis": "0.19.11",
    "maven-lumis": "0.2.2",
}
TEXT = """
"@lumis-sh/lumis": "^0.10.15",
"@lumis-sh/themes": "^0.4.10",
"@lumis-sh/wasm-bundle-common": "^0.1.0"
import { htmlInline } from "https://esm.sh/@lumis-sh/lumis@0.10/formatters";
import css from "https://esm.sh/@lumis-sh/wasm-css@0.26";
such as `@lumis-sh/wasm-python` (`^0.26.0`)
lumis = { version = "0.19", default-features = false }
{:lumis, "~> 0.10"},
{:lumis_wasm_bundle_web_extra, "~> 0.1"}
Add the `:lumis` package on Java 11 with NimblePublisher 2.2.
  <artifactId>lumis</artifactId>
  <version>0.2.2</version>
"""


class SkillVersionsTest(unittest.TestCase):
    def update(self, **released):
        versions = RELEASED | {name.replace("_", "-"): version for name, version in released.items()}
        return update(TEXT, versions.__getitem__)

    def test_a_patch_release_changes_only_the_exact_maven_version(self):
        self.assertEqual(self.update(), (TEXT, []))
        self.assertEqual(self.update(npm_lumis="0.10.16", cargo_lumis="0.19.12", hex_lumis="0.10.99"), (TEXT, []))
        text, stale = self.update(maven_lumis="0.2.3")
        self.assertEqual(text, TEXT.replace("0.2.2", "0.2.3"))
        self.assertEqual(len(stale), 1)

    def test_a_new_series_rewrites_every_mention_of_that_package_alone(self):
        text, stale = self.update(npm_lumis="0.11.2")
        self.assertEqual(text, TEXT.replace("^0.10.15", "^0.11.2").replace("lumis@0.10/", "lumis@0.11/"))
        self.assertEqual(len(stale), 2)
        self.assertEqual(self.update(hex_lumis="1.2.0")[0], TEXT.replace("~> 0.10", "~> 1.2"))
        self.assertEqual(self.update(hex_wasm_bundle_web_extra="0.2.0")[0], TEXT.replace('"~> 0.1"', '"~> 0.2"'))
        self.assertEqual(self.update(cargo_lumis="0.20.0")[0], TEXT.replace('"0.19"', '"0.20"'))
        self.assertEqual(
            self.update(parser="0.27.0")[0], TEXT.replace("css@0.26", "css@0.27").replace("^0.26.0", "^0.27.0")
        )

    def test_a_version_that_is_not_released_yet_is_stale(self):
        self.assertEqual(self.update(npm_themes="0.4.9")[0], TEXT.replace("0.4.10", "0.4.9"))

    def test_a_syntax_that_disappears_fails(self):
        with self.assertRaises(SystemExit):
            update(TEXT.replace("lumis = {", "other = {"), RELEASED.__getitem__)

    def test_every_version_in_the_skill_is_checked(self):
        # Every package moves to 99.88.77, so a version that the check does not recognize keeps its old number.
        # The exception is NimblePublisher 2.2, which Lumis does not release.
        text, _ = update(SKILL.read_text(), lambda package: "99.88.77")
        numbers = re.findall(r"\d+(?:\.\d+)+", text)
        self.assertGreater(len(numbers), 15)
        self.assertEqual([number for number in numbers if not "99.88.77".startswith(number)], ["2.2"])


if __name__ == "__main__":
    unittest.main()
