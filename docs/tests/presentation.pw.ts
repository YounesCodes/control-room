import { expect, test } from "@playwright/test";

import { capabilities } from "../src/capabilities.mjs";

const pages = [
  "",
  "connections/",
  "terminal/",
  "files/",
  "local-terminals/",
  "start-here/quick-start/",
  "reference/security/",
  "start-here/installation/",
  "reference/keyboard-shortcuts/",
  "inspection/docker/",
  "inspection/logs/",
  "inspection/ports/",
  "inspection/services/",
  "tools/history/",
  "tools/scratchpad/",
  "tools/metrics/",
  "reference/settings/",
  "help/troubleshooting/",
  "reference/changelog/",
];

const movedPages = {
  "start-here/introduction/": "/control-room/",
  "start-here/requirements/": "/control-room/start-here/installation/",
  "inspection/overview/": "/control-room/inspection/services/",
  "workspaces/": "/control-room/terminal/",
  "help/faq/": "/control-room/reference/security/",
};

for (const [route, target] of Object.entries(movedPages)) {
  test(`${route}: an old page URL redirects to its new page`, async ({ page }) => {
    await page.goto(route);
    await expect(page).toHaveURL((url) => url.pathname === target);
    await expect(page.locator("h1")).toBeVisible();
  });
}

for (const route of pages) {
  test(`${route || "home"}: documentation links and section targets resolve`, async ({ page }) => {
    const targets = new Set<string>();
    const routes = new Set(pages.map((route) => `/control-room/${route}`));
    await page.goto(route || "./");
    const links = await page
      .locator(".sl-markdown-content a")
      .evaluateAll((anchors) => anchors.map((anchor) => (anchor as HTMLAnchorElement).href));
    for (const link of links) {
      const url = new URL(link);
      if (url.origin !== "http://127.0.0.1:4322" || url.pathname.includes("/_astro/")) continue;
      expect(routes.has(url.pathname), link).toBe(true);
      if (url.hash) targets.add(link);
    }
    for (const target of targets) {
      await page.goto(target);
      const id = decodeURIComponent(new URL(target).hash.slice(1));
      expect(
        await page.evaluate((value) => Boolean(document.getElementById(value)), id),
        target,
      ).toBe(true);
    }
  });
}

for (const theme of ["dark", "light"]) {
  for (const [width, height] of [
    [1440, 900],
    [1280, 800],
    [390, 844],
  ]) {
    test(`${theme} ${width}: reading layouts and technical content`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height });
      await page.addInitScript((value) => localStorage.setItem("starlight-theme", value), theme);
      for (const route of pages) {
        const response = await page.goto(route || "./");
        expect(response?.status()).toBe(200);
        await page.evaluate(() => document.fonts.ready);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect(page.locator("h1")).toBeVisible();
        const metrics = await page.evaluate(async () => {
          const article = document.querySelector(".sl-markdown-content")!;
          await Promise.all([...article.querySelectorAll("img")].map((img) => img.decode()));
          await Promise.all(
            [...article.querySelectorAll("video")].map((video) =>
              video.readyState >= 1
                ? null
                : new Promise((resolve) =>
                    video.addEventListener("loadedmetadata", resolve, { once: true }),
                  ),
            ),
          );
          const toc = document.querySelector(".right-sidebar");
          const interFaces = await document.fonts.load('400 16px "Inter Local"', "Control Room");
          return {
            page: document.documentElement.scrollWidth,
            viewport: document.documentElement.clientWidth,
            article: article.getBoundingClientRect().width,
            tocOverflow: toc ? toc.scrollWidth - toc.clientWidth : 0,
            bodyFont: getComputedStyle(article).fontFamily,
            interLoaded:
              interFaces.length > 0 && interFaces.every((face) => face.status === "loaded"),
            imagesLoaded: [...article.querySelectorAll("img")].every(
              (img) => img.complete && img.naturalWidth > 0,
            ),
            videosLoaded: [...article.querySelectorAll("video")].every(
              (video) => video.videoWidth > 0,
            ),
          };
        });
        expect(metrics.page).toBeLessThanOrEqual(metrics.viewport);
        expect(metrics.article).toBeLessThanOrEqual(768);
        if (width >= 1152) expect(metrics.tocOverflow).toBeLessThanOrEqual(1);
        expect(metrics.bodyFont).toContain("Inter Local");
        expect(metrics.interLoaded).toBe(true);
        expect(metrics.imagesLoaded).toBe(true);
        expect(metrics.videosLoaded).toBe(true);
        await page.screenshot({
          path: testInfo.outputPath(`${route.replaceAll("/", "-") || "home"}.png`),
        });
        const table = page.locator(".sl-markdown-content table").first();
        if (await table.count()) {
          await table.scrollIntoViewIfNeeded();
          await page.screenshot({ path: testInfo.outputPath("table.png") });
        }
        await page.locator(".pagination-links").scrollIntoViewIfNeeded();
        await page.screenshot({
          path: testInfo.outputPath(`${route.replaceAll("/", "-") || "home"}-footer.png`),
        });
      }
    });
  }
}

