use super::*;

const ESTIMATE_ENTRY_LIMIT: usize = 25_000;
const ESTIMATE_TIME_LIMIT: Duration = Duration::from_secs(3);
const NEW_FOLDER_PERMISSIONS: u32 = 0o700;

#[derive(Debug)]
pub(super) struct LocalTree {
    pub directories: Vec<String>,
    pub files: Vec<(PathBuf, String, u64)>,
    pub skipped: Vec<String>,
    pub total_bytes: u64,
}

pub(super) fn collect_local_tree(root: &Path, cancel: &AtomicBool) -> io::Result<LocalTree> {
    let mut directories = Vec::new();
    let mut files = Vec::new();
    let mut skipped = Vec::new();
    let mut total_bytes = 0_u64;
    let mut stack = vec![(root.to_path_buf(), String::new())];

    while let Some((dir, relative_dir)) = stack.pop() {
        check_cancel(cancel)?;
        let mut entries: Vec<_> = fs::read_dir(&dir)?.collect::<io::Result<Vec<_>>>()?;
        entries.sort_by_key(|entry| entry.file_name());
        let mut child_dirs = Vec::new();
        for entry in entries {
            check_cancel(cancel)?;
            let raw_name = entry.file_name();
            let Some(name) = raw_name.to_str() else {
                skipped.push(raw_name.to_string_lossy().into_owned());
                continue;
            };
            if name.is_empty() || matches!(name, "." | "..") {
                continue;
            }
            let relative = if relative_dir.is_empty() {
                name.to_owned()
            } else {
                format!("{relative_dir}/{name}")
            };
            let path = entry.path();
            let metadata = fs::symlink_metadata(&path)?;
            if metadata.file_type().is_symlink() {
                skipped.push(relative);
                continue;
            }
            if metadata.is_dir() {
                directories.push(relative.clone());
                child_dirs.push((path, relative));
            } else if metadata.is_file() {
                let len = metadata.len();
                total_bytes = total_bytes.saturating_add(len);
                files.push((path, relative, len));
            } else {
                skipped.push(relative);
            }
        }
        for child in child_dirs.into_iter().rev() {
            stack.push(child);
        }
    }

    skipped.sort();
    Ok(LocalTree {
        directories,
        files,
        skipped,
        total_bytes,
    })
}

