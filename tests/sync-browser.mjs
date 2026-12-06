// Desktop shows the QR code. The phone scans it, or types it, and the log syncs.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";

const require = createRequire("/tmp/pw/package.json");
const { chromium } = require("playwright-core");
const PORT = 8808;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const STEPS = "On your phone, open TripLog → More → Link a computer → scan this code.";

const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
  cwd: new URL("..", import.meta.url),
  stdio: "ignore",
});
const browser = await chromium.launch({
  executablePath: "/usr/local/bin/google-chrome",
  headless: true,
  args: [
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--disable-features=WebRtcHideLocalIpsWithMdns",
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
  ],
});

function assertOk(cond, message) {
  if (!cond) throw new Error(message);
}

async function waitUp() {
  for (let i = 0; i < 40; i += 1) {
    try { if ((await fetch(`${ORIGIN}/routebook/`)).ok) return; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("routebook did not start");
}

async function boot(page) {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto(`${ORIGIN}/routebook/`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("log-odometer").waitFor({ timeout: 15000 });
  if (await page.getByTestId("guide-skip").count()) {
    await page.getByTestId("guide-skip").evaluate((el) => el.click());
    await page.getByTestId("guide-sheet").waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  }
  return errors;
}

async function openMore(page) {
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("heading", { name: "More" }).waitFor();
}

async function waitForNote(page, id, note) {
  const started = Date.now();
  let last = "";
  while (Date.now() - started < 12000) {
    last = await page.evaluate(async (id) => {
      const db = await window.routebookDb();
      const row = await db.get("entries", id);
      return row ? `${row.note}|${row.startPhoto || ""}` : `missing:${window.routebookDbName || "routebook"}`;
    }, id);
    if (last.startsWith(`${note}|`) && last.includes("phonephoto")) return last;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`trip note stayed ${last}`);
}

async function readStore(page, dbName, id) {
  return page.evaluate(async ({ dbName, id }) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(dbName);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    if (!db.objectStoreNames.contains("entries")) {
      db.close();
      return null;
    }
    const row = await new Promise((resolve, reject) => {
      const tx = db.transaction("entries", "readonly");
      const get = tx.objectStore("entries").get(id);
      get.onsuccess = () => resolve(get.result || null);
      get.onerror = () => reject(get.error);
    });
    db.close();
    return row;
  }, { dbName, id });
}

async function seedTrip(page, id, note) {
  await page.evaluate(async ({ id, note }) => {
    const db = await window.routebookDb();
    const now = Date.now();
    await db.put("entries", {
      id,
      vehicleId: "van",
      vehicleName: "Joe Van",
      purpose: "business",
      note,
      startOdometer: 12000,
      endOdometer: 12018,
      startTime: now - 3600000,
      endTime: now - 1800000,
      dateOnly: false,
      startVerified: true,
      endVerified: true,
      startPhoto: "data:image/jpeg;base64,phonephoto",
      endPhoto: "data:image/jpeg;base64,endphoto",
      updatedAt: now,
      createdAt: now,
    });
  }, { id, note });
}

function desktopContext() {
  return browser.newContext({ viewport: { width: 1280, height: 800 } });
}

function phoneContext() {
  return browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
  });
}

