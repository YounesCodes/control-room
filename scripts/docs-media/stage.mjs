/* global window, document */
import { spawn, execFileSync } from "node:child_process";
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

  async press(key, settle = 0.3) {
    await this.page.keyboard.press(key);
    await this.hold(settle);
  }

  focus(x, y, scale, duration = 0.7) {
    this.camera.push({ from: this.elapsed, to: this.elapsed + duration, scale, x, y });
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

async function composite(browser, stage, target) {
  const page = await browser.newPage();
  await page.route("http://frames.test/**", async (route) => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (!name) return route.fulfill({ contentType: "text/html", body: "<canvas></canvas>" });
    return route.fulfill({
      contentType: "image/jpeg",
      body: await readFile(path.join(stage.directory, name)),
    });
  });
  await page.goto("http://frames.test/");
  await page.evaluate(
    ([width, height, scale]) => {
      const canvas = document.querySelector("canvas");
      canvas.width = width * scale;
      canvas.height = height * scale;
      const g = canvas.getContext("2d", { alpha: false });
      g.imageSmoothingQuality = "high";
      const arrow = new window.Path2D("M2 2 L2 21 L7 16.5 L10.5 24 L14 22.5 L10.5 15 L17.5 15 Z");
      let image = null;
      let current = "";
      window.draw = async ({ frame, view, cursor, click }) => {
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
    [WIDTH, HEIGHT, VIDEO_SCALE],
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
    });
    if (!encoder.stdin.write(Buffer.from(data, "base64")))
      await new Promise((resolve) => encoder.stdin.once("drain", resolve));
  }
  encoder.stdin.end();
  await finished;
  await page.close();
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

export async function record(origin, name, { options = [], prepare, run }) {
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
    stage.camera = stage.camera.slice(0, 1);
    stage.recording = true;
    await stage.hold(0.35);
    await run(stage);
    stage.wide();
    await stage.hold(1.6);
    await context.close();
    if (errors.length) throw new Error(`${name}: ${errors.join("; ")}`);
    const target = path.join(assets, "videos", `${name}.mp4`);
    await composite(browser, stage, target);
    execFileSync("ffmpeg", [
      ...["-y", "-loglevel", "error", "-sseof", "-0.1", "-i", target, "-frames:v", "1"],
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