pub(super) fn estimate_local_paths(
    local_paths: &[PathBuf],
    remote_path: &str,
) -> io::Result<TransferEstimate> {
    let start = Instant::now();
    let mut total_bytes = 0_u64;
    let mut file_count = 0_u64;
    let mut folder_count = 0_u64;
    let mut seen_entries = 0_usize;
    let mut incomplete = false;
    let mut incomplete_reason: Option<String> = None;
    let mut entries = Vec::with_capacity(local_paths.len());

    for path in local_paths {
        let name = path
            .file_name()
            .and_then(|value| value.to_str())
            .map(str::to_owned)
            .unwrap_or_else(|| path.to_string_lossy().into_owned());
        let metadata = match fs::symlink_metadata(path) {
            Ok(meta) => meta,
            Err(error) => {
                incomplete = true;
                incomplete_reason.get_or_insert_with(|| error.to_string());
                entries.push(EstimatedEntry {
                    local_path: path.to_string_lossy().into_owned(),
                    name,
                    folder: false,
                });
                continue;
            }
        };
        if metadata.is_dir() {
            entries.push(EstimatedEntry {
                local_path: path.to_string_lossy().into_owned(),
                name,
                folder: true,
            });
            let mut stack = vec![path.clone()];
            while let Some(current) = stack.pop() {
                if start.elapsed() >= ESTIMATE_TIME_LIMIT || seen_entries >= ESTIMATE_ENTRY_LIMIT {
                    incomplete = true;
                    incomplete_reason.get_or_insert_with(|| {
                        "This folder is very large, so counting stopped early.".into()
                    });
                    break;
                }
                let read = match fs::read_dir(&current) {
                    Ok(iter) => iter,
                    Err(error) => {
                        incomplete = true;
                        incomplete_reason.get_or_insert_with(|| error.to_string());
                        continue;
                    }
                };
                for item in read {
                    if start.elapsed() >= ESTIMATE_TIME_LIMIT
                        || seen_entries >= ESTIMATE_ENTRY_LIMIT
                    {
                        incomplete = true;
                        incomplete_reason.get_or_insert_with(|| {
                            "This folder is very large, so counting stopped early.".into()
                        });
                        break;
                    }
                    let Ok(item) = item else {
                        incomplete = true;
                        incomplete_reason.get_or_insert_with(|| {
                            "Some entries could not be inspected before transfer.".into()
                        });
                        continue;
                    };
                    seen_entries += 1;
                    let Ok(meta) = fs::symlink_metadata(item.path()) else {
                        incomplete = true;
                        incomplete_reason.get_or_insert_with(|| {
                            "Some entries could not be inspected before transfer.".into()
                        });
                        continue;
                    };
                    if meta.file_type().is_symlink() {
                        continue;
                    }
                    if meta.is_dir() {
                        folder_count += 1;
                        stack.push(item.path());
                    } else if meta.is_file() {
                        file_count += 1;
                        total_bytes = total_bytes.saturating_add(meta.len());
                    }
                }
            }
        } else {
            entries.push(EstimatedEntry {
                local_path: path.to_string_lossy().into_owned(),
                name,
                folder: false,
            });
            file_count += 1;
            total_bytes = total_bytes.saturating_add(metadata.len());
        }
    }

    let (kind, name, source_path) = if entries.len() == 1 {
        let single = &entries[0];
        (
            if single.folder { "folder" } else { "file" },
            single.name.clone(),
            single.local_path.clone(),
        )
    } else {
        let first_parent = local_paths
            .first()
            .and_then(|path| path.parent())
            .map(|parent| parent.to_string_lossy().into_owned())
            .unwrap_or_default();
        ("batch", format!("{} items", entries.len()), first_parent)
    };

    Ok(TransferEstimate {
        kind,
        name,
        source_path,
        destination_path: remote_path.to_owned(),
        total_bytes: Some(total_bytes),
        file_count: Some(file_count),
        folder_count: if entries.iter().any(|entry| entry.folder) {
            Some(folder_count)
        } else {
            None
        },
        incomplete,
        incomplete_reason,
        entries,
    })
}

fn remote_join_relative(root: &str, relative: &str) -> io::Result<String> {
    let mut current = root.to_owned();
    for segment in relative.split('/').filter(|part| !part.is_empty()) {
        current = remote_child(&current, segment)?;
    }
    Ok(current)
}

fn sftp_mkdir(client: &mut Sftp, path: &str) -> io::Result<()> {
    let mut body = string(path.as_bytes());
    body.extend(ATTRIBUTE_PERMISSIONS.to_be_bytes());
    body.extend(NEW_FOLDER_PERMISSIONS.to_be_bytes());
    client.status(sftp::MKDIR, &body)
}

