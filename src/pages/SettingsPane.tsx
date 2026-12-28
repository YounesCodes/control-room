import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import {
  ArrowDownToLine,
  BookOpen,
  Copy,
  ExternalLink,
  Info,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Server,
  SlidersHorizontal,
  SquareTerminal,
  X,
} from "lucide-react";
import { ConnectionOrganization } from "../components/ConnectionOrganization";
import { FontCatalogPicker } from "../components/FontCatalogPicker";
import { Skeleton, SkeletonFields } from "../components/PanelState";
import { LocalShellIcon } from "../components/LocalShellIcon";
import { StepSlider } from "../components/StepSlider";
import { api, errorMessage } from "../lib/api";
import { formatDiagnosticsSummary, platformDisplayName } from "../lib/diagnostics";
import {
  DEFAULT_HEADER_METRICS,
  HEADER_METRIC_LABELS,
  displayedHeaderMetrics,
} from "../lib/header-metrics";
import { offeredLocalShells } from "../lib/offered-local-shells";
import {
  FONT_SIZE_RANGE,
  SCROLLBACK_RANGE,
  savableSettings,
  settingsHaveChanges,
} from "../lib/settings-draft";
import type { AppSettings, EnvironmentInfo, LocalShellProfile } from "../types";
import { useModalFocus } from "../hooks/use-modal-focus";
import type { ManualCheckResult } from "../hooks/use-app-updater";
import { downloadLabel, type AppUpdateState } from "../lib/app-update";
import { Search } from "../components/MagnifierIcon";

const AUTOSAVE_DELAY_MS = 400;

const categories = [
  ["general", "General & Monitoring", SlidersHorizontal],
  ["terminal", "Terminal", SquareTerminal],
  ["logs", "Logs & History", ScrollText],
  ["connections", "Connections & Permissions", Server],
  ["app", "App & Diagnostics", Info],
] as const;
type Category = (typeof categories)[number][0];
const sections = {
  startup: [
    "general",
    "Startup",
    "launch open start automatically sign in log on login boot windows",
  ],
  metrics: [
    "general",
    "Host metrics",
    "header cpu ram gpu disk io refresh polling interval monitoring",
  ],
  layout: ["general", "Layout", "reset panel sizes width sidebar resize default"],
  appearance: [
    "terminal",
    "Terminal appearance",
    "font family size colors ansi palette preview contrast",
  ],
  behavior: [
    "terminal",
    "Tabs & naming",
    "automatic current command process terminal names titles scrollback lines output history restore remember terminal tabs startup restart reopen terminals from the last app session",
  ],
  shells: [
    "terminal",
    "Local terminal",
    "shell startup default offered powershell cmd git bash administrator elevated focus mode",
  ],
  logs: ["logs", "Logs & History", "default log tail enhanced command history ssh"],
  groups: ["connections", "Groups", "manage organize sidebar rename order connection"],
  tags: ["connections", "Tags", "manage organize color label rename connection"],
  permissions: [
    "connections",
    "Elevated commands",
    "sudo permissions root passwordless structured operations",
  ],
  updates: ["app", "Control Room updates", "version automatic check download restart"],
  ssh: [
    "app",
    "SSH environment",
    "ssh.exe openssh executable config agent paths platform diagnostics copy report bug issue",
  ],
} satisfies Record<string, [Category, string, string]>;

const terminalTabs = [
  ["appearance", "Appearance"],
  ["behavior", "Tabs & naming"],
  ["shells", "Local shells"],
] as const;
type TerminalSection = (typeof terminalTabs)[number][0];

function sectionMatches(id: keyof typeof sections, query: string) {
  const [group, title, keywords] = sections[id];
  const context = categories.find(([key]) => key === group)![1];
  const text = `${context} ${title} ${keywords}`.toLowerCase();
  return query.split(/\s+/).every((word) => text.includes(word));
}

function SettingsSection({
  id,
  category,
  query,
  terminalSection,
  children,
  className = "",
}: {
  id: keyof typeof sections;
  category: Category;
  query: string;
  terminalSection: TerminalSection;
  children: ReactNode;
  className?: string;
}) {
  const [group, title] = sections[id];
  const context = categories.find(([key]) => key === group)![1];
  const matches = query
    ? sectionMatches(id, query)
    : category === group && (group !== "terminal" || id === terminalSection);
  const fieldset = (
    <fieldset id={`settings-${id}`} className={className} hidden={!matches}>
      <legend>{title}</legend>
      {query && <small className="settings-result-category">{context}</small>}
      <div className="settings-card">{children}</div>
    </fieldset>
  );
  return group === "terminal" ? (
    <div
      className="settings-terminal-panel"
      id={`settings-panel-${id}`}
      role={!query && category === "terminal" ? "tabpanel" : undefined}
      aria-labelledby={!query && category === "terminal" ? `settings-tab-${id}` : undefined}
      hidden={!matches}
    >
      {fieldset}
    </div>
  ) : (
    fieldset
  );
}

