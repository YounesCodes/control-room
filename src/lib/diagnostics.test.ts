import { describe, expect, it } from "vitest";
import { formatDiagnosticsSummary, redactUserPath } from "./diagnostics";
import type { EnvironmentInfo } from "../types";

const baseEnvironment: EnvironmentInfo = {
  platform: "windows",
  sshPath: "C:\\Windows\\System32\\OpenSSH\\ssh.exe",
  sshConfigPath: "C:\\Users\\alice\\.ssh\\config",
  sshAgentAvailable: true,
  platformSupported: true,
  desktopOs: "windows",
  inAppUpdates: true,
};

describe("diagnostics summary", () => {
  it("formats safe environment fields without including ssh config paths", () => {
    const summary = formatDiagnosticsSummary("1.0.0", baseEnvironment);
    expect(summary).toBe(
      [
        "Control Room: v1.0.0",
        "Platform: Windows",
        "Updates: In-app",
        "SSH executable: C:\\Windows\\System32\\OpenSSH\\ssh.exe",
        "SSH agent: Identity loaded",
      ].join("\n"),
    );
    expect(summary).not.toContain("alice");
  });

  it("reports Linux system packages and missing SSH details clearly", () => {
    const summary = formatDiagnosticsSummary(null, {
      ...baseEnvironment,
      platform: "linux",
      desktopOs: "linux",
      inAppUpdates: false,
      sshPath: null,
      sshAgentAvailable: false,
    });
    expect(summary).toBe(
      [
        "Control Room: Unknown",
        "Platform: Linux",
        "Updates: System package",
        "SSH executable: Not detected",
        "SSH agent: No identity loaded",
      ].join("\n"),
    );
  });

  it("redacts user home prefixes across Windows, macOS, and Linux paths", () => {
    expect(redactUserPath("C:\\Users\\alice\\scoop\\shims\\ssh.exe")).toBe(
      "~\\scoop\\shims\\ssh.exe",
    );
    expect(redactUserPath("C:/Users/alice/.local/bin/ssh.exe")).toBe("~/.local/bin/ssh.exe");
    expect(redactUserPath("/Users/alice/.local/bin/ssh")).toBe("~/.local/bin/ssh");
    expect(redactUserPath("/home/alice/bin/ssh")).toBe("~/bin/ssh");
    expect(redactUserPath("/usr/bin/ssh")).toBe("/usr/bin/ssh");
  });
});
