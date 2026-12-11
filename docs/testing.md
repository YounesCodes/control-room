# Testing

Control Room uses Rust and Vitest component tests for contracts and failure paths. Chromium journeys mount the real app with typed fixtures at the Tauri boundary and exercise navigation, keyboard input, layout, and accessibility. Native desktop tests cross React, real IPC, Rust, SQLite, and native Windows, Linux, or macOS processes. Ignored SSH tests and the local Ubuntu journeys provide read-only proof against a configured host.

| Layer                      | Command                           | Runs in pull request CI             |
| -------------------------- | --------------------------------- | ----------------------------------- |
| Changed files only         | `npm run check:changed`           | No, local                           |
| Frontend and tooling       | `npm test`                        | Yes                                 |
| Chromium/WebKit UI and axe | `npm run test:browser`            | Yes                                 |
| Rust unit tests            | `npm run check:rust`              | Yes, with fmt and Clippy            |
| Frontend coverage          | `npm run test:coverage`           | Manual coverage workflow            |
| Rust coverage              | `npm run test:rust-coverage`      | Manual coverage workflow            |
| Linux desktop E2E          | `bash scripts/test-linux-wdio.sh` | Yes, Ubuntu 24.04 with Xvfb/Openbox |
| Windows and macOS desktop  | `npm run test:desktop`            | Yes, on Windows and macOS runners   |
| Debian SSH fixture         | `npm run test:live-ssh`           | Manual live fixture workflow        |
| Hosted Ubuntu SSH fixture  | `bash scripts/test-hosted-ssh.sh` | Yes, unless only `src/` changed     |

Start with `npm ci`. The normal Windows CI still runs Prettier, ESLint, TypeScript and Vite builds, `cargo audit`, and the NSIS installer build. `src/static-contracts.test.ts` checks contracts that span files no single runtime test loads together, such as IPC registration, native permissions, and the docs URL; ESLint enforces import and ownership boundaries; jsdom, browser, and desktop tests check user behavior. Neither normal test command needs an SSH host.

React views and hooks call native commands through the typed `api` in `src/lib/api.ts`. ESLint allows named imports for `Channel` streams, `listen` events, `getCurrentWindow` controls, and the dialog `open` file picker. It also keeps xterm construction in `TerminalPane`, update checks and installs in `useAppUpdater`, that hook in `App`, and the Clipboard icon on Paste controls. `npm test` exercises the lint rules against allowed and forbidden code using the same config as `npm run lint`.

The IPC data types and shared limits in `src/generated/ipc.ts` come from the Rust models through `ts-rs`, a test-only dependency. `src/types.ts` re-exports them. After changing a Rust type that crosses the Tauri boundary, run `npm run generate:ipc` and commit the result. `cargo test` fails while the committed file differs from the Rust models, and `npm run build` then reports any frontend code that no longer matches. Command names and argument lists are still checked only by `src/lib/api-contract.test.ts` and the desktop suites.

Terminal split layouts have property tests with fixed seeds, so a failure reproduces. `src/lib/terminal-layout.property.test.ts` uses `fast-check` to run random sequences of splits, drags, resizes, closes and renames and checks that no terminal is lost or duplicated and that the result saves and restores unchanged. It also writes a sample of the saved states to `src-tauri/src/database/workspace_state_corpus.jsonl`, and `cargo test` runs the real Rust validator on every line. After changing a layout operation or what the frontend saves, run `npm run generate:layout-corpus` and commit the result; `npm test` fails while the committed corpus is stale. The Rust side uses `proptest` to check legacy layout migration and that a saved state loads unchanged. Both libraries are test-only dependencies.

Development builds use `%APPDATA%\app.controlroom.desktop\development\schema-<version>\control-room.db`, one database per schema version, with connections and settings separate from the installed app. The first time a build with a new schema version starts, it copies the newest development database it can migrate, so saved development hosts carry over between branches. A branch with a newer schema never touches the copies older branches use, so switching back cannot fail with "Database schema version N is newer than this app supports". Installed release builds keep `%APPDATA%\app.controlroom.desktop\control-room.db`. Development builds never copy or migrate the installed database, so testing an unreleased schema cannot prevent the installed app from opening. Desktop E2E builds continue to use the runner's isolated data directory. Debug windows also self-identify: the title is the checkout's Git branch and the taskbar icon carries the dev badge from `src-tauri/icons/icon-dev.ico`, while release builds keep the plain Control Room title and icon.

## Everyday commands

`npm run check:changed` runs only the checks your branch needs, compared with `origin/main` and including uncommitted and new files. Documentation and guidance edits run nothing. Frontend and script changes run Prettier, ESLint, and TypeScript on the changed files, plus the Vitest and browser tests related to them. Rust changes run the same `cargo fmt`, Clippy, and `cargo test` gate as CI. A change to `package.json`, the lockfile, or a shared config runs every unit test. The summary lists what ran and what was left to CI. Add `--dry-run` to print the plan.

`npm run dev:desktop` opens the dev desktop app for the current checkout. It runs `npm ci` first when `node_modules` does not match the lockfile. It moves Vite off port 1420 when another checkout's dev server holds it, so each window always shows its own branch. It prints `READY` once the app process is running, or `FAILED` if startup panics.

`npm run clean:branches` lists local and remote branches whose pull request was merged or closed. Add `--apply` to delete them and their clean worktrees. It keeps the current branch, `main`, branches with an open PR or no PR, branches with commits that never reached their PR, and worktrees with uncommitted changes.

