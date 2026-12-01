// Vehicles, purposes, settings, and an in-progress trip must survive a reload,
// a closed tab, and a version upgrade. Defaults are only for an empty install.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire("/tmp/pw/package.json");
const { chromium } = require("playwright-core");

const PORT = 8774;

function startServer() {
  return spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
    cwd: new URL("..", import.meta.url),
    stdio: "ignore",
  });
}

async function openBrowser() {
  return chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
}

async function deleteDb(page, name) {
  await page.evaluate(async (name) => {
    await new Promise((resolve) => {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  }, name);
}

test("reload and a new tab keep vehicles, purposes, settings, and the open trip", async () => {
  const server = startServer();
  const browser = await openBrowser();
  try {
    await new Promise((resolve) => setTimeout(resolve, 300));
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.addInitScript(() => {
      const storage = navigator.storage;
      window.__persistCalls = 0;
      window.__persistedCalls = 0;
      if (storage && storage.persist) {
        const persist = storage.persist.bind(storage);
        const persisted = storage.persisted.bind(storage);
        storage.persist = async () => {
          window.__persistCalls += 1;
          return persist();
        };
        storage.persisted = async () => {
          window.__persistedCalls += 1;
          return persisted();
        };
      }
    });
    const origin = `http://127.0.0.1:${PORT}`;
    await page.goto(`${origin}/routebook/robots.txt`, { waitUntil: "domcontentloaded" });
    await deleteDb(page, "routebook");
    await deleteDb(page, "routebook-safety");
    await page.evaluate(async () => {
      localStorage.removeItem("routebook-journal");
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("routebook", 2);
        req.onupgradeneeded = () => {
          const created = req.result;
          created.createObjectStore("vehicles", { keyPath: "id" });
          created.createObjectStore("entries", { keyPath: "id" });
          created.createObjectStore("prefs");
          created.createObjectStore("purposes", { keyPath: "id" });
        };
        req.onerror = () => reject(req.error);
        req.onsuccess = () => resolve(req.result);
      });
      const tx = db.transaction(["vehicles", "entries", "prefs", "purposes"], "readwrite");
      tx.objectStore("vehicles").put({ id: "joe-van", name: "Joe Van", createdAt: 50 });
      tx.objectStore("purposes").put({
        id: "dash",
        name: "DoorDash",
        business: true,
        hidden: false,
        createdAt: 60,
      });
      tx.objectStore("entries").put({
        id: "open-1",
        vehicleId: "joe-van",
        vehicleName: "Joe Van",
        purpose: "dash",
        purposeLabel: "DoorDash",
        purposeBusiness: true,
        note: "still driving",
        startOdometer: 235181,
        endOdometer: null,
        startTime: 1700000000000,
        endTime: null,
        startVerified: true,
        endVerified: null,
      });
      tx.objectStore("prefs").put("joe-van", "lastVehicleId");
      tx.objectStore("prefs").put("dash", "lastPurpose");
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    });

    await page.goto(`${origin}/routebook/`, { waitUntil: "networkidle" });
    await page.getByTestId("trip-restored").waitFor();
    await page.locator(".font-mono.text-3xl", { hasText: "235,181" }).waitFor();
    await page.getByTestId("elapsed-drive").waitFor();
    const calls = await page.evaluate(() => ({ persist: window.__persistCalls, persisted: window.__persistedCalls }));
    assert.equal(calls.persisted > 0, true);
    assert.equal(calls.persist > 0, true);

    await page.reload({ waitUntil: "networkidle" });
    await page.getByTestId("trip-restored").waitFor();
    await page.getByRole("button", { name: "More", exact: true }).evaluate((button) => button.click());
    await page.getByLabel("Name for Joe Van").waitFor();
    assert.match(await page.getByTestId("persist-status").innerText(), /This phone/);
    const beforeClose = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("routebook");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => resolve(req.result);
      });
      const tx = db.transaction(["vehicles", "purposes", "prefs", "entries"], "readonly");
      const read = (store, method, arg) => new Promise((resolve, reject) => {
        const req = arg === undefined ? tx.objectStore(store)[method]() : tx.objectStore(store)[method](arg);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const vehicles = await read("vehicles", "getAll");
      const purposes = await read("purposes", "getAll");
      const entry = await read("entries", "get", "open-1");
      const lastVehicleId = await read("prefs", "get", "lastVehicleId");
      const lastPurpose = await read("prefs", "get", "lastPurpose");
      db.close();
      return {
        vehicles: vehicles.map((row) => ({ id: row.id, name: row.name, createdAt: row.createdAt })),
        purposes: purposes.map((row) => row.name),
        note: entry && entry.note,
        end: entry && entry.endOdometer,
        lastVehicleId,
        lastPurpose,
      };
    });
    assert.deepEqual(beforeClose.vehicles, [{ id: "joe-van", name: "Joe Van", createdAt: 50 }]);
    assert.deepEqual(beforeClose.purposes, ["DoorDash"]);
    assert.equal(beforeClose.note, "still driving");
    assert.equal(beforeClose.end, null);
    assert.equal(beforeClose.lastVehicleId, "joe-van");
    assert.equal(beforeClose.lastPurpose, "dash");

    await page.close();
    const reopened = await context.newPage();
    await reopened.goto(`${origin}/routebook/`, { waitUntil: "networkidle" });
    await reopened.getByTestId("trip-restored").waitFor();
    await reopened.locator(".font-mono.text-3xl", { hasText: "235,181" }).waitFor();
    await reopened.getByTestId("log-odometer").click();
    await reopened.getByTestId("type-reading").click();
    await reopened.getByTestId("reading-input").fill("235200");
    await reopened.getByRole("button", { name: "Continue" }).click();
    await reopened.getByTestId("end-shift").click();
    await reopened.getByText("No shift in progress").waitFor();
    assert.equal(await reopened.getByTestId("trip-restored").count(), 0);
    const ended = await reopened.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("routebook");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => resolve(req.result);
      });
      const tx = db.transaction(["entries", "prefs", "vehicles"], "readonly");
      const entry = await new Promise((resolve, reject) => {
        const req = tx.objectStore("entries").get("open-1");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const active = await new Promise((resolve, reject) => {
        const req = tx.objectStore("prefs").get("activeTrip");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const vehicles = await new Promise((resolve, reject) => {
        const req = tx.objectStore("vehicles").getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      db.close();
      const journal = JSON.parse(localStorage.getItem("routebook-journal") || "null");
      return {
        end: entry && entry.endOdometer,
        active,
        journalActive: journal && journal.activeTrip,
        vehicle: vehicles.map((row) => row.name),
      };
    });
    assert.equal(ended.end, 235200);
    assert.equal(ended.active, undefined);
    assert.equal(ended.journalActive, null);
    assert.deepEqual(ended.vehicle, ["Joe Van"]);
  } finally {
    await browser.close();
    server.kill("SIGTERM");
  }
});

test("an empty vehicle store is restored from the journal and not replaced with a default van", async () => {
  const server = startServer();
  const browser = await openBrowser();
  try {
    await new Promise((resolve) => setTimeout(resolve, 200));
    const page = await browser.newPage();
    const origin = `http://127.0.0.1:${PORT}`;
    await page.goto(`${origin}/routebook/robots.txt`, { waitUntil: "domcontentloaded" });
    await deleteDb(page, "routebook");
    await deleteDb(page, "routebook-safety");
    await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("routebook", 2);
        req.onupgradeneeded = () => {
          const created = req.result;
          created.createObjectStore("vehicles", { keyPath: "id" });
          created.createObjectStore("entries", { keyPath: "id" });
          created.createObjectStore("prefs");
          created.createObjectStore("purposes", { keyPath: "id" });
        };
        req.onerror = () => reject(req.error);
        req.onsuccess = () => resolve(req.result);
      });
      const tx = db.transaction(["entries", "purposes"], "readwrite");
      tx.objectStore("purposes").put({ id: "dash", name: "DoorDash", business: true, hidden: false, createdAt: 4 });
      tx.objectStore("entries").put({
        id: "done-1",
        vehicleId: "joe-van",
        vehicleName: "Joe Van",
        purpose: "dash",
        startOdometer: 100,
        endOdometer: 110,
        startTime: 10,
        endTime: 20,
      });
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      localStorage.setItem("routebook-journal", JSON.stringify({
        vehicles: [{ id: "joe-van", name: "Joe Van", createdAt: 50 }],
        purposes: [{ id: "dash", name: "DoorDash", business: true, hidden: false, createdAt: 4 }],
        prefs: [{ key: "lastVehicleId", value: "joe-van" }, { key: "lastPurpose", value: "dash" }],
        entries: [{
          id: "done-1",
          vehicleId: "joe-van",
          vehicleName: "Joe Van",
          purpose: "dash",
          startOdometer: 100,
          endOdometer: 110,
          startTime: 10,
          endTime: 20,
        }],
        activeTrip: null,
      }));
    });
    await page.goto(`${origin}/routebook/`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "More", exact: true }).evaluate((button) => button.click());
    await page.getByLabel("Name for Joe Van").waitFor();
    assert.equal(await page.getByLabel("Name for Delivery van").count(), 0);
    const stored = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("routebook");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => resolve(req.result);
      });
      const tx = db.transaction(["vehicles", "purposes", "prefs"], "readonly");
      const vehicles = await new Promise((resolve, reject) => {
        const req = tx.objectStore("vehicles").getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const purposes = await new Promise((resolve, reject) => {
        const req = tx.objectStore("purposes").getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const lastPurpose = await new Promise((resolve, reject) => {
        const req = tx.objectStore("prefs").get("lastPurpose");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return {
        vehicles: vehicles.map((row) => row.name),
        purposes: purposes.map((row) => row.name),
        lastPurpose,
      };
    });
    assert.deepEqual(stored.vehicles, ["Joe Van"]);
    assert.deepEqual(stored.purposes, ["DoorDash"]);
    assert.equal(stored.lastPurpose, "dash");
  } finally {
    await browser.close();
    server.kill("SIGTERM");
  }
});
