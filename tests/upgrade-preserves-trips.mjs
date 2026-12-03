// A database written before the purposes migration must still contain its trips
// after the current app opens it.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire("/tmp/pw/package.json");
const { chromium } = require("playwright-core");

const PORT = 8773;

test("a version 1 routebook keeps its trips when the app upgrades", async () => {
  const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
    cwd: new URL("..", import.meta.url),
    stdio: "ignore",
  });
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  try {
    await new Promise((resolve) => setTimeout(resolve, 300));
    const page = await browser.newPage();
    const origin = `http://127.0.0.1:${PORT}`;
    await page.goto(`${origin}/routebook/robots.txt`, { waitUntil: "domcontentloaded" });
    await page.evaluate(async () => {
      await new Promise((resolve) => {
        const del = indexedDB.deleteDatabase("routebook");
        del.onsuccess = () => resolve();
        del.onerror = () => resolve();
        del.onblocked = () => resolve();
      });
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("routebook", 1);
        req.onupgradeneeded = () => {
          const created = req.result;
          created.createObjectStore("vehicles", { keyPath: "id" });
          created.createObjectStore("entries", { keyPath: "id" });
          created.createObjectStore("prefs");
        };
        req.onerror = () => reject(req.error);
        req.onsuccess = () => resolve(req.result);
      });
      const tx = db.transaction(["vehicles", "entries", "prefs"], "readwrite");
      tx.objectStore("vehicles").put({ id: "van", name: "Chrysler Van", createdAt: 1 });
      tx.objectStore("entries").put({
        id: "joe-trip",
        vehicleId: "van",
        vehicleName: "Chrysler Van",
        purpose: "amazon",
        note: "kept through the upgrade",
        startOdometer: 180000,
        endOdometer: 180120,
        startTime: 1700000000000,
        endTime: 1700003600000,
        startVerified: true,
        endVerified: true,
      });
      tx.objectStore("prefs").put("van", "lastVehicleId");
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    });

    await page.goto(`${origin}/routebook/`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Shifts", exact: true }).evaluate((button) => button.click());
    await page.getByText("kept through the upgrade").waitFor();
    await page.getByRole("button", { name: "More", exact: true }).evaluate((button) => button.click());
    await page.getByRole("heading", { name: "Backup & restore" }).waitFor();
    assert.match(await page.getByTestId("persist-status").innerText(), /This phone/);
    const [backup] = await Promise.all([
      page.waitForEvent("download"),
      page.getByTestId("save-backup").click(),
    ]);
    assert.equal(backup.suggestedFilename().startsWith("triplog-backup-"), true, backup.suggestedFilename());
    assert.equal(backup.suggestedFilename().endsWith(".json"), true);
    await page.getByRole("button", { name: "Shifts", exact: true }).evaluate((button) => button.click());
    assert.ok((await page.getByText("Business – Amazon delivery").count()) >= 1);
    assert.equal(await page.getByText("No shifts on this phone yet").count(), 0);

    const stored = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("routebook");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => resolve(req.result);
      });
      const names = [...db.objectStoreNames];
      const tx = db.transaction(names, "readonly");
      const entries = await new Promise((resolve, reject) => {
        const req = tx.objectStore("entries").getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const vehicles = await new Promise((resolve, reject) => {
        const req = tx.objectStore("vehicles").getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const lastVehicleId = await new Promise((resolve, reject) => {
        const req = tx.objectStore("prefs").get("lastVehicleId");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const version = db.version;
      db.close();
      return {
        version,
        names,
        note: entries[0] && entries[0].note,
        count: entries.length,
        vehicles: vehicles.map((row) => ({ id: row.id, name: row.name })),
        lastVehicleId,
      };
    });
    assert.equal(stored.version, 3);
    assert.ok(stored.names.includes("autoSnapshots"));
    assert.ok(stored.names.includes("entries"));
    assert.equal(stored.count, 1);
    assert.equal(stored.note, "kept through the upgrade");
    assert.deepEqual(stored.vehicles, [{ id: "van", name: "Chrysler Van" }]);
    assert.equal(stored.lastVehicleId, "van");
    await page.reload({ waitUntil: "networkidle" });
    await page.getByText("kept through the upgrade").waitFor();
    const afterReload = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("routebook");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => resolve(req.result);
      });
      const tx = db.transaction(["vehicles", "prefs", "entries"], "readonly");
      const vehicles = await new Promise((resolve, reject) => {
        const req = tx.objectStore("vehicles").getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const lastVehicleId = await new Promise((resolve, reject) => {
        const req = tx.objectStore("prefs").get("lastVehicleId");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return { vehicles: vehicles.map((row) => ({ id: row.id, name: row.name, createdAt: row.createdAt })), lastVehicleId };
    });
    assert.deepEqual(afterReload.vehicles, [{ id: "van", name: "Chrysler Van", createdAt: 1 }]);
    assert.equal(afterReload.lastVehicleId, "van");
    assert.deepEqual(stored.names.sort(), ["autoSnapshots", "entries", "prefs", "purposes", "vehicles"]);
    const safety = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("routebook-safety");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => resolve(req.result);
      });
      const rows = await new Promise((resolve, reject) => {
        const tx = db.transaction("snapshots", "readonly");
        const req = tx.objectStore("snapshots").getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return rows.map((row) => ({
        version: row.version,
        notes: (row.stores.find((store) => store.name === "entries")?.records || []).map((record) => record.value.note),
      }));
    });
    assert.equal(safety.length > 0, true);
    assert.equal(safety[0].version, 1);
    assert.deepEqual(safety[0].notes, ["kept through the upgrade"]);
  } finally {
    await browser.close();
    server.kill("SIGTERM");
  }
});
