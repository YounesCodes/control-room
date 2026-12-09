#[cfg(any(test, windows, target_os = "linux"))]
use std::path::Path;

#[cfg(any(test, windows, target_os = "linux"))]
const PRODUCT_NAME: &str = "Control Room";

#[cfg(any(test, windows))]
fn windows_run_command(executable: &Path) -> String {
    format!("\"{}\"", executable.display())
}

#[cfg(any(test, windows))]
fn startup_approved_disabled(data: &[u8]) -> bool {
    data.first().is_some_and(|flags| flags & 1 == 1)
}

#[cfg(any(test, windows, target_os = "linux"))]
fn registration_is_stale(registered: &str, expected: &str) -> bool {
    !registered.trim().eq_ignore_ascii_case(expected)
}

#[cfg(any(test, target_os = "linux"))]
fn desktop_entry_string(value: &str) -> String {
    value.replace('\\', "\\\\")
}

#[cfg(any(test, target_os = "linux"))]
fn desktop_exec(executable: &Path) -> String {
    let mut quoted = String::from("\"");
    for character in executable.to_string_lossy().chars() {
        if matches!(character, '"' | '`' | '$' | '\\') {
            quoted.push('\\');
        }
        quoted.push(character);
    }
    quoted.push('"');
    desktop_entry_string(&quoted.replace('%', "%%"))
}

#[cfg(any(test, target_os = "linux"))]
fn desktop_entry(executable: &Path) -> String {
    format!(
        "[Desktop Entry]\nType=Application\nName={PRODUCT_NAME}\nExec={}\nTryExec={}\nX-GNOME-Autostart-enabled=true\n",
        desktop_exec(executable),
        desktop_entry_string(&executable.to_string_lossy()),
    )
}

#[cfg(any(test, target_os = "linux"))]
fn desktop_entry_values(content: &str) -> impl Iterator<Item = (&str, &str)> {
    let mut in_main_group = false;
    content.lines().filter_map(move |line| {
        let line = line.trim();
        if line.starts_with('[') {
            in_main_group = line == "[Desktop Entry]";
            return None;
        }
        if !in_main_group {
            return None;
        }
        let (key, value) = line.split_once('=')?;
        Some((key.trim(), value.trim()))
    })
}

#[cfg(any(test, target_os = "linux"))]
fn desktop_entry_enabled(content: &str) -> bool {
    !desktop_entry_values(content).any(|(key, value)| {
        (key == "Hidden" && value == "true")
            || (key == "X-GNOME-Autostart-enabled" && value == "false")
    })
}

#[cfg(any(test, target_os = "linux"))]
fn desktop_entry_exec(content: &str) -> Option<&str> {
    desktop_entry_values(content).find_map(|(key, value)| (key == "Exec").then_some(value))
}

