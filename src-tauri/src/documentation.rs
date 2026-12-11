#[cfg(target_os = "linux")]
#[path = "url_launcher_linux.rs"]
mod linux;

#[cfg(any(windows, target_os = "linux", target_os = "macos", test))]
const DOCUMENTATION_URL: &str = "https://younescodes.github.io/control-room/";
#[cfg(any(windows, target_os = "linux", target_os = "macos", test))]
const BUG_REPORT_URL: &str = "https://github.com/YounesCodes/control-room/issues/new/choose";

/// Open only the published documentation. Callers cannot supply URLs or paths.
#[tauri::command(async)]
pub fn open_documentation() -> Result<(), String> {
    open_in_browser(DOCUMENTATION_URL)
}

/// Opens the issue chooser for reporting bugs. The URL is owned by the app.
#[tauri::command(async)]
pub fn open_bug_report() -> Result<(), String> {
    open_in_browser(BUG_REPORT_URL)
}

const MAX_TERMINAL_LINK_LENGTH: usize = 2048;

fn web_link(url: &str) -> Result<&str, String> {
    let lower = url.to_ascii_lowercase();
    let scheme_length = if lower.starts_with("https://") {
        "https://".len()
    } else if lower.starts_with("http://") {
        "http://".len()
    } else {
        return Err("Only http and https links can be opened.".into());
    };
    if url.len() <= scheme_length
        || url.len() > MAX_TERMINAL_LINK_LENGTH
        || url
            .chars()
            .any(|character| character.is_whitespace() || character.is_control())
    {
        return Err("This link is not a valid web address.".into());
    }
    Ok(url)
}

/// Opens a link the user clicked in a terminal. Only http and https URLs are accepted.
#[tauri::command(async)]
pub fn open_terminal_link(url: String) -> Result<(), String> {
    open_in_browser(web_link(&url)?)
}

fn open_in_browser(url: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};

        let url: Vec<u16> = url.encode_utf16().chain(Some(0)).collect();
        let verb: Vec<u16> = "open".encode_utf16().chain(Some(0)).collect();
        // SAFETY: Both strings are NUL-terminated and live through the call.
        // The validated web URL is opened without parameters or a working directory.
        let result = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                verb.as_ptr(),
                url.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };
        browser_launch_result(result as isize)
    }
    #[cfg(target_os = "linux")]
    return open_url(url);
    #[cfg(target_os = "macos")]
    {
        let status = macos_browser_command(url)
            .status()
            .map_err(|e| format!("Could not open documentation: {e}"))?;
        if status.success() {
            Ok(())
        } else {
            Err("macOS could not open your default browser. Check the default browser in System Settings and retry.".into())
        }
    }
    #[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
    Err("Could not open the default web browser.".into())
}

/// Opens the manual package update page. The URL is owned by the app.
#[tauri::command(async)]
pub fn open_releases() -> Result<(), String> {
    #[cfg(target_os = "linux")]
    return open_url("https://github.com/YounesCodes/control-room/releases/latest");
    #[cfg(not(target_os = "linux"))]
    Err("Use Check for updates in Settings.".into())
}

#[cfg(target_os = "linux")]
fn open_url(url: &str) -> Result<(), String> {
    let mut command = crate::ssh::background_command("xdg-open");
    command.arg(url);
    linux::launch(command)
}

#[cfg(any(target_os = "macos", test))]
fn macos_browser_command(url: &str) -> std::process::Command {
    let mut command = std::process::Command::new("/usr/bin/open");
    command.arg(url);
    command
}

#[cfg(any(windows, test))]
fn browser_launch_result(code: isize) -> Result<(), String> {
    if code > 32 {
        Ok(())
    } else {
        let recovery = match code {
            5 => {
                "Windows denied access. Check your browser permissions or contact your administrator."
            }
            27 | 31 => "Set a default web browser in Windows Settings and try again.",
            _ => "Check your default browser and try again.",
        };
        Err(format!(
            "Windows could not launch your default browser (error {code}). {recovery}"
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn macos_opens_only_the_fixed_documentation_url_without_a_shell() {
        let command = macos_browser_command(DOCUMENTATION_URL);
        assert_eq!(command.get_program(), "/usr/bin/open");
        assert_eq!(command.get_args().collect::<Vec<_>>(), [DOCUMENTATION_URL]);
    }

    #[test]
    fn bug_report_url_points_to_the_github_issue_chooser() {
        let command = macos_browser_command(BUG_REPORT_URL);
        assert_eq!(command.get_program(), "/usr/bin/open");
        assert_eq!(
            command.get_args().collect::<Vec<_>>(),
            ["https://github.com/YounesCodes/control-room/issues/new/choose"]
        );
    }

    #[test]
    fn terminal_links_open_only_web_addresses() {
        for url in [
            "https://example.com/a?b=c#d",
            "HTTP://192.168.100.202:8080/",
        ] {
            assert_eq!(web_link(url), Ok(url));
        }
        for url in [
            "file:///C:/Windows/System32/calc.exe",
            "javascript:alert(1)",
            "ms-settings:",
            "\\\\server\\share",
            "https://",
            "https://example.com/a b",
            "https://example.com/\u{7}",
        ] {
            assert!(web_link(url).is_err(), "{url}");
        }
        assert!(web_link(&format!("https://example.com/{}", "a".repeat(3000))).is_err());
    }

    #[test]
    fn reports_windows_browser_launch_failures() {
        for code in [0, 2, 5, 31, 32] {
            let error = browser_launch_result(code).unwrap_err();
            assert!(error.contains(&format!("error {code}")));
            assert!(error.contains("default browser"));
        }
        assert!(
            browser_launch_result(5)
                .unwrap_err()
                .contains("denied access")
        );
        assert!(
            browser_launch_result(31)
                .unwrap_err()
                .contains("Set a default web browser")
        );
        assert!(browser_launch_result(33).is_ok());
        assert!(browser_launch_result(1024).is_ok());
    }
}
