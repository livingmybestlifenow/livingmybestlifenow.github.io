// Recover data combines copies without deleting the current log. Phone width matches a Samsung S22.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";

const require = createRequire("/tmp/pw/package.json");
const { chromium } = require("playwright-core");
const PORT = 8842;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
  cwd: new URL("..", import.meta.url),
  stdio: "ignore",
});
const browser = await chromium.launch({
  executablePath: "/usr/local/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

try {
  for (let i = 0; i < 40; i += 1) {
    try { if ((await fetch(`${ORIGIN}/routebook/`)).ok) break; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  fs.mkdirSync("/opt/cursor/artifacts", { recursive: true });
  const page = await browser.newPage({
    viewport: { width: 360, height: 780 },
    isMobile: true,
    hasTouch: true,
    userAgent: "Mozilla/5.0 (Linux; Android 14; SM-S901U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
  });
  page.on("pageerror", (err) => { throw err; });
  await page.addInitScript(() => sessionStorage.setItem("routebook-link-offered", "1"));
  await page.goto(`${ORIGIN}/routebook/`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("guide-sheet").waitFor({ timeout: 15000 });
  await page.getByTestId("guide-skip").click();
  await page.getByTestId("guide-sheet").waitFor({ state: "detached" });
  await page.getByTestId("log-odometer").waitFor({ timeout: 15000 });
  await page.locator("nav").getByRole("button", { name: "More", exact: true }).evaluate((el) => el.click());
  await page.getByTestId("recover-open").waitFor();
  await page.getByTestId("download-backup").waitFor();
  await page.getByTestId("recover-open").evaluate((el) => el.click());
  await page.getByTestId("recover-screen").waitFor();
  await page.getByTestId("recover-empty").waitFor();
  const freshFit = await page.getByTestId("recover-screen").evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  assert.equal(freshFit, true);
  await page.screenshot({ path: "/opt/cursor/artifacts/recover-empty.png" });
  await page.getByRole("button", { name: "Close" }).click();

  await page.evaluate(async () => {
    const open = (name, version, upgrade) => new Promise((resolve, reject) => {
      const req = indexedDB.open(name, version);
      req.onupgradeneeded = () => upgrade(req.result);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    });
    const current = await open("routebook", 3, (db) => {
      if (!db.objectStoreNames.contains("vehicles")) db.createObjectStore("vehicles", { keyPath: "id" });
      if (!db.objectStoreNames.contains("entries")) db.createObjectStore("entries", { keyPath: "id" });
      if (!db.objectStoreNames.contains("prefs")) db.createObjectStore("prefs");
      if (!db.objectStoreNames.contains("purposes")) db.createObjectStore("purposes", { keyPath: "id" });
      if (!db.objectStoreNames.contains("autoSnapshots")) db.createObjectStore("autoSnapshots", { keyPath: "id" });
    });
    const tx = current.transaction(["vehicles", "entries", "purposes", "autoSnapshots"], "readwrite");
    tx.objectStore("vehicles").put({ id: "van", name: "Old Van", createdAt: 1 });
    tx.objectStore("purposes").put({ id: "amazon", name: "Amazon", business: true, hidden: false, createdAt: 1 });
    tx.objectStore("entries").put({
      id: "a", vehicleId: "van", vehicleName: "Old Van", purpose: "amazon", purposeLabel: "Amazon", purposeBusiness: true,
      startOdometer: 100, endOdometer: 110, startTime: new Date(2026, 0, 2, 9).getTime(), endTime: new Date(2026, 0, 2, 10).getTime(),
      startPhoto: "data:image/gif;base64,abc", note: "live", updatedAt: 500, createdAt: 500, startVerified: true, endVerified: true,
    });
    const older = {
      kind: "routebook-backup",
      entries: [{
        id: "a", vehicleId: "van", vehicleName: "Old Van", purpose: "amazon", purposeLabel: "Amazon",
        startOdometer: 100, endOdometer: 110, startTime: new Date(2026, 0, 2, 9).getTime(), note: "stale", updatedAt: 100, createdAt: 100,
      }, {
        id: "b", vehicleId: "van", vehicleName: "Old Van", purpose: "amazon", purposeLabel: "Amazon",
        startOdometer: 200, endOdometer: 230, startTime: new Date(2026, 10, 20, 9).getTime(), note: "november", updatedAt: 200, createdAt: 200,
      }],
      vehicles: [{ id: "van", name: "Old Van", createdAt: 1 }],
      purposes: [],
    };
    tx.objectStore("autoSnapshots").put({ id: "snap-1", at: new Date(2026, 10, 20).getTime(), tripCount: 2, reason: "save", encoding: "json", bytes: JSON.stringify(older) });
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
    current.close();
    const safety = await open("routebook-safety", 1, (db) => {
      if (!db.objectStoreNames.contains("snapshots")) db.createObjectStore("snapshots", { keyPath: "id" });
    });
    const stx = safety.transaction("snapshots", "readwrite");
    stx.objectStore("snapshots").put({
      id: "routebook-v2-1", db: "routebook", version: 2, savedAt: new Date(2026, 0, 3).getTime(),
      stores: [{
        name: "entries",
        records: [{
          key: "a",
          value: {
            id: "a", vehicleId: "van", vehicleName: "Old Van", purpose: "amazon", purposeLabel: "Amazon",
            startOdometer: 100, endOdometer: 112, startTime: new Date(2026, 0, 2, 9).getTime(), note: "safety newer", updatedAt: 800, createdAt: 500,
          },
        }],
      }],
    });
    await new Promise((resolve, reject) => { stx.oncomplete = resolve; stx.onerror = () => reject(stx.error); });
    safety.close();
    localStorage.setItem("glovejot-export", JSON.stringify({
      kind: "routebook-backup",
      entries: [{
        id: "c", vehicleId: "van", vehicleName: "Old Van", purpose: "amazon", purposeLabel: "Amazon",
        startOdometer: 300, endOdometer: 305, startTime: new Date(2026, 4, 2, 9).getTime(), note: "may", updatedAt: 900, createdAt: 900,
      }],
    }));
    localStorage.setItem("routebook-guide-seen", "1");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  const sheet = page.getByTestId("guide-sheet");
  if (await sheet.count()) await page.getByTestId("guide-skip").click();
  await page.locator("nav").getByRole("button", { name: "Home", exact: true }).evaluate((el) => el.click());
  await page.getByTestId("log-odometer").waitFor({ timeout: 15000 });
  assert.equal(await page.getByText(/unaccounted|Possible typo/).count(), 0);
  await page.locator("nav").getByRole("button", { name: "More", exact: true }).evaluate((el) => el.click());
  await page.getByTestId("recover-open").evaluate((el) => el.click());
  await page.getByTestId("recover-source").first().waitFor();
  const preview = await page.getByTestId("recover-preview").innerText();
  assert.match(preview, /Jan/);
  assert.match(preview, /Nov|May/);
  assert.match(preview, /Adds/);
  const fit = await page.getByTestId("recover-screen").evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  assert.equal(fit, true);
  await page.screenshot({ path: "/opt/cursor/artifacts/recover-preview.png" });
  await page.getByTestId("recover-files").setInputFiles({
    name: "extra.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("date,vehicle,start odometer,end odometer,miles,purpose,note\n2026-06-02,Old Van,400,410,,Amazon,from csv\n"),
  });
  await page.getByText("extra.csv").first().waitFor();
  await page.getByTestId("recover-merge").evaluate((el) => el.click());
  await page.getByTestId("recover-summary").waitFor();
  assert.match(await page.getByTestId("recover-summary").innerText(), /Added/);
  assert.match(await page.getByTestId("recover-summary").innerText(), /Nothing was deleted/);
  const stored = await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open("routebook");
    req.onsuccess = () => {
      const db = req.result;
      const get = db.transaction("entries").objectStore("entries").getAll();
      get.onsuccess = () => { db.close(); resolve(get.result.map((row) => ({ id: row.id, note: row.note, photo: row.startPhoto, end: row.endOdometer }))); };
    };
  }));
  const byId = Object.fromEntries(stored.map((row) => [row.id, row]));
  assert.equal(byId.a.note, "safety newer");
  assert.equal(byId.a.photo, "data:image/gif;base64,abc");
  assert.equal(byId.a.end, 112);
  assert.ok(byId.b);
  assert.ok(byId.c);
  assert.equal(stored.filter((row) => row.id === "a").length, 1);
  assert.equal(await page.getByText(/unaccounted/).count(), 0);
  console.log("RECOVER_OK");
} finally {
  await browser.close();
  server.kill("SIGTERM");
}
