import { describe, expect, it } from "vitest";
import {
  compareVersions,
  listsNotices,
  missingRequirements,
  newestGlibc,
} from "./check-linux-packages.mjs";

describe("glibc floor", () => {
  it("finds the newest glibc version among the dynamic symbols", () => {
    const symbols = [
      "0000000000000000      DF *UND*  0000000000000000 (GLIBC_2.2.5) malloc",
      "0000000000000000      DF *UND*  0000000000000000 (GLIBC_2.34) __libc_start_main",
      "0000000000000000      DF *UND*  0000000000000000 (GLIBC_2.9) pipe2",
      "0000000000000000      DF *UND*  0000000000000000 (GLIBC_PRIVATE) _dl_find_object",
    ].join("\n");
    expect(newestGlibc(symbols)).toBe("2.34");
  });

  it("compares versions by number, not text", () => {
    expect(compareVersions("2.9", "2.35")).toBe(-1);
    expect(compareVersions("2.35", "2.35")).toBe(0);
    expect(compareVersions("2.39", "2.35")).toBe(1);
    expect(compareVersions("2.2.5", "2.2")).toBe(1);
  });

  it("rejects a binary without versioned glibc symbols", () => {
    expect(() => newestGlibc("GLIBC_PRIVATE")).toThrow(/no versioned glibc symbols/);
  });
});

describe("RPM requirements", () => {
  it("lists only the requirements the package does not declare", () => {
    const requires = "openssh-clients\nxdg-utils\nrpmlib(CompressedFileNames) <= 3.0.4-1\n";
    expect(
      missingRequirements(requires, ["openssh-clients", "libwebkit2gtk-4.1.so.0()(64bit)"]),
    ).toEqual(["libwebkit2gtk-4.1.so.0()(64bit)"]);
  });
});

describe("third-party notices in the packages", () => {
  it("finds the notices in rpm and dpkg-deb listings", () => {
    const rpm = "/usr/bin/control-room\n/usr/lib/Control Room/THIRD-PARTY-NOTICES.txt\n";
    const deb = [
      "-rwxr-xr-x 0/0        9000 2026-12-10 14:16 usr/bin/control-room",
      "-rw-r--r-- 0/0      757973 2026-12-10 14:16 usr/lib/Control Room/THIRD-PARTY-NOTICES.txt",
    ].join("\n");
    expect(listsNotices(rpm)).toBe(true);
    expect(listsNotices(deb)).toBe(true);
    expect(listsNotices(deb.replace(" usr/lib", " ./usr/lib"))).toBe(true);
    expect(listsNotices("/usr/bin/control-room\n/usr/lib/Control Room/\n")).toBe(false);
    expect(listsNotices("/opt/usr/lib/Control Room/THIRD-PARTY-NOTICES.txt")).toBe(false);
  });
});
