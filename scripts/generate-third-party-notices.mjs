import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const NOTICES_PATH = "src-tauri/THIRD-PARTY-NOTICES.txt";
export const SHIPPED_TARGETS = [
  "x86_64-pc-windows-msvc",
  "x86_64-unknown-linux-gnu",
  "aarch64-apple-darwin",
  "x86_64-apple-darwin",
];

const licenseFileName = /^(?:licen[cs]e|copying|copyright|notice|unlicense)(?!.*\.spdx$)/i;
const rule = "=".repeat(80);

const standardTexts = {
  MIT: (holder) => `Copyright (c) ${holder}

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`,
  "BSD-3-Clause": (holder) => `Copyright (c) ${holder}

Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its contributors
   may be used to endorse or promote products derived from this software without
   specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON
ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`,
};

export function normalizeText(text) {
  return text
    .replace(/^\u{FEFF}/u, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/^\n+|\n+$/g, "");
}

export function shippedCrateIds(metadata) {
  const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
  const shipped = new Set();
  const pending = [metadata.resolve.root];
  while (pending.length) {
    const id = pending.pop();
    if (shipped.has(id)) continue;
    shipped.add(id);
    for (const dep of nodes.get(id).deps) {
      if (dep.dep_kinds.some((kind) => kind.kind === null)) pending.push(dep.pkg);
    }
  }
  shipped.delete(metadata.resolve.root);
  return shipped;
}

export function fallbackText({ name, license, holders, repository }) {
  const holder = holders.length ? holders.join(", ") : `the ${name} authors`;
  const options = license.split(/\s+OR\s+|\//).map((option) => option.trim());
  const standard = ["MIT", "BSD-3-Clause"].find((id) => options.includes(id));
  if (standard) return standardTexts[standard](holder);
  if (options.includes("MPL-2.0") && repository) {
    return `${name} is licensed under the Mozilla Public License, version 2.0.
Its source code is available at ${repository}.
The license text is available at https://mozilla.org/MPL/2.0/.`;
  }
  throw new Error(`${name} (${license}) ships no license file and has no known fallback text`);
}

export function readLicenseTexts(folder, extraFile) {
  const names = readdirSync(folder).filter((name) => licenseFileName.test(name));
  if (extraFile && !names.includes(extraFile)) names.push(extraFile);
  return names
    .sort()
    .filter((name) => statSync(join(folder, name)).isFile())
    .map((name) => normalizeText(readFileSync(join(folder, name), "utf8")))
    .filter(Boolean);
}

function componentTexts(component, folder, extraFile) {
  const texts = readLicenseTexts(folder, extraFile);
  return texts.length ? texts : [normalizeText(fallbackText(component))];
}

function cargoMetadata(root, target) {
  return JSON.parse(
    execFileSync(
      "cargo",
      [
        "metadata",
        "--format-version",
        "1",
        "--locked",
        "--filter-platform",
        target,
        "--manifest-path",
        join(root, "src-tauri", "Cargo.toml"),
      ],
      { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
    ),
  );
}

export function rustComponents(root, targets = SHIPPED_TARGETS) {
  const packages = new Map();
  for (const target of targets) {
    const metadata = cargoMetadata(root, target);
    const byId = new Map(metadata.packages.map((pkg) => [pkg.id, pkg]));
    for (const id of shippedCrateIds(metadata)) packages.set(id, byId.get(id));
  }
  return [...packages.values()].map((pkg) => {
    const component = {
      name: pkg.name,
      license: pkg.license ?? `see ${pkg.license_file}`,
      holders: pkg.authors ?? [],
      repository: pkg.repository,
    };
    return {
      ...component,
      texts: componentTexts(component, dirname(pkg.manifest_path), pkg.license_file),
    };
  });
}

function npmHolders(manifest) {
  const people = manifest.authors ?? (manifest.author ? [manifest.author] : []);
  return people.map((person) => (typeof person === "string" ? person : person.name));
}

export function npmComponents(root) {
  const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
  return (
    Object.entries(lock.packages)
      // npm never marks links as dev; the linked folder has its own entry, which it does mark.
      .filter(([path, entry]) => path && !entry.dev && !entry.devOptional && !entry.link)
      .map(([path, entry]) => {
        const folder = join(root, path);
        const manifest = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
        const repository = manifest.repository?.url ?? manifest.repository;
        const component = {
          name: path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length),
          license: entry.license ?? manifest.license,
          holders: npmHolders(manifest),
          repository,
        };
        return { ...component, texts: componentTexts(component, folder) };
      })
  );
}

function renderSection(title, components) {
  const groups = new Map();
  for (const component of components) {
    const label = `${component.name} (${component.license})`;
    for (const text of component.texts) {
      if (!groups.has(text)) groups.set(text, new Set());
      groups.get(text).add(label);
    }
  }
  const blocks = [...groups]
    .map(([text, labels]) => ({ text, labels: [...labels].sort() }))
    .sort((a, b) => a.labels[0].localeCompare(b.labels[0], "en") || a.text.localeCompare(b.text));
  return [
    `${rule}\n${title}\n${rule}`,
    ...blocks.map(({ text, labels }) => `${"-".repeat(80)}\n${labels.join("\n")}\n\n${text}`),
  ].join("\n\n");
}

export function renderNotices({ rust, npm }) {
  return `Control Room third-party notices

Control Room includes the open source components listed below. Each entry names
the components and licenses that share a license text, followed by that text.

${renderSection("Rust crates", rust)}

${renderSection("npm packages", npm)}
`;
}

function main(args) {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const notices = renderNotices({ rust: rustComponents(root), npm: npmComponents(root) });
  const path = join(root, NOTICES_PATH);
  if (args.includes("--check")) {
    if (readFileSync(path, "utf8") !== notices) {
      console.error(
        `${NOTICES_PATH} does not match the shipped dependencies. Run npm run generate:notices and commit the result.`,
      );
      process.exit(1);
    }
    console.log(`${NOTICES_PATH} is up to date.`);
    return;
  }
  writeFileSync(path, notices);
  console.log(`Wrote ${NOTICES_PATH}.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2));
}