#[cfg(windows)]
mod platform {
    use super::*;
    use std::ptr;
    use windows_sys::Win32::{
        Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS},
        System::Registry::*,
    };

    const RUN_KEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
    const STARTUP_APPROVED_KEY: &str =
        "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run";

    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(Some(0)).collect()
    }

    struct Key(HKEY);
    impl Drop for Key {
        fn drop(&mut self) {
            unsafe {
                RegCloseKey(self.0);
            }
        }
    }

    fn open(path: &str, access: u32) -> Result<Option<Key>, u32> {
        let mut key = ptr::null_mut();
        let status =
            unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, wide(path).as_ptr(), 0, access, &mut key) };
        match status {
            ERROR_SUCCESS => Ok(Some(Key(key))),
            ERROR_FILE_NOT_FOUND => Ok(None),
            status => Err(status),
        }
    }

    fn read_value(path: &str, flags: u32) -> Result<Option<Vec<u8>>, u32> {
        let Some(key) = open(path, KEY_QUERY_VALUE)? else {
            return Ok(None);
        };
        let name = wide(PRODUCT_NAME);
        let mut data = vec![0_u8; 65536];
        let mut length = data.len() as u32;
        let status = unsafe {
            RegGetValueW(
                key.0,
                ptr::null(),
                name.as_ptr(),
                flags,
                ptr::null_mut(),
                data.as_mut_ptr().cast(),
                &mut length,
            )
        };
        match status {
            ERROR_SUCCESS => {
                data.truncate(length as usize);
                Ok(Some(data))
            }
            ERROR_FILE_NOT_FOUND => Ok(None),
            status => Err(status),
        }
    }

    fn delete_value(path: &str) -> Result<(), u32> {
        let Some(key) = open(path, KEY_SET_VALUE)? else {
            return Ok(());
        };
        let name = wide(PRODUCT_NAME);
        match unsafe { RegDeleteValueW(key.0, name.as_ptr()) } {
            ERROR_SUCCESS | ERROR_FILE_NOT_FOUND => Ok(()),
            status => Err(status),
        }
    }

    fn write_run_value(command: &str) -> Result<(), u32> {
        let mut key = ptr::null_mut();
        let status = unsafe {
            RegCreateKeyExW(
                HKEY_CURRENT_USER,
                wide(RUN_KEY).as_ptr(),
                0,
                ptr::null(),
                0,
                KEY_SET_VALUE,
                ptr::null(),
                &mut key,
                ptr::null_mut(),
            )
        };
        if status != ERROR_SUCCESS {
            return Err(status);
        }
        let key = Key(key);
        let name = wide(PRODUCT_NAME);
        let data = wide(command);
        match unsafe {
            RegSetValueExW(
                key.0,
                name.as_ptr(),
                0,
                REG_SZ,
                data.as_ptr().cast(),
                (data.len() * 2) as u32,
            )
        } {
            ERROR_SUCCESS => Ok(()),
            status => Err(status),
        }
    }

    fn run_command() -> Result<Option<String>, u32> {
        Ok(
            read_value(RUN_KEY, RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ)?.map(|data| {
                let units: Vec<u16> = data
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .map(|pair| u16::from_le_bytes(*pair))
                    .take_while(|unit| *unit != 0)
                    .collect();
                String::from_utf16_lossy(&units)
            }),
        )
    }

    fn read_error(status: u32) -> String {
        format!("Cannot read the Windows startup registration. Windows error {status}.")
    }

    fn write_error(status: u32) -> String {
        format!(
            "Windows did not allow changing the startup registration. Check account policy and retry. Windows error {status}."
        )
    }

    pub fn enabled() -> Result<bool, String> {
        if run_command().map_err(read_error)?.is_none() {
            return Ok(false);
        }
        let approval = read_value(STARTUP_APPROVED_KEY, RRF_RT_REG_BINARY).map_err(read_error)?;
        Ok(!approval.is_some_and(|data| startup_approved_disabled(&data)))
    }

    pub fn set(enabled: bool) -> Result<(), String> {
        if enabled {
            let executable = std::env::current_exe().map_err(|error| error.to_string())?;
            write_run_value(&windows_run_command(&executable)).map_err(write_error)?;
        } else {
            delete_value(RUN_KEY).map_err(write_error)?;
        }
        delete_value(STARTUP_APPROVED_KEY).map_err(write_error)
    }

    pub fn repair() -> Result<(), String> {
        let Some(registered) = run_command().map_err(read_error)? else {
            return Ok(());
        };
        let executable = std::env::current_exe().map_err(|error| error.to_string())?;
        let expected = windows_run_command(&executable);
        if registration_is_stale(&registered, &expected) {
            write_run_value(&expected).map_err(write_error)?;
        }
        Ok(())
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use super::*;
    use std::{fs, io::ErrorKind, path::PathBuf};

    fn entry_path() -> Result<PathBuf, String> {
        let config = std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
            .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".config")))
            .ok_or("Cannot find your configuration folder because HOME is not set.")?;
        Ok(config.join("autostart").join("control-room.desktop"))
    }

    fn launcher() -> Result<PathBuf, String> {
        match std::env::var_os("APPIMAGE") {
            Some(appimage) if crate::appimage::running() => Ok(PathBuf::from(appimage)),
            _ => std::env::current_exe().map_err(|error| error.to_string()),
        }
    }

    fn read_entry() -> Result<Option<String>, String> {
        match fs::read_to_string(entry_path()?) {
            Ok(content) => Ok(Some(content)),
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
            Err(error) => Err(format!("Cannot read the autostart entry: {error}")),
        }
    }

    fn write_entry(executable: &Path) -> Result<(), String> {
        let path = entry_path()?;
        let write = || {
            fs::create_dir_all(path.parent().expect("autostart entry has a folder"))?;
            fs::write(&path, desktop_entry(executable))
        };
        write().map_err(|error| format!("Cannot write {}: {error}", path.display()))
    }

    pub fn enabled() -> Result<bool, String> {
        Ok(read_entry()?.is_some_and(|content| desktop_entry_enabled(&content)))
    }

    pub fn set(enabled: bool) -> Result<(), String> {
        if enabled {
            return write_entry(&launcher()?);
        }
        let path = entry_path()?;
        match fs::remove_file(&path) {
            Err(error) if error.kind() != ErrorKind::NotFound => {
                Err(format!("Cannot remove {}: {error}", path.display()))
            }
            _ => Ok(()),
        }
    }

    pub fn repair() -> Result<(), String> {
        let Some(content) = read_entry()? else {
            return Ok(());
        };
        let executable = launcher()?;
        if desktop_entry_enabled(&content)
            && desktop_entry_exec(&content)
                .is_none_or(|exec| registration_is_stale(exec, &desktop_exec(&executable)))
        {
            write_entry(&executable)?;
        }
        Ok(())
    }
}

