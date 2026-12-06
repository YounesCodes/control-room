import type { SshFinding, SshSecurityReport } from "../types";

const hostReadings = new Set(["account-keys", "brute-force-protection"]);
const cloudInit = "/etc/ssh/sshd_config.d/50-cloud-init.conf";

const findings: SshFinding[] = [
  {
    id: "password-authentication",
    status: "risk",
    title: "Password sign-in is allowed",
    detail: `PasswordAuthentication yes in ${cloudInit}`,
    explanation:
      "Anyone who can reach this server can keep guessing passwords. A key cannot be guessed, so servers that accept only keys are much harder to break into.",
    source: cloudInit,
    uncertain: false,
  },
  {
    id: "root-login",
    status: "notice",
    title: "Root can sign in with a key",
    detail: "PermitRootLogin is not set, so OpenSSH uses its default: prohibit-password",
    explanation:
      "The root account can change anything on the server. Signing in as a normal account and using sudo adds a step for attackers and leaves a record of who did what.",
    source: null,
    uncertain: false,
  },
  {
    id: "empty-passwords",
    status: "pass",
    title: "Empty passwords are refused",
    detail: "PermitEmptyPasswords is not set, so OpenSSH uses its default: no",
    explanation: "An account with an empty password could be opened by anyone who knows its name.",
    source: null,
    uncertain: false,
  },
  {
    id: "max-auth-tries",
    status: "notice",
    title: "Sign-in attempts use OpenSSH's default limit",
    detail: "MaxAuthTries is not set, so OpenSSH uses its default: 6",
    explanation:
      "This is how many sign-in attempts one connection may make. A low number slows down password and key guessing; 3 or 4 is common.",
    source: null,
    uncertain: false,
  },
  {
    id: "account-keys",
    status: "pass",
    title: "Key sign-in is set up for this account",
    detail: "2 keys for fixture in /home/fixture/.ssh/authorized_keys",
    explanation:
      "A key lets you sign in without a password and lets Control Room read the host in the background. With keys in place, password sign-in can be turned off safely.",
    source: null,
    uncertain: false,
  },
  {
    id: "brute-force-protection",
    status: "warning",
    title: "fail2ban is installed but not running",
    detail: "The fail2ban service is inactive.",
    explanation:
      "Tools such as fail2ban watch for repeated failed sign-ins and block the address for a while. That stops automated guessing from running all day.",
    source: null,
    uncertain: false,
  },
  {
    id: "x11-forwarding",
    status: "notice",
    title: "X11 forwarding is on",
    detail: "X11Forwarding yes in /etc/ssh/sshd_config",
    explanation:
      "X11 forwarding lets graphical programs on the server open windows on your computer. Few servers need it, and turning it off removes one way in.",
    source: "/etc/ssh/sshd_config",
    uncertain: false,
  },
];

export function sshSecurityReport(readFrom: "sshd" | "files"): SshSecurityReport {
  const files = readFrom === "files";
  return {
    account: "fixture",
    readFrom,
    elevated: !files,
    sshdError: null,
    service: "ssh.service, started on demand by ssh.socket",
    unreadableFiles: files ? ["/etc/ssh/sshd_config.d/90-local.conf"] : [],
    matchOverrides: files
      ? [
          "PasswordAuthentication is changed by \u201cMatch Address 10.0.0.0/8\u201d in /etc/ssh/sshd_config",
        ]
      : [],
    findings: findings.map((finding) => ({
      ...finding,
      uncertain: files && !hostReadings.has(finding.id),
    })),
  };
}
