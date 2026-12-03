// Camera confirmations, both the shutter and the automatic lock, must raise
// the quick check with the raw read, the saved number, and the seconds.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const require = createRequire("/tmp/pw/package.json");
const { chromium } = require("playwright-core");
const PORT = 8772;
const ORIGIN = `http://127.0.0.1:${PORT}`;

function assertOk(cond, message) {
  if (!cond) throw new Error(message);
}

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
    } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  const page = await browser.newPage({
    viewport: { width: 412, height: 915 },
    isMobile: true,
    hasTouch: true,
    userAgent: "Mozilla/5.0 (Linux; Android 14; SM-S911U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  });
  page.on("pageerror", (err) => console.error("PAGEERROR", err.message));
  await page.addInitScript(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1800;
    canvas.height = 3600;
    const ctx = canvas.getContext("2d");
    function paint(crop) {
      ctx.fillStyle = "#10140c";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (!(window.__photo && crop)) return;
      const img = window.__photo;
      const sample = document.createElement("canvas");
      sample.width = 1;
      sample.height = 1;
      sample.getContext("2d").drawImage(img, 0, 0, 1, 1);
      const px = sample.getContext("2d").getImageData(0, 0, 1, 1).data;
      ctx.fillStyle = `rgb(${px[0]},${px[1]},${px[2]})`;
      ctx.fillRect(crop.x, crop.y, crop.width, crop.height);
      const scale = Math.min(1, crop.width / img.width, crop.height / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, crop.x + (crop.width - w) / 2, crop.y + (crop.height - h) / 2, w, h);
    }
    window.__paintOdo = (crop) => paint(crop);
    const origDraw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (source, ...args) {
      if (source instanceof HTMLVideoElement && window.__ocrCanvas) {
        const dest = this.canvas;
        dest.width = window.__ocrCanvas.width;
        dest.height = window.__ocrCanvas.height;
        return origDraw.call(this, window.__ocrCanvas, 0, 0);
      }
      if (source instanceof HTMLVideoElement) return origDraw.call(this, canvas, ...args);
      return origDraw.call(this, source, ...args);
    };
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
      const stream = live.captureStream(12);
      for (const track of stream.getTracks()) {
        const stop = track.stop.bind(track);
        track.stop = () => { running = false; stop(); };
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

  async function paint(src) {
    if (await page.getByTestId("keypad").count()) {
      await page.getByRole("button", { name: "Back" }).click();
      await page.getByTestId("odo-frame").waitFor();
    }
    await page.evaluate(async (src) => {
      const mod = await import("/routebook/capture-policy.js");
      const img = new Image();
      img.src = src;
      await img.decode();
      window.__photo = img;
      const exact = document.createElement("canvas");
      exact.width = img.naturalWidth;
      exact.height = img.naturalHeight;
      exact.getContext("2d").drawImage(img, 0, 0);
      window.__ocrCanvas = exact;
      const video = document.querySelector("video");
      const guide = document.querySelector("[data-testid=odo-frame]");
      const n = video.getBoundingClientRect();
      const r = guide.getBoundingClientRect();
      const crop = mod.guideCropRect({
        sourceWidth: video.videoWidth,
        sourceHeight: video.videoHeight,
        elementWidth: n.width,
        elementHeight: n.height,
        guide: { x: r.left - n.left, y: r.top - n.top, width: r.width, height: r.height },
      });
      window.__paintOdo(crop);
    }, src);
  }

  async function openCamera() {
    await page.getByTestId("log-odometer").click();
    await page.getByTestId("take-photo").click();
    await page.getByTestId("odo-frame").waitFor();
  }

  const reading = () => page.getByLabel("Odometer reading read from the photo");

  async function saveConfirmed(kind) {
    await page.getByRole("button", { name: /Looks right|Confirm anyway/ }).click();
    await page.locator("[data-testid=end-shift], [data-testid=start-shift]").waitFor();
    if (await page.getByTestId("start-shift").count()) {
      await page.getByRole("radio", { name: /^Business\s+Counted/ }).check();
    }
    const save = page.locator("[data-testid=end-shift], [data-testid=start-shift]");
    await save.click();
    await page.getByTestId("quick-check").waitFor({ timeout: 10000 });
    assertOk((await page.getByTestId("log-odometer").count()) === 1, `${kind} check blocked logging`);
    if (kind === "shutter") {
      await page.screenshot({ path: "/opt/cursor/artifacts/triplog_quick_check_camera.png" });
    }
    await page.evaluate(() => {
      window.Tally = {
        openPopup(id, opts) { window.__popup = { id, opts }; },
        closePopup() {},
      };
    });
    await page.getByTestId("thumb-up").click();
    await page.waitForFunction(() => window.__feedbackUrl && window.__popup);
    const built = await page.evaluate(() => window.__feedbackUrl);
    const popup = await page.evaluate(() => window.__popup);
    console.log(kind, built);
    const url = new URL(built);
    assertOk(url.searchParams.get("result") === "worked", built);
    assertOk(/^\d+(\.\d)?$/.test(url.searchParams.get("ocr_value") || ""), `ocr ${built}`);
    assertOk(/^\d+(\.\d)?$/.test(url.searchParams.get("final_value") || ""), `final ${built}`);
    assertOk(/^\d+\.\d$/.test(url.searchParams.get("seconds") || ""), `seconds ${built}`);
    assertOk(Number(url.searchParams.get("seconds")) >= 0, built);
    assertOk(popup.opts.hiddenFields.ocr_value === url.searchParams.get("ocr_value"), "popup ocr");
    assertOk(popup.opts.hiddenFields.final_value === url.searchParams.get("final_value"), "popup final");
    assertOk(popup.opts.hiddenFields.seconds === url.searchParams.get("seconds"), "popup seconds");
    assertOk((await page.locator("iframe[src*='tally.so']").count()) === 0, "a real form was opened");
    return {
      ocr: url.searchParams.get("ocr_value"),
      final: url.searchParams.get("final_value"),
      seconds: url.searchParams.get("seconds"),
    };
  }

  await openCamera();
  const shutterOpened = Date.now();
  await paint("/tests/fixtures/odo-235181.jpg");
  await page.getByRole("button", { name: "Take photo" }).click();
  await reading().waitFor({ timeout: 20000 });
  const shown = await reading().inputValue();
  console.log("shutter showed", shown, "after ms", Date.now() - shutterOpened);
  assertOk(/^\d{4,7}(\.\d)?$/.test(shown), `camera showed ${shown}`);
  const edited = `${shown.slice(0, -1)}${shown.endsWith("0") ? "1" : "0"}`;
  await reading().fill(edited);
  const shutter = await saveConfirmed("shutter");
  assert.equal(shutter.ocr, shown.replace(/,/g, ""));
  assert.equal(shutter.final, edited);
  assert.notEqual(shutter.ocr, shutter.final);
  console.log("shutter fields", shutter);

  await openCamera();
  const autoOpened = Date.now();
  await paint("/tests/fixtures/odo-136126.jpg");
  await reading().waitFor({ timeout: 12000 });
  const autoShown = await reading().inputValue();
  console.log("auto showed", autoShown, "after ms", Date.now() - autoOpened);
  assertOk((await page.getByTestId("odo-frame").count()) === 0, "auto did not leave the camera");
  const auto = await saveConfirmed("auto");
  assert.equal(auto.ocr, autoShown.replace(/,/g, ""));
  assert.equal(auto.final, auto.ocr);
  console.log("auto fields", auto);
  console.log("CAMERA_FEEDBACK_OK");
} finally {
  await browser.close();
  server.kill("SIGTERM");
}