The pre-commit hook (`npm run check:staged`) and PR CI reject files that must stay local: new top-level folders such as a lab setup, new Markdown files outside `docs/src/content/docs/` such as audit or review reports, and images or recordings outside the docs and app asset folders. The hook also rejects added lines that contain this machine's hostname or home folder, a fixture host from `.env.local`, an address from `~/.config/control-room/` lab notes, or a term listed in `~/.config/control-room/private-terms.txt`. When the owner asks for one of these files on purpose, add its path to `deliberateAdditions` in `scripts/commit-policy.mjs` in the same commit.

## macOS client validation

Install Node.js 24.22.1 or a newer LTS release, Rust stable, and Xcode Command Line Tools. Use `npm run check:rust`, `npm run test:desktop:build`, and `npm run test:desktop`. The Mac runner uses an embedded WebDriver available only in debug `desktop-e2e` builds. Production bundles include no automation server. The same desktop suite tests real zsh sessions, saved settings, tabs, splits, Unicode input, and native process cleanup. Windows keeps its external WebView2 driver. Run Mac desktop tests in an unlocked graphical login. The runner holds a temporary keep-awake assertion until it exits; a locked or sleeping VM can suspend WebKit rendering even while SSH works.

For real Linux SSH integration, `npm run test:live-ssh` works on either client with pinned host keys and key authentication. `npm run test:local-lab` reads the ignored checkout-local fixture configuration on either platform. A Mac VM needs its own test key; do not copy a Windows private key to it.