#[cfg(not(any(windows, target_os = "linux")))]
mod platform {
    pub fn enabled() -> Result<bool, String> {
        Err("Launching at sign-in is not available on this platform.".into())
    }

    pub fn set(_enabled: bool) -> Result<(), String> {
        enabled().map(drop)
    }

    pub fn repair() -> Result<(), String> {
        Ok(())
    }
}

const SUPPORTED: bool = cfg!(any(windows, target_os = "linux"));

/// Reports whether Control Room starts when the user signs in, or `None` where the platform is unsupported.
#[tauri::command(async)]
pub fn launch_at_sign_in() -> Result<Option<bool>, String> {
    if !SUPPORTED {
        return Ok(None);
    }
    platform::enabled().map(Some)
}

/// Registers or removes the sign-in launch and returns the state the operating system now reports.
#[tauri::command(async)]
pub fn set_launch_at_sign_in(enabled: bool) -> Result<bool, String> {
    platform::set(enabled)?;
    let actual = platform::enabled()?;
    if actual != enabled {
        return Err(if enabled {
            "The startup registration was written, but the system still reports it as off.".into()
        } else {
            "The startup registration was removed, but the system still reports it as on.".into()
        });
    }
    Ok(actual)
}

pub(crate) fn repair_moved_installation() {
    if cfg!(debug_assertions) {
        return;
    }
    if let Err(error) = platform::repair() {
        eprintln!("Could not update the sign-in launch path: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn run_value_name_matches_the_product_name_the_nsis_uninstaller_removes() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(config["productName"], PRODUCT_NAME);
    }

    #[test]
    fn windows_run_command_quotes_paths_with_spaces() {
        assert_eq!(
            windows_run_command(Path::new(
                r"C:\Users\Ada Lovelace\AppData\Local\Control Room\control-room.exe"
            )),
            r#""C:\Users\Ada Lovelace\AppData\Local\Control Room\control-room.exe""#
        );
    }

    #[test]
    fn task_manager_disable_flag_reads_as_off() {
        assert!(!startup_approved_disabled(&[
            0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
        ]));
        assert!(!startup_approved_disabled(&[0x06, 0, 0, 0]));
        assert!(startup_approved_disabled(&[
            0x03, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8
        ]));
        assert!(startup_approved_disabled(&[0x07]));
        assert!(!startup_approved_disabled(&[]));
    }

    #[test]
    fn registration_is_repaired_only_when_it_points_elsewhere() {
        let current = r#""C:\Users\Ada\AppData\Local\Control Room\control-room.exe""#;
        assert!(!registration_is_stale(current, current));
        assert!(!registration_is_stale(
            &format!(" {} ", current.to_uppercase()),
            current
        ));
        assert!(registration_is_stale(
            r#""D:\Apps\Control Room\control-room.exe""#,
            current
        ));
    }

    #[test]
    fn desktop_exec_quotes_and_escapes_reserved_characters() {
        assert_eq!(
            desktop_exec(Path::new("/usr/bin/control-room")),
            "\"/usr/bin/control-room\""
        );
        assert_eq!(
            desktop_exec(Path::new("/home/ada/My Apps/100%/Control$Room.AppImage")),
            "\"/home/ada/My Apps/100%%/Control\\\\$Room.AppImage\""
        );
        assert_eq!(
            desktop_exec(Path::new("/opt/a\"b`c\\d")),
            "\"/opt/a\\\\\"b\\\\`c\\\\\\\\d\""
        );
    }

    #[test]
    fn desktop_entry_round_trips_its_exec_and_starts_enabled() {
        let executable = PathBuf::from("/home/ada/Apps/Control Room.AppImage");
        let entry = desktop_entry(&executable);
        assert!(entry.starts_with("[Desktop Entry]\n"));
        assert!(entry.contains("Type=Application\n"));
        assert!(entry.contains("TryExec=/home/ada/Apps/Control Room.AppImage\n"));
        assert!(desktop_entry_enabled(&entry));
        assert_eq!(
            desktop_entry_exec(&entry),
            Some(desktop_exec(&executable).as_str())
        );
    }

    #[test]
    fn desktop_entries_disabled_by_the_session_read_as_off() {
        let base = desktop_entry(Path::new("/usr/bin/control-room"));
        assert!(!desktop_entry_enabled(&format!("{base}Hidden=true\n")));
        assert!(!desktop_entry_enabled(&base.replace(
            "X-GNOME-Autostart-enabled=true",
            "X-GNOME-Autostart-enabled=false"
        )));
        assert!(desktop_entry_enabled(&format!(
            "{base}[Desktop Action other]\nHidden=true\n"
        )));
    }
}