test("search, theme, anchors and mobile navigation retain native behavior", async ({ page }) => {
  await page.goto("start-here/installation/");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.locator(".pagefind-ui__search-input").fill("ports");
  await expect(page.locator(".pagefind-ui__result-link").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("site-search dialog")).not.toBeVisible();
  await page.locator("starlight-theme-select select:visible").selectOption("light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.goto("start-here/quick-start/");
  await expect(page.locator('a[href*="/edit/main/docs/"]')).toBeVisible();
  await expect(page.locator("time")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("starlight-menu-button button").click();
  const docker = page.locator('.sidebar-content a[href$="/inspection/docker/"]');
  await docker.scrollIntoViewIfNeeded();
  await docker.click();
  await expect(page.locator("h1")).toHaveText("Docker");
  await expect(page.locator("starlight-menu-button button")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await page.goto("reference/security/");
  const heading = page.locator(".sl-heading-wrapper h2").first();
  const id = await heading.getAttribute("id");
  await page.goto(`reference/security/#${id}`);
  await expect(heading).toBeInViewport();
});

for (const motion of ["no-preference", "reduce"] as const) {
  test(`demo videos follow the ${motion} motion preference`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await page.goto("inspection/logs/");
    const video = page.locator(".docs-demo video");
    await expect(video).toHaveAttribute("aria-label", /Start/);
    await expect(video).toHaveAttribute("poster", /logs-poster/);
    await expect
      .poll(() => video.evaluate((element: HTMLVideoElement) => element.paused))
      .toBe(motion === "reduce");
    const toggle = page.locator(".docs-demo-toggle");
    const [first, second] = motion === "reduce" ? ["Play", "Pause"] : ["Pause", "Play"];
    await expect(toggle).toHaveAccessibleName(`${first} video`);
    await toggle.click();
    await expect(toggle).toHaveAccessibleName(`${second} video`);
    await expect
      .poll(() => video.evaluate((element: HTMLVideoElement) => element.paused))
      .toBe(motion !== "reduce");
  });
}

test("llms.txt lists every page and llms-full.txt holds each page as plain Markdown", async ({
  request,
}) => {
  const index = await request.get("llms.txt");
  expect(index.headers()["content-type"]).toContain("text/plain");
  const indexText = await index.text();
  const full = await (await request.get("llms-full.txt")).text();
  for (const route of pages) {
    const url = `https://younescodes.github.io/control-room/${route}`;
    expect(indexText).toContain(`(${url})`);
    expect(full).toContain(`Source: ${url}\n`);
  }
  for (const leftover of [
    "import ",
    "<figure",
    "<DemoVideo",
    "<LinkButton",
    "<div",
    "](/control-room",
    "](#",
  ]) {
    expect(full).not.toContain(leftover);
  }
});

test("each agent prompt copies in full", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("./");
  const prompts = page.locator(".expressive-code").filter({ hasText: "younescodes.github.io" });
  await expect(prompts).toHaveCount(1);
  for (const prompt of await prompts.all()) {
    await prompt.hover();
    await prompt.getByRole("button", { name: /copy/i }).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toBe((await prompt.locator("pre").innerText()).trim());
    expect(copied).toContain("https://younescodes.github.io/control-room/start-here/installation/");
  }
});

test("each capability shows its app icon in the sidebar and page title", async ({ page }) => {
  for (const [route, capability] of Object.entries(capabilities)) {
    await page.goto(`${route}/`);
    const title = page.locator("h1");
    await expect(title).toHaveAttribute("data-capability", capability);
    for (const target of [page.locator(`.sidebar-content a[href$="/${route}/"] > span`), title]) {
      const icon = await target.evaluate((element) => {
        const style = getComputedStyle(element, "::before");
        return { mask: style.maskImage, width: parseFloat(style.width) };
      });
      expect(icon.mask, `${capability} icon`).toContain("url(");
      expect(icon.width).toBeGreaterThanOrEqual(16);
    }
  }
});

test("each page names its section and copies itself as Markdown", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("terminal/");
  await expect(page.locator(".docs-eyebrow")).toHaveText("Work");
  const copy = page.locator(".docs-copy-page");
  await expect(copy).toHaveAccessibleName("Copy page");
  await copy.click();
  await expect(copy).toHaveText("Copied");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/^# Terminals and tabs\r?\n/);
  expect(copied).toContain("## Find text");
  expect(copied).not.toContain("import ");
  expect(copied).not.toContain("<DemoVideo");
});
