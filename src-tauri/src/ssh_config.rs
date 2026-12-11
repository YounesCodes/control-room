use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
};

use crate::{
    database::{storable_destination, storable_username},
    models::{SshConfigHost, SshConfigHosts},
    platform,
};

const MAX_INCLUDE_DEPTH: usize = 16;
const MAX_FILES_READ: usize = 64;
const MAX_FILE_BYTES: u64 = 1024 * 1024;
const MAX_HOSTS: usize = 2000;

/// Reads the concrete hosts in the user's OpenSSH configuration without
/// running `ssh`, so `Match exec` and `ProxyCommand` lines never execute.
pub fn list_hosts() -> SshConfigHosts {
    let default = platform::ssh_config_path();
    let home = default
        .parent()
        .and_then(Path::parent)
        .map(Path::to_path_buf)
        .unwrap_or_default();
    read_hosts(&configured_path().unwrap_or(default), &home)
}

fn configured_path() -> Option<PathBuf> {
    #[cfg(feature = "desktop-e2e")]
    if let Some(fixture) = crate::e2e::data_directory()
        .ok()
        .map(|directory| directory.join("ssh_config"))
        .filter(|path| path.is_file())
    {
        return Some(fixture);
    }
    #[cfg(any(test, debug_assertions, feature = "desktop-e2e"))]
    if let Some(path) = std::env::var_os("CONTROL_ROOM_TEST_SSH_CONFIG")
        && !path.is_empty()
    {
        return Some(PathBuf::from(path));
    }
    None
}

pub(crate) fn read_hosts(path: &Path, home: &Path) -> SshConfigHosts {
    let mut reader = Reader {
        home: home.to_path_buf(),
        blocks: Vec::new(),
        aliases: Vec::new(),
        patterns: Vec::new(),
        files_read: 0,
    };
    reader.read_file(path, 0, &[]);
    reader.finish()
}

type Condition = Option<Vec<String>>;

struct Block {
    conditions: Vec<Condition>,
    options: Vec<(String, String)>,
}

impl Block {
    fn new(conditions: Vec<Condition>) -> Self {
        Self {
            conditions,
            options: Vec::new(),
        }
    }

    fn applies_to(&self, alias: &str) -> bool {
        conditions_match(&self.conditions, alias)
    }
}

fn conditions_match(conditions: &[Condition], alias: &str) -> bool {
    conditions.iter().all(|condition| {
        condition
            .as_deref()
            .is_some_and(|patterns| patterns_match(patterns, alias))
    })
}

fn patterns_match(patterns: &[String], alias: &str) -> bool {
    let mut matched = false;
    for pattern in patterns {
        if let Some(negated) = pattern.strip_prefix('!') {
            if wildcard_match(negated, alias) {
                return false;
            }
        } else if wildcard_match(pattern, alias) {
            matched = true;
        }
    }
    matched
}

struct Reader {
    home: PathBuf,
    blocks: Vec<Block>,
    aliases: Vec<String>,
    patterns: Vec<String>,
    files_read: usize,
}

impl Reader {
    fn read_file(&mut self, path: &Path, depth: usize, outer: &[Condition]) {
        if depth > MAX_INCLUDE_DEPTH || self.files_read >= MAX_FILES_READ {
            return;
        }
        let Ok(metadata) = fs::metadata(path) else {
            return;
        };
        if !metadata.is_file() || metadata.len() > MAX_FILE_BYTES {
            return;
        }
        let Ok(bytes) = fs::read(path) else {
            return;
        };
        self.files_read += 1;
        let text = String::from_utf8_lossy(&bytes);
        self.blocks.push(Block::new(outer.to_vec()));
        for line in text.lines() {
            let Some((keyword, arguments)) = split_line(line) else {
                continue;
            };
            match keyword.as_str() {
                "host" => self.start_host(outer, arguments),
                "match" => self.blocks.push(Block::new(with(outer, None))),
                "include" => {
                    let scope = self
                        .blocks
                        .last()
                        .map(|block| block.conditions.clone())
                        .unwrap_or_default();
                    for argument in arguments {
                        for included in self.include_paths(&argument) {
                            self.read_file(&included, depth + 1, &scope);
                        }
                    }
                    self.blocks.push(Block::new(scope));
                }
                _ => {
                    if let (Some(value), Some(block)) =
                        (arguments.into_iter().next(), self.blocks.last_mut())
                    {
                        block.options.push((keyword, value));
                    }
                }
            }
        }
    }

    fn start_host(&mut self, outer: &[Condition], patterns: Vec<String>) {
        for pattern in &patterns {
            if pattern.starts_with('!') {
                continue;
            }
            if pattern.contains(['*', '?']) {
                if !self.patterns.contains(pattern) {
                    self.patterns.push(pattern.clone());
                }
            } else if storable_destination(pattern)
                && conditions_match(outer, pattern)
                && self.aliases.len() < MAX_HOSTS
                && !self
                    .aliases
                    .iter()
                    .any(|alias| alias.eq_ignore_ascii_case(pattern))
            {
                self.aliases.push(pattern.clone());
            }
        }
        self.blocks.push(Block::new(with(outer, Some(patterns))));
    }