const terminalAnsiColors = [
  ["terminalRed", "ANSI 1", "Errors"],
  ["terminalGreen", "ANSI 2", "Prompts"],
  ["terminalYellow", "ANSI 3", "Warnings"],
  ["terminalBlue", "ANSI 4", "Directories"],
  ["terminalMagenta", "ANSI 5", "Highlights"],
  ["terminalCyan", "ANSI 6", "Symlinks"],
] as const;
const terminalColorFields = [
  ["terminalForeground", "Default text and cursor", ""],
  ...terminalAnsiColors,
] as const;
type TerminalColorField = (typeof terminalColorFields)[number][0];

function TerminalColorPicker({
  label,
  descriptionId,
  value,
  onCommit,
}: {
  label: string;
  descriptionId?: string;
  value: string;
  onCommit: (color: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  // In WebView2 a render while the native color picker is open dismisses it.
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const commit = () => onCommit(input.value);
    input.addEventListener("change", commit);
    return () => input.removeEventListener("change", commit);
  }, [onCommit]);

  useEffect(() => {
    if (inputRef.current && inputRef.current.value !== value) inputRef.current.value = value;
  }, [value]);

  return (
    <input
      ref={inputRef}
      type="color"
      defaultValue={value}
      aria-label={label}
      aria-describedby={descriptionId}
    />
  );
}

