/**
 * `nativeTargetFor` picks the platform package `@lumis-sh/lumis` loads the addon
 * from. A target it returns with no published package, or a published package
 * it never returns, silently drops those hosts onto `web-tree-sitter`. Nothing
 * else in the suite would notice, because CI runs on hosts the addon covers.
 */
import { describe, expect, it } from "vitest";
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { nativeTargetFor } from "../src/native-binding.js";

const packageDir = resolve(import.meta.dirname, "..");
const nativeNpmDir = join(packageDir, "native", "npm");

const PLATFORMS = ["darwin", "linux", "win32", "freebsd", "openbsd", "sunos", "aix", "android"];
const ARCHS = ["arm64", "x64", "ia32", "arm", "riscv64", "ppc64", "s390x", "loong64"];
const LIBCS = ["gnu", "musl"] as const;
const EXPECTED_NATIVE_TARGETS = [
  "darwin-arm64",
  "darwin-x64",
  "linux-arm64-gnu",
  "linux-arm64-musl",
  "linux-x64-gnu",
  "linux-x64-musl",
  "win32-arm64-msvc",
  "win32-x64-msvc",
];

function targetsFrom(fn: typeof nativeTargetFor): string[] {
  const found = new Set<string>();
  for (const platform of PLATFORMS) {
    for (const arch of ARCHS) {
      for (const libc of LIBCS) {
        const target = fn(platform, arch, libc);
        if (target) found.add(target);
      }
    }
  }
  return [...found].sort();
}

function expectCompleteTargetCorpus(targets: readonly string[]): void {
  expect(targets).toHaveLength(EXPECTED_NATIVE_TARGETS.length);
  expect(targets).toEqual(EXPECTED_NATIVE_TARGETS);
}

const publishedTargets = readdirSync(nativeNpmDir).sort();

describe("native target selection", () => {
  it("covers every published platform package", () => {
    expectCompleteTargetCorpus(targetsFrom(nativeTargetFor));
    expectCompleteTargetCorpus(publishedTargets);
  });

  it("rejects an incomplete native-target corpus", () => {
    const withoutWindowsArm64 = EXPECTED_NATIVE_TARGETS.filter(
      (target) => target !== "win32-arm64-msvc",
    );
    expect(() => {
      expectCompleteTargetCorpus(withoutWindowsArm64);
    }).toThrow();
  });

  it("resolves each host to the package that declares it", () => {
    const require = createRequire(import.meta.url);
    for (const target of publishedTargets) {
      const manifest = require(join(nativeNpmDir, target, "package.json")) as {
        name: string;
        os: string[];
        cpu: string[];
        libc?: string[];
      };
      expect(manifest.name).toBe(`@lumis-sh/lumis-native-${target}`);

      const platform = manifest.os[0];
      const arch = manifest.cpu[0];
      const libc = manifest.libc?.[0] === "musl" ? "musl" : "gnu";
      expect(nativeTargetFor(platform, arch, libc), `${platform}-${arch}-${libc}`).toBe(target);
    }
  });

  it("leaves platforms with no addon on the Wasm runtime", () => {
    expect(nativeTargetFor("freebsd", "x64", "gnu")).toBeUndefined();
    expect(nativeTargetFor("android", "arm64", "gnu")).toBeUndefined();
    expect(nativeTargetFor("linux", "riscv64", "gnu")).toBeUndefined();
    expect(nativeTargetFor("win32", "ia32", "gnu")).toBeUndefined();
  });

  it("keeps glibc and musl on separate packages", () => {
    expect(nativeTargetFor("linux", "x64", "gnu")).toBe("linux-x64-gnu");
    expect(nativeTargetFor("linux", "x64", "musl")).toBe("linux-x64-musl");
    expect(nativeTargetFor("linux", "arm64", "gnu")).toBe("linux-arm64-gnu");
    expect(nativeTargetFor("linux", "arm64", "musl")).toBe("linux-arm64-musl");
  });
});
