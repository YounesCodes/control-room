import { afterEach, describe, expect, it } from "vitest";
import "@fontsource-variable/inter/opsz.css";
import "./styles.css";

const LONG =
  "Without sudo, the configuration files were read instead of the settings sshd uses. One file could not be read: /etc/ssh/sshd_config.d/90-local.conf.";

const notices = {
  "warning with text": `<div class="inline-warning"><span>sshd could not print its settings, so the configuration files were read instead.</span></div>`,
  "error with bare text": `<p class="inline-error" role="alert">Showing the previous check. Refresh failed: Connection timed out</p>`,
  "error with text": `<div class="inline-error"><span>Couldn't load containers.</span></div>`,
  "warning with an action": `<div class="inline-warning"><span>${LONG}</span><button class="inline-action" type="button">Check with sudo</button></div>`,
  "warning with a compact button": `<div class="inline-warning"><span>${LONG}</span><button class="compact-button" type="button">Retry</button></div>`,
  "error with an action": `<div class="inline-error"><span>${LONG}</span><button class="inline-action" type="button">Open folder</button></div>`,
};

const contexts = {
  page: (notice: string) => `<div style="width: 420px">${notice}</div>`,
  "SSH security dialog": (notice: string) =>
    `<div class="ssh-security" style="width: 420px">${notice}</div>`,
  "empty workspace": (notice: string) =>
    `<div class="empty-workspace" style="width: 420px">${notice}</div>`,
};

function firstLineCenter(notice: HTMLElement) {
  const walker = document.createTreeWalker(notice, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.textContent?.trim() && !node.parentElement?.closest("button")
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT,
  });
  const range = document.createRange();
  range.selectNodeContents(walker.nextNode()!);
  const line = range.getClientRects()[0];
  return line.top + line.height / 2;
}

function icon(notice: HTMLElement) {
  const box = notice.getBoundingClientRect();
  const style = getComputedStyle(notice);
  const before = getComputedStyle(notice, "::before");
  const top =
    box.top +
    parseFloat(style.borderTopWidth) +
    parseFloat(style.paddingTop) +
    parseFloat(before.marginTop);
  return { top, center: top + parseFloat(before.height) / 2 };
}

afterEach(() => document.body.replaceChildren());

describe("notice icons", () => {
  for (const [contextName, wrap] of Object.entries(contexts)) {
    for (const [name, markup] of Object.entries(notices)) {
      it(`centers the icon on the first line of text: ${name} in ${contextName}`, async () => {
        document.body.innerHTML = wrap(markup);
        await document.fonts.ready;
        const notice = document.querySelector<HTMLElement>(".inline-warning, .inline-error")!;
        const { top, center } = icon(notice);
        expect(top - Math.round(top)).toBeCloseTo(0, 3);
        expect(Math.abs(center - firstLineCenter(notice))).toBeLessThanOrEqual(0.5);
      });
    }
  }
});