export function SettingsPane({
  settings,
  defaults,
  logTailOptions,
  localShells,
  environment,
  appVersion,
  onCheckForUpdates,
  updateState,
  onDownloadUpdate,
  onRestartToUpdate,
  onSaved,
  organization,
  panelsResized,
  onResetPanelSizes,
  onClose,
  onDirtyChange,
}: {
  settings: AppSettings;
  defaults: AppSettings;
  logTailOptions: number[];
  localShells: LocalShellProfile[];
  environment: EnvironmentInfo | null;
  appVersion: string | null;
  onCheckForUpdates: () => Promise<ManualCheckResult>;
  updateState: AppUpdateState;
  onDownloadUpdate: () => void;
  onRestartToUpdate: () => void;
  onSaved: (settings: AppSettings) => void;
  organization: Pick<
    ComponentProps<typeof ConnectionOrganization>,
    | "groups"
    | "tags"
    | "onGroupsChange"
    | "onTagsChange"
    | "onGroupDeleted"
    | "onTagUpdated"
    | "onTagDeleted"
  >;
  panelsResized: boolean;
  onResetPanelSizes: () => void;
  onClose: () => boolean;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [draft, setDraft] = useState<AppSettings>(() => ({
    ...settings,
    hiddenLocalShells: settings.hiddenLocalShells ?? [],
    localTerminalMode: settings.localTerminalMode ?? false,
    defaultLocalShellId: settings.defaultLocalShellId || null,
  }));
  const savedSettings = useRef(settings);
  savedSettings.current = settings;
  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  const saveTimer = useRef<number | undefined>(undefined);
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const [fontBusy, setFontBusy] = useState(false);
  const [releaseError, setReleaseError] = useState<string | null>(null);
  const [launchAtSignIn, setLaunchAtSignIn] = useState<boolean | null | undefined>(undefined);
  const [launchBusy, setLaunchBusy] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const linux = environment?.desktopOs === "linux";
  const manualUpdates = environment?.inAppUpdates === false;
  const [previewFont, setPreviewFont] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<ManualCheckResult | null>(null);
  const [diagnosticsCopied, setDiagnosticsCopied] = useState(false);
  const [diagnosticsError, setDiagnosticsError] = useState<string | null>(null);
  const diagnosticsTimer = useRef<number | undefined>(undefined);
  const platformLabel = platformDisplayName(environment?.platform);
  const [category, setCategory] = useState<Category>("general");
  const [terminalSection, setTerminalSection] = useState<TerminalSection>("appearance");
  const [search, setSearch] = useState("");
  const bodyRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const openingDocumentationRef = useRef(false);
  const [openingDocumentation, setOpeningDocumentation] = useState(false);
  const [documentationError, setDocumentationError] = useState<string | null>(null);
  const view = `${category}:${category === "terminal" ? terminalSection : ""}`;
  const previousView = useRef(view);
  const categoryScrollFrame = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (categoryScrollFrame.current !== null) cancelAnimationFrame(categoryScrollFrame.current);
      window.clearTimeout(diagnosticsTimer.current);
    },
    [],
  );

  function hasPendingChanges() {
    return settingsHaveChanges(
      savedSettings.current,
      savableSettings(savedSettings.current, latestDraft.current),
    );
  }

  /** Saves the latest draft after any save already running, so an older one never wins. */
  function persist(): Promise<boolean> {
    window.clearTimeout(saveTimer.current);
    saveTimer.current = undefined;
    const run = saveQueue.current.then(async () => {
      const next = savableSettings(savedSettings.current, latestDraft.current);
      if (!settingsHaveChanges(savedSettings.current, next)) return true;
      try {
        await api.saveSettings(next);
        savedSettings.current = next;
        onSaved(next);
        setSaveFailed(false);
        setMessage("Settings saved.");
        return true;
      } catch (caught) {
        setMessage(errorMessage(caught));
        setSaveFailed(true);
        return false;
      }
    });
    saveQueue.current = run;
    return run;
  }

  async function requestClose() {
    if (fontBusy) return;
    if (!saveFailed && hasPendingChanges() && !(await persist())) return;
    onClose();
  }

  const flushOnUnmount = useRef(persist);
  flushOnUnmount.current = persist;
  useEffect(
    () => () => {
      if (saveTimer.current !== undefined) void flushOnUnmount.current();
    },
    [],
  );

  useModalFocus(dialogRef, (event) => {
    // An open suggestion list or menu inside Settings uses Escape first.
    if (event.defaultPrevented) return;
    event.preventDefault();
    void requestClose();
  });

  async function openDocumentation() {
    if (openingDocumentationRef.current) return;
    openingDocumentationRef.current = true;
    setOpeningDocumentation(true);
    setDocumentationError(null);
    try {
      await api.openDocumentation();
    } catch (error) {
      setDocumentationError(`Could not open documentation: ${errorMessage(error)}`);
    } finally {
      openingDocumentationRef.current = false;
      setOpeningDocumentation(false);
    }
  }

  async function copyDiagnostics() {
    if (!environment) return;
    window.clearTimeout(diagnosticsTimer.current);
    setDiagnosticsError(null);
    const summary = formatDiagnosticsSummary(appVersion, environment);
    try {
      if (environment.desktopOs === "windows" || environment.platform === "windows") {
        await navigator.clipboard.writeText(summary);
      } else {
        await api.writeClipboard(summary);
      }
      setDiagnosticsCopied(true);
      diagnosticsTimer.current = window.setTimeout(() => setDiagnosticsCopied(false), 2000);
    } catch (error) {
      setDiagnosticsCopied(false);
      setDiagnosticsError(errorMessage(error));
    }
  }

  function reportBug() {
    setDiagnosticsError(null);
    void api.openBugReport().catch((error: unknown) => setDiagnosticsError(errorMessage(error)));
  }

  function selectTerminalSection(next: TerminalSection) {
    if (categoryScrollFrame.current !== null) {
      cancelAnimationFrame(categoryScrollFrame.current);
      categoryScrollFrame.current = null;
    }
    setTerminalSection(next);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }
  useLayoutEffect(() => {
    if (previousView.current === view) return;
    previousView.current = view;
    const content = viewRef.current;
    if (!content?.animate) return;
    const styles = getComputedStyle(document.documentElement);
    const time = /^(\d*\.?\d+)(ms|s)$/.exec(styles.getPropertyValue("--motion-med").trim());
    const animation = content.animate(
      [
        { opacity: 0.7, transform: "translateY(4px)" },
        { opacity: 1, transform: "translateY(0)" },
      ],
      {
        duration: time ? Number(time[1]) * (time[2] === "s" ? 1000 : 1) : 180,
        easing: styles.getPropertyValue("--ease").trim() || "ease-out",
      },
    );
    return () => animation.cancel();
  }, [view]);
  const positions = useRef<Partial<Record<Category, number>>>({});
  const query = search.trim().toLowerCase();
  const sectionProps = { category, query, terminalSection };
  const hasResults = (Object.keys(sections) as (keyof typeof sections)[]).some(
    (id) => !(id === "startup" && launchAtSignIn === null) && sectionMatches(id, query),
  );
  const showSection = (id: "groups" | "tags") =>
    query ? sectionMatches(id, query) : category === "connections";
  function navigate(next: Category) {
    if (bodyRef.current && !query) positions.current[category] = bodyRef.current.scrollTop;
    setSearch("");
    setCategory(next);
    if (categoryScrollFrame.current !== null) cancelAnimationFrame(categoryScrollFrame.current);
    categoryScrollFrame.current = requestAnimationFrame(() => {
      categoryScrollFrame.current = null;
      if (bodyRef.current) bodyRef.current.scrollTop = positions.current[next] ?? 0;
    });
  }

  useEffect(() => {
    let current = true;
    api
      .launchAtSignIn()
      .then((enabled) => current && setLaunchAtSignIn(enabled))
      .catch((error: unknown) => current && setLaunchError(errorMessage(error)));
    return () => {
      current = false;
    };
  }, []);

  async function changeLaunchAtSignIn(enabled: boolean) {
    setLaunchBusy(true);
    setLaunchError(null);
    try {
      setLaunchAtSignIn(await api.setLaunchAtSignIn(enabled));
    } catch (caught) {
      setLaunchError(errorMessage(caught));
      setLaunchAtSignIn(await api.launchAtSignIn().catch(() => undefined));
    } finally {
      setLaunchBusy(false);
    }
  }

  async function runManualCheck() {
    setChecking(true);
    setCheckResult(null);
    try {
      setCheckResult(await onCheckForUpdates());
    } finally {
      setChecking(false);
    }
  }

  const standardProfiles = localShells.filter((shell) => !shell.elevated);
  const administratorProfiles = localShells.filter((shell) => shell.elevated);
  const hiddenIds = draft.hiddenLocalShells;

  function dropUnfinishedValues() {
    setDraft((current) => {
      const next = savableSettings(savedSettings.current, current);
      return settingsHaveChanges(current, next) ? next : current;
    });
  }

  function setColor(field: TerminalColorField, color: string) {
    setDraft((current) => ({ ...current, [field]: color.toLowerCase() }));
  }

  function setOffered(shell: LocalShellProfile, offered: boolean) {
    const remaining = hiddenIds.filter((id) => id !== shell.id);
    setDraft({
      ...draft,
      hiddenLocalShells: offered ? remaining : [...remaining, shell.id],
    });
  }

  function toggleRow(shell: LocalShellProfile) {
    return (
      <label className="checkbox-label" key={shell.id}>
        <input
          type="checkbox"
          checked={!hiddenIds.includes(shell.id)}
          onChange={(event) => setOffered(shell, event.target.checked)}
          aria-label={
            shell.elevated ? `Offer ${shell.label}, run as administrator` : `Offer ${shell.label}`
          }
        />
        <LocalShellIcon kind={shell.kind} profileId={shell.id} elevated={shell.elevated} />
        {shell.label}
      </label>
    );
  }

  const enabledStandardProfiles = offeredLocalShells(localShells, hiddenIds).filter(
    (shell) => !shell.elevated,
  );
  const defaultProfile = draft.defaultLocalShellId
    ? enabledStandardProfiles.find((shell) => shell.id === draft.defaultLocalShellId)
    : enabledStandardProfiles[0];

  // Only a change that could not be saved is worth a question before closing.
  useEffect(() => {
    onDirtyChange(saveFailed);
  }, [saveFailed, onDirtyChange]);

  useEffect(() => {
    setMessage(null);
    setSaveFailed(false);
    if (fontBusy || !hasPendingChanges()) return;
    saveTimer.current = window.setTimeout(() => void persist(), AUTOSAVE_DELAY_MS);
    return () => {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = undefined;
    };
  }, [draft, fontBusy]);

  return (
    <div
      className="settings-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) void requestClose();
      }}
    >
      <div className="settings-drag-region" data-tauri-drag-region aria-hidden="true" />
      <section
        ref={dialogRef}
        className="settings-page"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        tabIndex={-1}
        data-app-popover=""
      >
        <div className="settings-sidebar">
          <div className="search-field settings-search">
            <Search size={15} />
            <input
              type="search"
              aria-label="Search settings"
              placeholder="Search settings"
              value={search}
              disabled={fontBusy}
              onChange={(event) => {
                setSearch(event.target.value);
                if (bodyRef.current) bodyRef.current.scrollTop = 0;
              }}
            />
          </div>
          <nav className="settings-navigation" aria-label="Settings categories">
            {categories.map(([id, label, Icon], index) => (
              <button
                key={id}
                type="button"
                data-modal-initial={category === id ? "" : undefined}
                aria-current={!query && category === id ? "page" : undefined}
                tabIndex={category === id ? 0 : -1}
                disabled={fontBusy}
                onClick={() => navigate(id)}
                onKeyDown={(event) => {
                  if (event.altKey || event.ctrlKey || event.metaKey) return;
                  const next =
                    event.key === "ArrowDown"
                      ? Math.min(index + 1, categories.length - 1)
                      : event.key === "ArrowUp"
                        ? Math.max(index - 1, 0)
                        : null;
                  if (next === null) return;
                  event.preventDefault();
                  const button =
                    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                      "button",
                    )[next];
                  if (!button || button.disabled) return;
                  button.focus();
                  navigate(categories[next][0]);
                }}
              >
                <Icon size={16} strokeWidth={1.8} aria-hidden="true" /> {label}
              </button>
            ))}
          </nav>
          <label className="settings-category-select">
            <span className="sr-only">Settings category</span>
            <select
              data-modal-initial=""
              value={category}
              disabled={fontBusy}
              onChange={(event) => navigate(event.target.value as Category)}
            >
              {categories.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <button
            className="settings-documentation"
            type="button"
            onClick={() => void openDocumentation()}
            disabled={openingDocumentation}
            aria-label="Open documentation"
            aria-busy={openingDocumentation}
            title={
              openingDocumentation
                ? "Opening documentation…"
                : "Documentation (opens in your browser)"
            }
          >
            <BookOpen size={16} strokeWidth={1.8} aria-hidden="true" />
            <span>Documentation</span>
            <ExternalLink size={13} aria-hidden="true" />
          </button>
        </div>
        <header className="settings-heading">
          <h2 id="settings-title">Settings</h2>
          <span className="settings-heading-category">
            {query ? "Search results" : categories.find(([id]) => id === category)![1]}
          </span>
          <div className="settings-heading-actions">
            <p
              className={saveFailed ? "settings-status failed" : "settings-status"}
              role={message ? "status" : undefined}
            >
              {message}
            </p>
            {saveFailed && (
              <button
                className="secondary-button compact-button settings-save-retry"
                type="button"
                onClick={() => void persist()}
              >
                Try again
              </button>
            )}
            <button
              className="icon-button settings-close"
              type="button"
              disabled={fontBusy}
              onClick={() => void requestClose()}
              aria-label="Close Settings"
              title="Close Settings"
              data-modal-close
            >
              <X size={17} />
            </button>
          </div>
        </header>
        <div className="settings-content">
          {category === "terminal" && !query && (
            <div className="settings-subnavigation" role="tablist" aria-label="Terminal settings">
              {terminalTabs.map(([id, label], index) => (
                <button
                  key={id}
                  id={`settings-tab-${id}`}
                  type="button"
                  role="tab"
                  aria-selected={terminalSection === id}
                  tabIndex={terminalSection === id ? 0 : -1}
                  disabled={fontBusy}
                  aria-controls={`settings-panel-${id}`}
                  onClick={() => selectTerminalSection(id)}
                  onKeyDown={(event) => {
                    if (event.altKey || event.ctrlKey || event.metaKey) return;
                    const next =
                      event.key === "ArrowRight"
                        ? (index + 1) % terminalTabs.length
                        : event.key === "ArrowLeft"
                          ? (index + terminalTabs.length - 1) % terminalTabs.length
                          : null;
                    if (next === null) return;
                    event.preventDefault();
                    const buttons =
                      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                        "button",
                      );
                    buttons?.[next]?.focus();
                    selectTerminalSection(terminalTabs[next][0]);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <div className="settings-body" ref={bodyRef}>
            {documentationError && (
              <div className="inline-error settings-documentation-error" role="alert">
                <span>{documentationError}</span>
                <button
                  type="button"
                  onClick={() => setDocumentationError(null)}
                  aria-label="Dismiss documentation error"
                >
                  <X size={14} />
                </button>
              </div>
            )}
            {query && !hasResults && (
              <p className="settings-empty" role="status">
                No settings match "{search.trim()}".
              </p>
            )}
            <div ref={viewRef} className="settings-view">
              <ConnectionOrganization
                {...organization}
                showGroups={showSection("groups")}
                showTags={showSection("tags")}
                resultCategory={query ? "Connections & Permissions" : undefined}
              />
              <form
                id="settings-form"
                className="settings-form"
                data-category={query ? undefined : category}
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  void persist();
                }}
              >
                {launchAtSignIn !== null && (
                  <SettingsSection id="startup" {...sectionProps}>
                    {launchAtSignIn === undefined && !launchError ? (
                      <Skeleton label="Checking the startup registration…">
                        <SkeletonFields count={1} />
                      </Skeleton>
                    ) : (
                      launchAtSignIn !== undefined && (
                        <label className="checkbox-label settings-switch">
                          <input
                            type="checkbox"
                            checked={launchAtSignIn}
                            disabled={launchBusy}
                            onChange={(event) => void changeLaunchAtSignIn(event.target.checked)}
                          />
                          Launch Control Room when you sign in
                        </label>
                      )
                    )}
                    {launchError && (
                      <p className="inline-error" role="alert">
                        <span>{launchError}</span>
                      </p>
                    )}
                  </SettingsSection>
                )}
                <SettingsSection id="metrics" {...sectionProps} className="host-metrics-settings">
                  <label className="checkbox-label settings-switch">
                    <input
                      type="checkbox"
                      checked={draft.hostMetricsEnabled ?? false}
                      onChange={(event) =>
                        setDraft({ ...draft, hostMetricsEnabled: event.target.checked })
                      }
                    />
                    Show host metrics in header
                  </label>
                  <fieldset className="host-metrics-options" disabled={!draft.hostMetricsEnabled}>
                    <legend>Displayed metrics</legend>
                    <div className="host-metrics-choices">
                      {DEFAULT_HEADER_METRICS.map((metric) => (
                        <label className="checkbox-label" key={metric}>
                          <input
                            type="checkbox"
                            checked={(draft.hostMetrics ?? DEFAULT_HEADER_METRICS).includes(metric)}
                            onChange={(event) => {
                              const selected = new Set(draft.hostMetrics ?? DEFAULT_HEADER_METRICS);
                              if (event.target.checked) selected.add(metric);
                              else selected.delete(metric);
                              setDraft({
                                ...draft,
                                hostMetrics: DEFAULT_HEADER_METRICS.filter((value) =>
                                  selected.has(value),
                                ),
                              });
                            }}
                          />
                          {HEADER_METRIC_LABELS[metric]}
                        </label>
                      ))}
                    </div>
                    <StepSlider
                      className="host-metrics-refresh"
                      label="Host metrics refresh interval"
                      unit="seconds"
                      options={[2, 5, 10, 30]}
                      value={draft.hostMetricsIntervalSeconds ?? 5}
                      format={(seconds) => `Every ${seconds} seconds`}
                      onChange={(seconds) =>
                        setDraft({ ...draft, hostMetricsIntervalSeconds: seconds })
                      }
                    />
                  </fieldset>
                  <small>Monitoring pauses while Settings is open or the window is hidden.</small>
                  {draft.hostMetricsEnabled &&
                    displayedHeaderMetrics(draft.hostMetrics).length === 0 && (
                      <small>Select a metric to display the header.</small>
                    )}
                </SettingsSection>
                <SettingsSection id="layout" {...sectionProps}>
                  <div className="settings-row">
                    <div>
                      <strong>Panel sizes</strong>
                      <small>Return the sidebar and every resized panel to its default size.</small>
                    </div>
                    <button
                      className="secondary-button"
                      type="button"
                      disabled={!panelsResized}
                      onClick={onResetPanelSizes}
                    >
                      <RotateCcw size={14} /> Reset panel sizes
                    </button>
                  </div>
                </SettingsSection>
                <SettingsSection id="appearance" {...sectionProps}>
                  <div className="terminal-appearance-layout">
                    <div className="terminal-appearance-controls">
                      {linux ? (
                        <div className="font-family-control">
                          <label>
                            <span>Font family</span>
                            <input
                              aria-describedby="linux-font-help"
                              value={draft.terminalFontFamily}
                              onBlur={dropUnfinishedValues}
                              onChange={(event) =>
                                setDraft({ ...draft, terminalFontFamily: event.target.value })
                              }
                            />
                          </label>
                          <small id="linux-font-help">
                            Enter a font installed on your desktop.
                          </small>
                        </div>
                      ) : (
                        <FontCatalogPicker
                          value={draft.terminalFontFamily}
                          onChange={(terminalFontFamily) =>
                            setDraft((current) => ({ ...current, terminalFontFamily }))
                          }
                          onBusyChange={setFontBusy}
                          onPreview={setPreviewFont}
                          onUse={async (family) => {
                            await saveQueue.current;
                            const updated = {
                              ...savedSettings.current,
                              terminalFontFamily: `"${family}", ${defaults.terminalFontFamily}`,
                            };
                            await api.saveSettings(updated);
                            savedSettings.current = updated;
                            onSaved(updated);
                            setDraft((current) => ({
                              ...current,
                              terminalFontFamily: updated.terminalFontFamily,
                            }));
                          }}
                        />
                      )}
                      <label>
                        <span>Font size</span>
                        <input
                          type="number"
                          min={FONT_SIZE_RANGE[0]}
                          max={FONT_SIZE_RANGE[1]}
                          value={draft.terminalFontSize}
                          onBlur={dropUnfinishedValues}
                          onChange={(event) =>
                            setDraft({ ...draft, terminalFontSize: Number(event.target.value) })
                          }
                        />
                      </label>
                      <div className="terminal-color-heading">
                        <div>
                          <strong>Terminal colors</strong>
                        </div>
                        <button
                          className="secondary-button compact-button"
                          type="button"
                          onClick={() => {
                            setDraft({
                              ...draft,
                              terminalForeground: defaults.terminalForeground,
                              terminalRed: defaults.terminalRed,
                              terminalGreen: defaults.terminalGreen,
                              terminalYellow: defaults.terminalYellow,
                              terminalBlue: defaults.terminalBlue,
                              terminalMagenta: defaults.terminalMagenta,
                              terminalCyan: defaults.terminalCyan,
                            });
                          }}
                        >
                          <RotateCcw size={13} /> Reset colors
                        </button>
                      </div>
                      <div className="terminal-color-grid">
                        {terminalColorFields.map(([field, label, example]) => (
                          <label className="terminal-color-control" key={field}>
                            <TerminalColorPicker
                              label={label}
                              descriptionId={example ? `${field}-example` : undefined}
                              value={draft[field]}
                              onCommit={(color) => setColor(field, color)}
                            />
                            <span>{label}</span>
                            {example && (
                              <small className="terminal-color-example" id={`${field}-example`}>
                                {example}
                              </small>
                            )}
                          </label>
                        ))}
                      </div>
                    </div>
                    <div className="terminal-appearance-preview">
                      <strong>Live preview</strong>
                      <div
                        className="ansi-preview"
                        style={{
                          color: draft.terminalForeground,
                          fontFamily: previewFont ?? draft.terminalFontFamily,
                          fontSize: draft.terminalFontSize,
                        }}
                        aria-hidden="true"
                      >
                        <div>
                          <span style={{ color: draft.terminalGreen }}>user@host:~$</span> echo
                          sample
                        </div>
                        <div>sample</div>
                        <div className="ansi-preview-slots">
                          {terminalAnsiColors.map(([field, label]) => (
                            <span key={field} style={{ color: draft[field] }}>
                              {label}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </SettingsSection>
                <SettingsSection id="behavior" {...sectionProps}>
                  <label className="checkbox-label settings-switch">
                    <input
                      type="checkbox"
                      checked={draft.restoreTerminalsOnStartup}
                      onChange={(event) =>
                        setDraft({ ...draft, restoreTerminalsOnStartup: event.target.checked })
                      }
                    />
                    Reopen terminals from the last app session
                  </label>
                  <label className="checkbox-label settings-switch">
                    <input
                      type="checkbox"
                      checked={draft.automaticTerminalTitles ?? true}
                      onChange={(event) =>
                        setDraft({ ...draft, automaticTerminalTitles: event.target.checked })
                      }
                    />
                    Show current command/process in terminal tab titles
                  </label>
                  <label>
                    <span>Scrollback lines</span>
                    <input
                      type="number"
                      min={SCROLLBACK_RANGE[0]}
                      max={SCROLLBACK_RANGE[1]}
                      value={draft.terminalScrollback}
                      onBlur={dropUnfinishedValues}
                      onChange={(event) =>
                        setDraft({ ...draft, terminalScrollback: Number(event.target.value) })
                      }
                    />
                  </label>
                </SettingsSection>
                <SettingsSection id="shells" {...sectionProps}>
                  <div className="local-terminal-mode-option">
                    <label className="checkbox-label settings-switch">
                      <input
                        type="checkbox"
                        checked={draft.localTerminalMode}
                        onChange={(event) =>
                          setDraft({ ...draft, localTerminalMode: event.target.checked })
                        }
                      />
                      Local Terminal Mode
                    </label>
                    <small>Start the default local terminal in Focus Mode on launch.</small>
                  </div>
                  <label>
                    <span>Default local terminal</span>
                    <div className="local-shell-default">
                      {defaultProfile && (
                        <LocalShellIcon kind={defaultProfile.kind} profileId={defaultProfile.id} />
                      )}
                      <select
                        value={draft.defaultLocalShellId ?? ""}
                        onChange={(event) =>
                          setDraft({ ...draft, defaultLocalShellId: event.target.value || null })
                        }
                      >
                        <option value="">First enabled terminal</option>
                        {draft.defaultLocalShellId &&
                          !enabledStandardProfiles.some(
                            (shell) => shell.id === draft.defaultLocalShellId,
                          ) && (
                            <option value={draft.defaultLocalShellId} disabled>
                              Saved terminal unavailable or disabled
                            </option>
                          )}
                        {enabledStandardProfiles.map((shell) => (
                          <option key={shell.id} value={shell.id}>
                            {shell.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </label>
                  {localShells.length === 0 ? (
                    <small>No local shells are installed on this machine.</small>
                  ) : (
                    <>
                      <div className="local-shell-toggle-group">
                        <div className="local-shell-toggle-heading">
                          <strong>Local terminals</strong>
                        </div>
                        {standardProfiles.map(toggleRow)}
                      </div>
                      {administratorProfiles.length > 0 && (
                        <div className="local-shell-toggle-group">
                          <div className="local-shell-toggle-heading">
                            <strong>Run as administrator</strong>
                          </div>
                          {administratorProfiles.map(toggleRow)}
                        </div>
                      )}
                    </>
                  )}
                </SettingsSection>
                <SettingsSection id="logs" {...sectionProps}>
                  <StepSlider
                    label="Default log tail"
                    unit="lines"
                    options={logTailOptions}
                    value={draft.defaultLogTail}
                    format={(count) => `${count} lines`}
                    onChange={(count) => setDraft({ ...draft, defaultLogTail: count })}
                  />
                  <label className="checkbox-label settings-switch">
                    <input
                      type="checkbox"
                      checked={draft.globalHistoryEnabled}
                      onChange={(event) =>
                        setDraft({ ...draft, globalHistoryEnabled: event.target.checked })
                      }
                    />{" "}
                    Enable Enhanced History globally
                  </label>
                </SettingsSection>
                <SettingsSection id="permissions" {...sectionProps}>
                  <label className="checkbox-label settings-switch">
                    <input
                      type="checkbox"
                      checked={draft.globalSudoEnabled}
                      onChange={(event) =>
                        setDraft({ ...draft, globalSudoEnabled: event.target.checked })
                      }
                    />{" "}
                    Allow sudo for Structured Operations on every Saved Connection
                  </label>
                  <small>
                    Reads that need root, such as socket ownership and firewall policy, run under
                    sudo wherever the account has passwordless sudo, and run unelevated everywhere
                    else. This overrides the per-connection setting while it is on. Control Room
                    never stores a sudo password, and elevation never turns a read into a change.
                  </small>
                </SettingsSection>
                <SettingsSection id="updates" {...sectionProps}>
                  <dl className="detail-list settings-version">
                    <div>
                      <dt>Current version</dt>
                      <dd>{appVersion ? `v${appVersion}` : "Unknown"}</dd>
                    </div>
                  </dl>
                  {manualUpdates ? (
                    <>
                      <small>Install the latest package to update Control Room.</small>
                      <div className="settings-update-actions">
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => {
                            setReleaseError(null);
                            void api
                              .openReleases()
                              .catch((error: unknown) => setReleaseError(errorMessage(error)));
                          }}
                        >
                          Open releases
                        </button>
                        {releaseError && (
                          <p className="inline-error settings-update-error" role="alert">
                            <span>{releaseError}</span>
                          </p>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <label className="checkbox-label settings-switch">
                        <input
                          type="checkbox"
                          checked={draft.automaticUpdateChecks}
                          onChange={(event) =>
                            setDraft({ ...draft, automaticUpdateChecks: event.target.checked })
                          }
                        />{" "}
                        Automatically check for updates
                      </label>
                      <div className="settings-update-actions">
                        <button
                          className="secondary-button"
                          type="button"
                          onClick={() => void runManualCheck()}
                          disabled={checking}
                        >
                          <RefreshCw size={14} /> {checking ? "Checking…" : "Check for updates"}
                        </button>
                        {checkResult?.outcome === "failed" ? (
                          <p className="inline-error settings-update-error" role="status">
                            <span>
                              Could not check for updates.
                              <span className="settings-update-reason">
                                {checkResult.failure.message}
                              </span>
                            </span>
                          </p>
                        ) : "info" in updateState ? (
                          <>
                            {updateState.status === "downloaded" ? (
                              <button
                                className="primary-button settings-update-button"
                                type="button"
                                onClick={onRestartToUpdate}
                              >
                                <RotateCcw size={14} /> Restart to update
                              </button>
                            ) : (
                              <button
                                className="primary-button settings-update-button"
                                type="button"
                                onClick={onDownloadUpdate}
                                disabled={
                                  updateState.status === "downloading" ||
                                  updateState.status === "installing"
                                }
                              >
                                <ArrowDownToLine size={14} />{" "}
                                {updateState.status === "downloading"
                                  ? downloadLabel(updateState.downloaded, updateState.total)
                                  : updateState.status === "installing"
                                    ? "Installing…"
                                    : updateState.status === "failed"
                                      ? "Try again"
                                      : "Update now"}
                              </button>
                            )}
                            {updateState.status === "failed" ? (
                              <p className="inline-error settings-update-error" role="status">
                                <span>
                                  Could not update to version {updateState.info.version}.
                                  <span className="settings-update-reason">
                                    {updateState.failure.kind === "signature"
                                      ? "The update signature did not verify, so it was not installed."
                                      : updateState.failure.message}
                                  </span>
                                </span>
                              </p>
                            ) : (
                              <p className="settings-update-status" role="status">
                                {updateState.status === "downloaded"
                                  ? `Version ${updateState.info.version} is ready to install.`
                                  : `Version ${updateState.info.version} is available.`}
                              </p>
                            )}
                          </>
                        ) : (
                          checkResult?.outcome === "current" && (
                            <p className="settings-update-status" role="status">
                              You're up to date.
                            </p>
                          )
                        )}
                      </div>
                    </>
                  )}
                </SettingsSection>
                <SettingsSection id="ssh" {...sectionProps}>
                  {!environment ? (
                    <Skeleton label="Checking SSH environment…">
                      <SkeletonFields count={4} className="detail-list settings-ssh" />
                    </Skeleton>
                  ) : (
                    <>
                      <dl className="detail-list settings-ssh">
                        <div>
                          <dt>Platform</dt>
                          <dd>{platformLabel}</dd>
                        </div>
                        <div>
                          <dt>SSH executable</dt>
                          {environment.sshPath ? (
                            <dd className="technical">{environment.sshPath}</dd>
                          ) : (
                            <dd>
                              <span className="settings-ssh-state">
                                <span className="status-dot status-error" aria-hidden="true" />
                                Not detected
                              </span>
                            </dd>
                          )}
                        </div>
                        <div>
                          <dt>SSH config</dt>
                          <dd className="technical">{environment.sshConfigPath}</dd>
                        </div>
                        <div>
                          <dt>SSH agent</dt>
                          <dd>
                            <span className="settings-ssh-state">
                              <span
                                className={`status-dot${environment.sshAgentAvailable ? " status-connected" : ""}`}
                                aria-hidden="true"
                              />
                              {environment.sshAgentAvailable
                                ? "Identity loaded"
                                : "No identity loaded"}
                            </span>
                            {!environment.sshAgentAvailable && (
                              <span className="settings-ssh-hint">
                                The agent may be stopped or holding no keys. Check with{" "}
                                <code>ssh-add -l</code> in a terminal.
                              </span>
                            )}
                          </dd>
                        </div>
                      </dl>
                      <div className="settings-update-actions">
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => void copyDiagnostics()}
                        >
                          <Copy size={14} /> Copy diagnostics
                        </button>
                        <button type="button" className="secondary-button" onClick={reportBug}>
                          <ExternalLink size={14} /> Report a bug
                        </button>
                        {diagnosticsError ? (
                          <p className="inline-error settings-update-error" role="alert">
                            <span>{diagnosticsError}</span>
                          </p>
                        ) : (
                          diagnosticsCopied && (
                            <p className="settings-update-status" role="status">
                              Diagnostics copied.
                            </p>
                          )
                        )}
                      </div>
                    </>
                  )}
                </SettingsSection>
              </form>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
