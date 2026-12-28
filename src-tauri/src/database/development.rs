use std::{
    fs,
    path::{Path, PathBuf},
};

use rusqlite::{Connection, OpenFlags};

use super::migrations::LATEST_SCHEMA_VERSION;

const DATABASE_FILE: &str = "control-room.db";
const SCHEMA_DIRECTORY_PREFIX: &str = "schema-";

pub(crate) fn schema_scoped_development_database(directory: &Path) -> Result<PathBuf, String> {
    let target = schema_database(directory, LATEST_SCHEMA_VERSION);
    if target.exists() {
        return Ok(target);
    }
    if let Some(source) = newest_migratable_copy(directory) {
        let parent = target.parent().expect("schema databases live in a folder");
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        copy_database(&source, &target)?;
    }
    Ok(target)
}

fn schema_database(directory: &Path, version: i64) -> PathBuf {
    directory
        .join(format!("{SCHEMA_DIRECTORY_PREFIX}{version}"))
        .join(DATABASE_FILE)
}

fn newest_migratable_copy(directory: &Path) -> Option<PathBuf> {
    let mut candidates: Vec<(i64, bool, PathBuf)> = Vec::new();
    if let Ok(entries) = fs::read_dir(directory) {
        for entry in entries.flatten() {
            let path = entry.path().join(DATABASE_FILE);
            let named_version = entry
                .file_name()
                .to_str()
                .and_then(|name| name.strip_prefix(SCHEMA_DIRECTORY_PREFIX))
                .and_then(|version| version.parse::<i64>().ok());
            if let Some(version) = named_version.and(schema_version(&path))
                && version <= LATEST_SCHEMA_VERSION
            {
                candidates.push((version, true, path));
            }
        }
    }
    let shared = directory.join(DATABASE_FILE);
    if let Some(version) = schema_version(&shared)
        && version <= LATEST_SCHEMA_VERSION
    {
        candidates.push((version, false, shared));
    }
    candidates
        .into_iter()
        .max_by_key(|(version, scoped, _)| (*version, *scoped))
        .map(|(_, _, path)| path)
}

fn schema_version(path: &Path) -> Option<i64> {
    if !path.is_file() {
        return None;
    }
    Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .ok()?
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .ok()
}

fn copy_database(source: &Path, target: &Path) -> Result<(), String> {
    let target = target
        .to_str()
        .ok_or_else(|| "The development database path is not valid UTF-8".to_string())?;
    Connection::open_with_flags(source, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|error| error.to_string())?
        .execute("VACUUM INTO ?1", [target])
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::Database;
    use crate::models::SavedConnectionInput;

    fn input(name: &str) -> SavedConnectionInput {
        SavedConnectionInput {
            display_name: name.into(),
            destination: "devbox.example".into(),
            username: Some("tester".into()),
            port: None,
            identity_file: None,
            history_enabled: false,
            sudo_enabled: false,
            icon: None,
            group_id: None,
            tag_names: Vec::new(),
        }
    }

    fn saved_names(path: &Path) -> Vec<String> {
        Database::open(path)
            .unwrap()
            .list_connections()
            .unwrap()
            .into_iter()
            .map(|saved| saved.display_name)
            .collect()
    }

    fn labelled_file(path: &Path, version: i64) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        Connection::open(path)
            .unwrap()
            .execute_batch(&format!("PRAGMA user_version = {version};"))
            .unwrap();
    }

    #[test]
    fn starts_empty_when_no_development_database_exists() {
        let directory = tempfile::tempdir().unwrap();
        let path = schema_scoped_development_database(directory.path()).unwrap();
        assert_eq!(
            path,
            schema_database(directory.path(), LATEST_SCHEMA_VERSION)
        );
        assert!(saved_names(&path).is_empty());
    }

    #[test]
    fn carries_saved_hosts_over_from_the_shared_development_database() {
        let directory = tempfile::tempdir().unwrap();
        let shared = directory.path().join(DATABASE_FILE);
        Database::open(&shared)
            .unwrap()
            .create_connection(input("devbox"))
            .unwrap();

        let path = schema_scoped_development_database(directory.path()).unwrap();
        assert_eq!(saved_names(&path), ["devbox"]);
        assert!(shared.exists());
    }

    #[test]
    fn starts_even_when_another_branch_left_a_newer_schema() {
        let directory = tempfile::tempdir().unwrap();
        labelled_file(
            &schema_database(directory.path(), LATEST_SCHEMA_VERSION + 1),
            LATEST_SCHEMA_VERSION + 1,
        );
        labelled_file(
            &directory.path().join(DATABASE_FILE),
            LATEST_SCHEMA_VERSION + 1,
        );

        let path = schema_scoped_development_database(directory.path()).unwrap();
        let database = Database::open(&path)
            .expect("a newer schema from another branch must not stop this build");
        assert!(database.list_connections().unwrap().is_empty());
    }

    #[test]
    fn seeds_from_the_newest_copy_this_build_can_migrate() {
        let directory = tempfile::tempdir().unwrap();
        let older = schema_database(directory.path(), 1);
        let newest = schema_database(directory.path(), LATEST_SCHEMA_VERSION - 1);
        let too_new = schema_database(directory.path(), LATEST_SCHEMA_VERSION + 3);
        let unlabelled = directory.path().join("schema-notes").join(DATABASE_FILE);
        labelled_file(&older, 1);
        labelled_file(&newest, LATEST_SCHEMA_VERSION - 1);
        labelled_file(&too_new, LATEST_SCHEMA_VERSION + 3);
        labelled_file(&unlabelled, LATEST_SCHEMA_VERSION - 1);
        labelled_file(
            &directory.path().join(DATABASE_FILE),
            LATEST_SCHEMA_VERSION - 1,
        );

        assert_eq!(newest_migratable_copy(directory.path()), Some(newest));
    }

    #[test]
    fn keeps_using_this_versions_copy_once_it_exists() {
        let directory = tempfile::tempdir().unwrap();
        let first = schema_scoped_development_database(directory.path()).unwrap();
        Database::open(&first)
            .unwrap()
            .create_connection(input("kept"))
            .unwrap();
        Database::open(&directory.path().join(DATABASE_FILE))
            .unwrap()
            .create_connection(input("shared"))
            .unwrap();

        let second = schema_scoped_development_database(directory.path()).unwrap();
        assert_eq!(first, second);
        assert_eq!(saved_names(&second), ["kept"]);
    }
}
