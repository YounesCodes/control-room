import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const GLIBC_FLOOR = "2.35";
export const INSTALLED_NOTICES = "usr/lib/Control Room/THIRD-PARTY-NOTICES.txt";

export function compareVersions(left, right) {
  const a = left.split(".").map(Number);
  const b = right.split(".").map(Number);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference) return Math.sign(difference);
  }
  return 0;
}

export function newestGlibc(dynamicSymbols) {
  const versions = [...dynamicSymbols.matchAll(/\bGLIBC_(\d+(?:\.\d+)+)\b/g)].map(
    ([, version]) => version,
  );
  assert.ok(versions.length, "The binary has no versioned glibc symbols");
  return versions.reduce((newest, version) =>
    compareVersions(version, newest) > 0 ? version : newest,
  );
}

export function missingRequirements(requires, expected) {
  const declared = new Set(
    requires
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  );
  return expected.filter((requirement) => !declared.has(requirement));
}

export function listsNotices(listing) {
  return listing.split("\n").some((line) => {
    const entry = line.trimEnd();
    return (
      entry.endsWith(INSTALLED_NOTICES) &&
      /(?:^|\s)\.?\/?$/.test(entry.slice(0, -INSTALLED_NOTICES.length))
    );
  });
}

function onePackage(release, format) {
  const folder = join(release, "bundle", format);
  const packages = readdirSync(folder).filter((name) => name.endsWith(`.${format}`));
  assert.equal(packages.length, 1, `Expected one ${format} package, found: ${packages.join(", ")}`);
  return { name: packages[0], path: join(folder, packages[0]) };
}

function rpmRequirements(root) {
  const config = JSON.parse(readFileSync(join(root, "src-tauri", "tauri.linux.conf.json"), "utf8"));
  const depends = config.bundle?.linux?.rpm?.depends;
  assert.ok(Array.isArray(depends) && depends.length, "tauri.linux.conf.json lists no RPM depends");
  return depends;
}

function main(release) {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const symbols = execFileSync("objdump", ["-T", join(release, "control-room")], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const newest = newestGlibc(symbols);
  assert.ok(
    compareVersions(newest, GLIBC_FLOOR) <= 0,
    `control-room needs glibc ${newest}, newer than the supported floor ${GLIBC_FLOOR}`,
  );

  const rpm = onePackage(release, "rpm");
  const requires = execFileSync("rpm", ["-qpR", rpm.path], { encoding: "utf8" });
  const missing = missingRequirements(requires, rpmRequirements(root));
  assert.deepEqual(missing, [], `${rpm.name} does not require: ${missing.join(", ")}`);

  const deb = onePackage(release, "deb");
  const listings = [
    [rpm.name, execFileSync("rpm", ["-qpl", rpm.path], { encoding: "utf8" })],
    [deb.name, execFileSync("dpkg-deb", ["--contents", deb.path], { encoding: "utf8" })],
  ];
  for (const [name, listing] of listings) {
    assert.ok(listsNotices(listing), `${name} does not install /${INSTALLED_NOTICES}`);
  }

  console.log(
    `control-room needs glibc ${newest} or newer; ${rpm.name} declares its requirements; both packages install the third-party notices.`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const release = process.argv[2];
  if (!release) throw new Error("Usage: node scripts/check-linux-packages.mjs <target/release>");
  main(release);
}
