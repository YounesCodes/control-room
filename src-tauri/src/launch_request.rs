use parking_lot::Mutex;
use std::collections::HashMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager, State};

pub const OPEN_LOCAL_TERMINAL_FLAG: &str = "--open-local-terminal";
pub const LOCAL_TERMINAL_REQUESTED_EVENT: &str = "local-terminal-requested";

/// Folders that File Explorer asked Control Room to open a local terminal in.
/// The frontend only ever sees an opaque request id, so it cannot name a
/// working directory of its own.
#[derive(Default)]
pub struct LaunchDirectories {
    directories: Mutex<HashMap<String, PathBuf>>,
    pending: Mutex<Vec<String>>,
}

impl LaunchDirectories {
    pub fn request(&self, directory: PathBuf) -> String {
        let id = uuid::Uuid::new_v4().to_string();
        self.directories.lock().insert(id.clone(), directory);
        self.pending.lock().push(id.clone());
        id
    }

    pub fn take_pending(&self) -> Vec<String> {
        std::mem::take(&mut *self.pending.lock())
    }

    pub fn directory(&self, id: &str) -> Option<PathBuf> {
        self.directories.lock().get(id).cloned()
    }
}

/// The folder named by `--open-local-terminal <folder>`, when it is an absolute
/// path to a folder that exists. Every other argument is ignored.
pub fn requested_directory<I, S>(arguments: I) -> Option<PathBuf>
where
    I: IntoIterator<Item = S>,
    S: Into<OsString>,
{
    let mut arguments = arguments.into_iter().map(Into::into);
    arguments.find(|argument| argument == OPEN_LOCAL_TERMINAL_FLAG)?;
    launch_directory(Path::new(&arguments.next()?))
}

fn launch_directory(raw: &Path) -> Option<PathBuf> {
    if !raw.is_absolute() {
        return None;
    }
    let directory = std::path::absolute(raw).ok()?;
    directory.is_dir().then_some(directory)
}

pub fn request_from_startup_arguments(app: &AppHandle) {
    if let Some(directory) = requested_directory(std::env::args_os().skip(1)) {
        app.state::<LaunchDirectories>().request(directory);
    }
}

#[cfg_attr(not(all(windows, not(debug_assertions))), allow(dead_code))]
pub fn forward_from_second_instance(app: &AppHandle, arguments: Vec<String>, _cwd: String) {
    if let Some(directory) = requested_directory(arguments.into_iter().skip(1)) {
        app.state::<LaunchDirectories>().request(directory);
        let _ = app.emit(LOCAL_TERMINAL_REQUESTED_EVENT, ());
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[tauri::command]
pub fn take_local_terminal_requests(requests: State<'_, LaunchDirectories>) -> Vec<String> {
    requests.take_pending()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn arguments(folder: &Path) -> Vec<OsString> {
        vec![
            OsString::from(OPEN_LOCAL_TERMINAL_FLAG),
            folder.as_os_str().to_owned(),
        ]
    }

    #[test]
    fn a_folder_with_spaces_and_unicode_is_kept_exactly() {
        let root = tempfile::tempdir().unwrap();
        let folder = root.path().join("Mes documents ü 日本 $(calc) & ;echo");
        std::fs::create_dir(&folder).unwrap();
        assert_eq!(requested_directory(arguments(&folder)), Some(folder));
    }

    #[test]
    fn the_trailing_dot_explorer_appends_is_removed() {
        let root = tempfile::tempdir().unwrap();
        let folder = root.path().join("project");
        std::fs::create_dir(&folder).unwrap();
        assert_eq!(
            requested_directory(arguments(&folder.join("."))),
            Some(folder)
        );
    }

    #[test]
    fn relative_missing_and_file_paths_are_ignored() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("notes.txt");
        std::fs::write(&file, "").unwrap();
        assert_eq!(requested_directory(arguments(Path::new("relative"))), None);
        assert_eq!(requested_directory(arguments(Path::new("."))), None);
        assert_eq!(
            requested_directory(arguments(&root.path().join("missing"))),
            None
        );
        assert_eq!(requested_directory(arguments(&file)), None);
    }

    #[test]
    fn the_flag_without_a_folder_or_without_the_flag_requests_nothing() {
        let root = tempfile::tempdir().unwrap();
        assert_eq!(requested_directory([OPEN_LOCAL_TERMINAL_FLAG]), None);
        assert_eq!(
            requested_directory([root.path().as_os_str().to_owned()]),
            None
        );
        assert_eq!(requested_directory(Vec::<OsString>::new()), None);
    }

    #[test]
    fn other_arguments_before_the_flag_are_ignored() {
        let root = tempfile::tempdir().unwrap();
        let mut all = vec![OsString::from("--autostart")];
        all.extend(arguments(root.path()));
        assert_eq!(
            requested_directory(all),
            Some(std::path::absolute(root.path()).unwrap())
        );
    }

    #[cfg(windows)]
    #[test]
    fn a_drive_root_survives_the_explorer_quoting() {
        let drive = std::env::var("SystemDrive").unwrap();
        let explorer_argument = format!("{drive}\\\\.");
        assert_eq!(
            requested_directory([OPEN_LOCAL_TERMINAL_FLAG, explorer_argument.as_str()]),
            Some(PathBuf::from(format!("{drive}\\")))
        );
    }

    #[cfg(windows)]
    #[test]
    fn unc_paths_are_accepted_as_absolute() {
        assert!(Path::new(r"\\server\share\folder\.").is_absolute());
        let localhost = std::env::var("SystemDrive")
            .unwrap()
            .trim_end_matches(':')
            .to_owned();
        let unc = format!(r"\\localhost\{localhost}$\.");
        if Path::new(&unc).is_dir() {
            assert_eq!(
                requested_directory([OPEN_LOCAL_TERMINAL_FLAG, unc.as_str()]),
                Some(PathBuf::from(format!(r"\\localhost\{localhost}$\")))
            );
        }
    }

    #[test]
    fn the_frontend_listens_for_the_event_this_module_emits() {
        assert!(
            include_str!("../../src/lib/api.ts")
                .contains(&format!("\"{LOCAL_TERMINAL_REQUESTED_EVENT}\""))
        );
    }

    #[test]
    fn every_installer_verb_passes_the_folder_after_the_flag_this_module_reads() {
        let hooks = include_str!("../windows/installer-hooks.nsh");
        let command = format!(r#"{OPEN_LOCAL_TERMINAL_FLAG} "%V\.""#);
        assert!(hooks.contains(&command));
        for root in [r#""Directory""#, r#""Directory\Background""#, r#""Drive""#] {
            assert!(hooks.contains(&format!("CONTROL_ROOM_WRITE_FOLDER_VERB {root}")));
        }
    }

    #[test]
    fn requests_are_handed_out_once_but_stay_resolvable() {
        let requests = LaunchDirectories::default();
        let first = requests.request(PathBuf::from("/first"));
        let second = requests.request(PathBuf::from("/second"));
        assert_eq!(requests.take_pending(), [first.clone(), second.clone()]);
        assert!(requests.take_pending().is_empty());
        assert_eq!(requests.directory(&first), Some(PathBuf::from("/first")));
        assert_eq!(requests.directory(&second), Some(PathBuf::from("/second")));
        assert_eq!(requests.directory("unknown"), None);
    }
}