fn ensure_remote_dir(client: &mut Sftp, path: &str, allow_existing: bool) -> io::Result<()> {
    if allow_existing {
        match client.request(sftp::LSTAT, &string(path.as_bytes()), ATTRS) {
            Ok(mut attrs) => {
                let mode = attrs.attributes()?.1;
                if mode & TYPE_MASK != DIRECTORY {
                    return Err(io::Error::other(
                        "A non-folder item with that name already exists on the host.",
                    ));
                }
                return Ok(());
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => return Err(error),
        }
    }
    sftp_mkdir(client, path)
}

fn is_fatal_sftp_error(error: &io::Error) -> bool {
    matches!(
        error.kind(),
        io::ErrorKind::Interrupted
            | io::ErrorKind::BrokenPipe
            | io::ErrorKind::UnexpectedEof
            | io::ErrorKind::ConnectionReset
            | io::ErrorKind::ConnectionAborted
    )
}

pub(super) fn upload_folder(
    client: &mut Sftp,
    spec: &Transfer,
    meter: &mut Meter<'_>,
) -> io::Result<TransferReport> {
    let metadata = fs::symlink_metadata(&spec.local_path)?;
    if metadata.file_type().is_symlink() || !metadata.is_dir() {
        return Err(io::Error::other("Choose a local folder to upload."));
    }
    let name = spec
        .local_path
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(bad_path)?;
    let parent = if spec.remote_path == "." {
        resolve_folder(client, ".")?
    } else {
        remote_path(&spec.remote_path)?
    };
    let remote_root = remote_child(&parent, name)?;

    let root_exists = match client.request(sftp::LSTAT, &string(remote_root.as_bytes()), ATTRS) {
        Ok(mut attrs) => {
            let mode = attrs.attributes()?.1;
            if mode & TYPE_MASK != DIRECTORY {
                return Err(io::Error::other(
                    "A file with that name already exists on the host.",
                ));
            }
            if !spec.replace {
                return Ok(TransferReport::from(Outcome::Exists));
            }
            true
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => false,
        Err(error) => return Err(error),
    };

    let tree = collect_local_tree(&spec.local_path, meter.cancel)?;
    let total_files = tree.files.len() as u64;
    let total_bytes = tree.total_bytes;

    if !root_exists {
        sftp_mkdir(client, &remote_root)?;
    }

    meter.update_detail(0, Some(total_bytes), None, Some(0), Some(total_files))?;

    let mut failed = Vec::new();
    let mut failed_dirs = Vec::new();
    for relative_dir in &tree.directories {
        check_cancel(meter.cancel)?;
        if failed_dirs
            .iter()
            .any(|prefix: &String| relative_dir.starts_with(&format!("{prefix}/")))
        {
            continue;
        }
        match remote_join_relative(&remote_root, relative_dir)
            .and_then(|remote_dir| ensure_remote_dir(client, &remote_dir, root_exists))
        {
            Ok(()) => {}
            Err(error) if is_fatal_sftp_error(&error) => return Err(error),
            Err(error) => {
                failed_dirs.push(relative_dir.clone());
                failed.push(TransferFailure {
                    path: relative_dir.clone(),
                    error: error.to_string(),
                });
            }
        }
    }

    let mut uploaded_bytes = 0_u64;
    let mut completed_files = 0_u64;
    for (local_file, relative_path, file_size) in &tree.files {
        check_cancel(meter.cancel)?;
        if failed_dirs
            .iter()
            .any(|prefix: &String| relative_path.starts_with(&format!("{prefix}/")))
        {
            failed.push(TransferFailure {
                path: relative_path.clone(),
                error: "Parent folder could not be created on the host.".into(),
            });
            continue;
        }
        let (remote_dir, file_name) = match relative_path.rsplit_once('/') {
            Some((dir, name)) => (remote_join_relative(&remote_root, dir), name),
            None => (Ok(remote_root.clone()), relative_path.as_str()),
        };
        let result = remote_dir.and_then(|dir| {
            upload_file_into(
                client,
                local_file,
                &dir,
                file_name,
                spec.replace,
                |written, _| {
                    meter.update_detail(
                        uploaded_bytes.saturating_add(written),
                        Some(total_bytes),
                        Some(relative_path.as_str()),
                        Some(completed_files),
                        Some(total_files),
                    )
                },
            )
        });
        match result {
            Ok(Outcome::Complete) => {
                uploaded_bytes = uploaded_bytes.saturating_add(*file_size);
                completed_files += 1;
            }
            Ok(Outcome::Exists) => {
                failed.push(TransferFailure {
                    path: relative_path.clone(),
                    error: "File already exists on the host.".into(),
                });
            }
            Err(error) if error.kind() == io::ErrorKind::Interrupted => return Err(error),
            Err(error) if is_fatal_sftp_error(&error) => {
                failed.push(TransferFailure {
                    path: relative_path.clone(),
                    error: error.to_string(),
                });
                return Ok(TransferReport {
                    outcome: Outcome::Complete,
                    skipped: tree.skipped,
                    failed,
                    completed_files: Some(completed_files),
                    total_files: Some(total_files),
                });
            }
            Err(error) => {
                failed.push(TransferFailure {
                    path: relative_path.clone(),
                    error: error.to_string(),
                });
            }
        }
    }

    meter.update_detail(
        uploaded_bytes,
        Some(total_bytes),
        None,
        Some(completed_files),
        Some(total_files),
    )?;

    Ok(TransferReport {
        outcome: Outcome::Complete,
        skipped: tree.skipped,
        failed,
        completed_files: Some(completed_files),
        total_files: Some(total_files),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collects_nested_directories_files_and_total_bytes() {
        let root = tempfile::tempdir().unwrap();
        fs::create_dir_all(root.path().join("src/nested")).unwrap();
        fs::create_dir_all(root.path().join("empty")).unwrap();
        fs::write(root.path().join("README.txt"), "hello").unwrap();
        fs::write(root.path().join("src/nested/app.ts"), "export {};\n").unwrap();

        let cancel = AtomicBool::new(false);
        let tree = collect_local_tree(root.path(), &cancel).unwrap();
        assert_eq!(tree.directories, vec!["empty", "src", "src/nested"]);
        assert_eq!(
            tree.files
                .iter()
                .map(|(_, rel, size)| (rel.as_str(), *size))
                .collect::<Vec<_>>(),
            vec![("README.txt", 5), ("src/nested/app.ts", 11)]
        );
        assert_eq!(tree.total_bytes, 16);
        assert!(tree.skipped.is_empty());
    }

    #[test]
    fn cancels_local_tree_walk_when_flag_is_set() {
        let root = tempfile::tempdir().unwrap();
        fs::write(root.path().join("a.txt"), "1").unwrap();
        let cancel = AtomicBool::new(true);
        let error = collect_local_tree(root.path(), &cancel).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::Interrupted);
    }

    #[test]
    fn estimates_local_folder_and_single_file_accurately() {
        let root = tempfile::tempdir().unwrap();
        let project = root.path().join("project");
        fs::create_dir_all(project.join("sub/deep")).unwrap();
        fs::write(project.join("a.bin"), vec![1_u8; 400]).unwrap();
        fs::write(project.join("sub/b.bin"), vec![2_u8; 600]).unwrap();

        let folder_estimate =
            estimate_local_paths(std::slice::from_ref(&project), "/srv/deploy").unwrap();
        assert_eq!(folder_estimate.kind, "folder");
        assert_eq!(folder_estimate.name, "project");
        assert_eq!(folder_estimate.destination_path, "/srv/deploy");
        assert_eq!(folder_estimate.total_bytes, Some(1000));
        assert_eq!(folder_estimate.file_count, Some(2));
        assert_eq!(folder_estimate.folder_count, Some(2));
        assert!(!folder_estimate.incomplete);
        assert_eq!(folder_estimate.entries.len(), 1);
        assert!(folder_estimate.entries[0].folder);

        let file_path = project.join("a.bin");
        let file_estimate =
            estimate_local_paths(std::slice::from_ref(&file_path), "/srv/deploy").unwrap();
        assert_eq!(file_estimate.kind, "file");
        assert_eq!(file_estimate.name, "a.bin");
        assert_eq!(file_estimate.total_bytes, Some(400));
        assert_eq!(file_estimate.file_count, Some(1));
        assert_eq!(file_estimate.folder_count, None);
        assert!(!file_estimate.entries[0].folder);
    }
}
