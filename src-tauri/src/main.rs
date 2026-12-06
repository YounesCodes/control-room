#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if let Some(code) = control_room_lib::askpass::run_helper_if_requested() {
        std::process::exit(code);
    }
    control_room_lib::run();
}
