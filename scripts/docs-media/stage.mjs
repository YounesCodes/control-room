/* global window, document */
import { spawn, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";

export const root = fileURLToPath(new URL("../../", import.meta.url));
const work = path.join(root, "test-results/docs-media");
const assets = path.join(root, "docs/src/assets");
const WIDTH = 1200;
const HEIGHT = 750;
const CAPTURE_SCALE = 3;
const VIDEO_SCALE = 2;
const FPS = 60;
const POSTER_AT = "1.3";
const CAPTURE_STEP = 2;
const TICK = 1 / FPS;
const WEBVIEW2_PROGRESS_BAR = `
  progress { appearance: none; border: 0; }
  progress::-webkit-progress-bar { border-radius: 2px; background: #5e5e5e; }
  progress::-webkit-progress-value { border-radius: 2px; background: #d0d0ce; }
`;
const START = new Date("2026-11-30T21:20:00Z");

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const ease = (u) => u * u * u * (u * (6 * u - 15) + 10);

export async function startServer() {
  const server = await createServer({
    root,
    configFile: false,
    envDir: false,
    plugins: [react()],
    resolve: {
      alias: Object.fromEntries(
        [
          "@tauri-apps/api/core",
          "@tauri-apps/api/event",
          "@tauri-apps/api/window",
          "@tauri-apps/plugin-dialog",
        ].map((name) => [name, path.join(root, "scripts/docs-media/world.ts")]),
      ),
    },
    optimizeDeps: { entries: ["ui-review/index.html"] },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, open: false, hmr: false },
  });
  await server.listen();
  return { server, origin: server.resolvedUrls.local[0] };
}

const launch = () => chromium.launch({ headless: true });