The macOS workflow produces ad-hoc signed Intel and Apple Silicon app archives and DMGs on pushes to `main`, on manual runs, and on PRs that change packaging inputs. These include dependencies, build configuration, bundle resources, and signing or release tooling. To enable public Mac releases after hands-on validation, set repository variable `MACOS_RELEASES=true`. Without Apple secrets, releases are ad-hoc signed and not notarized. To notarize instead, provision all of `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, and `APPLE_TEAM_ID`, using a Developer ID Application identity and an app-specific Apple password; a partial set fails the release. Both Mac architectures must pass signing and updater-signature checks, plus Gatekeeper and notarization checks when notarized, before the draft release is published. Mac releases add both DMGs and both `.app.tar.gz` updater archives to the assets and to `SHA256SUMS.txt`. Without the variable, releases continue to publish Windows only.

## Windows SSH hosts

Run `powershell.exe -NoProfile -File scripts/test-windows-ssh-probe.ps1` for local discovery fixtures. They check installed shell paths, Windows Terminal JSON comments, custom profiles, and malformed profile files without changing the real host.

Run `powershell.exe -NoProfile -File scripts/test-windows-docker.ps1` for Windows PowerShell 5 Docker fixtures. They check list and Compose metadata, inspection, and stdout/stderr log streaming using a temporary fake executable. No Docker daemon is required.

For live Windows 10 or 11 SSH checks, set `CONTROL_ROOM_WINDOWS_TEST_HOST`, `CONTROL_ROOM_WINDOWS_TEST_USER`, and optionally `CONTROL_ROOM_WINDOWS_TEST_PORT`. Set `CONTROL_ROOM_WINDOWS_TEST_WSL` to an installed distribution name to include WSL. Keep these values outside tracked files. Build with `npm run test:desktop:build`, then run `npm run test:desktop -- --spec e2e/windows-ssh.spec.ts`.

The live journeys exercise PowerShell output, Windows host detection and navigation, Command Prompt reconnects, WSL restoration after an app restart, and Windows Ports, Services, and opt-in header readings. They use an isolated app database and normal OpenSSH key or agent authentication. The Windows suite is skipped when its host and user variables are absent.

With the same host and user variables, run the ignored Rust tests `fresh_shell_selection_avoids_a_second_discovery_round_trip` and `live_windows_inspection_returns_ports_peers_services_firewall_and_resources` with `cargo test --manifest-path src-tauri/Cargo.toml <test-name> -- --ignored --nocapture`. The first checks that a recent shell selection avoids another discovery round trip. The second checks read-only Windows networking, services, firewall profiles, and resource results.

## Coverage

`npm run test:coverage` writes a text summary, `coverage/index.html`, and `coverage/lcov.info`. The report includes production frontend files, including `src/lib/api.ts`; it does not enforce a percentage. For Rust, install `llvm-tools-preview` with rustup and `cargo-llvm-cov`, then run `npm run test:rust-coverage`. It writes `src-tauri/target/llvm-cov/html/index.html`. Use `cargo llvm-cov report --manifest-path src-tauri/Cargo.toml --lcov --output-path src-tauri/target/llvm-cov/lcov.info` after the run for LCOV. The manual coverage workflow uploads both reports. The ignored SSH tests are absent from ordinary coverage.

The first Windows baseline (September 2026) is 70.15% frontend statements, 64.37% frontend branches, and 76.57% Rust lines. `commands.rs` is at 38.87% Rust lines, reflecting the command boundary this strategy targets. These are observations, not gates.

## Chromium components

Run `npx playwright install chromium` once, then `npm run test:browser`. Vitest Browser Mode uses Playwright Chromium; these tests use real keyboard, focus, layout, and axe checks without Tauri or network access. Layout checks test what a user can do: controls stay visible, reachable and unclipped, focus and keyboard work, and live values keep stable space. Colors, alignment, spacing and animation are reviewed with `npm run ui:capture` and `npm run ui:motion` instead of asserted in tests. Check the narrowest and widest supported window, plus a width on each side of a breakpoint the test is about, rather than every width in between. The main `npm test` command still runs the existing jsdom suites. `src/test/setup.ts` gives every jsdom `findBy` and `waitFor` 5 seconds, because full-app renders can take more than the 1-second default on CI runners; do not add per-call timeouts to wait longer. Browser screenshots on failure go to `.vitest/`. Call axe through `runAxe` from `src/test/axe.ts`, which waits for running animations and transitions to finish first; otherwise axe can measure colors mid-fade and report false contrast failures.

## Headless UI review

Capture one synthetic React scenario without opening Tauri or a visible browser:

```bash
npm run ui:capture -- --list
npm run ui:capture -- --scenario settings
npm run ui:capture -- --scenario systemd --state overflow --viewport narrow
npm run ui:motion -- --scenario settings
```

Install Chromium with `npx playwright install chromium` first. On headless Ubuntu,
use `npx playwright install --with-deps chromium` to provision its OS libraries.
The same commands run on Windows. No SSH host, desktop session, MCP tool, or external
API is needed. They start a loopback-only ephemeral Vite server and one headless
Chromium session, then close both. Run commands serially; a lock prevents overlapping
captures. A session has a two-minute budget. Exit codes are 0 for success, 1 for a
capture failure, and 2 for invalid arguments. Use `--help` for available selections.

`src/test/ui-review/features.json` maps each main-window feature to its name in the UI
and docs, its entry points (toolbar, sidebar, tab strip, Settings, menu, or shortcut, by
accessible role and name), its docs page, and the capture
scenarios and states that show it. `npm run ui:capture -- --features` prints it and
lists features with no capture scenario (`"capture": null`). Those are the open
visual coverage gaps. `npm test` checks that every referenced scenario, state, docs
page, heading, and shortcut exists, and that every capture state belongs to a feature.
`npm run test:browser` mounts the real App on the capture fixtures and resolves every
entry point, so renaming a control without updating the map fails. An
entry point with `platforms` resolves only on those browser platforms; the window
buttons, for example, exist only on Windows and Linux. Add
a feature to the map when you add a scenario or a main-window control.

Normal 1440×900, narrow 960×640, and compact 520×480 viewports run by default.
Use `--viewport normal`, `--viewport narrow`, or `--viewport compact` for one size.
Compact covers the smaller window target from PR #188, even before that change
lands. Captures show the current branch's layout without scaling or hiding its
clipping. Settings starts on General & Monitoring; `monitoring` turns host
metrics on, `logs` opens Logs & History where the window shows that
category, `diagnostics` opens App & Diagnostics at SSH environment,
`update-failed` fails Check for updates, `update-available` finds a newer
version to update to, and `save-failed` fails Save. Terminal
opens Find in terminal empty in `find`, with matches in `find-matches`, and
with no match in `find-none`; `notice-error` shows a refused paste and
`notice-ended` a closed session with Reconnect. Pages shows Docker, Logs, and History with
ordinary readings in `docker`, `logs`, and `history`. Systemd supports
`populated`, `empty`, `loading`, `error`,
`stale`, and `overflow`; populated states open the real unit inspector.
Scratchpad opens the popover on a remote terminal in `populated` and switches it
to the global note in `global`, and fails a save in `save-error`. Dialogs opens Add connection in `connection`
and after an empty submit in `connection-error`, Edit connection after Test
structured access succeeds in `connection-test` and fails in
`connection-test-error`, groups and tags with existing
entries in `groups` and without tags in `groups-no-tags`, Rename workspace in
`rename`, and the host readings panel, with an unreported GPU, in `metrics`.
Ports `warnings` fails every Ports read as an unreachable host does. Splits
restores a three-pane terminal group outside Focus Mode in `before-focus`, enters
Focus Mode on a single terminal in `focus`, and enters it on a side-by-side group
in `two-pane` and on a side-by-side plus stacked group in `three-pane`. At compact,
`three-pane` is wider than the window and scrolls within the terminal area. Tabs
opens ten local and remote terminals with one disconnected, one ringing the bell,
and one running a command, so the tab row overflows at every viewport; `overflow`
shows the row, `overflow-menu` opens All terminals, and `focus-menu` opens it in
Focus Mode. Loading
holds one first read open so its skeleton stays on screen: the Systemd unit
inspector in `systemd-inspector`, `windows-services`, the remote shell picker
in `shell-picker`, `history`, Logs source discovery in `logs`, the Docker graph
and container inspector in `docker` and `docker-inspector`, the Ports graph in
`ports`, Ports with Docker containers still pending in `ports-discovering`,
font suggestions in `font-suggestions`, and SSH environment in
`ssh-diagnostics`. Data is
synthetic and network requests outside the fixture server are blocked. No local
environment files are loaded. Every scenario renders the real `App`, including
its titlebar, rail, workspace tabs, and content constraints. Settings uses the
app's own full-window Settings layout. Manifests record measured shell and
pane bounds; captures fail if the fixture bypasses the expected shell geometry.
Captures wait until every visible terminal fits inside its pane, so a split or
Focus Mode capture shows the terminal after its resize.

The CLI prints a JSON line identifying each manifest under the ignored directory
`test-results/ui-review/<scenario>/<state>/<viewport>/<capture|motion>/`.
`manifest.json` records the state, dimensions, result, relative
PNG paths, and verification limits. A failed capture writes its error there;
`test-results/ui-review/session.json` also records startup failures and links the
latest session's manifests.
Still captures finish animations before saving. Motion triggers the scenario's real
transition: the Settings category reveal, the Scratchpad note switch, or Focus
Mode entry with `--scenario splits --state before-focus`. Focus Mode samples the
departing sidebar; the workspace resize and pane tabs fade stay at their first
frame in those PNGs. It saves
before/start/midpoint/after PNGs with timeline
positions and computed poses, failing if no changing transition is found. The
animation is paused at each sample for reproducibility. These frames prove visible
poses, not frame pacing, dropped frames, or real-time performance.

Open the actual PNGs with an image viewer or a vision-capable agent. Check hierarchy,
readability, clipping, positioning, and responsive layout. For a layout change,
capture before editing and preserve those PNGs outside the selected output folder,
which is overwritten on recapture. Change the UI, capture the same states and widths,
inspect again, and repeat when needed. Inspect the motion sequence in order for
transition changes. A passing command or pixel comparison does not review UX.
Chromium evidence cannot verify native WebView2, Tauri window controls, ConPTY,
real SSH, or live terminal resizing. A native app or visible browser launch on the
Windows laptop requires explicit approval, including desktop E2E and the manual
`test:local-lab` / `test:local-gate` commands. Hosted CI can run its native suites.

The existing hosted frontend CI job runs this small capture slice after browser
tests, without repeating the browser suite or desktop E2E. It uploads PNGs and
manifests as `ui-review` for seven days when present. Download an existing run with
`gh run download <run-id> --name ui-review --dir test-results/ui-review-ci`.
Capture failures fail the step; absent artifacts do not fail uploads.

To add a scenario, register its states and ready selector in
`src/test/ui-review/scenarios.json`, including focused preparation actions and
state-specific settled selectors. Actions click by default. Mark a preparation click `"optional": true`
when only some viewports render its target, such as the compact navigation
toggle. Use `"wait": true` to wait for the target, `"hover": true` to hover instead of click, for controls that only
appear under the pointer, `"option"` to choose that value in a select, `"fill"` to type that text into a
field, and `"scroll": true` to bring a target below the fold into view. Captures run with the clock fixed at
2026-11-01 10:00 UTC. A scenario with `"clock": "manual"` instead starts a fake clock at that time, and an
`{ "advance": ms }` action runs its timers forward, so polled readings such as host metrics build history in
moments. Configure synthetic native responses in
`src/test/ui-review/native.ts`, reusing `src/test/` fixture data. The capture
server aliases Tauri imports to that browser-only module; the product build does
not. Prefer the real App layout over duplicated shell markup. Keep ready
selectors tied to completed rendering, stub any new native reads with synthetic data,
and register a motion trigger and animated target only when that transition can
run headlessly. The harness lives outside the product entry point; it is not
included in the packaged app. Vitest browser tests stay independent.

## Installed app launch color

On a disposable desktop with one display, install the package and close Control Room.
Use Python 3.10 or newer with Tk, MSS 10 and Pillow 12.1 or newer. Pass the
installed executable and a new output directory to the recorder. On macOS the
executable is inside the app bundle at `Contents/MacOS/control-room`.

```sh
python scripts/capture-launch.py /path/to/control-room test-results/launch
```

The recorder checks that it can see a white window, switches the backdrop to teal,
then launches Control Room. It samples the center of the display until the dark UI
appears and at least six seconds have elapsed. A mostly white sample, an early exit,
or no painted UI within 60 seconds fails the check. Inspect the timestamped frames
and `settled.png` to confirm the transition and the final window. `samples.json`
records the timing and fraction of white and dark pixels in each sample. Frames
between samples can be missed. On Windows, repeat under light and dark app appearance.

## Linux desktop smoke test

The Ubuntu 24.04 CI job runs Clippy and Rust tests, builds the `.deb` and AppImage, then installs the `.deb` on the runner. WebKitWebDriver and Openbox exercise the installed app in Xvfb with a temporary XDG data directory. The separate hosted SSH job uses the system OpenSSH client and a loopback server to verify a Linux PTY and read-only inspection.

To build on Ubuntu 24.04, install the Tauri development packages (`libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `patchelf`, `file`, and build tools), then run `npm ci` and `npm run tauri build`. Use a separate Linux desktop session for interactive verification.

