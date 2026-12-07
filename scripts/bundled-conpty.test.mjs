import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../", import.meta.url));
const tauri = path.join(root, "src-tauri");

const microsoftConptyPackage = {
  "vendor/conpty/conpty.dll": {
    installedAs: "conpty/conpty.dll",
    sha256: "e971856f89748dc3b458125e9afdd79b5e9574a7c937676116d3cbbd3b71f492",
  },
  "vendor/conpty/x64/OpenConsole.exe": {
    installedAs: "conpty/x64/OpenConsole.exe",
    sha256: "b17e48b07ef153b420f0a6e178bacd31fb4c3390e21ae746586213fc0719a775",
  },
};

describe("bundled Windows ConPTY", () => {
  it("installs conpty.dll in its own folder, outside the app's DLL search path, with OpenConsole.exe in its x64 folder", async () => {
    const config = JSON.parse(await readFile(path.join(tauri, "tauri.windows.conf.json"), "utf-8"));
    for (const [source, { installedAs }] of Object.entries(microsoftConptyPackage))
      expect(config.bundle.resources[source]).toBe(installedAs);
    expect(Object.values(config.bundle.resources)).toContain("conpty/x64/ConPTY-LICENSE.txt");
  });

  it("ships the unmodified files from Microsoft.Windows.Console.ConPTY 1.25.261109001", async () => {
    for (const [source, { sha256 }] of Object.entries(microsoftConptyPackage)) {
      const bytes = await readFile(path.join(tauri, source));
      expect(bytes.subarray(0, 2).toString("latin1")).toBe("MZ");
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(sha256);
    }
    const license = await readFile(path.join(tauri, "vendor/conpty/LICENSE"), "utf-8");
    expect(license).toContain("1.25.261109001");
    expect(license).toContain("MIT License");
  });
});
