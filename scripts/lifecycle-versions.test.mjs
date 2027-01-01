import { describe, expect, it } from "vitest";
import { bootstrapVersion } from "./lifecycle-versions.mjs";

describe("bootstrapVersion", () => {
  it.each([
    ["1.1.4", "1.1.3"],
    ["1.1.0", "1.0.0"],
    ["2.0.0", "1.0.0"],
  ])("picks a lower version than %s", (version, expected) => {
    expect(bootstrapVersion(version)).toBe(expected);
  });

  it.each(["0.0.0", "1.1", "1.1.0-beta.1"])("rejects %s", (version) => {
    expect(() => bootstrapVersion(version)).toThrow();
  });
});