## Windows desktop E2E

On Windows 11 with WebView2 and the Rust/Tauri build prerequisites, run:

```bash
npm run test:desktop:build
npm run test:desktop
```

PR and main CI run the desktop suite on two hosted Windows runners in parallel. Each runner takes half of the spec files through WebdriverIO's `shard` option, which `wdio.conf.ts` reads from `CONTROL_ROOM_E2E_SHARD` (for example `1/2`). The `desktop / desktop` check passes only when both shards pass. Locally, `CONTROL_ROOM_E2E_SHARD=2/2 npm run test:desktop` runs the second half. The `Desktop E2E` workflow can also be started manually with an optional `spec` path for a single suite, which runs on the first shard's runner only. Leave it empty to run all desktop tests. It reports the runner's elevation and installed WebView2/driver versions before testing.

This suite uses an external `tauri-driver` on Windows. WebdriverIO's helper plugin, permissions, and read-only `e2e_runtime_status` command load only with the debug `desktop-e2e` feature. The release build refuses that feature. The service installs a matching driver if needed; once provisioned, the deterministic tests need no external network. Offline connections use loopback port 1 and updater checks are disabled in each new test database. The debug test app passes the driver's debugging port and profile directly to WebView2, so session creation also works on elevated Windows runners.

Each test starts a fresh app process, SQLite database, and isolated webview data. Persistence tests explicitly restart with the same database. Mocha setup failures fail the test, and teardown closes owned sessions and streams even after assertion failures. Diagnostics expose the app PID and active session/stream IDs; cleanup waits for those resources and app processes to exit before removing temporary files. Tests run serially with no automatic test retries.