try {
  await waitUp();
  fs.mkdirSync("/opt/cursor/artifacts", { recursive: true });

  const phone = await (await phoneContext()).newPage();
  const phoneErrors = await boot(phone);
  await openMore(phone);
  await phone.getByTestId("link-desktop").scrollIntoViewIfNeeded();
  await phone.getByRole("heading", { name: "Link a computer" }).waitFor();
  assert.equal(await phone.getByTestId("link-qr").count(), 0);
  assert.equal(await phone.getByRole("button", { name: "Link a computer" }).count(), 1);
  const names = await phone.evaluate(async () => {
    const listed = indexedDB.databases ? await indexedDB.databases() : [];
    return listed.map((db) => db.name);
  });
  assert.ok(names.includes("routebook"));
  assert.equal(names.includes("routebook-desktop-link"), false);
  const libs = await phone.evaluate(() => {
    const scripts = [...document.scripts].map((script) => script.src);
    return {
      qr: typeof qrcode === "function",
      jsqr: typeof jsQR === "function",
      scripts,
    };
  });
  assert.equal(libs.qr, true);
  assert.equal(libs.jsqr, true);
  assert.equal(libs.scripts.some((src) => src.includes("cdn.") || src.includes("unpkg")), false);
  assert.deepEqual(phoneErrors, []);
  await phone.context().close();

  const deskContext = await desktopContext();
  const desk = await deskContext.newPage();
  const deskErrors = await boot(desk);
  const qr = desk.getByTestId("link-qr");
  await qr.waitFor({ timeout: 15000 });
  await desk.getByTestId("link-steps").waitFor();
  assert.equal(await desk.getByTestId("link-steps").innerText(), STEPS);
  await desk.waitForFunction(() => {
    const err = document.querySelector("[data-testid=link-error]");
    const count = document.querySelector("[data-testid=link-countdown]");
    return Boolean(err && err.textContent === "" && count && /Refreshes in \d+:\d{2}/.test(count.textContent || ""));
  }, { timeout: 15000 });
  const countdown = await desk.getByTestId("link-countdown").innerText();
  assert.match(countdown, /Refreshes in \d+:\d{2}/);
  await desk.waitForFunction(() => {
    const code = document.querySelector("[data-testid=link-code]");
    return code && code.value.startsWith("triplog:");
  });
  const rendered = await desk.evaluate(() => {
    const img = document.querySelector("[data-testid=link-qr]");
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return {
      width: img.naturalWidth,
      text: window.jsQR(image.data, image.width, image.height)?.data || "",
      typed: document.querySelector("[data-testid=link-code]").value,
    };
  });
  assert.ok(rendered.width >= 200, `QR was ${rendered.width}px wide`);
  assert.equal(rendered.text, rendered.typed);
  assert.match(rendered.text, /^triplog:[a-f0-9]{32}\./);
  await desk.screenshot({ path: "/opt/cursor/artifacts/desktop_qr_code.png" });
  await desk.getByRole("button", { name: "Cancel" }).click();
  await desk.getByTestId("link-qr-dialog").waitFor({ state: "detached" });
  await openMore(desk);
  await desk.getByTestId("link-desktop").scrollIntoViewIfNeeded();
  await desk.getByRole("heading", { name: "Link to phone" }).waitFor();
  await desk.getByRole("button", { name: "Show QR code" }).click();
  await desk.getByTestId("link-qr").waitFor();
  assert.equal(await desk.getByTestId("link-steps").innerText(), STEPS);
  assert.deepEqual(deskErrors, []);
  await deskContext.close();

  const short = await desktopContext();
  await short.addInitScript(() => { window.__TRIPLOG_ROOM_TTL_MS = 3000; });
  const shortPage = await short.newPage();
  const shortErrors = await boot(shortPage);
  await shortPage.getByTestId("link-code").waitFor({ timeout: 15000 });
  await shortPage.waitForFunction(() => {
    const code = document.querySelector("[data-testid=link-code]");
    return code && code.value.startsWith("triplog:");
  });
  const firstCode = await shortPage.getByTestId("link-code").inputValue();
  await shortPage.waitForFunction((previous) => {
    const code = document.querySelector("[data-testid=link-code]");
    const count = document.querySelector("[data-testid=link-countdown]");
    return Boolean(code && code.value.startsWith("triplog:") && code.value !== previous && count && /Refreshes in|Refreshing code/.test(count.textContent || ""));
  }, firstCode, { timeout: 12000 });
  const secondCode = await shortPage.getByTestId("link-code").inputValue();
  assert.notEqual(secondCode, firstCode);
  assert.match(secondCode, /^triplog:[a-f0-9]{32}\./);
  assert.deepEqual(shortErrors, []);
  await short.close();

  const linkDeskContext = await desktopContext();
  const linkDesk = await linkDeskContext.newPage();
  const linkDeskErrors = await boot(linkDesk);
  await linkDesk.getByTestId("link-code").waitFor({ timeout: 15000 });
  await linkDesk.waitForFunction(() => {
    const code = document.querySelector("[data-testid=link-code]");
    return code && code.value.startsWith("triplog:");
  });
  const scanCode = await linkDesk.getByTestId("link-code").inputValue();
  const linkPhoneContext = await phoneContext();
  const linkPhone = await linkPhoneContext.newPage();
  const linkPhoneErrors = await boot(linkPhone);
  await seedTrip(linkPhone, "e2e-trip", "phone-side");
  await linkPhone.evaluate((code) => {
    window.BarcodeDetector = class {
      async detect() { return [{ rawValue: code }]; }
    };
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 64, height: 64 });
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, 64, 64);
      if (typeof canvas.captureStream !== "function") return real({ video: true, audio: false });
      return canvas.captureStream(15);
    };
  }, scanCode);
  await openMore(linkPhone);
  await linkPhone.getByTestId("link-desktop").scrollIntoViewIfNeeded();
  await linkPhone.getByRole("button", { name: "Link a computer" }).evaluate((el) => el.click());
  await linkPhone.getByTestId("link-confirm").waitFor({ timeout: 15000 });
  await linkPhone.screenshot({ path: "/opt/cursor/artifacts/phone_scan_confirm.png" });
  assert.match(await linkPhone.locator("h2").filter({ hasText: "Link this computer?" }).innerText(), /Link this computer\?/);
  await linkPhone.getByTestId("link-confirm").click();
  await linkDesk.waitForFunction(() => {
    const status = document.querySelector("[data-link-banner] [data-status]");
    return status && /Linked/.test(status.textContent || "");
  }, { timeout: 25000 });
  await linkPhone.waitForFunction(() => {
    const status = document.querySelector("[data-link-banner] [data-status]");
    return status && /Linked to desktop/.test(status.textContent || "");
  }, { timeout: 10000 });
  const desktopRow = await readStore(linkDesk, "routebook-desktop-link", "e2e-trip");
  assert.equal(desktopRow && desktopRow.note, "phone-side");
  assert.equal(desktopRow.startPhoto, null);
  assert.equal(desktopRow.endPhoto, null);
  const phoneRow = await readStore(linkPhone, "routebook", "e2e-trip");
  assert.equal(phoneRow.startPhoto, "data:image/jpeg;base64,phonephoto");
  await linkDesk.evaluate(async () => {
    const db = await window.routebookDb();
    const row = await db.get("entries", "e2e-trip");
    if (!row) throw new Error(`desktop copy missing trip (${window.routebookDbName || "routebook"})`);
    row.note = "from-desktop";
    row.updatedAt = Date.now() + 10000;
    await db.put("entries", row);
  });
  await waitForNote(linkPhone, "e2e-trip", "from-desktop");
  const linkedDialog = linkDesk.getByTestId("link-qr-dialog");
  if (await linkedDialog.count()) {
    await linkedDialog.getByRole("button", { name: "Cancel" }).click();
    await linkedDialog.waitFor({ state: "detached" });
  }
  await linkDesk.screenshot({ path: "/opt/cursor/artifacts/desktop_linked.png" });
  await linkDesk.getByRole("button", { name: "Unlink" }).click();
  await linkPhone.waitForFunction(() => !document.querySelector("[data-link-banner]"), { timeout: 8000 }).catch(() => {});
  const phoneAfter = await readStore(linkPhone, "routebook", "e2e-trip");
  assert.equal(phoneAfter.note, "from-desktop");
  assert.equal(phoneAfter.startPhoto, "data:image/jpeg;base64,phonephoto");
  assert.deepEqual(linkDeskErrors, []);
  assert.deepEqual(linkPhoneErrors, []);
  await linkDeskContext.close();
  await linkPhoneContext.close();

  const manualDeskContext = await desktopContext();
  const manualDesk = await manualDeskContext.newPage();
  const manualDeskErrors = await boot(manualDesk);
  await manualDesk.waitForFunction(() => {
    const code = document.querySelector("[data-testid=link-code]");
    return code && code.value.startsWith("triplog:");
  }, { timeout: 15000 });
  const typed = await manualDesk.getByTestId("link-code").inputValue();
  const manualPhoneContext = await phoneContext();
  const manualPhone = await manualPhoneContext.newPage();
  const manualPhoneErrors = await boot(manualPhone);
  await seedTrip(manualPhone, "manual-trip", "typed-on-phone");
  await manualPhone.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("denied", "NotAllowedError");
    };
  });
  await openMore(manualPhone);
  await manualPhone.getByTestId("link-desktop").scrollIntoViewIfNeeded();
  await manualPhone.getByRole("button", { name: "Link a computer" }).evaluate((el) => el.click());
  await manualPhone.getByTestId("link-manual").waitFor({ timeout: 10000 });
  const blocked = await manualPhone.getByTestId("link-cam-error").innerText();
  assert.match(blocked, /Camera access is blocked/);
  await manualPhone.screenshot({ path: "/opt/cursor/artifacts/phone_manual_code.png" });
  await manualPhone.getByTestId("link-manual").fill(typed);
  await manualPhone.getByTestId("link-manual-go").click();
  await manualPhone.getByTestId("link-confirm").click();
  await manualDesk.waitForFunction(() => {
    const status = document.querySelector("[data-link-banner] [data-status]");
    return status && /Linked/.test(status.textContent || "");
  }, { timeout: 25000 });
  const manualRow = await readStore(manualDesk, "routebook-desktop-link", "manual-trip");
  assert.equal(manualRow && manualRow.note, "typed-on-phone");
  assert.equal(manualRow.startPhoto, null);
  assert.deepEqual(manualDeskErrors, []);
  assert.deepEqual(manualPhoneErrors, []);
  await manualDeskContext.close();
  await manualPhoneContext.close();

  assertOk(fs.existsSync("/opt/cursor/artifacts/desktop_qr_code.png"), "desktop QR screenshot missing");
  console.log("SYNC_BROWSER_OK");
} finally {
  await browser.close();
  server.kill("SIGTERM");
}
