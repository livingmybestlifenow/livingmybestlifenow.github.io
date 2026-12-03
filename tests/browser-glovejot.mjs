// Needs playwright-core and Chrome. This run used /tmp/pw and /usr/local/bin/google-chrome.
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire("/tmp/pw/package.json");
const { chromium } = require("playwright-core");
import { spawn } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const PORT = 8765;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const GIF =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
  cwd: root,
  stdio: ["ignore", "pipe", "pipe"],
});

async function waitForServer() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await fetch(`${ORIGIN}/routebook/`);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Static server did not start");
}

const browser = await chromium.launch({
  executablePath: "/usr/local/bin/google-chrome",
  headless: true,
  args: [
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
  ],
});

const requests = [];
try {
  await waitForServer();
  const context = await browser.newContext({
    viewport: { width: 412, height: 915 },
    isMobile: true,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
    serviceWorkers: "allow",
  });
  const page = await context.newPage();
  page.on("request", (req) => requests.push(req.url()));
  page.on("pageerror", (err) => {
    console.error("PAGEERROR", err.message);
  });

  await page.addInitScript(() => {
    window.__tracks = [];
    window.__workers = [];
    window.__shares = [];
    const canvas = document.createElement("canvas");
    canvas.width = 1800;
    canvas.height = 3600;
    const ctx = canvas.getContext("2d");
    function paint(crop) {
      ctx.fillStyle = "#10140c";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (window.__photo && crop) {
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
        return;
      }
      if (window.__blank) return;
      const target = crop || { x: 700, y: 470, width: 520, height: 140 };
      ctx.fillStyle = "#f4f0e6";
      ctx.fillRect(target.x, target.y, target.width, target.height);
      ctx.fillStyle = "#141414";
      const size = Math.max(16, Math.floor(Math.min(target.height * 0.7, target.width / 8.4)));
      ctx.font = `700 ${size}px "Courier New", ui-monospace, monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("148230.5", target.x + target.width / 2, target.y + target.height / 2 + 1);
    }
    paint(null);
    window.__source = canvas;
    const origDraw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (source, ...args) {
      if (source instanceof HTMLVideoElement && window.__ocrCanvas) {
        const dest = this.canvas;
        dest.width = window.__ocrCanvas.width;
        dest.height = window.__ocrCanvas.height;
        return origDraw.call(this, window.__ocrCanvas, 0, 0);
      }
      if (source instanceof HTMLVideoElement && window.__source) {
        return origDraw.call(this, window.__source, ...args);
      }
      return origDraw.call(this, source, ...args);
    };
    window.__odoCrop = null;
    window.__paintOdo = (crop) => {
      window.__odoCrop = crop;
      paint(crop);
    };
    if (!navigator.mediaDevices) navigator.mediaDevices = {};
    navigator.mediaDevices.getUserMedia = async () => {
      const live = document.createElement("canvas");
      live.width = canvas.width;
      live.height = canvas.height;
      const liveCtx = live.getContext("2d");
      let running = true;
      const draw = () => {
        if (!running) return;
        paint(window.__odoCrop);
        liveCtx.drawImage(canvas, 0, 0);
        requestAnimationFrame(draw);
      };
      draw();
      const stream = live.captureStream(12);
      for (const track of stream.getTracks()) {
        const stop = track.stop.bind(track);
        track.stop = () => {
          running = false;
          stop();
        };
      }
      window.__tracks.push(...stream.getTracks());
      return stream;
    };
    try {
      Object.defineProperty(navigator, "canShare", {
        configurable: true,
        value: (data) => Array.isArray(data?.files) && data.files.length > 0,
      });
      Object.defineProperty(navigator, "share", {
        configurable: true,
        value: async (data) => {
          const file = data.files && data.files[0];
          window.__shares.push({
            title: data.title,
            name: file ? file.name : "",
            text: file ? await file.text() : "",
          });
        },
      });
    } catch {
      /* the share sheet is checked from the button even if this browser locks navigator */
    }
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      constructor(...args) {
        super(...args);
        window.__workers.push(this);
        const stop = this.terminate.bind(this);
        this.terminate = () => {
          this.__terminated = true;
          return stop();
        };
      }
    };
    let state = "visible";
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => state,
    });
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => state === "hidden",
    });
    window.__setVisibility = (next) => {
      state = next;
      document.dispatchEvent(new Event("visibilitychange"));
    };
  });

  await page.goto(`${ORIGIN}/routebook/`, { waitUntil: "networkidle" });
  await page.getByTestId("log-odometer").waitFor({ timeout: 15000 });
  if (await page.getByTestId("guide-skip").count()) {
    await page.getByTestId("guide-skip").click();
    await page.getByTestId("guide-sheet").waitFor({ state: "detached" });
  }
  assert((await page.title()) === "TripLog Beta", await page.title());
  const wordmark = page.getByTestId("wordmark");
  assert((await wordmark.innerText()).replace(/\s+/g, " ").trim() === "TripLog Beta", await wordmark.innerText());
  const brand = await wordmark.locator("xpath=..").innerText();
  assert(brand.includes("Mileage made easy."), brand);
  assert((await page.getByText("MilEZJot").count()) === 0, "private name still visible");
  assert((await page.getByText("GloveJot").count()) === 0, "old name still visible");
  await page.screenshot({ path: "/opt/cursor/artifacts/milezjot_header.png" });
  const installCard = page.locator("#install-routebook");
  await installCard.waitFor();
  await installCard.screenshot({ path: "/opt/cursor/artifacts/milezjot_install.png" });
  assert((await installCard.innerText()).includes("Install TripLog Beta"), await installCard.innerText());

  await page.getByTestId("log-odometer").click();
  await page.getByTestId("type-reading").click();
  await page.getByTestId("reading-input").fill("100");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByTestId("purpose-prompt").waitFor();
  assert((await page.locator("input[name=purpose]:checked").count()) === 0, "a purpose was preselected");
  await page.getByRole("radio", { name: /^Business\s+Counted/ }).waitFor();
  await page.getByRole("radio", { name: /^Personal\s+Kept/ }).waitFor();
  await page.getByRole("radio", { name: /^Commute\s+Kept/ }).waitFor();
  assert((await page.getByText("Amazon delivery").count()) === 0, "a new install still offers Amazon");
  await page.screenshot({ path: "/opt/cursor/artifacts/milezjot_purpose_blank.png" });
  await page.getByTestId("start-shift").click();
  await page.getByRole("alert").waitFor();
  await page.getByTestId("edit-purposes").click();
  await page.getByTestId("purpose-editor").waitFor();
  await page.getByTestId("purpose-name").fill("  DoorDash  ");
  await page.getByTestId("purpose-add").click();
  await page.getByTestId("purpose-editor").getByText("DoorDash", { exact: true }).waitFor();
  await page.getByTestId("purpose-name").fill("DoorDash");
  await page.getByTestId("purpose-add").click();
  await page.getByTestId("purpose-error").waitFor();
  await page.getByTestId("purpose-editor").evaluate((el) => el.scrollTo(0, 0));
  await page.screenshot({ path: "/opt/cursor/artifacts/milezjot_edit_purposes.png" });
  await page.getByTestId("purpose-editor").getByRole("button", { name: "Back" }).click();
  await page.getByTestId("purpose-editor").waitFor({ state: "detached" });
  for (let step = 0; step < 5; step += 1) {
    const stillLogging = (await page.getByTestId("start-shift").count())
      + (await page.getByTestId("reading-input").count())
      + (await page.getByTestId("type-reading").count());
    if (stillLogging === 0) break;
    await page.getByRole("button", { name: "Back" }).first().click();
  }
  await page.getByTestId("log-odometer").waitFor();

  const compressed = await page.evaluate(async () => {
    const mod = await import("/routebook/capture-policy.js");
    const canvas = document.createElement("canvas");
    canvas.width = 1600;
    canvas.height = 420;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#1a1a1a";
    ctx.fillRect(0, 0, 1600, 420);
    ctx.fillStyle = "#f4f0e6";
    ctx.font = "180px sans-serif";
    ctx.fillText("148230.5", 30, 280);
    const url = mod.compressVerificationCanvas(canvas);
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error("compressed photo did not decode"));
      img.src = url;
    });
    return { length: url.length, type: url.slice(0, 20), width: img.naturalWidth, height: img.naturalHeight };
  });
  assert(compressed.type.startsWith("data:image/jpeg"), `expected jpeg, got ${compressed.type}`);
  assert(compressed.width <= 640 && compressed.height <= 640, `photo still too large ${compressed.width}x${compressed.height}`);
  assert(compressed.length <= 48000, `photo data URL is ${compressed.length} chars`);
  console.log("compressed", compressed);

  const now = Date.now();
  const day = 86400000;
  await page.evaluate(
    async ({ now, day, gif }) => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("routebook", 2);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => resolve(req.result);
      });
      assertName: {
        if (db.name !== "routebook") throw new Error(`db name ${db.name}`);
      }
      const tx = db.transaction(["entries", "purposes"], "readwrite");
      const store = tx.objectStore("entries");
      tx.objectStore("purposes").put({
        id: "amazon",
        name: "Amazon",
        business: true,
        hidden: false,
        createdAt: now - 400 * day,
      });
      store.put({
        id: "amazon-shift",
        vehicleId: "van",
        vehicleName: "Delivery van",
        purpose: "amazon",
        note: "old amazon route",
        startOdometer: 50000,
        endOdometer: 50120,
        startTime: now - 180 * day,
        endTime: now - 180 * day + 2 * 3600000,
        startVerified: true,
        endVerified: true,
        startSource: "manual",
        endSource: "manual",
        startPhoto: null,
        endPhoto: null,
        createdAt: now - 180 * day,
        updatedAt: now - 180 * day,
      });
      store.put({
        id: "old-shift",
        vehicleId: "van",
        vehicleName: "Delivery van",
        purpose: "business",
        note: "old route",
        startOdometer: 1000,
        endOdometer: 1042.5,
        startTime: now - 200 * day,
        endTime: now - 200 * day + 3600000,
        startVerified: true,
        endVerified: true,
        startSource: "photo",
        endSource: "photo",
        startPhoto: "data:image/jpeg;base64," + "A".repeat(400),
        endPhoto: "data:image/jpeg;base64," + "B".repeat(400),
        createdAt: now - 200 * day,
        updatedAt: now - 200 * day,
      });
      store.put({
        id: "timeless-shift",
        vehicleId: "van",
        vehicleName: "Delivery van",
        purpose: "business",
        note: "no clock",
        startOdometer: 50,
        endOdometer: 62,
        startTime: null,
        endTime: null,
        startVerified: true,
        endVerified: true,
        startSource: "manual",
        endSource: "manual",
        startPhoto: null,
        endPhoto: null,
        createdAt: now - 300 * day,
        updatedAt: now - 300 * day,
      });
      store.put({
        id: "new-shift",
        vehicleId: "van",
        vehicleName: "Delivery van",
        purpose: "business",
        note: "kept",
        startOdometer: 2000,
        endOdometer: null,
        startTime: now - day,
        endTime: null,
        startVerified: true,
        endVerified: null,
        startSource: "photo",
        endSource: null,
        startPhoto: gif,
        endPhoto: null,
        createdAt: now - day,
        updatedAt: now - day,
      });
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    },
    { now, day, gif: GIF },
  );

  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("heading", { name: "Odometer photos" }).waitFor();
  await page.getByText("Mileage, notes, and odometer photos stay on this phone.").waitFor();
  await page.getByText("They are not uploaded.").waitFor();
  const countBefore = (await page.getByTestId("photo-count").innerText()).trim();
  assert(countBefore.startsWith("3 "), `expected 3 photos, saw ${countBefore}`);

  await page.getByTestId("clear-photos").click();
  await page.getByRole("button", { name: "Clear photos" }).click();
  await page.getByTestId("photo-clear-status").waitFor();
  const status = await page.getByTestId("photo-clear-status").innerText();
  assert(status.includes("Removed 2 photos"), status);
  assert(status.includes("Readings and miles are still here"), status);
  const countAfter = (await page.getByTestId("photo-count").innerText()).trim();
  assert(countAfter.startsWith("1 "), `expected 1 photo left, saw ${countAfter}`);

  const stored = await page.evaluate(async (gif) => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("routebook", 2);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    });
    const entries = await new Promise((resolve, reject) => {
      const tx = db.transaction("entries", "readonly");
      const req = tx.objectStore("entries").getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    const old = entries.find((e) => e.id === "old-shift");
    const recent = entries.find((e) => e.id === "new-shift");
    const vehicles = await new Promise((resolve, reject) => {
      const open = indexedDB.open("routebook", 2);
      open.onsuccess = () => {
        const db2 = open.result;
        const tx = db2.transaction("vehicles", "readonly");
        const req = tx.objectStore("vehicles").getAll();
        req.onsuccess = () => {
          resolve(req.result);
          db2.close();
        };
        req.onerror = () => reject(req.error);
      };
    });
    return {
      name: "routebook",
      old,
      recentPhoto: recent?.startPhoto,
      recentMiles: recent ? [recent.startOdometer, recent.endOdometer, recent.note] : null,
      vehicleCount: vehicles.length,
    };
  }, GIF);
  assert(stored.old.startOdometer === 1000 && stored.old.endOdometer === 1042.5, "old miles changed");
  assert(stored.old.note === "old route", "old note changed");
  assert(stored.old.startPhoto == null && stored.old.endPhoto == null, "old photos were kept");
  assert(stored.recentPhoto === GIF, "recent legacy photo was rewritten");
  assert(stored.recentMiles[2] === "kept", "recent note changed");
  assert(stored.vehicleCount >= 1, "vehicles were deleted");
  console.log("cleared photos, mileage kept");

  await page.getByRole("button", { name: "Shifts", exact: true }).evaluate((button) => button.click());
  await page.getByText("1h 0m").waitFor();
  assert((await page.getByText("1970").count()) === 0, "a trip with no time was dated 1970");
  await page.getByRole("button", { name: /no clock/ }).waitFor();
  const tripLines = await page.getByTestId("trip-time").allInnerTexts();
  assert(tripLines.some((line) => line.includes("1h 0m")), `finished trip missing duration: ${tripLines.join(" | ")}`);
  assert(tripLines.every((line) => !line.includes("Invalid")), `bad time text: ${tripLines.join(" | ")}`);
  await page.screenshot({ path: "/opt/cursor/artifacts/glovejot_trip_list_duration.png" });
  await page.getByTestId("purpose-filter").filter({ hasText: /^Amazon$/ }).evaluate((button) => button.click());
  await page.getByText("Business – Amazon delivery").waitFor();
  const totals = await page.getByTestId("purpose-totals").innerText();
  assert(totals.includes("1 trip"), totals);
  assert(totals.includes("120"), totals);
  assert(totals.includes("Est."), totals);
  await page.getByTestId("purpose-totals").evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.screenshot({ path: "/opt/cursor/artifacts/milezjot_purpose_filter.png" });
  await page.getByTestId("purpose-filter-all").evaluate((button) => button.click());
  await page.getByRole("button", { name: /2,000/ }).click();
  const recentImg = page.getByAltText("Cropped odometer from the start of this shift");
  await recentImg.waitFor();
  assert((await recentImg.getAttribute("src")) === GIF, "legacy photo did not render");
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: /1,000/ }).click();
  assert((await page.locator("img[alt*='odometer']").count()) === 0, "cleared photos still render");
  const driveTime = await page.getByTestId("drive-time").innerText();
  assert(driveTime.includes("1h 0m"), driveTime);
  assert(!driveTime.includes("Invalid"), driveTime);
  await page.screenshot({ path: "/opt/cursor/artifacts/glovejot_trip_duration.png" });
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: /no clock/ }).click();
  assert((await page.getByTestId("drive-time").count()) === 0, "a trip with no times showed a duration");
  await page.getByRole("button", { name: "Back" }).click();

  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("routebook", 2);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    });
    const vehicles = await new Promise((resolve, reject) => {
      const tx = db.transaction("vehicles", "readonly");
      const req = tx.objectStore("vehicles").getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const vehicle = vehicles[0];
    await new Promise((resolve, reject) => {
      const tx = db.transaction("entries", "readwrite");
      const store = tx.objectStore("entries");
      const get = store.get("new-shift");
      get.onsuccess = () => {
        const entry = get.result;
        entry.startOdometer = 180000;
        entry.vehicleId = vehicle.id;
        entry.vehicleName = vehicle.name;
        store.put(entry);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("log-odometer").waitFor();

  await page.getByRole("button", { name: "Home", exact: true }).click();
  await page.getByTestId("log-odometer").click();
  await page.getByTestId("take-photo").click();
  await page.waitForFunction(() => window.__tracks.some((t) => t.readyState === "live"), null, {
    timeout: 10000,
  });
  console.log("camera live", await page.evaluate(() => window.__tracks.map((t) => t.readyState)));

  await page.evaluate(() => window.__setVisibility("hidden"));
  await page.waitForFunction(() => window.__tracks.every((t) => t.readyState === "ended"), null, {
    timeout: 5000,
  });
  const paused = await page.getByText("Camera paused.").count();
  console.log("hidden, tracks ended, paused copy", paused);

  await page.evaluate(() => window.__setVisibility("visible"));
  await page.waitForFunction(() => window.__tracks.some((t) => t.readyState === "live"), null, {
    timeout: 10000,
  });
  console.log("camera restored");

  await page.getByRole("button", { name: "Back" }).click();
  await page.waitForFunction(
    () => window.__tracks.every((t) => t.readyState === "ended"),
    null,
    { timeout: 5000 },
  );
  await page.waitForFunction(
    () => window.__workers.length > 0 && window.__workers.every((w) => w.__terminated),
    null,
    { timeout: 15000 },
  );
  const gear = await page.evaluate(() => ({
    tracks: window.__tracks.map((t) => t.readyState),
    workers: window.__workers.map((w) => w.__terminated === true),
  }));
  console.log("released", gear);
  assert(gear.tracks.every((s) => s === "ended"), "a camera track stayed live");
  assert(gear.workers.length > 0 && gear.workers.every(Boolean), "OCR worker was not terminated");

  await page.getByTestId("take-photo").click();
  await page.getByTestId("odo-frame").waitFor();
  await page.getByText("Pinch or slide until only the digits fill the orange box.").waitFor();
  await page.getByTestId("zoom-slider").waitFor();
  try {
    await page.waitForFunction(() => {
      const video = document.querySelector("video");
      const stage = document.querySelector(".camera-stage");
      if (!video || !video.videoWidth || !stage) return false;
      return video.getBoundingClientRect().width > stage.getBoundingClientRect().width * 2.4;
    });
  } catch (error) {
    const state = await page.evaluate(() => {
      const video = document.querySelector("video");
      const stage = document.querySelector(".camera-stage");
      return {
        text: document.body.innerText.slice(0, 400),
        videoWidth: video && video.videoWidth,
        videoCss: video && video.getBoundingClientRect().width,
        stage: stage && stage.getBoundingClientRect().width,
      };
    });
    console.log("camera not zoomed", state);
    throw error;
  }
  const fitted = await page.evaluate(async () => {
    const guide = document.querySelector("[data-testid=odo-frame]");
    const r = guide.getBoundingClientRect();
    const border = getComputedStyle(guide).borderTopColor;
    const zoom = document.querySelector("[data-testid=zoom-slider]").value;
    return { border, box: { width: r.width, height: r.height }, zoom };
  });
  console.log("frame", fitted);
  assert(fitted.border === "rgb(240, 180, 41)", `frame color ${fitted.border}`);
  assert(fitted.box.height < 80 && fitted.box.height > 40, `box height ${fitted.box.height}`);
  assert(fitted.box.width < 320, `box width ${fitted.box.width}`);
  assert(Number(fitted.zoom) >= 2.9, `zoom ${fitted.zoom}`);
  await page.screenshot({ path: "/opt/cursor/artifacts/glovejot_zoom_box.png" });
  await page.screenshot({ path: "/opt/cursor/artifacts/triplog_camera_aim.png" });
  await page.getByTestId("zoom-slider").evaluate((el) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(el, "1");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.waitForFunction(() => {
    const video = document.querySelector("video");
    const stage = document.querySelector(".camera-stage");
    return video && stage && video.getBoundingClientRect().width < stage.getBoundingClientRect().width * 1.35;
  });
  async function readFixture(src) {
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
      window.__blank = false;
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
      window.__lastCrop = crop;
      const scale = Math.min(crop.width / img.width, crop.height / img.height);
      window.__lastPlace = { crop, scale, img: { w: img.width, h: img.height } };
    }, src);
    console.log("placed", src, await page.evaluate(() => window.__lastPlace));
    await page.waitForTimeout(700);
    const reading = page.getByLabel("Odometer reading read from the photo");
    if (await page.getByTestId("keypad").count()) {
      await page.getByRole("button", { name: "Back" }).click();
      await page.getByRole("button", { name: "Take photo" }).waitFor();
    }
    if (!(await reading.count()) && (await page.getByRole("button", { name: "Take photo" }).count())) {
      const started = Date.now();
      await page.getByRole("button", { name: "Take photo" }).click();
      await reading.waitFor({ timeout: 45000 });
      console.log("shutter to confirm ms", Date.now() - started);
    }
    try {
      await reading.waitFor({ timeout: 45000 });
    } catch (error) {
      const alert = await page.locator("[role=alert]").allInnerTexts();
      throw new Error(`OCR did not confirm a reading. Alerts: ${alert.join(" | ")}. ${error.message}`);
    }
    return reading;
  }

  await page.screenshot({ path: "/opt/cursor/artifacts/glovejot_lcd_digits.png" });
  const reading235 = await readFixture("/tests/fixtures/odo-235181.jpg");
  const value235 = await reading235.inputValue();
  console.log("ocr 235", value235);
  assert(value235 === "235181", `read ${value235}`);
  await page.screenshot({ path: "/opt/cursor/artifacts/glovejot_after_235181.png" });
  await page.screenshot({ path: "/opt/cursor/artifacts/milezjot_confirm.png" });
  await page.screenshot({ path: "/opt/cursor/artifacts/triplog_confirm.png" });
  await reading235.fill("23588");
  await page.getByTestId("reading-doubt").waitFor();
  await page.getByRole("button", { name: "Confirm anyway" }).waitFor();
  await page.screenshot({ path: "/opt/cursor/artifacts/glovejot_short_reading_flag.png" });
  console.log("short reading flagged");
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByTestId("zoom-slider").evaluate((el) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(el, "1");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.waitForFunction(() => {
    const video = document.querySelector("video");
    const stage = document.querySelector(".camera-stage");
    return video && stage && video.getBoundingClientRect().width < stage.getBoundingClientRect().width * 1.35;
  });
  const reading136 = await readFixture("/tests/fixtures/odo-136126.jpg");
  const value136 = await reading136.inputValue();
  console.log("ocr 136", value136);
  assert(value136 === "136126", `read ${value136}`);
  await page.getByRole("button", { name: "Back" }).click();
  await page.evaluate(() => {
    window.__photo = null;
    window.__blank = true;
    window.__ocrCanvas = null;
    window.__odoCrop = null;
  });
  await page.getByRole("button", { name: "Take photo" }).click();
  await page.getByText("No digits found in the orange box.").waitFor({ timeout: 90000 });
  await page.getByTestId("type-it").waitFor();
  console.log("failed read offers Type it");
  await page.getByTestId("type-it").click();
  await page.getByTestId("keypad").waitFor();
  await page.screenshot({ path: "/opt/cursor/artifacts/triplog_keypad.png" });
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByTestId("log-odometer").waitFor();

  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("heading", { name: "Download CSV" }).waitFor();
  await page.getByTestId("save-csv").waitFor();
  await page.getByTestId("share-csv").waitFor();
  await page.screenshot({ path: "/opt/cursor/artifacts/glovejot_csv_options.png" });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("save-csv").click(),
  ]);
  const filename = download.suggestedFilename();
  console.log("download", filename);
  assert(filename.startsWith("triplog-") && filename.endsWith(".csv"), filename);
  assert((await page.evaluate(() => window.__shares.length)) === 0, "Save CSV opened the share sheet");
  await page.getByText("CSV saved to this phone.").waitFor();
  await page.getByTestId("share-csv").click();
  await page.waitForFunction(() => window.__shares.length === 1);
  const shared = await page.evaluate(() => window.__shares[0]);
  console.log("share", shared.name, shared.text.slice(0, 80));
  assert(shared.name.startsWith("triplog-") && shared.name.endsWith(".csv"), shared.name);
  assert(shared.text.includes("start odometer"), "csv header missing");
  assert(shared.text.includes("Delivery van"), "csv missing the saved vehicle");
  const csv = shared.text.replace(/^\uFEFF/, "");
  const header = csv.split(/\r?\n/)[0];
  assert(
    header === "date,start time,end time,vehicle,start odometer,end odometer,miles,purpose,note,verified,Start time,End time,Duration (minutes)",
    header,
  );
  const oldLine = csv.split(/\r?\n/).find((line) => line.includes("old route"));
  assert(oldLine && /,"[^"]*","[^"]*",60$/.test(oldLine.trim()), oldLine);
  const timeless = csv.split(/\r?\n/).find((line) => line.includes("no clock"));
  assert(timeless && timeless.trim().endsWith(`,"","",`), timeless);
  assert(!csv.includes("Invalid Date") && !csv.includes("NaN"), "csv showed a bad time");
  assert(filename.startsWith("triplog-"), filename);
  await page.evaluate((sample) => {
    const pre = document.createElement("pre");
    pre.id = "csv-sample";
    pre.textContent = sample;
    pre.style.cssText = "position:fixed;inset:0;z-index:9999;margin:0;background:#fff;color:#111;padding:16px;overflow:auto;font:14px/1.45 ui-monospace,monospace;white-space:pre-wrap";
    document.body.append(pre);
  }, csv);
  await page.screenshot({ path: "/opt/cursor/artifacts/glovejot_csv_sample.png" });
  await page.evaluate(() => document.getElementById("csv-sample")?.remove());
  await page.getByTestId("export-purposes").getByRole("button", { name: "Amazon", exact: true }).evaluate((button) => button.click());
  const [purposeDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("save-csv").click(),
  ]);
  const purposeName = purposeDownload.suggestedFilename();
  console.log("purpose download", purposeName);
  assert(purposeName.startsWith("triplog-amazon-") && purposeName.endsWith(".csv"), purposeName);
  await page.getByTestId("export-purposes").getByRole("button", { name: "All purposes", exact: true }).evaluate((button) => button.click());

  await page.getByRole("button", { name: "Home", exact: true }).evaluate((button) => button.click());
  await page.getByTestId("log-odometer").click();
  await page.getByTestId("type-reading").click();
  await page.getByTestId("reading-input").fill("12345");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByText("12,345", { exact: true }).waitFor();
  await page.getByRole("radio", { name: /^Business\s+Counted/ }).check();
  await page.locator("[data-testid=start-shift], [data-testid=end-shift]").click();
  await page.getByTestId("log-odometer").waitFor();
  console.log("manual entry saved");
  assert((await page.getByTestId("quick-check").count()) === 0, "a typed reading asked about the camera");

  await page.getByTestId("log-odometer").click();
  await page.getByTestId("take-photo").click();
  await page.getByTestId("odo-frame").waitFor();
  await page.screenshot({ path: "/opt/cursor/artifacts/triplog_camera_aim_end.png" });
  await page.getByTestId("open-keypad").click();
  await page.getByTestId("keypad-display").waitFor();
  const prefilled = await page.getByTestId("keypad-display").innerText();
  console.log("keypad prefilled", prefilled);
  assert(prefilled.replace(/,/g, "") === "12345", `keypad showed ${prefilled}`);
  await page.getByTestId("keypad-del").click();
  await page.getByTestId("keypad-6").click();
  await page.screenshot({ path: "/opt/cursor/artifacts/triplog_keypad_prefilled.png" });
  await page.getByTestId("keypad-done").click();
  await page.getByRole("button", { name: "Looks right" }).waitFor();
  await page.screenshot({ path: "/opt/cursor/artifacts/triplog_confirm_looks_right.png" });
  await page.getByRole("button", { name: "Looks right" }).click();
  await page.locator("[data-testid=end-shift], [data-testid=start-shift]").waitFor();
  if (await page.getByTestId("start-shift").count()) {
    await page.getByRole("radio", { name: /^Business\s+Counted/ }).check();
  }
  await page.locator("[data-testid=end-shift], [data-testid=start-shift]").click();
  try {
    await page.getByTestId("quick-check").waitFor({ timeout: 8000 });
  } catch (error) {
    console.log("after save", (await page.locator("body").innerText()).slice(0, 500));
    throw error;
  }
  await page.getByTestId("log-odometer").waitFor();
  await page.screenshot({ path: "/opt/cursor/artifacts/triplog_quick_check.png" });
  const beforeFeedback = requests.filter((url) => {
    try { return new URL(url).hostname !== "127.0.0.1"; } catch { return true; }
  });
  assert(beforeFeedback.length === 0, `data left before a tap: ${beforeFeedback.join(", ")}`);
  await page.getByTestId("thumb-up").click();
  const popup = page.locator("iframe[src*='tally.so']");
  await popup.waitFor({ timeout: 15000 });
  const popupSrc = await popup.getAttribute("src");
  const built = await page.evaluate(() => window.__feedbackUrl);
  console.log("feedback url", built);
  console.log("popup src", popupSrc);
  const builtUrl = new URL(built);
  assert(builtUrl.searchParams.get("result") === "manual", built);
  assert(builtUrl.searchParams.get("final_value") === "12346", built);
  assert(builtUrl.searchParams.get("version") === "triplog-beta", built);
  assert(builtUrl.searchParams.get("device") === "Android Chrome", built);
  assert(builtUrl.searchParams.get("ocr_value") == null, built);
  assert(Number(builtUrl.searchParams.get("seconds")) >= 0, built);
  assert(builtUrl.searchParams.get("how_did_it_go") === "Camera read it right", built);
  const popupUrl = new URL(popupSrc);
  assert(popupUrl.searchParams.get("result") === "manual", popupSrc);
  assert(popupUrl.searchParams.get("final_value") === "12346", popupSrc);
  await page.waitForFunction(() => {
    const frame = document.querySelector("iframe[src*='tally.so']");
    return frame && frame.getBoundingClientRect().height > 240;
  });
  await page.waitForTimeout(800);
  await page.screenshot({ path: "/opt/cursor/artifacts/triplog_feedback_form.png" });
  await page.evaluate(() => window.Tally.closePopup("gbM7oO"));
  await popup.waitFor({ state: "detached" });

  await page.getByTestId("log-odometer").click();
  await page.getByTestId("take-photo").click();
  await page.getByTestId("open-keypad").click();
  await page.getByTestId("keypad-done").click();
  await page.getByTestId("confirm-reading").click();
  await page.locator("[data-testid=end-shift], [data-testid=start-shift]").waitFor();
  if (await page.getByTestId("start-shift").count()) {
    await page.getByRole("radio", { name: /^Business\s+Counted/ }).check();
  }
  await page.locator("[data-testid=end-shift], [data-testid=start-shift]").click();
  await page.getByTestId("quick-check").waitFor();
  await page.waitForTimeout(8500);
  assert((await page.getByTestId("quick-check").count()) === 0, "the check stayed up");
  console.log("quick check hid itself");

  await page.getByRole("button", { name: "More", exact: true }).evaluate((button) => button.click());
  await page.getByTestId("ask-camera").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "/opt/cursor/artifacts/triplog_ask_setting.png" });
  assert((await page.getByTestId("ask-camera").innerText()).includes("On"), await page.getByTestId("ask-camera").innerText());
  await page.getByTestId("ask-camera").click();
  await page.getByTestId("ask-camera").filter({ hasText: "Off" }).waitFor();
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "More", exact: true }).evaluate((button) => button.click());
  await page.getByTestId("ask-camera").waitFor();
  assert((await page.getByTestId("ask-camera").innerText()).includes("Off"), "the setting was reset");
  await page.getByTestId("ask-camera").click();
  await page.getByRole("button", { name: "Home", exact: true }).evaluate((button) => button.click());
  await page.getByTestId("log-odometer").waitFor();

  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    if (!reg.active) throw new Error("service worker inactive");
  });
  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("log-odometer").waitFor();
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("log-odometer").waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "More", exact: true }).evaluate((button) => button.click());
  await page.getByText("They are not uploaded.").waitFor();
  await page.getByText("Feedback is sent only when you tap to send it.").waitFor();
  const offlineRequests = requests.length;
  await page.getByTestId("send-feedback").click();
  await page.waitForTimeout(400);
  assert((await page.locator("iframe[src*='tally.so']").count()) === 0, "offline still opened feedback");
  assert(requests.length === offlineRequests, "offline still requested the form");
  console.log("offline reload ok");

  const outside = [...new Set(requests.filter((url) => {
    try {
      const host = new URL(url).hostname;
      if (host === "127.0.0.1" || host === "tally.so" || host.endsWith(".tally.so")) return false;
      // The Tally form's own page loads its telemetry after a tap. Nothing is sent before that.
      if (host.endsWith(".sentry.io")) return false;
      return true;
    } catch {
      return true;
    }
  }))];
  console.log("external requests", outside);
  assert(outside.length === 0, `data left the device: ${outside.join(", ")}`);
  assert(!requests.some((url) => /jsdelivr|unpkg|google-analytics|googletagmanager/i.test(url)), "CDN request");

  await context.close();
  console.log("BROWSER_OK");
} finally {
  await browser.close();
  server.kill("SIGTERM");
}
