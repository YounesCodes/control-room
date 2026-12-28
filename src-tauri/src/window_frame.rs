//! Tell the page which part of the window frame it has to draw itself.
use tauri::AppHandle;
#[cfg(not(target_os = "macos"))]
use tauri::{Emitter, Manager};

#[cfg(not(target_os = "macos"))]
pub const FRAME_CHANGED: &str = "window-frame-changed";

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
#[cfg_attr(target_os = "macos", allow(dead_code))]
pub enum WindowFrame {
    /// The system draws the corners and the border.
    #[cfg_attr(target_os = "linux", expect(dead_code))]
    Native,
    /// The page draws rounded corners and a border.
    Floating,
    /// The page draws a square border: the window touches other windows, or cannot be transparent.
    Square,
    /// The window fills the screen, so it has no frame.
    Filled,
}

#[cfg(not(target_os = "macos"))]
fn emit(app: &AppHandle, frame: WindowFrame) {
    let _ = app.emit(FRAME_CHANGED, frame);
}

#[cfg(target_os = "linux")]
mod imp {
    use super::{AppHandle, Manager, WindowFrame, emit};
    use gtk::{gdk::WindowState, prelude::*};
    use tauri::async_runtime::channel;

    /// Without a compositor, transparent corners paint black. Tiled windows touch their neighbors.
    fn frame(composited: bool, state: WindowState) -> WindowFrame {
        if state.intersects(WindowState::MAXIMIZED | WindowState::FULLSCREEN) {
            return WindowFrame::Filled;
        }
        let tiled = state.intersects(
            WindowState::TILED
                | WindowState::TOP_TILED
                | WindowState::RIGHT_TILED
                | WindowState::BOTTOM_TILED
                | WindowState::LEFT_TILED,
        );
        if composited && !tiled {
            WindowFrame::Floating
        } else {
            WindowFrame::Square
        }
    }

    fn window(app: &AppHandle) -> Option<gtk::ApplicationWindow> {
        app.get_webview_window("main")?.gtk_window().ok()
    }

    fn composited() -> bool {
        gtk::gdk::Screen::default().is_some_and(|screen| screen.is_composited())
    }

    fn current(window: &gtk::ApplicationWindow) -> WindowFrame {
        let state = window
            .window()
            .map_or(WindowState::empty(), |window| window.state());
        frame(composited(), state)
    }

    /// Report compositor toggles and window state changes such as maximize, tile, and fullscreen.
    pub fn watch(app: &AppHandle) {
        let Some(screen) = gtk::gdk::Screen::default() else {
            return;
        };
        let compositor_app = app.clone();
        screen.connect_composited_changed(move |_| {
            if let Some(window) = window(&compositor_app) {
                emit(&compositor_app, current(&window));
            }
        });
        let Some(main) = window(app) else {
            return;
        };
        let app = app.clone();
        main.connect_window_state_event(move |_, event| {
            emit(&app, frame(composited(), event.new_window_state()));
            gtk::glib::Propagation::Proceed
        });
    }

    pub async fn read(app: AppHandle) -> Result<WindowFrame, String> {
        let (sender, mut receiver) = channel(1);
        let handle = app.clone();
        app.run_on_main_thread(move || {
            let _ = sender
                .try_send(window(&handle).map_or(WindowFrame::Square, |window| current(&window)));
        })
        .map_err(|error| error.to_string())?;
        receiver
            .recv()
            .await
            .ok_or_else(|| "The window frame state is unavailable.".into())
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn rounds_only_a_composited_window_that_floats() {
            assert_eq!(frame(true, WindowState::FOCUSED), WindowFrame::Floating);
            assert_eq!(frame(false, WindowState::FOCUSED), WindowFrame::Square);
            for state in [
                WindowState::TILED,
                WindowState::LEFT_TILED | WindowState::FOCUSED,
                WindowState::RIGHT_TILED,
                WindowState::TOP_TILED,
                WindowState::BOTTOM_TILED,
            ] {
                assert_eq!(frame(true, state), WindowFrame::Square, "{state:?}");
            }
        }

        #[test]
        fn drops_the_frame_when_the_window_fills_the_screen() {
            for state in [
                WindowState::MAXIMIZED,
                WindowState::FULLSCREEN,
                WindowState::MAXIMIZED | WindowState::LEFT_TILED,
            ] {
                assert_eq!(frame(true, state), WindowFrame::Filled, "{state:?}");
                assert_eq!(frame(false, state), WindowFrame::Filled, "{state:?}");
            }
        }
    }
}

#[cfg(target_os = "windows")]
mod imp {
    use std::sync::Mutex;

    use tauri::WindowEvent;
    use windows_sys::Win32::{
        Foundation::{HWND, RECT},
        Graphics::Dwm::{
            DWMWA_BORDER_COLOR, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND, DwmSetWindowAttribute,
        },
        System::LibraryLoader::{GetModuleHandleW, GetProcAddress},
    };

    use super::{AppHandle, Manager, WindowFrame, emit};
    use crate::local_shell::before_windows_11;

    /// `--window-border` as a COLORREF. The neutral gray reads the same in either byte order.
    const BORDER_COLOR: u32 = 0x0038_3838;

    fn frame(system_rounds: bool, filled: bool, snapped: bool) -> WindowFrame {
        match (system_rounds, filled, snapped) {
            (true, _, _) => WindowFrame::Native,
            (_, true, _) => WindowFrame::Filled,
            (_, _, true) => WindowFrame::Square,
            _ => WindowFrame::Floating,
        }
    }

