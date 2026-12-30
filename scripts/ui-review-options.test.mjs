import { describe, expect, it } from "vitest";
import { featureMap, formatFeatures, parseOptions, registry } from "./ui-review-options.mjs";

describe("UI capture selection", () => {
  it("captures all supported sizes unless one is requested", () => {
    expect(parseOptions(["capture", "--scenario", "settings"])).toEqual({
      type: "capture",
      scenario: "settings",
      state: "populated",
      viewport: "all",
    });
    expect(
      parseOptions([
        "capture",
        "--scenario",
        "systemd",
        "--state",
        "error",
        "--viewport",
        "narrow",
      ]),
    ).toMatchObject({ state: "error", viewport: "narrow" });
    expect(registry.viewports.narrow).toEqual({ width: 960, height: 640 });
    expect(registry.viewports.normal).toEqual({ width: 1440, height: 900 });
    expect(registry.viewports.compact).toEqual({ width: 520, height: 480 });
    expect(
      parseOptions(["capture", "--scenario", "systemd", "--viewport", "compact"]).viewport,
    ).toBe("compact");
    expect(
      parseOptions(["motion", "--scenario", "settings", "--viewport", "compact"]).viewport,
    ).toBe("compact");
  });

  it.each([
    ["capture"],
    ["capture", "--scenario", "../settings"],
    ["capture", "--scenario", "toString"],
    ["capture", "--scenario", "settings", "--state", "error"],
    ["capture", "--scenario", "settings", "--viewport", "toString"],
    ["capture", "--scenario", "settings", "--viewport", "../normal"],
    ["capture", "--scenario", "settings", "--headed"],
    ["capture", "--scenario", "settings", "--state"],
    ["motion", "--scenario", "systemd"],
  ])("rejects unsupported or unsafe selections: %j", (...args) => {
    expect(() => parseOptions(args)).toThrow();
  });

  it("lists real scenarios without launching a browser", () => {
    expect(parseOptions(["capture", "--list"]).help).toBe(true);
    expect(parseOptions(["motion", "--help"]).help).toBe(true);
    expect(parseOptions(["motion", "--scenario", "settings"]).type).toBe("motion");
  });

  it("goes from a feature name to the scenario that captures it", () => {
    expect(parseOptions(["capture", "--features"]).features).toBe(true);
    const lines = formatFeatures(featureMap).split("\n");
    expect(lines).toContainEqual(
      expect.stringMatching(/^Find in terminal\s+terminal: find, find-matches, find-none$/),
    );
    expect(lines).toContainEqual(
      expect.stringMatching(/^Focus Mode\s+splits: before-focus, focus$/),
    );
    expect(lines).toContainEqual(expect.stringMatching(/^Delete connection\s+no scenario$/));
    expect(lines.at(-1)).toMatch(/^No capture scenario \(\d+\): .*Delete connection/);
  });
});
