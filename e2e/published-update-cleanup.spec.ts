import { browser } from "@wdio/globals";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

describe("Published-update fixture cleanup", function () {
  this.timeout(600_000);
  it("removes only the marked fixture installation and data", async () => {
    await browser.deleteSession();
    execFileSync(process.execPath, [resolve("scripts/test-published-update.mjs"), "--cleanup"], {
      env: process.env,
      stdio: "inherit",
    });
  });
});
