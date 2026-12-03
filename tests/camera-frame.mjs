// Phone check for the odometer camera: 1x/2x/3x, a draggable box remembered
// per vehicle, and the camera stopping when you leave. OCR hardware is not
// required; a fake camera stream stands in for the preview.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";

const require = createRequire("/tmp/pw/package.json");
const { chromium } = require("playwright-core");
const PORT = 8784;
const ORIGIN = `http://127.0.0.1:${PORT}`;

const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
  cwd: new URL("..", import.meta.url),
  stdio: "ignore",
});

const browser = await chromium.launch({
  executablePath: "/usr/local/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
});

try {
  for (let i = 0; i < 40; i += 1) {
    try {
      if ((await fetch(`${ORIGIN}/routebook/`)).ok) break;
    } catch {
      /* starting */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  });
  page.on("pageerror", (err) => {
    console.error("PAGEERROR", err.message);
    throw err;
  });
  await page.addInitScript(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#111";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    navigator.mediaDevices = navigator.mediaDevices || {};
    navigator.mediaDevices.getUserMedia = async () => {
      const live = document.createElement("canvas");
      live.width = canvas.width;
      live.height = canvas.height;
      const liveCtx = live.getContext("2d");
      let running = true;
      const draw = () => {
        if (!running) return;
        liveCtx.drawImage(canvas, 0, 0);
        requestAnimationFrame(draw);
      };
      draw();
      const stream = live.captureStream(8);
      for (const track of stream.getTracks()) {
        const stop = track.stop.bind(track);
        track.stop = () => {
          running = false;
          stop();
        };
      }
      return stream;
    };
  });

  await page.goto(`${ORIGIN}/routebook/`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("log-odometer").waitFor({ timeout: 15000 });
  if (await page.getByTestId("guide-skip").count()) {
    await page.getByTestId("guide-skip").click();
    await page.getByTestId("guide-sheet").waitFor({ state: "detached" });
  }
  await page.getByTestId("log-odometer").click();
  await page.getByTestId("take-photo").click();
  const frame = page.getByTestId("odo-frame");
  await frame.waitFor();
  await page.getByTestId("zoom-1x").waitFor();
  await page.getByTestId("zoom-2x").waitFor();
  await page.getByTestId("zoom-3x").waitFor();
  for (const name of ["zoom-1x", "zoom-2x", "zoom-3x"]) {
    const box = await page.getByTestId(name).boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44, `${name} is ${box && box.width}x${box && box.height}`);
  }
  await page.getByTestId("zoom-2x").click();
  assert.equal(await page.getByTestId("zoom-slider").inputValue(), "2");
  assert.equal(await page.getByTestId("zoom-2x").getAttribute("aria-pressed"), "true");
  await page.getByTestId("zoom-1x").click();
  assert.equal(await page.getByTestId("zoom-slider").inputValue(), "1");
  const before = await frame.boundingBox();
  await frame.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const fire = (type, cx, cy) =>
      el.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: cx,
          clientY: cy,
          pointerId: 1,
          pointerType: "mouse",
          button: 0,
          buttons: type === "pointerup" ? 0 : 1,
        }),
      );
    fire("pointerdown", x, y);
    fire("pointermove", x + 50, y + 28);
    fire("pointerup", x + 50, y + 28);
  });
  await page.waitForFunction(() => {
    const el = document.querySelector("[data-testid=odo-frame]");
    return el && el.classList.contains("is-placed") && el.style.left;
  });
  const after = await frame.boundingBox();
  assert.ok(Math.abs(after.x - before.x) > 20, `frame x ${before.x} -> ${after.x}`);
  await page.waitForFunction(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("routebook");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const value = await new Promise((resolve) => {
      const request = db.transaction("prefs").objectStore("prefs").get("guideBox");
      request.onsuccess = () => resolve(request.result);
    });
    db.close();
    const box = value && Object.values(value)[0];
    return box && box.w > 0.08 && box.h > 0.02 && box.x >= 0;
  });
  fs.mkdirSync("/opt/cursor/artifacts", { recursive: true });
  await page.screenshot({ path: "/opt/cursor/artifacts/triplog-camera-frame.png" });
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByTestId("take-photo").waitFor();
  assert.equal(await page.locator("video").count(), 0);
  await page.getByTestId("take-photo").click();
  await frame.waitFor();
  await page.waitForFunction(() => document.querySelector("[data-testid=odo-frame]")?.classList.contains("is-placed"));
  console.log("CAMERA_FRAME_OK");
} finally {
  await browser.close();
  server.kill("SIGTERM");
}
