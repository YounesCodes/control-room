import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  fallbackText,
  normalizeText,
  npmComponents,
  readLicenseTexts,
  renderNotices,
  shippedCrateIds,
} from "./generate-third-party-notices.mjs";

const normal = [{ kind: null, target: null }];
const metadata = {
  resolve: {
    root: "app",
    nodes: [
      {
        id: "app",
        deps: [
          { pkg: "serde", dep_kinds: normal },
          { pkg: "proptest", dep_kinds: [{ kind: "dev", target: null }] },
          { pkg: "tauri-build", dep_kinds: [{ kind: "build", target: null }] },
          {
            pkg: "tauri",
            dep_kinds: [
              { kind: null, target: null },
              { kind: "dev", target: null },
            ],
          },
        ],
      },
      { id: "serde", deps: [] },
      { id: "proptest", deps: [{ pkg: "rand", dep_kinds: normal }] },
      { id: "tauri-build", deps: [{ pkg: "cc", dep_kinds: normal }] },
      { id: "tauri", deps: [{ pkg: "serde", dep_kinds: normal }] },
      { id: "rand", deps: [] },
      { id: "cc", deps: [] },
    ],
  },
};

let folder;
afterEach(() => folder && rmSync(folder, { recursive: true, force: true }));

describe("third-party notices", () => {
  it("ships only crates reached through normal dependencies, not the app itself", () => {
    expect([...shippedCrateIds(metadata)].sort()).toEqual(["serde", "tauri"]);
  });

  it("reads license files but not SPDX metadata or folders", () => {
    folder = mkdtempSync(join(tmpdir(), "notices-"));
    writeFileSync(join(folder, "LICENSE-MIT"), "﻿MIT text  \r\n\r\n");
    writeFileSync(join(folder, "LICENSE.spdx"), "SPDXVersion: SPDX-2.1");
    writeFileSync(join(folder, "NOTICE"), "Notice text");
    writeFileSync(join(folder, "README.md"), "Readme");
    writeFileSync(join(folder, "custom-terms.txt"), "Custom terms");
    mkdirSync(join(folder, "LICENSES"));
    expect(readLicenseTexts(folder, "custom-terms.txt")).toEqual([
      "MIT text",
      "Notice text",
      "Custom terms",
    ]);
  });

  it("ships only npm packages the app needs, not tools or local stand-ins for them", () => {
    folder = mkdtempSync(join(tmpdir(), "notices-"));
    const lock = {
      packages: {
        "": { name: "app" },
        "node_modules/react": { license: "MIT" },
        "node_modules/vite": { license: "MIT", dev: true },
        "node_modules/stub": { resolved: "scripts/stub", link: true },
        "scripts/stub": { license: "MIT", dev: true },
      },
    };
    writeFileSync(join(folder, "package-lock.json"), JSON.stringify(lock));
    mkdirSync(join(folder, "node_modules/react"), { recursive: true });
    writeFileSync(join(folder, "node_modules/react/package.json"), "{}");
    writeFileSync(join(folder, "node_modules/react/LICENSE"), "React");
    expect(npmComponents(folder).map(({ name }) => name)).toEqual(["react"]);
  });

  it("falls back to a standard text the license allows, or refuses", () => {
    const mit = fallbackText({
      name: "objc2",
      license: "Zlib OR Apache-2.0 OR MIT",
      holders: ["Jane Doe"],
    });
    expect(mit).toMatch(/^Copyright \(c\) Jane Doe\n\nPermission is hereby granted/);
    expect(fallbackText({ name: "alloc", license: "BSD-3-Clause", holders: [] })).toMatch(
      /^Copyright \(c\) the alloc authors\n\nRedistribution and use/,
    );
    expect(
      fallbackText({
        name: "selectors",
        license: "MPL-2.0",
        holders: [],
        repository: "https://example.com/stylo",
      }),
    ).toContain("source code is available at https://example.com/stylo");
    expect(() => fallbackText({ name: "odd", license: "GPL-3.0", holders: [] })).toThrow(
      /odd \(GPL-3.0\) ships no license file/,
    );
  });

  it("groups components that share a text and orders them independent of input order", () => {
    const rust = [
      { name: "zeta", license: "MIT", texts: ["Shared"] },
      { name: "alpha", license: "MIT OR Apache-2.0", texts: ["Shared", "Apache"] },
      { name: "alpha", license: "MIT OR Apache-2.0", texts: ["Shared"] },
    ];
    const npm = [{ name: "react", license: "MIT", texts: ["React"] }];
    const notices = renderNotices({ rust, npm });
    expect(notices).toBe(renderNotices({ rust: [...rust].reverse(), npm }));
    expect(notices.match(/^Shared$/gm)).toHaveLength(1);
    expect(notices).toContain("alpha (MIT OR Apache-2.0)\n\nApache");
    expect(notices).toContain("alpha (MIT OR Apache-2.0)\nzeta (MIT)\n\nShared");
    expect(notices.indexOf("Rust crates")).toBeLessThan(notices.indexOf("npm packages"));
    expect(notices.endsWith("React\n")).toBe(true);
  });

  it("normalizes line endings, trailing spaces and surrounding blank lines", () => {
    expect(normalizeText("\n\nA  \r\nB\rC\t\n\n")).toBe("A\nB\nC");
  });
});
