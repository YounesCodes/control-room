import type { EnvironmentInfo } from "../types";

export function platformDisplayName(platform: EnvironmentInfo["platform"] | undefined): string {
  if (platform === "windows") return "Windows";
  if (platform === "macos") return "macOS";
  if (platform === "linux") return "Linux";
  return "Unsupported platform";
}

export function redactUserPath(path: string): string {
  return path
    .replace(/^[A-Za-z]:\\Users\\[^\\]+(?=(\\|$))/, "~")
    .replace(/^[A-Za-z]:\/Users\/[^/]+(?=(\/|$))/, "~")
    .replace(/^\/(?:Users|home)\/[^/]+(?=(\/|$))/, "~");
}

export function formatDiagnosticsSummary(
  appVersion: string | null,
  environment: EnvironmentInfo,
): string {
  const version = appVersion ? `v${appVersion}` : "Unknown";
  const updates = environment.inAppUpdates === false ? "System package" : "In-app";
  const sshExecutable = environment.sshPath ? redactUserPath(environment.sshPath) : "Not detected";
  const sshAgent = environment.sshAgentAvailable ? "Identity loaded" : "No identity loaded";
  return [
    `Control Room: ${version}`,
    `Platform: ${platformDisplayName(environment.platform)}`,
    `Updates: ${updates}`,
    `SSH executable: ${sshExecutable}`,
    `SSH agent: ${sshAgent}`,
  ].join("\n");
}
