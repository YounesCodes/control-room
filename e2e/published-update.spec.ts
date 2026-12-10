import { browser } from "@wdio/globals";
import { spawn } from "node:child_process";
import { resolve } from "node:path";

describe("Published release's in-app update from the live feed", function () {
  this.timeout(2_400_000);
  it("updates an installed older release to the latest published one and keeps user data", async () => {
    await browser.deleteSession();
    await new Promise<void>((done, reject) => {
      const child = spawn(process.execPath, [resolve("scripts/test-published-update.mjs")], {
        env: process.env,
        stdio: "inherit",
      });
      child.once("error", reject);
      child.once("exit", (code) =>
        code === 0 ? done() : reject(new Error(`Published update exited ${code}`)),
      );
    });
  });
});
