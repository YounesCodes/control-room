//! Report whether a page-drawn rounded window frame is safe to show.
use gtk::{gdk::WindowState, prelude::*};
use tauri::{AppHandle, Emitter, Manager, async_runtime::channel};

pub const CORNERS_CHANGED: &str = "window-corners-changed";

/// Without a compositor, transparent corners paint black. Tiled windows touch the screen edge.
fn can_round(composited: bool, state: WindowState) -> bool {
    composited
        && !state.intersects(
            WindowState::TILED
                | WindowState::TOP_TILED
                | WindowState::RIGHT_TILED
                | WindowState::BOTTOM_TILED
                | WindowState::LEFT_TILED
                | WindowState::MAXIMIZED
                | WindowState::FULLSCREEN,
        )
}

fn window(app: &AppHandle) -> Option<gtk::ApplicationWindow> {
    app.get_webview_window("main")?.gtk_window().ok()
}

fn current(window: &gtk::ApplicationWindow) -> bool {
    let composited = gtk::gdk::Screen::default().is_some_and(|screen| screen.is_composited());
    let state = window
        .window()
        .map_or(WindowState::empty(), |window| window.state());
    can_round(composited, state)
}

fn emit(app: &AppHandle, rounded: bool) {
    let _ = app.emit(CORNERS_CHANGED, rounded);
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
        let composited = gtk::gdk::Screen::default().is_some_and(|screen| screen.is_composited());
        emit(&app, can_round(composited, event.new_window_state()));
        gtk::glib::Propagation::Proceed
    });
}

#[tauri::command]
pub async fn window_corners_rounded(app: AppHandle) -> Result<bool, String> {
    let (sender, mut receiver) = channel(1);
    let handle = app.clone();
    app.run_on_main_thread(move || {
        let _ = sender.try_send(window(&handle).is_some_and(|window| current(&window)));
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
        assert!(can_round(true, WindowState::FOCUSED));
        assert!(!can_round(false, WindowState::FOCUSED));
        for state in [
            WindowState::MAXIMIZED,
            WindowState::FULLSCREEN,
            WindowState::TILED,
            WindowState::LEFT_TILED | WindowState::FOCUSED,
            WindowState::RIGHT_TILED,
            WindowState::TOP_TILED,
            WindowState::BOTTOM_TILED,
        ] {
            assert!(!can_round(true, state), "{state:?}");
        }
    }
}
