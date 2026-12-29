import { expect, test } from "@playwright/test";

import { changelogMarkdown, publishedReleases, releaseNotes, releasesUrl } from "../src/releases";

const release = {
  tag_name: "v1.0.0",
  draft: false,
  prerelease: false,
  published_at: "2026-12-28T19:15:38Z",
  html_url: `${releasesUrl}/tag/v1.0.0`,
  body: "## Download\r\n\r\n- Installer\r\n\r\n## What's new\r\n\r\n- **A new look.** Softer.\r\n\r\nA closing note.\r\n",
};

test("release notes keep What's new and leave out Download", () => {
  expect(releaseNotes(release.body)).toBe("- **A new look.** Softer.\n\nA closing note.");
  expect(releaseNotes("Fixes a crash.\n\n## Downloads\n\n- Installer")).toBe("Fixes a crash.");
});

test("drafts and prereleases stay out, and the newest release comes first", () => {
  const listed = publishedReleases([
    release,
    { ...release, tag_name: "v1.2.0", draft: true, published_at: null },
    { ...release, tag_name: "v1.1.0-beta", prerelease: true },
    { ...release, tag_name: "v1.0.1", published_at: "2027-01-02T00:00:00Z" },
  ]);
  expect(listed.map((item) => item.version)).toEqual(["v1.0.1", "v1.0.0"]);
});

test("an unreachable GitHub leaves a link to the releases page", () => {
  expect(changelogMarkdown([])).toContain(releasesUrl);
});

test("the changelog page shows releases or the link to them", async ({ page }) => {
  await page.goto("reference/changelog/");
  await expect(
    page.locator(`.sl-markdown-content a[href^="${releasesUrl}"]`).first(),
  ).toBeVisible();
  await expect(page.locator(".sl-markdown-content")).not.toContainText("SHA256SUMS");
});