Run one feature suite with `npm run test:desktop -- --spec e2e/connections.spec.ts` (or `settings`, `terminals`, or `local-data`). Run each independently and the complete suite twice when changing isolation or process lifecycle. Failures save a screenshot, test name, DOM state, and runtime diagnostics under ignored `test-results/desktop/`, alongside driver/application logs. The manual `Desktop E2E` workflow uploads only sanitized text diagnostics. Screenshots stay local. If known launcher or per-spec driver logs contain NUL padding, their contents are omitted; sanitized state files and intact logs remain available. Other sanitization failures block the upload. Live-host screenshots stay local and are never included in that workflow.

Every terminal logs its startup stages. The webview console gets a `terminal_startup` line with the time from the request to layout, backend start, first output, first render and the first prompt. The app's stderr gets `terminal_start` lines that split command preparation, pty spawn, first output and, for SSH, the connected marker. To collect them, select `e2e/startup-timing.spec.ts` explicitly; the full suite skips it. It opens each installed unelevated local shell three times, and for each `name=user@host[:port]` entry in `CONTROL_ROOM_STARTUP_HOSTS` it connects once and then three more times. Results go to `test-results/startup-timing/`. The prompt is the first non-empty cursor line followed by 300 ms without output, or a shell's `OSC 133;A` prompt marker.

## Debian SSH fixture

The live tests stay `#[ignore]` in ordinary `cargo test`. They run on Windows or macOS against an explicitly configured Debian host with systemd, journald, Bash, and Docker. Set `CONTROL_ROOM_TEST_HOST` and `CONTROL_ROOM_TEST_USER`; set `CONTROL_ROOM_TEST_PORT` if it is not 22. Configure a key and pinned host key through the client's system OpenSSH before running `npm run test:live-ssh`. To use an isolated OpenSSH config, set `CONTROL_ROOM_TEST_SSH_CONFIG` to its path; the preflight and Rust fixture tests pass it to SSH with `-F`. The command checks noninteractive SSH first, then runs only the three named ignored tests. The history test creates and removes its own remote temporary home.

The manual `Live SSH fixture` GitHub workflow reads host, user, optional port, a base64-encoded private key (`CONTROL_ROOM_TEST_KEY_B64`), and pinned OpenSSH `known_hosts` content (`CONTROL_ROOM_TEST_KNOWN_HOSTS`) from repository secrets. It fails before testing if required secrets are missing. The key, host key, and config live under the runner's temporary directory for that run; the workflow never replaces the runner's own SSH files. Pick `windows-latest` only if that runner can reach your fixture; select `self-hosted` for a private host. No fixture address, key, or host fingerprint belongs in the repository.

PR and main CI also start a temporary SSH server on the hosted Ubuntu runner's loopback interface with fresh keys. The history and structured-read tests connect to that runner, without using the local lab or repository secrets. This Linux-to-Linux check does not replace Windows OpenSSH, ConPTY, or the Ubuntu desktop journey in the local lab.

## Local Ubuntu VM gate

The development checkout can run a separate, local-only Ubuntu fixture. Put its address, user, and port in the ignored root `.env.local` file:

```dotenv
CONTROL_ROOM_TEST_HOST=your-vm-address-or-ssh-alias
CONTROL_ROOM_TEST_USER=your-user
CONTROL_ROOM_TEST_PORT=22
```

Use Windows OpenSSH with a key or agent and a pinned `known_hosts` entry. The local runner refuses password prompts and untrusted host keys. It reads only these three values from `.env.local`; never put a password or private key there. The file is ignored by Git across branch switches. The tracked test files contain no address, username, key, or fingerprint.

Run `npm run test:local-lab` to check Rust structured reads, a reversible Enhanced History install in a temporary remote home, SSH through ConPTY, and independent desktop journeys for access, reconnect, Systemd, Ports, Logs, and Docker. Each journey uses a temporary local database and verifies resource teardown.

The desktop journeys disable history integration for the real remote account and discover existing units and containers. They make no service, container, firewall, or remote-file changes. Ubuntu and Systemd are required. Missing Docker and inaccessible Docker/journal data are reported explicitly; unexpected errors fail. One-shot sudo cancellation and retry use browser fixtures, so live reads remain unelevated. Only the existing Rust history test installs integration, in its isolated temporary remote home.

Run `npm run test:local-gate` explicitly for the ordinary checks, Chromium tests, and the local VM suite together. Use it before a release and when changing Windows SSH, ConPTY, remote operations, or their lifecycle. The local VM and its desktop windows are no longer part of ordinary commits and pushes.

Run `npm run install:dev-hooks` to install the fast pre-commit check. It checks whitespace and formatting of the staged content, including partially staged files, without rewriting files. The installer backs up the old managed Control Room hooks and removes their duplicate pre-push gate. It refuses to replace unrelated hooks or a custom `core.hooksPath`. The old `install:local-lab-hooks` command now installs the same fast hooks. Hooks remain in this checkout across branch switches.