    fn include_paths(&self, argument: &str) -> Vec<PathBuf> {
        let expanded = if let Some(rest) = argument
            .strip_prefix("~/")
            .or_else(|| argument.strip_prefix("~\\"))
        {
            self.home.join(rest)
        } else {
            PathBuf::from(argument)
        };
        let path = if expanded.is_absolute() {
            expanded
        } else {
            self.home.join(".ssh").join(expanded)
        };
        let Some(name) = path
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
        else {
            return Vec::new();
        };
        if !name.contains(['*', '?']) {
            return vec![path];
        }
        let Some(folder) = path.parent() else {
            return Vec::new();
        };
        let Ok(entries) = fs::read_dir(folder) else {
            return Vec::new();
        };
        let mut matches: Vec<PathBuf> = entries
            .filter_map(Result::ok)
            .filter(|entry| wildcard_match_exact(&name, &entry.file_name().to_string_lossy()))
            .map(|entry| entry.path())
            .collect();
        matches.sort();
        matches
    }

    fn finish(self) -> SshConfigHosts {
        let hosts = self
            .aliases
            .iter()
            .map(|alias| {
                let mut seen = HashSet::new();
                let mut host = SshConfigHost {
                    alias: alias.clone(),
                    host_name: None,
                    user: None,
                    port: None,
                    proxy_jump: None,
                };
                for block in self.blocks.iter().filter(|block| block.applies_to(alias)) {
                    for (keyword, value) in &block.options {
                        if !seen.insert(keyword.as_str()) {
                            continue;
                        }
                        match keyword.as_str() {
                            "hostname" => host.host_name = Some(expand_host_name(value, alias)),
                            "user" => host.user = storable_username(value).then(|| value.clone()),
                            "port" => host.port = value.parse().ok().filter(|port| *port > 0),
                            "proxyjump" => {
                                host.proxy_jump =
                                    (!value.eq_ignore_ascii_case("none")).then(|| value.clone());
                            }
                            _ => {}
                        }
                    }
                }
                host
            })
            .collect();
        SshConfigHosts {
            hosts,
            skipped_patterns: self.patterns,
        }
    }
}

fn with(outer: &[Condition], condition: Condition) -> Vec<Condition> {
    let mut conditions = outer.to_vec();
    conditions.push(condition);
    conditions
}

fn split_line(line: &str) -> Option<(String, Vec<String>)> {
    let line = line.trim();
    if line.is_empty() || line.starts_with('#') {
        return None;
    }
    let end = line
        .find(|character: char| character.is_whitespace() || character == '=')
        .unwrap_or(line.len());
    let keyword = line[..end].to_ascii_lowercase();
    let mut rest = line[end..].trim_start();
    if let Some(after_equals) = rest.strip_prefix('=') {
        rest = after_equals.trim_start();
    }
    Some((keyword, arguments(rest)))
}

fn arguments(text: &str) -> Vec<String> {
    let mut arguments = Vec::new();
    let mut current = String::new();
    let mut quoted = false;
    let mut started = false;
    for character in text.chars() {
        match character {
            '"' => {
                quoted = !quoted;
                started = true;
            }
            '#' if !quoted && !started => break,
            character if character.is_whitespace() && !quoted => {
                if started {
                    arguments.push(std::mem::take(&mut current));
                    started = false;
                }
            }
            character => {
                current.push(character);
                started = true;
            }
        }
    }
    if started {
        arguments.push(current);
    }
    arguments
}

fn expand_host_name(value: &str, alias: &str) -> String {
    let mut expanded = String::new();
    let mut characters = value.chars();
    while let Some(character) = characters.next() {
        if character != '%' {
            expanded.push(character);
            continue;
        }
        match characters.next() {
            Some('h') => expanded.push_str(alias),
            Some('%') => expanded.push('%'),
            Some(other) => {
                expanded.push('%');
                expanded.push(other);
            }
            None => expanded.push('%'),
        }
    }
    expanded
}

fn wildcard_match(pattern: &str, value: &str) -> bool {
    wildcard_match_exact(&pattern.to_lowercase(), &value.to_lowercase())
}

fn wildcard_match_exact(pattern: &str, value: &str) -> bool {
    let pattern: Vec<char> = pattern.chars().collect();
    let value: Vec<char> = value.chars().collect();
    let (mut p, mut v) = (0, 0);
    let mut star: Option<(usize, usize)> = None;
    while v < value.len() {
        if p < pattern.len() && (pattern[p] == '?' || pattern[p] == value[v]) {
            p += 1;
            v += 1;
        } else if p < pattern.len() && pattern[p] == '*' {
            star = Some((p, v));
            p += 1;
        } else if let Some((star_p, star_v)) = star {
            p = star_p + 1;
            v = star_v + 1;
            star = Some((star_p, star_v + 1));
        } else {
            return false;
        }
    }
    pattern[p..].iter().all(|character| *character == '*')
}

#[cfg(test)]
mod tests;
