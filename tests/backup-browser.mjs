// Phone checks for automatic backups, the reminder, and encrypted restore.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const require = createRequire("/tmp/pw/package.json");
const { chromium } = require("playwright-core");
const PORT = 8783;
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
  const click = (locator) => locator.evaluate((el) => el.click());

  await page.goto(`${ORIGIN}/routebook/robots.txt`);
  await page.evaluate(async () => {
    localStorage.clear();
    await new Promise((resolve) => {
      const req = indexedDB.deleteDatabase("routebook");
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("routebook", 2);
      req.onupgradeneeded = () => {
        const created = req.result;
        created.createObjectStore("vehicles", { keyPath: "id" });
        created.createObjectStore("entries", { keyPath: "id" });
        created.createObjectStore("prefs");
        created.createObjectStore("purposes", { keyPath: "id" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction(["vehicles", "entries", "purposes"], "readwrite");
    tx.objectStore("vehicles").put({ id: "van", name: "Joe Van", createdAt: 1 });
    tx.objectStore("purposes").put({ id: "business", name: "Business", business: true, hidden: false, createdAt: 1 });
    tx.objectStore("entries").put({
      id: "kept", vehicleId: "van", vehicleName: "Joe Van", purpose: "business", purposeLabel: "Business",
      purposeBusiness: true, note: "kept original", startOdometer: 10, endOdometer: 12,
      startTime: Date.now() - 10 * 86400000, endTime: Date.now() - 10 * 86400000 + 3600000,
      startVerified: true, endVerified: true, startSource: "manual", endSource: "manual",
      startPhoto: "data:image/jpeg;base64,abc", endPhoto: null, createdAt: 1, updatedAt: 1,
    });
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
    db.close();
  });
  await page.goto(`${ORIGIN}/routebook/`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("log-odometer").waitFor({ timeout: 15000 });
  if (await page.getByTestId("guide-skip").count()) await page.getByTestId("guide-skip").click();
  const stores = await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open("routebook");
    req.onsuccess = () => {
      const names = [...req.result.objectStoreNames];
      req.result.close();
      resolve(names);
    };
    req.onerror = () => reject(req.error);
  }));
  assert.ok(stores.includes("autoSnapshots"));
  assert.ok(stores.includes("entries"));
  await page.getByText("kept original").waitFor();

  await page.evaluate(() => window.routebookSnapshot("end"));
  await page.getByTestId("external-backup-card").waitFor();
  assert.match(await page.getByTestId("external-backup-card").innerText(), /It's been \d+ days since your last backup/);
  await click(page.getByRole("button", { name: "More", exact: true }));
  await page.getByTestId("auto-backups").waitFor();
  assert.equal(await page.getByTestId("save-encrypted").innerText(), "Save encrypted backup");
  assert.equal(await page.getByTestId("drive-backup").count(), 0);
  const photos = await page.evaluate(async () => {
    const db = await window.routebookDb();
    const rows = await db.getAll("autoSnapshots");
    const packed = rows[0];
    let text = packed.bytes;
    if (packed.encoding === "gzip") {
      text = await new Response(new Blob([packed.bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
    }
    return JSON.parse(text).entries[0].startPhoto;
  });
  assert.equal(photos, null);

  await page.getByTestId("auto-backups").getByRole("button", { name: "Restore" }).click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByTestId("auto-backups").getByRole("button", { name: "Restore" }).click();
  await page.locator("dialog").getByRole("button", { name: "Restore", exact: true }).click();
  await page.waitForFunction(async () => (await window.routebookDb().then((db) => db.getAll("autoSnapshots"))).length >= 2);

  await page.locator("nav").getByRole("button", { name: "Home", exact: true }).evaluate((el) => el.click());
  await page.getByTestId("external-backup-card").getByRole("button", { name: "Not now" }).click();
  await page.getByTestId("external-backup-card").waitFor({ state: "detached" });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("log-odometer").waitFor();
  assert.equal(await page.getByTestId("external-backup-card").count(), 0);
  await page.getByText("kept original").waitFor();
  console.log("BACKUP_BROWSER_OK");
} finally {
  await browser.close();
  server.kill("SIGTERM");
}