Run focused tests while implementing changes. Required PR checks run the full frontend, Rust, Chromium, Windows and Linux desktop, hosted SSH, and installer checks on GitHub. Pull requests that change only documentation or Markdown skip the software tests. The macOS workflow reports `Native tests (arm64)` and `Native tests (x86_64)` as skipped without starting a Mac runner. On software changes, each architecture runs three Mac jobs in parallel: `rust` (version check, `check:rust`, and the `desktop-e2e` automation-settings tests), `webkit` (the browser suite in WebKit), and `e2e` (the desktop test build and native desktop suite). The required `Native tests` check for that architecture passes only when all three pass. Pull requests that change only files under `src/`, optionally with documentation, skip the hosted SSH and installer jobs and still run the frontend, Rust, and both desktop suites. Other software changes run the hosted SSH and installer jobs too. The Mac bundle builds follow the packaging rules above. PR jobs restore available Rust dependency caches from `main`. Only `main` saves these caches for future PRs. The release workflow requires the same jobs on the tagged commit's main-branch run. It attaches the Windows and Linux packages to the existing draft, checks that the draft holds only the packages, `latest.json`, and no `.sig` or `.sha256` files, and verifies each package against the signature inside `latest.json`. It then writes `SHA256SUMS.txt` for every package, re-checks the uploaded copy, and publishes the release. An incomplete or failed validation leaves the release unpublished.

This fixture proves behavior against this one Ubuntu VM at the time it runs. It cannot prove that every Linux distribution, permission state, network failure, or production desktop environment behaves the same way. Existing deterministic tests cover those branches; add a disposable fixture when a new host-specific behavior needs live proof.

## Native input and keyboard layouts

`native-clipboard.spec.ts` reads and writes the real OS clipboard. It double-clicks
terminal output with the OS pointer, copies with the platform shortcut, and checks
the actual clipboard contents. A raw Node PTY collector verifies multiline Unicode
and the exact bracketed-paste delimiters. Separate raw-input cases verify shell
Ctrl+C and Ctrl+W. The clipboard is restored after each case.

`native-shortcuts.spec.ts` sends native keys for Settings categories and Settings
tabs. It also checks that arrows in a text field still edit the
caret. `native-inspection-shortcuts.live.ts` covers Logs search, returning to
Terminal, Systemd inventory and dependency navigation, Ports and Docker graph
navigation, and Escape dismissal against a real SSH host. Select that
file explicitly with `--spec` and configure `CONTROL_ROOM_TEST_HOST`,
`CONTROL_ROOM_TEST_USER`, and optionally `CONTROL_ROOM_TEST_PORT`. Missing access,
journald, Docker, or usable graph data fails the fixture instead of skipping it.
History integration stays disabled for this account. Debug `desktop-e2e` builds
accept `CONTROL_ROOM_TEST_SSH_CONFIG` for an isolated pinned SSH configuration;
ordinary application builds ignore it.

