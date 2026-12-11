// Old trips survive, import undo only removes its batch, gaps and the report stay optional.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const require = createRequire("/tmp/pw/package.json");
const { chromium } = require("playwright-core");
const PORT = 8824;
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
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  page.on("pageerror", (err) => { throw err; });
  await page.addInitScript(() => sessionStorage.setItem("routebook-link-offered", "1"));
  await page.goto(`${ORIGIN}/routebook/robots.txt`);
  await page.evaluate(async () => {
    await new Promise((resolve) => {
      const req = indexedDB.open("routebook", 3);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("vehicles")) db.createObjectStore("vehicles", { keyPath: "id" });
        if (!db.objectStoreNames.contains("entries")) db.createObjectStore("entries", { keyPath: "id" });
        if (!db.objectStoreNames.contains("prefs")) db.createObjectStore("prefs");
        if (!db.objectStoreNames.contains("purposes")) db.createObjectStore("purposes", { keyPath: "id" });
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(["vehicles", "entries", "purposes", "prefs"], "readwrite");
        tx.objectStore("vehicles").put({ id: "van", name: "Old Van", createdAt: 1 });
        tx.objectStore("purposes").put({ id: "personal", name: "Personal", business: false, hidden: false, createdAt: 1 });
        tx.objectStore("purposes").put({ id: "amazon", name: "Amazon", business: true, hidden: false, createdAt: 2 });
        tx.objectStore("entries").put({
          id: "older-import", vehicleId: "van", vehicleName: "Old Van", purpose: "amazon", purposeLabel: "Amazon", purposeBusiness: true,
          startOdometer: 90, endOdometer: 100, startTime: new Date(2026, 0, 1, 9).getTime(), endTime: new Date(2026, 0, 1, 10).getTime(),
          startVerified: true, endVerified: true, origin: "imported", startSource: "imported", createdAt: 0, updatedAt: 0,
        });
        tx.objectStore("entries").put({
          id: "old-trip", vehicleId: "van", vehicleName: "Old Van", purpose: "amazon", purposeLabel: "Amazon", purposeBusiness: true,
          startOdometer: 100, endOdometer: 110, startTime: new Date(2026, 0, 2, 9).getTime(), endTime: new Date(2026, 0, 2, 10).getTime(),
          startVerified: true, endVerified: true, startPhoto: "data:image/gif;base64,abc", createdAt: 1, updatedAt: 1,
        });
        tx.objectStore("entries").put({
          id: "next-trip", vehicleId: "van", vehicleName: "Old Van", purpose: "amazon", purposeLabel: "Amazon", purposeBusiness: true,
          startOdometer: 140, endOdometer: 150, startTime: new Date(2026, 0, 3, 9).getTime(), endTime: new Date(2026, 0, 3, 10).getTime(),
          startVerified: true, endVerified: true, createdAt: 2, updatedAt: 2,
        });
        tx.objectStore("entries").put({
          id: "back-trip", vehicleId: "van", vehicleName: "Old Van", purpose: "amazon", purposeLabel: "Amazon", purposeBusiness: true,
          startOdometer: 130, endOdometer: 135, startTime: new Date(2026, 0, 4, 9).getTime(), endTime: new Date(2026, 0, 4, 10).getTime(),
          startVerified: true, endVerified: true, createdAt: 3, updatedAt: 3,
        });
        tx.objectStore("prefs").put({ v: 1 }, "guideSeen");
        tx.objectStore("prefs").put("van", "lastVehicleId");
        tx.objectStore("prefs").put(["kept-dismissal"], "gapDismissed");
        tx.objectStore("prefs").put([{ vehicleId: "van", year: 2026, start: 90, end: 200 }], "yearReadings");
        tx.oncomplete = () => { db.close(); resolve(); };
      };
    });
    localStorage.setItem("routebook-guide-seen", "1");
  });
  await page.goto(`${ORIGIN}/routebook/`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("log-odometer").waitFor({ timeout: 15000 });
  assert.equal(await page.getByTestId("guide-sheet").count(), 0);
  const week = page.getByRole("button", { name: /\$\d/ }).first();
  await week.waitFor();
  assert.doesNotMatch(await page.locator("body").innerText(), /unaccounted|Possible typo|Mark as Personal/);
  await week.evaluate((el) => el.click());
  await page.locator("button", { hasText: "Old Van" }).first().waitFor();
  assert.equal(await page.getByTestId("odo-gap").count(), 0);
  assert.equal(await page.getByRole("button", { name: "Mark as Personal" }).count(), 0);
  assert.doesNotMatch(await page.locator("body").innerText(), /unaccounted|Possible typo/);
  const before = await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open("routebook");
    req.onsuccess = () => {
      const db = req.result;
      const get = db.transaction("entries").objectStore("entries").get("old-trip");
      get.onsuccess = () => { const row = get.result; db.close(); resolve({ photo: row.startPhoto, start: row.startOdometer }); };
    };
  }));
  assert.equal(before.photo, "data:image/gif;base64,abc");
  assert.equal(before.start, 100);
  const keptGap = await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open("routebook");
    req.onsuccess = () => {
      const db = req.result;
      const get = db.transaction("prefs").objectStore("prefs").get("gapDismissed");
      get.onsuccess = () => { db.close(); resolve(get.result); };
    };
  }));
  assert.deepEqual(keptGap, ["kept-dismissal"]);
  await page.getByRole("button", { name: "Summary", exact: true }).evaluate((el) => el.click());
  await page.locator("#year-tools").waitFor();
  assert.match(await page.locator("#year-tools").innerText(), /Odometer on Jan 1/);
  assert.match(await page.locator("#year-tools").innerText(), /Odometer on Dec 31 \(or today\)/);
  assert.match(await page.getByTestId("year-reading").innerText(), /110 mi total · 35 business · 75 personal · 31\.8% business use/);
  await page.locator("[data-print]").evaluate((el) => el.click());
  assert.match(await page.locator("#year-report").innerText(), /not tax advice/);
  assert.match(await page.locator("#year-report").innerText(), /enter current IRS rate/);
  await page.locator("[data-year]").fill("1999");
  await page.locator("[data-print]").evaluate((el) => el.click());
  assert.match(await page.locator("#year-report").innerText(), /No trips for this choice/);
  await page.getByRole("button", { name: "More", exact: true }).evaluate((el) => el.click());
  await page.getByTestId("import-csv-open").evaluate((el) => el.click());
  await page.getByTestId("import-csv").setInputFiles({
    name: "trips.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("date,start time,end time,vehicle,start odometer,end odometer,miles,purpose,note\n2026-04-04,09:00,10:00,Old Van,400,412,,Amazon,imported only\n"),
  });
  await page.getByTestId("import-confirm").evaluate((el) => el.click());
  await page.getByRole("button", { name: "Undo last import" }).waitFor();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Undo last import" }).evaluate((el) => el.click());
  await page.getByRole("button", { name: "Undo last import" }).waitFor({ state: "detached" });
  const kept = await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open("routebook");
    req.onsuccess = () => {
      const db = req.result;
      const get = db.transaction("entries").objectStore("entries").getAll();
      get.onsuccess = () => {
        const rows = get.result;
        db.close();
        resolve({
          older: rows.some((row) => row.id === "older-import"),
          logged: rows.some((row) => row.id === "old-trip" && row.startPhoto === "data:image/gif;base64,abc"),
          imported: rows.filter((row) => row.importBatchId).length,
        });
      };
    };
  }));
  assert.equal(kept.older, true);
  assert.equal(kept.logged, true);
  assert.equal(kept.imported, 0);
  assert.equal(await page.getByRole("link", { name: "Open in Chrome" }).count(), 0);

  const android = await browser.newPage({
    viewport: { width: 390, height: 844 },
    userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 Instagram",
  });
  await android.addInitScript(() => { localStorage.setItem("routebook-guide-seen", "1"); sessionStorage.setItem("routebook-link-offered", "1"); });
  await android.goto(`${ORIGIN}/routebook/`, { waitUntil: "domcontentloaded" });
  await android.getByRole("link", { name: "Open in Chrome" }).waitFor();
  await android.getByRole("button", { name: "Copy link" }).waitFor();
  await android.close();
  const chromeAndroid = await browser.newPage({
    viewport: { width: 390, height: 844 },
    userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
  });
  await chromeAndroid.addInitScript(() => { localStorage.setItem("routebook-guide-seen", "1"); sessionStorage.setItem("routebook-link-offered", "1"); });
  await chromeAndroid.goto(`${ORIGIN}/routebook/`, { waitUntil: "domcontentloaded" });
  await chromeAndroid.getByTestId("log-odometer").waitFor();
  assert.equal(await chromeAndroid.getByRole("link", { name: "Open in Chrome" }).count(), 0);
  await chromeAndroid.close();
  const offline = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await offline.addInitScript(() => { localStorage.setItem("routebook-guide-seen", "1"); sessionStorage.setItem("routebook-link-offered", "1"); });
  await offline.goto(`${ORIGIN}/routebook/`, { waitUntil: "domcontentloaded" });
  await offline.getByTestId("log-odometer").waitFor();
  await offline.evaluate(async () => {
    await navigator.serviceWorker.register("/routebook/sw.js");
    await navigator.serviceWorker.ready;
  });
  await offline.context().setOffline(true);
  await offline.goto(`${ORIGIN}/routebook/`, { waitUntil: "domcontentloaded" });
  await offline.getByText("You’re offline. Logging still works on this phone.").waitFor({ timeout: 15000 });
  await offline.getByTestId("log-odometer").waitFor({ timeout: 15000 });
  await offline.context().setOffline(false);
  console.log("LOG_EXTRAS_OK");
} finally {
  await browser.close();
  server.kill("SIGTERM");
}
