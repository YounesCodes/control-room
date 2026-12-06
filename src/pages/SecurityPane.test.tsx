// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SavedConnection, SshFinding, SshSecurityReport } from "../types";

const inspectSshSecurity = vi.hoisted(() => vi.fn());
vi.mock("../lib/api", () => ({ api: { inspectSshSecurity }, errorMessage: String }));
import { SecurityPane, securitySummary } from "./SecurityPane";

const connection = { id: "web", displayName: "Web server" } as SavedConnection;

function finding(id: string, status: SshFinding["status"], title: string): SshFinding {
  return {
    id,
    status,
    title,
    detail: `${id} detail`,
    explanation: `${id} explanation`,
    source: null,
    uncertain: false,
  };
}

function report(overrides: Partial<SshSecurityReport> = {}): SshSecurityReport {
  return {
    account: "ana",
    readFrom: "sshd",
    elevated: true,
    sshdError: null,
    service: "ssh.service, started on demand by ssh.socket",
    unreadableFiles: [],
    matchOverrides: [],
    findings: [
      finding("x11-forwarding", "pass", "X11 forwarding is off"),
      finding("password-authentication", "risk", "Password sign-in is allowed"),
      finding("max-auth-tries", "notice", "Sign-in attempts use OpenSSH's default limit"),
      finding("brute-force-protection", "warning", "Nothing blocks repeated failed sign-ins"),
    ],
    ...overrides,
  };
}

beforeEach(() => inspectSshSecurity.mockReset().mockResolvedValue(report()));
afterEach(cleanup);

describe("SSH security check", () => {
  it("lists the most serious findings first with their explanations", async () => {
    render(<SecurityPane connection={connection} />);
    const list = await screen.findByRole("list", { name: "SSH security findings" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows.map((row) => row.querySelector("strong")?.textContent)).toEqual([
      "Password sign-in is allowed",
      "Nothing blocks repeated failed sign-ins",
      "Sign-in attempts use OpenSSH's default limit",
      "X11 forwarding is off",
    ]);
    expect(rows[0].textContent).toContain("Risk");
    expect(rows[0].textContent).toContain("password-authentication explanation");
    expect(screen.getByText("1 risk, 1 warning · read from sshd -T")).toBeTruthy();
    expect(
      screen.getByText("SSH service: ssh.service, started on demand by ssh.socket"),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Check with sudo" })).toBeNull();
    expect(inspectSshSecurity).toHaveBeenCalledWith("web", null);
  });

  it("explains a check without sudo and repeats it with a one-time password", async () => {
    inspectSshSecurity.mockResolvedValueOnce(
      report({
        readFrom: "files",
        elevated: false,
        sshdError: "sshd: no hostkeys available -- exiting.",
        unreadableFiles: ["/etc/ssh/sshd_config.d/50-cloud-init.conf"],
      }),
    );
    render(<SecurityPane connection={connection} />);
    const sudo = await screen.findByRole("button", { name: "Check with sudo" });
    expect(
      screen.getByText(/One file could not be read: \/etc\/ssh\/sshd_config.d\/50-cloud-init.conf/),
    ).toBeTruthy();
    await userEvent.click(sudo);
    await userEvent.type(screen.getByLabelText(/^Password/), "sudo-pass");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(inspectSshSecurity).toHaveBeenLastCalledWith("web", "sudo-pass");
    await screen.findByText("1 risk, 1 warning · read from sshd -T");
  });

  it("shows settings that change inside Match blocks", async () => {
    inspectSshSecurity.mockResolvedValueOnce(
      report({
        matchOverrides: [
          "PasswordAuthentication is changed by “Match User deploy” in /etc/ssh/sshd_config",
        ],
      }),
    );
    render(<SecurityPane connection={connection} />);
    expect(
      await screen.findByText(
        "PasswordAuthentication is changed by “Match User deploy” in /etc/ssh/sshd_config",
      ),
    ).toBeTruthy();
  });

  it("offers a retry when the first read fails", async () => {
    inspectSshSecurity.mockRejectedValueOnce("Connection timed out");
    render(<SecurityPane connection={connection} />);
    expect(await screen.findByText("Connection timed out")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByRole("list", { name: "SSH security findings" });
  });

  it("summarizes a clean report", () => {
    expect(
      securitySummary(
        report({ readFrom: "files", findings: [finding("x11-forwarding", "pass", "off")] }),
      ),
    ).toBe("No risks found · read from configuration files");
  });
});
