import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { join } from "node:path";

export const mediaFolders = ["docs/public/", "docs/src/assets/", "src/assets/", "src-tauri/icons/"];
export const markdownFolders = ["docs/src/content/docs/"];
export const deliberateAdditions = ["LICENSE"];

const media = /\.(?:png|jpe?g|gif|webp|bmp|mp4|webm|mov|avi|mkv)$/i;
const minimumTermLength = 4;

export function pathProblems(addedPaths, trackedTopLevel) {
  const problems = [];
  for (const path of addedPaths) {
    if (deliberateAdditions.includes(path)) continue;
    const top = path.split("/")[0];
    if (trackedTopLevel && !trackedTopLevel.has(top)) {
      problems.push(
        `${path}: adds the new top-level path "${top}". Lab setups, audits, reviews and scratch output stay outside the repository.`,
      );
    } else if (/\.md$/i.test(path) && !markdownFolders.some((folder) => path.startsWith(folder))) {
      problems.push(
        `${path}: adds a Markdown file. AGENTS.md allows new .md files only when the owner asks; reports and reviews belong in the PR or chat.`,
      );
    } else if (media.test(path) && !mediaFolders.some((folder) => path.startsWith(folder))) {
      problems.push(
        `${path}: adds an image or recording outside ${mediaFolders.join(", ")}. Review captures belong in test-results/ or a scratch folder.`,
      );
    }
  }
  return problems;
}

export function privateTermProblems(addedLines, terms) {
  const problems = [];
  const lowered = terms.map((term) => [term, term.toLowerCase()]);
  for (const { path, line, text } of addedLines) {
    const haystack = text.toLowerCase();
    const found = lowered.find(([, needle]) => haystack.includes(needle));
    if (found) {
      problems.push(
        `${path}:${line}: contains "${found[0]}", which identifies this machine, its lab or its fixture hosts. Use a placeholder such as devbox.example or 203.0.113.10.`,
      );
    }
  }
  return problems;
}

function pathVariants(path) {
  const forward = path.replaceAll("\\", "/");
  const variants = [path, forward, path.replaceAll("\\", "\\\\")];
  const drive = /^([A-Za-z]):\/(.*)$/.exec(forward);
  if (drive) variants.push(`/${drive[1].toLowerCase()}/${drive[2]}`);
  return variants;
}

function envValues(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split(/\r?\n/)
    .map((line) => /^\s*CONTROL_ROOM_[A-Z_]*HOST\s*=\s*["']?([^"'\s#]+)/.exec(line)?.[1])
    .filter(Boolean);
}

function labAddresses(folder) {
  if (!existsSync(folder)) return [];
  const addresses = [];
  for (const name of readdirSync(folder)) {
    if (!/\.(?:md|txt)$/i.test(name)) continue;
    const text = readFileSync(join(folder, name), "utf8");
    if (name === "private-terms.txt") {
      addresses.push(...text.split(/\r?\n/).map((term) => term.trim()));
    } else {
      addresses.push(...(text.match(/\b(?:10|172|192)\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g) ?? []));
    }
  }
  return addresses;
}

export function localPrivateTerms(root, home = homedir(), machine = hostname()) {
  const terms = [
    machine,
    ...pathVariants(home),
    ...envValues(join(root, ".env.local")),
    ...labAddresses(join(home, ".config", "control-room")),
  ];
  return [...new Set(terms.filter((term) => term && term.length >= minimumTermLength))];
}

export function parseAddedLines(diff) {
  const lines = [];
  let path = null;
  let line = 0;
  for (const raw of diff.split("\n")) {
    if (raw.startsWith("+++ ")) {
      path = raw === "+++ /dev/null" ? null : raw.slice(6);
    } else if (raw.startsWith("@@")) {
      line = Number(/\+(\d+)/.exec(raw)?.[1] ?? 0);
    } else if (path && raw.startsWith("+")) {
      lines.push({ path, line, text: raw.slice(1) });
      line += 1;
    } else if (path && !raw.startsWith("-") && !raw.startsWith("\\")) {
      line += 1;
    }
  }
  return lines;
}