`italian-keyboard.spec.ts` selects an actual Italian input source and restores it
in `finally`. Linux uses XKB with a dead acute followed by e; macOS discovers the
Italian source's dead-key mapping through Carbon. Windows uses the standard
[Italian layout's direct è/é keys](https://learn.microsoft.com/en-us/globalization/keyboards/kbdit.html).
That layout defines no dead-key states, so its cases exercise the direct accent keys.
The assertions check both a text field and the UTF-8 bytes received by the PTY.
Linux requires `xdotool`, `xclip`, and the XKB utilities on the private Xvfb
display. macOS requires the command-line tools plus Accessibility and Automation
permission for `osascript` to control System Events. Missing permission fails the
test and must be reported as unvalidated, not a successful native-input check.

`windows-scaling.spec.ts` changes the real Windows Display Scale control through
UI Automation to 125% and 150%, verifies the WebView's devicePixelRatio, and checks
maximize/restore geometry and a live shell. It restores the original OS scale in
`finally`. Its two cases skip on Linux/macOS because they exercise Windows display
settings. Small VM display modes hide the 150% option, so that case selects the
largest advertised mode of at least 1600×900 and restores the original resolution
afterward. It tests the mode before applying it and does not update the display
registry. A missing suitable mode fails only the 150% fixture; 125% still runs.
Run it only on a disposable desktop with no concurrent test run.

The native suites use Cmd on macOS and Ctrl elsewhere for terminal copy and paste;
shell Ctrl+C and Ctrl+W always retain Ctrl. macOS execution depends on the native
support branch. Compact workspace and focus-motion specs have no blanket macOS
skip. macOS minimum-width checks start at its native 960-pixel minimum and use
fullscreen/restore in place of the Windows maximize control. The macOS lab now
uses a dedicated `tester` account and `~/Developer/control-room-e2e`; the devbox
`control-room-mac` SSH alias selects that account. Cold boots reach its unlocked
console, with Finder active and CGSession reporting an on-console session.
Accessibility and Automation permissions for System Events remain unvalidated.
Account-authenticated Screen Sharing caused the guest to lose its GUI session;
do not connect it during automated runs. Native input must still report missing
permissions as a fixture failure. ARM macOS is not in the lab.

Linux lab validation: four clipboard/control-key cases, two Italian-layout cases,
and four application-shortcut cases passed on the Linux integration build. These
are native X11/WebKit results; the existing Chromium fixtures do not replace them.
Hosted Windows CI passed the full offline suite, including both 125% and 150%
native display scale. The local LTSC VM passed 125%; its only advertised physical
mode is 1280×800, so the missing 150% option fails that local fixture explicitly.

## Feature-to-test matrix

Browser fixtures prove user interactions against controlled results; they do not prove SSH, SQLite, or Windows process behavior. Native and live columns identify where those boundaries are exercised. Component and Rust tests cover branches that are difficult to trigger safely in a live journey.

| Feature                   | Browser / component proof                                                                                                                                                         | Native desktop proof                                                                                                               | Live SSH / Rust proof                                                                                 |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Saved connections         | `ConnectionDialog.test.tsx`, `connection-organization.test.ts`: validation and organization                                                                                       | `connections.spec.ts`: create/edit/cancel/delete, search, groups/tags/order/collapse, restart                                      | Database organization and migration tests                                                             |
| Settings                  | `SettingsPane.test.tsx`, `app-journeys.browser.test.tsx`: defaults, save errors/retry, shell visibility across launchers, minimum size                                            | `settings.spec.ts`: save/restart, discard/cancel, shell visibility, native maximize                                                | Settings validation, legacy settings, hidden shell persistence                                        |
| Workspaces                | Workspace target/persistence tests; real App navigation keeps its terminal                                                                                                        | `terminals.spec.ts`, `local-data.spec.ts`: independent sessions, switching/rename, close cancellation, restart, deleting one owner | ConPTY and database ownership/reopen tests                                                            |
| Focus and splits          | `critical-ui.browser.test.tsx`: overflow; terminal groups/layout tests: pruning and restoration                                                                                   | `terminals.spec.ts`: both directions, input routing, groups/select/delete, close/prune, restored layout                            | Rust split-state validation and persistence                                                           |
| Terminals                 | `terminal-surface.browser.test.tsx`: real xterm search, Unicode/multiline clipboard input, selection copy; clipboard boundary is a fixture                                        | `terminals.spec.ts`: ConPTY output, Unicode/multiline input, background activity, natural exit/restart, cleanup                    | ConPTY process shutdown/output flow tests; live reconnect journey                                     |
| Scratchpad                | `ScratchpadPane.test.tsx`, `scratchpad-draft.test.ts`: failed load/save/retry, pending-save/delete coordination, undo/redo                                                        | `local-data.spec.ts`: scope isolation, autosave/restart, clear/delete cancellation                                                 | SQLite note ownership, migration, and cascade tests                                                   |
| History                   | `HistoryPane.test.tsx`, real App paste journey: search, integration errors, pause/capture controls, clear errors/cancel, exact paste without Enter, late responses                | `local-data.spec.ts`: real SQLite history/search/clear and offline paste disabled                                                  | History parsing/security tests and isolated-home integration fixture                                  |
| Systemd, Docker           | Real App navigation, Systemd filtering/stale refresh/retry, Docker filtered details and Logs links; pane tests cover late selection                                               | —                                                                                                                                  | Separate live Systemd/Docker journeys and malformed-output parsers                                    |
| Ports                     | Real App owner links, table/connections views, one-shot sudo cancel/retry; pane tests cover graph and firewall uncertainty                                                        | —                                                                                                                                  | Separate live Ports journey; read-only command and parser tests                                       |
| Logs                      | `LogsPane.test.tsx`, real App journeys: early events, delayed start cancellation, source changes, pause/resume, unread scroll/search/wrap, stream error/retry, navigation cleanup | Runtime diagnostics verify no remaining stream IDs after each test                                                                 | Separate journal/Docker journeys; stream exit/diagnostic tests                                        |
| Updates and accessibility | Real App manual check/download retry/progress; updater fixtures; release-note safety, palette/keyboard, dialog focus, axe, minimum-size layout                                    | Settings and native window journey                                                                                                 | Updater endpoint, signature, installer and restart safeguards; E2E feature rejected in release builds |

Coverage reports support this matrix; there is no arbitrary percentage target. PR checks run unit, Chromium, desktop, and hosted SSH tests. The macOS workflow also runs WebKit and native desktop tests on Intel and Apple Silicon. Local Ubuntu, Windows, and macOS SSH journeys remain explicit.

## Linux native WebDriver

The Linux suite requires native Linux support from PR #227. The shared platform helper
is adapted from macOS PR #65. Build with `npm run test:desktop:build`, then run
`bash scripts/test-linux-wdio.sh`. Install `webkit2gtk-driver`, Xvfb, Openbox,
`x11-utils`, `dbus-x11`, and the Tauri GTK development libraries first. The service
starts tauri-driver and WebKitWebDriver. The runner owns its X11 display and window
manager and waits for the WM before exercising maximize and restore.

Install `scripts/e2e-linux-lab.sh` as `~/e2e-linux.sh` on the Linux lab VM. It builds
the debug automation binary and runs the full suite, with an optional spec argument.
A lock prevents concurrent runs. This replaces the installed-package smoke runner;
installed-package behavior needs separate lifecycle checks.

All deterministic specs run on Linux, including compact workspaces, focus motion,
and shell-reported titles. Linux uses Bash and PTYs, Windows uses Command Prompt
and ConPTY, and macOS uses zsh. Process cleanup on Linux checks executable paths and
`/proc` start times before removing temporary app data or stopping owned drivers.
Linux checks installed-font preview without network access. The Windows/macOS online font catalog requires `CONTROL_ROOM_LIVE_FONTS=1` and network access.
Live Linux and Windows SSH suites still require their explicit fixture variables.
The Linux lab fixture must provide readable journald and accessible Docker with a
container; missing fixture capabilities fail the live tests.

The Linux documentation launcher reports immediate browser-start failures and
returns while a long-lived browser remains open. A real child-process regression
holds the browser fixture alive until the test releases its input pipe and checks
that the native request has already completed. The native documentation journey
then verifies that the button and Settings remain available after dispatch.

## Installed package lifecycle

Run `npm run test:install-lifecycle` in a disposable desktop account with no existing
Control Room installation or app data. The command selects the newest stable
published version that is not newer than the branch, downloads its native installer,
and builds the branch installer. A branch that still carries the published version
upgrades from that release, and the runner requires the installed executable to change.
Use `-- --from v0.9.4` (or `CONTROL_ROOM_LIFECYCLE_FROM`) to upgrade from an older
release and exercise its migrations.
Use `-- --candidate /absolute/path/to/installer` to supply an already-built package.
`-- --preflight` checks release availability without installing anything.

The fixture creates real SQLite data through registered production IPC commands.
It creates the local split layout through the UI and exercises real shell input.
After an installer upgrade it checks connections, groups, tag colors, global,
connection and local notes, settings, history, and the complete saved layout. It
checks SQLite integrity and the removal of the retired Baselines table. It then
runs the native uninstaller, removes only its own data, reinstalls the candidate,
and checks launch, empty collections and default settings.

The runner also exercises the updater against a loopback `latest.json`. The Rust
`modified_installer_cannot_reach_installation` test calls download-and-install with
tampered bytes and requires a signature rejection. On Windows the existing signed
NSIS fixture verifies the real installer handoff. That updater fixture uses a mock
Tauri runtime and an isolated payload; it does not replace the running app through
the updater UI.

Select `e2e/updater-lifecycle.spec.ts` explicitly on Windows to exercise the actual
application updater UI. On Linux, run `node scripts/test-updater-lifecycle.mjs` on
the private X11 display with native support from PR #227. It builds two native
NSIS or AppImage versions from disposable source
with a separate product identifier and signing key. A loopback `latest.json` first
serves modified bytes. The UI must report signature rejection and the installed
executable must remain unchanged. A retry serves correctly signed bytes, installs
the candidate, and must automatically launch its window. A fresh native session
then checks the new version and all seeded user data. The runner uninstalls this
separate fixture and removes only marked fixture data. Linux AppImages live in
the owned temporary installation directory and do not replace the system .deb.
These builds use the debug
profile without the desktop automation plugin; production commands, UI, signature
verification and installer code run unchanged. This supplements the published
release upgrade test, whose previous installer comes from GitHub.
The Linux x86_64 AppImage journey passed on integration e03d62e, including bad
signature rejection, exact candidate bytes, automatic visible relaunch and every
seeded data field. The Windows x86_64 NSIS journey passed on 9a8869b with the same signature,
installation, relaunch and data checks. The fixture explicitly passes its owned
installation directory to NSIS and compares against the actual NSIS payload.
Relaunch checks require a different application PID and a visible native window
before the original driver is closed. Windows inherits the configured installer
mode; Linux keeps verbose bundler output for packaging failures.
If a failed updater run leaves its marked installation, explicitly select
`e2e/updater-lifecycle-cleanup.spec.ts` before retrying. Cleanup verifies the marker
and temporary-directory boundary and never removes the ordinary app's data.

To check a real release, explicitly select `e2e/published-update.spec.ts` on the
Windows or Linux lab. It installs a published release (v0.9.9 unless
`CONTROL_ROOM_PUBLISHED_UPDATE_FROM` names another tag), seeds data, and updates
through the app's own updater from the live GitHub feed. It passes when the
installed binary matches the latest published release byte for byte and every
seeded field survives. Linux keeps its data in the fixture folder; Windows refuses
to run over existing app data. After a failed run, select
`e2e/published-update-cleanup.spec.ts` before retrying.

For the Windows lab helper, explicitly select `e2e/install-upgrade.spec.ts`. Ordinary
desktop runs exclude that spec. It closes the debug app before installing packages
and reuses the matching native WebView2 driver. A standalone Windows invocation can
set `CONTROL_ROOM_LIFECYCLE_NATIVE_DRIVER` to the matching msedgedriver executable.
The external installed-app driver does not require the debug WDIO plugin.

Published releases through v0.9.5 include only a Windows installer. Linux
and macOS preflight fail with the missing-package reason. Linux requires native
support from PR #227 and an earlier published .deb before its upgrade can run.
Production macOS WKWebViews additionally need an accessibility adapter; the debug
embedded driver cannot stand in for a published application. Installed macOS
lifecycle automation remains incomplete. ARM macOS is outside this lab.

To check Linux clean uninstall/reinstall before a previous published .deb exists,
run `node scripts/test-linux-install-clean.mjs --candidate /path/to/branch.deb
--restore /path/to/original.deb --version 0.9.5` on the private X11 display. The
restore package must contain the exact currently installed executable. The test
uses private XDG data/config/cache directories, seeds real data through the app,
uninstalls the candidate, removes its data, and checks clean reinstall defaults.
It restores the original package and verifies its binary hash even after failure.
This is clean-install coverage and does not claim a published-release upgrade.
The Linux x86_64 lab passed this installed release-package check on integration
46bc2e1, including clean defaults and the original-package hash verification.

Successful runs remove their fixture and user data. A failed run preserves its
owned temporary directory and reports the data path for diagnosis; it refuses to
overwrite an existing user database on the next run. After inspecting a failure,
run `npm run test:install-lifecycle -- --cleanup` to uninstall and remove only the
fixture with this runner's ownership marker. Cleanup refuses unmarked user data.
The Windows lab helper can run `e2e/install-lifecycle-cleanup.spec.ts` explicitly for
the same cleanup without exposing arbitrary shell access.
It does not create or restore Proxmox snapshots.