    /// `IsWindowArranged` exists from Windows 10 1903, so it cannot be linked directly.
    fn snapped(window: HWND) -> bool {
        type IsWindowArranged = unsafe extern "system" fn(HWND) -> i32;
        let user32 = "user32.dll\0".encode_utf16().collect::<Vec<_>>();
        // SAFETY: user32 stays loaded for the life of a windowed process, and the
        // signature is the documented one.
        unsafe {
            let module = GetModuleHandleW(user32.as_ptr());
            if module.is_null() {
                return false;
            }
            GetProcAddress(module, c"IsWindowArranged".as_ptr().cast()).is_some_and(|address| {
                std::mem::transmute::<unsafe extern "system" fn() -> isize, IsWindowArranged>(
                    address,
                )(window)
                    != 0
            })
        }
    }

    fn covers(window: &RECT, monitor: &RECT) -> bool {
        window.left <= monitor.left
            && window.top <= monitor.top
            && window.right >= monitor.right
            && window.bottom >= monitor.bottom
    }

    fn fills_monitor(window: &tauri::Window) -> bool {
        let (Ok(position), Ok(size), Ok(Some(monitor))) = (
            window.outer_position(),
            window.outer_size(),
            window.current_monitor(),
        ) else {
            return false;
        };
        let rect = |x: i32, y: i32, width: u32, height: u32| RECT {
            left: x,
            top: y,
            right: x + width as i32,
            bottom: y + height as i32,
        };
        let area = monitor.size();
        covers(
            &rect(position.x, position.y, size.width, size.height),
            &rect(
                monitor.position().x,
                monitor.position().y,
                area.width,
                area.height,
            ),
        )
    }

    fn current(window: &tauri::Window) -> WindowFrame {
        let filled = window.is_maximized().unwrap_or(false)
            || window.is_fullscreen().unwrap_or(false)
            || fills_monitor(window);
        let snapped = window.hwnd().is_ok_and(|handle| snapped(handle.0 as HWND));
        frame(!before_windows_11(), filled, snapped)
    }

    /// Windows 10 has no native rounded corners, so the page draws them on a transparent window.
    /// The system shadow is square and would show past the corners.
    pub fn prepare(config: &mut tauri::Config) {
        if !before_windows_11() {
            return;
        }
        for window in &mut config.app.windows {
            window.transparent = true;
            window.shadow = false;
            window.background_color = None;
        }
    }

    pub fn watch(app: &AppHandle) {
        let Some(window) = app.get_webview_window("main") else {
            return;
        };
        let window = window.as_ref().window();
        if !before_windows_11() {
            let Ok(handle) = window.hwnd() else {
                return;
            };
            for (attribute, value) in [
                (DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND as u32),
                (DWMWA_BORDER_COLOR, BORDER_COLOR),
            ] {
                // SAFETY: The handle belongs to a live window and the attribute takes four bytes.
                unsafe {
                    DwmSetWindowAttribute(
                        handle.0 as HWND,
                        attribute as u32,
                        (&raw const value).cast(),
                        size_of::<u32>() as u32,
                    );
                }
            }
            return;
        }
        let app = app.clone();
        let observed = window.clone();
        let last = Mutex::new(None);
        window.on_window_event(move |event| {
            if !matches!(
                event,
                WindowEvent::Resized(_)
                    | WindowEvent::Moved(_)
                    | WindowEvent::ScaleFactorChanged { .. }
            ) {
                return;
            }
            let frame = current(&observed);
            let mut last = last.lock().unwrap_or_else(|error| error.into_inner());
            if last.replace(frame) != Some(frame) {
                emit(&app, frame);
            }
        });
    }

    pub async fn read(app: AppHandle) -> Result<WindowFrame, String> {
        app.get_webview_window("main")
            .map(|window| current(&window.as_ref().window()))
            .ok_or_else(|| "The window frame state is unavailable.".into())
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn leaves_the_frame_to_windows_11() {
            for (filled, snapped) in [(false, false), (true, false), (false, true)] {
                assert_eq!(frame(true, filled, snapped), WindowFrame::Native);
            }
        }

        #[test]
        fn rounds_a_floating_window_before_windows_11() {
            assert_eq!(frame(false, false, false), WindowFrame::Floating);
            assert_eq!(frame(false, false, true), WindowFrame::Square);
            assert_eq!(frame(false, true, false), WindowFrame::Filled);
            assert_eq!(frame(false, true, true), WindowFrame::Filled);
        }

        #[test]
        fn a_window_fills_the_screen_only_when_it_covers_every_edge() {
            let rect = |left, top, right, bottom| RECT {
                left,
                top,
                right,
                bottom,
            };
            let monitor = rect(0, 0, 1920, 1080);
            assert!(covers(&rect(0, 0, 1920, 1080), &monitor));
            assert!(covers(&rect(-8, -8, 1928, 1088), &monitor));
            assert!(!covers(&rect(0, 0, 960, 1080), &monitor));
            assert!(!covers(&rect(0, 0, 1920, 1040), &monitor));
        }
    }
}

#[cfg(target_os = "macos")]
mod imp {
    use super::{AppHandle, WindowFrame};

    pub async fn read(_app: AppHandle) -> Result<WindowFrame, String> {
        Ok(WindowFrame::Native)
    }
}

#[cfg(windows)]
pub use imp::prepare;
#[cfg(not(target_os = "macos"))]
pub use imp::watch;

#[tauri::command]
pub async fn window_frame(app: AppHandle) -> Result<WindowFrame, String> {
    imp::read(app).await
}
