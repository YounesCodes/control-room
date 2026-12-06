import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CircleHelp,
  Info,
  RefreshCw,
  ShieldAlert,
  type LucideIcon,
} from "lucide-react";
import { CredentialDialog } from "./CredentialDialog";
import { KeySignInState, SET_UP_KEY_SIGN_IN } from "./KeySignIn";
import { Modal } from "./Modal";
import { Bone, ErrorState, Skeleton, boneWidth, wave } from "./PanelState";
import { api, errorMessage } from "../lib/api";
import { keySignInRequired, needsKeySignIn } from "../lib/key-sign-in";
import type { FindingStatus, SavedConnection, SshSecurityReport } from "../types";

const STATUS: Record<FindingStatus, { label: string; icon: LucideIcon; rank: number }> = {
  risk: { label: "Risk", icon: ShieldAlert, rank: 0 },
  warning: { label: "Warning", icon: AlertTriangle, rank: 1 },
  unknown: { label: "Unknown", icon: CircleHelp, rank: 2 },
  notice: { label: "Note", icon: Info, rank: 3 },
  pass: { label: "OK", icon: CheckCircle2, rank: 4 },
};

const READING = "Reading SSH settings…";
const ACCOUNT_KEYS = "account-keys";

export function securitySummary(report: SshSecurityReport): string {
  const count = (status: FindingStatus) =>
    report.findings.filter((finding) => finding.status === status).length;
  const parts = [
    [count("risk"), "risk", "risks"],
    [count("warning"), "warning", "warnings"],
  ] as const;
  const problems = parts
    .filter(([value]) => value > 0)
    .map(([value, one, many]) => `${value} ${value === 1 ? one : many}`);
  const source = report.readFrom === "sshd" ? "read from sshd -T" : "read from configuration files";
  return `${problems.length ? problems.join(", ") : "No risks found"} · ${source}`;
}

export function SshSecurityDialog({
  connection,
  onClose,
  onSetUpKeySignIn,
}: {
  connection: SavedConnection;
  onClose: () => void;
  onSetUpKeySignIn: () => void;
}) {
  const [report, setReport] = useState<SshSecurityReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sudoOpen, setSudoOpen] = useState(false);
  const requestRef = useRef(0);

  const load = useCallback(
    async (sudoPassword: string | null = null) => {
      const request = ++requestRef.current;
      setLoading(true);
      setError(null);
      try {
        const result = await api.inspectSshSecurity(connection.id, sudoPassword);
        if (request === requestRef.current) setReport(result);
      } catch (caught) {
        if (needsKeySignIn(caught)) keySignInRequired.report(connection.id);
        if (request === requestRef.current) setError(errorMessage(caught));
      } finally {
        if (request === requestRef.current) setLoading(false);
      }
    },
    [connection.id],
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (sudoOpen) {
    return (
      <CredentialDialog
        connectionLabel={connection.displayName}
        onClose={() => setSudoOpen(false)}
        onSubmit={async (password) => {
          setSudoOpen(false);
          await load(password);
        }}
      />
    );
  }

  const findings = report
    ? [...report.findings].sort(
        (left, right) => STATUS[left.status].rank - STATUS[right.status].rank,
      )
    : [];

  return (
    <Modal
      title={`SSH security on ${connection.displayName}`}
      onClose={onClose}
      className="ssh-security-dialog"
    >
      {!report && error && needsKeySignIn(error) ? (
        <KeySignInState onSetUp={onSetUpKeySignIn} onRetry={() => void load()} />
      ) : !report && error ? (
        <ErrorState
          message={error}
          action={
            <button type="button" onClick={() => void load()}>
              Retry
            </button>
          }
        />
      ) : (
        <div className="ssh-security" aria-busy={loading || undefined}>
          <div className="ssh-security-heading">
            <p>{report ? securitySummary(report) : <Bone shape="caption" width="220px" />}</p>
            <button
              className="secondary-button"
              type="button"
              disabled={loading}
              onClick={() => void load()}
            >
              <RefreshCw size={15} className={loading ? "spinning" : ""} /> Refresh
            </button>
          </div>
          {report && error && (
            <p className="inline-error" role="alert">
              Showing the previous check. Refresh failed: {error}
            </p>
          )}
          {report && report.readFrom === "files" && (
            <div className="inline-warning">
              <span>
                {report.elevated
                  ? `sshd could not print its settings (${report.sshdError ?? "unknown error"}), so the configuration files were read instead.`
                  : "Without sudo, the configuration files were read instead of the settings sshd uses."}
                {report.unreadableFiles.length > 0 &&
                  ` ${report.unreadableFiles.length === 1 ? "One file" : `${report.unreadableFiles.length} files`} could not be read: ${report.unreadableFiles.join(", ")}.`}
              </span>
              {!report.elevated && (
                <button
                  className="compact-button"
                  type="button"
                  disabled={loading}
                  onClick={() => setSudoOpen(true)}
                >
                  Check with sudo
                </button>
              )}
            </div>
          )}
          {report && report.matchOverrides.length > 0 && (
            <div className="inline-warning security-match-overrides">
              <div>
                <p>Some settings change for certain users or addresses:</p>
                <ul>
                  {report.matchOverrides.map((override) => (
                    <li key={override}>{override}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
          {report ? (
            <ul className="security-findings" aria-label="SSH security findings">
              {findings.map((finding) => {
                const status = STATUS[finding.status];
                const Icon = status.icon;
                return (
                  <li className="security-finding" data-status={finding.status} key={finding.id}>
                    <Icon className="security-finding-icon" size={16} aria-hidden="true" />
                    <div className="security-finding-text">
                      <strong>{finding.title}</strong>
                      <code className="security-finding-detail">{finding.detail}</code>
                      <p>{finding.explanation}</p>
                      {finding.uncertain && (
                        <small className="security-finding-uncertain">
                          Some settings could not be read, so this may be incomplete.
                        </small>
                      )}
                      {finding.id === ACCOUNT_KEYS && finding.status === "warning" && (
                        <button
                          className="compact-button security-finding-action"
                          type="button"
                          onClick={onSetUpKeySignIn}
                        >
                          {SET_UP_KEY_SIGN_IN}
                        </button>
                      )}
                    </div>
                    <span className="security-finding-status">{status.label}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Skeleton label={READING} className="security-findings">
              {Array.from({ length: 7 }, (_, index) => (
                <div className="security-finding skeleton-row" key={index} style={wave(index)}>
                  <Bone shape="icon" />
                  <div className="security-finding-text">
                    <Bone width={boneWidth(index, 220, "px")} />
                    <Bone shape="caption" width={boneWidth(index + 2, 300, "px")} />
                    <Bone shape="caption" width={boneWidth(index + 4, 420, "px")} />
                  </div>
                  <Bone shape="caption" width="48px" />
                </div>
              ))}
            </Skeleton>
          )}
          {report && (
            <footer className="security-footer">
              <span>Account: {report.account}</span>
              {report.service && <span>SSH service: {report.service}</span>}
              <span>Nothing on the host is changed by this check.</span>
            </footer>
          )}
        </div>
      )}
    </Modal>
  );
}