async function openApp(browser, origin, options) {
  const context = await browser.newContext({
    viewport: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: CAPTURE_SCALE,
    locale: "en-US",
    timezoneId: "UTC",
    colorScheme: "dark",
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(10_000);
  await page.route("**/*", (route) =>
    route.request().url().startsWith(origin) ? route.continue() : route.abort(),
  );
  await page.clock.install({ time: START });
  const query = options.map((option) => `${option}=1`).join("&");
  await page.goto(`${origin}ui-review/?${query}`, { waitUntil: "networkidle", timeout: 60_000 });
  await page.evaluate(async () => {
    const font = new window.FontFace(
      "Cascadia Mono",
      "url(/docs/src/assets/fonts/cascadia-mono.woff2)",
      { weight: "200 700" },
    );
    document.fonts.add(await font.load());
  });
  await page.addStyleTag({ content: WEBVIEW2_PROGRESS_BAR });
  await page.locator(".app-shell").waitFor();
  await page.clock.pauseAt(new Date(START.getTime() + 60_000));
  await page.evaluate(() => document.fonts.ready);
  return { context, page, errors };
}

const settleReact = (page) =>
  page.evaluate(async () => {
    for (let turn = 0; turn < 4; turn++)
      await new Promise((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = resolve;
        channel.port2.postMessage(0);
      });
  });

const stepAnimations = (page, milliseconds) =>
  page.evaluate((elapsed) => {
    for (const animation of document.getAnimations()) {
      const timing = animation.effect?.getComputedTiming();
      if (!timing || animation.playState === "finished") continue;
      if (!animation.__docsMedia) {
        animation.__docsMedia = true;
        animation.pause();
        animation.currentTime = 0;
      }
      const next = Number(animation.currentTime ?? 0) + elapsed;
      const end = Number(timing.endTime);
      if (Number.isFinite(end) && next >= end) animation.finish();
      else animation.currentTime = next;
    }
  }, milliseconds);

class Stage {
  constructor(page, cdp, directory) {
    this.page = page;
    this.cdp = cdp;
    this.directory = directory;
    this.position = { x: 640, y: 430 };
    this.elapsed = 0;
    this.ticks = 0;
    this.frames = [];
    this.cursor = [];
    this.clicks = [];
    this.cards = [];
    this.camera = [{ from: 0, to: 0, scale: 1, x: WIDTH / 2, y: HEIGHT / 2 }];
    this.recording = false;
    this.dragging = null;
    this.drags = [];
  }

  async tick(capture = true) {
    const before = Math.round(this.elapsed * 1000);
    this.elapsed += TICK;
    const milliseconds = Math.round(this.elapsed * 1000) - before;
    await this.page.clock.runFor(milliseconds);
    await stepAnimations(this.page, milliseconds);
    if (!this.recording) return;
    this.cursor.push({ ...this.position, dragging: this.dragging });
    if (capture && this.ticks++ % CAPTURE_STEP === 0) {
      await settleReact(this.page);
      const { data } = await this.cdp.send("Page.captureScreenshot", {
        format: "jpeg",
        quality: 96,
        optimizeForSpeed: true,
      });
      const file = path.join(this.directory, `${String(this.frames.length).padStart(5, "0")}.jpg`);
      await writeFile(file, Buffer.from(data, "base64"));
      this.frames.push({ file, at: this.elapsed });
    }
  }

  async hold(seconds) {
    for (let count = Math.round(seconds * FPS); count > 0; count--) await this.tick();
  }

  async target(item) {
    if (Array.isArray(item)) return { x: item[0], y: item[1] };
    await item.first().waitFor();
    const box = await item.first().boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  async move(item) {
    const to = await this.target(item);
    const from = this.position;
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    const count = Math.round(clamp(0.26 + distance / 2400, 0.3, 0.6) * FPS);
    for (let index = 1; index <= count; index++) {
      const u = ease(index / count);
      this.position = { x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u };
      await this.page.mouse.move(this.position.x, this.position.y);
      await this.tick();
    }
  }

  async click(item, settle = 0.4) {
    await this.move(item);
    await this.hold(0.07);
    this.clicks.push({ at: this.elapsed, ...this.position });
    await this.page.mouse.down();
    await this.tick();
    await this.page.mouse.up();
    await this.hold(settle);
  }

  async type(text, delay = 0.045) {
    for (const character of text) {
      await this.page.keyboard.insertText(character);
      await this.hold(delay * (character === " " ? 1.4 : 1));
    }
  }

  async scroll(distance, seconds = 0.6) {
    const count = Math.round(seconds * FPS);
    let done = 0;
    for (let index = 1; index <= count; index++) {
      const next = Math.round(distance * ease(index / count));
      if (next !== done) await this.page.mouse.wheel(0, next - done);
      done = next;
      await this.tick();
    }
  }

  async press(key, settle = 0.3) {
    await this.page.keyboard.press(key);
    await this.hold(settle);
  }

  focus(x, y, scale, duration = 0.7) {
    this.camera.push({ from: this.elapsed, to: this.elapsed + duration, scale, x, y });
  }

  card(icon, title, caption, place = "left") {
    this.cards.push({ at: this.elapsed, icon, title, caption, place });
  }

  async liftCard(item, icon, title, caption, place = "left") {
    const box = await item.first().boundingBox();
    this.cards.push({ at: this.elapsed, icon, title, caption, place, from: box });
  }

  hideCard() {
    this.cards.push({ at: this.elapsed });
  }

  wide(duration = 0.7) {
    this.focus(WIDTH / 2, HEIGHT / 2, 1, duration);
  }

  async drop(item, name) {
    const to = await this.target(item);
    const payload = () => ({
      position: { x: this.position.x * CAPTURE_SCALE, y: this.position.y * CAPTURE_SCALE },
    });
    this.position = { x: WIDTH - 2, y: 520 };
    this.dragging = name;
    const emit = (event, value) =>
      this.page.evaluate(([type, data]) => window.demoEmit(type, data), [event, value]);
    await emit("tauri://drag-enter", { ...payload(), paths: [name] });
    const from = this.position;
    const count = Math.round(0.7 * FPS);
    for (let index = 1; index <= count; index++) {
      const u = ease(index / count);
      this.position = { x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u };
      await emit("tauri://drag-over", payload());
      await this.tick();
    }
    await this.hold(0.35);
    await emit("tauri://drag-drop", { ...payload(), paths: [`C:\\Users\\dev\\${name}`] });
    this.dragging = null;
  }
}

async function cardIcon(name) {
  const capability = path.join(assets, "capabilities", `${name}.svg`);
  const svg = existsSync(capability) ? await readFile(capability, "utf8") : await lucideIcon(name);
  return svg
    .replace("<svg ", '<svg width="96" height="96" ')
    .replace(/stroke="#000"|<path d="M13\.983/, (match) =>
      match.startsWith("stroke") ? 'stroke="#fafaf8"' : '<path fill="#fafaf8" d="M13.983',
    );
}

async function lucideIcon(name) {
  const { __iconData } = await import(`lucide-react/icons/${name}`);
  const shapes = __iconData.node.map(([tag, attributes]) => {
    const pairs = Object.entries(attributes).filter(([key]) => key !== "key");
    return `<${tag} ${pairs.map(([key, value]) => `${key}="${value}"`).join(" ")} />`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${shapes.join("")}</svg>`;
}

async function composite(browser, stage, target) {
  const page = await browser.newPage();
  await page.route("http://frames.test/**", async (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (!name) return route.fulfill({ contentType: "text/html", body: "<canvas></canvas>" });
    if (name.startsWith("fonts/"))
      return route.fulfill({
        contentType: "font/woff2",
        body: await readFile(path.join(assets, name)),
      });
    if (name.startsWith("icons/"))
      return route.fulfill({
        contentType: "image/svg+xml",
        body: await cardIcon(path.basename(name, ".svg")),
      });
    return route.fulfill({
      contentType: "image/jpeg",
      body: await readFile(path.join(stage.directory, name)),
    });
  });
  await page.goto("http://frames.test/");
  await page.evaluate(
    async ([width, height, scale, names]) => {
      const faces = [
        ["Card Title", "fonts/space-grotesk-latin.woff2", "300 700"],
        ["Card Text", "fonts/inter-latin-wght-normal.woff2", "100 900"],
      ];
      for (const [family, file, weight] of faces)
        document.fonts.add(await new window.FontFace(family, `url(/${file})`, { weight }).load());
      const icons = {};
      for (const name of names) {
        icons[name] = new window.Image();
        icons[name].src = `/icons/${name}.svg`;
        await icons[name].decode();
      }
      const CARD = { height: 84, tile: 52, pad: 16, gap: 16, end: 26, margin: 30, radius: 17 };
      const TITLE = '600 28px "Card Title"';
      const CAPTION = '500 18.5px "Card Text"';
      const lerp = (from, to, u) => from + (to - from) * u;
      const mix = (from, to, u) =>
        `rgb(${from.map((value, index) => Math.round(lerp(value, to[index], u))).join(" ")})`;
      const text = (font, spacing) => {
        g.font = font;
        g.letterSpacing = spacing;
      };
      const layout = ({ title, caption, place }) => {
        text(TITLE, "-0.6px");
        const titleWidth = g.measureText(title).width;
        text(CAPTION, "-0.1px");
        const captionWidth = g.measureText(caption).width;
        const inner = Math.max(titleWidth, captionWidth);
        const w = CARD.pad + CARD.tile + CARD.gap + inner + CARD.end;
        const x = { left: CARD.margin, center: (width - w) / 2, right: width - 78 - w }[place];
        return { x, y: height - CARD.margin - CARD.height, w, h: CARD.height };
      };
      const face = (card, box, alpha, shift) => {
        if (alpha <= 0.004) return;
        g.globalAlpha = alpha;
        const size = CARD.tile * 0.54;
        const inset = (CARD.tile - size) / 2;
        const top = box.y + (box.h - CARD.tile) / 2;
        g.drawImage(icons[card.icon], box.x + CARD.pad + inset, top + inset, size, size);
        const x = box.x + CARD.pad + CARD.tile + CARD.gap;
        g.textBaseline = "middle";
        text(TITLE, "-0.6px");
        g.fillStyle = "#0a0c0f";
        g.fillText(card.title, x, box.y + 30 + shift);
        text(CAPTION, "-0.1px");
        g.fillStyle = "#4b525b";
        g.fillText(card.caption, x, box.y + 58 + shift);
      };
      const drawCard = ({ card, previous, enter, leave, lift }) => {
        g.save();
        g.setTransform(scale, 0, 0, scale, 0, 0);
        const target = layout(card);
        let box;
        if (previous) {
          const from = layout(previous);
          box = {
            x: lerp(from.x, target.x, enter),
            y: target.y,
            w: lerp(from.w, target.w, enter),
            h: target.h,
          };
        } else if (lift) {
          const u = enter;
          box = {
            x: lerp(lift.x, target.x, u),
            y: lerp(lift.y, target.y, u),
            w: lerp(lift.w, target.w, u),
            h: lerp(lift.h, target.h, u),
          };
        } else box = { ...target, y: target.y + 16 * (1 - enter) };
        const whole = (previous || lift ? 1 : enter) * (1 - leave);
        g.globalAlpha = whole;
        g.shadowColor = "rgb(0 0 0 / 55%)";
        g.shadowBlur = 30 * scale;
        g.shadowOffsetY = 10 * scale;
        g.fillStyle = lift && !previous ? mix([44, 44, 43], [250, 250, 248], enter) : "#fafaf8";
        g.beginPath();
        g.roundRect(
          box.x,
          box.y,
          box.w,
          box.h,
          lerp(lift && !previous ? 6 : CARD.radius, CARD.radius, enter),
        );
        g.fill();
        g.shadowColor = "transparent";
        g.clip();
        const tile = previous || !lift ? 1 : Math.max(0, (enter - 0.35) / 0.65);
        g.globalAlpha = whole * tile;
        g.fillStyle = "#0b0b0c";
        g.beginPath();
        g.roundRect(box.x + CARD.pad, box.y + (box.h - CARD.tile) / 2, CARD.tile, CARD.tile, 12);
        g.fill();
        if (previous) face(previous, box, whole * Math.max(0, 1 - enter * 2), -10 * enter);
        face(
          card,
          box,
          whole * (previous ? Math.max(0, enter * 2 - 1) : lift ? tile : 1),
          previous ? 10 * (1 - enter) : 0,
        );
        g.restore();
      };
      const canvas = document.querySelector("canvas");
      canvas.width = width * scale;
      canvas.height = height * scale;
      const g = canvas.getContext("2d", { alpha: false });
      g.imageSmoothingQuality = "high";
      const arrow = new window.Path2D("M2 2 L2 21 L7 16.5 L10.5 24 L14 22.5 L10.5 15 L17.5 15 Z");
      let image = null;
      let current = "";
      window.draw = async ({ frame, view, cursor, click, card }) => {
        if (frame !== current) {
          image = new window.Image();
          image.src = `/${frame}`;
          await image.decode();
          current = frame;
        }
        const k = scale * view.scale;
        g.setTransform(1, 0, 0, 1, 0, 0);
        const ratio = image.width / width;
        g.drawImage(
          image,
          view.left * ratio,
          view.top * ratio,
          (width / view.scale) * ratio,
          (height / view.scale) * ratio,
          0,
          0,
          width * scale,
          height * scale,
        );
        if (card) drawCard(card);
        g.setTransform(k, 0, 0, k, -view.left * k, -view.top * k);
        if (click) {
          g.globalAlpha = 0.85 * (1 - click.u);
          g.lineWidth = 2;
          g.strokeStyle = "#fff";
          g.beginPath();
          g.arc(click.x, click.y, 7 + 13 * click.u, 0, Math.PI * 2);
          g.stroke();
          g.globalAlpha = 1;
        }
        if (cursor.dragging) {
          g.font = '500 12px "Segoe UI", sans-serif';
          const label = g.measureText(cursor.dragging).width;
          g.fillStyle = "#f2f2ee";
          g.beginPath();
          g.roundRect(cursor.x + 14, cursor.y + 16, label + 22, 26, 5);
          g.fill();
          g.fillStyle = "#171715";
          g.fillText(cursor.dragging, cursor.x + 25, cursor.y + 33);
        }
        g.translate(cursor.x - 2, cursor.y - 2);
        g.fillStyle = "#fff";
        g.strokeStyle = "#000";
        g.lineWidth = 1.5;
        g.lineJoin = "round";
        g.fill(arrow);
        g.stroke(arrow);
        return canvas.toDataURL("image/png").slice(22);
      };
    },
    [
      WIDTH,
      HEIGHT,
      VIDEO_SCALE,
      [...new Set(stage.cards.flatMap(({ icon }) => (icon ? [icon] : [])))],
    ],
  );
  await mkdir(path.dirname(target), { recursive: true });
  const encoder = spawn(
    "ffmpeg",
    // prettier-ignore
    ["-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "png", "-framerate", String(FPS), "-i", "-",
      "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-tune", "animation", "-vf", "scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p",
      "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-movflags", "+faststart", "-an", target],
    { stdio: ["pipe", "inherit", "inherit"] },
  );
  const finished = new Promise((resolve, reject) => {
    encoder.on("error", reject);
    encoder.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`ffmpeg exited with ${code}`)),
    );
  });
  let frame = 0;
  for (const [index, cursor] of stage.cursor.entries()) {
    const at = (index + 1) * TICK;
    while (frame + 1 < stage.frames.length && stage.frames[frame + 1].at <= at + 1e-6) frame++;
    const view = viewAt(stage.camera, at);
    const last = stage.clicks.findLast((click) => click.at <= at);
    const u = last ? (at - last.at) / 0.36 : 1;
    const data = await page.evaluate((input) => window.draw(input), {
      frame: path.basename(stage.frames[frame].file),
      view,
      cursor,
      click: u < 1 ? { x: last.x, y: last.y, u } : null,
      card: cardAt(stage, at),
    });
    if (!encoder.stdin.write(Buffer.from(data, "base64")))
      await new Promise((resolve) => encoder.stdin.once("drain", resolve));
  }
  encoder.stdin.end();
  await finished;
  await page.close();
}

function cardAt(stage, at) {
  const index = stage.cards.findLastIndex((card) => card.at <= at);
  if (index < 0) return null;
  const card = stage.cards[index];
  const before = stage.cards[index - 1];
  if (!card.title) {
    const leave = (at - card.at) / 0.25;
    return leave < 1 && before?.title
      ? { card: before, enter: 1, leave: ease(clamp(leave, 0, 1)) }
      : null;
  }
  const previous = before?.title ? before : null;
  const duration = previous ? 0.45 : card.from ? 0.6 : 0.4;
  const enter = ease(clamp((at - card.at) / duration, 0, 1));
  const view = viewAt(stage.camera, card.at);
  const lift = card.from && {
    x: (card.from.x - view.left) * view.scale,
    y: (card.from.y - view.top) * view.scale,
    w: card.from.width * view.scale,
    h: card.from.height * view.scale,
  };
  return {
    card,
    previous: enter < 1 ? previous : null,
    enter,
    leave: 0,
    lift: enter < 1 ? lift : null,
  };
}

function viewAt(camera, at) {
  let current = camera[0];
  for (const key of camera.slice(1)) {
    if (key.from > at) break;
    const u = ease(clamp((at - key.from) / (key.to - key.from), 0, 1));
    current = {
      scale: Math.exp(Math.log(current.scale) * (1 - u) + Math.log(key.scale) * u),
      x: current.x + (key.x - current.x) * u,
      y: current.y + (key.y - current.y) * u,
    };
  }
  const { scale, x, y } = current;
  const width = WIDTH / scale;
  const height = HEIGHT / scale;
  return {
    scale,
    left: clamp(x - width / 2, 0, WIDTH - width),
    top: clamp(y - height / 2, 0, HEIGHT - height),
  };
}

export async function record(origin, name, { options = [], prepare, run, poster = POSTER_AT }) {
  const directory = path.join(work, name);
  await rm(directory, { recursive: true, force: true });
  await mkdir(directory, { recursive: true });
  const browser = await launch();
  try {
    const { context, page, errors } = await openApp(browser, origin, options);
    const stage = new Stage(page, await context.newCDPSession(page), directory);
    await page.mouse.move(stage.position.x, stage.position.y);
    if (prepare) await prepare(stage);
    await stage.hold(0.5);
    stage.elapsed = 0;
    stage.clicks = [];
    stage.cards = [];
    stage.camera = stage.camera.slice(0, 1);
    stage.recording = true;
    await stage.hold(0.35);
    await run(stage);
    stage.hideCard();
    stage.wide();
    await stage.hold(1.5);
    await context.close();
    if (errors.length) throw new Error(`${name}: ${errors.join("; ")}`);
    const target = path.join(assets, "videos", `${name}.mp4`);
    await composite(browser, stage, target);
    execFileSync("ffmpeg", [
      ...["-y", "-loglevel", "error", "-ss", String(poster), "-i", target, "-frames:v", "1"],
      ...["-update", "1", path.join(assets, "videos", `${name}-poster.png`)],
    ]);
    await rm(directory, { recursive: true, force: true });
    console.log(`${name}: ${stage.elapsed.toFixed(1)} s`);
  } finally {
    await browser.close();
  }
}

export async function capture(origin, name, { options = [], prepare }) {
  const browser = await launch();
  try {
    const { page, context, errors } = await openApp(browser, origin, options);
    const stage = new Stage(page, await context.newCDPSession(page), work);
    await prepare(stage);
    await stage.hold(0.8);
    await settleReact(page);
    await page.screenshot({ path: path.join(assets, "screenshots", `${name}.png`) });
    if (errors.length) throw new Error(`${name}: ${errors.join("; ")}`);
    console.log(`${name}: captured`);
  } finally {
    await browser.close();
  }
}
