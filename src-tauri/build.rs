fn main() {
    println!("cargo:rerun-if-changed=icons/icon.ico");
    println!("cargo:rerun-if-changed=icons/icon-dev.ico");
    println!("cargo:rerun-if-changed=icons/icon.icns");
    let attributes = if std::env::var("PROFILE").as_deref() == Ok("debug") {
        tauri_build::Attributes::new().windows_attributes(
            tauri_build::WindowsAttributes::new().window_icon_path("icons/icon-dev.ico"),
        )
    } else {
        tauri_build::Attributes::new()
    };
    emit_branch();
    tauri_build::try_build(attributes).expect("failed to run tauri-build");
}

fn emit_branch() {
    let branch = std::process::Command::new("git")
        .args(["branch", "--show-current"])
        .output()
        .ok()
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_string())
        .unwrap_or_default();
    println!("cargo:rustc-env=CONTROL_ROOM_BRANCH={branch}");
    if let Ok(head) = std::process::Command::new("git")
        .args(["rev-parse", "--git-path", "HEAD"])
        .output()
    {
        let path = String::from_utf8_lossy(&head.stdout).trim().to_string();
        if head.status.success() && !path.is_empty() && std::path::Path::new(&path).exists() {
            println!("cargo:rerun-if-changed={path}");
        }
    }
}
