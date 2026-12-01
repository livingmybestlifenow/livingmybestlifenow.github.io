// Opening this version, adding a past trip, and importing a CSV must not
// change records that were already on the phone.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire("/tmp/pw/package.json");
const { chromium } = require("playwright-core");
const PORT = 8776;

function stable(value) {
  return JSON.parse(JSON.stringify(value));
}

test("existing production data is unchanged by startup, a past trip, and csv import", async () => {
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
    await new Promise((resolve) => setTimeout(resolve, 250));
    const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
    const origin = `http://127.0.0.1:${PORT}`;
    await page.goto(`${origin}/routebook/robots.txt`, { waitUntil: "domcontentloaded" });
    const seeded = await page.evaluate(async () => {
      localStorage.removeItem("routebook-journal");
      await new Promise((resolve) => {
        const req = indexedDB.deleteDatabase("routebook");
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
      });
      await new Promise((resolve) => {
        const req = indexedDB.deleteDatabase("routebook-safety");
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
      });
      const openStart = new Date(2024, 1, 2, 8, 0, 0, 0).getTime();
      const openEnd = new Date(2024, 1, 2, 9, 12, 0, 0).getTime();
      const active = {
        id: "open-1",
        vehicleId: "joe-van",
        vehicleName: "Joe Van",
        purpose: "dash",
        purposeLabel: "DoorDash",
        purposeBusiness: true,
        note: "open original",
        startOdometer: 200000,
        endOdometer: null,
        startTime: new Date(2026, 10, 1, 9, 0, 0, 0).getTime(),
        endTime: null,
        startVerified: true,
        endVerified: null,
        startSource: "manual",
        endSource: null,
        startPhoto: null,
        endPhoto: null,
        createdAt: 80,
        updatedAt: 80,
      };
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
      tx.objectStore("purposes").put({ id: "dash", name: "DoorDash", business: true, hidden: false, createdAt: 60 });
      tx.objectStore("purposes").put({ id: "personal", name: "Personal", business: false, hidden: false, createdAt: 61 });
      tx.objectStore("entries").put({
        id: "kept-1",
        vehicleId: "joe-van",
        vehicleName: "Joe Van",
        purpose: "dash",
        purposeLabel: "DoorDash",
        purposeBusiness: true,
        note: "kept original",
        startOdometer: 180000,
        endOdometer: 180120,
        startTime: openStart,
        endTime: openEnd,
        startVerified: true,
        endVerified: true,
        startSource: "photo",
        endSource: "photo",
        startPhoto: "data:image/gif;base64,abc",
        endPhoto: null,
        createdAt: 70,
        updatedAt: 70,
      });
      tx.objectStore("entries").put(active);
      tx.objectStore("prefs").put("joe-van", "lastVehicleId");
      tx.objectStore("prefs").put("dash", "lastPurpose");
      tx.objectStore("prefs").put(1700000000000, "lastBackupAt");
      tx.objectStore("prefs").put(2, "lastBackupTripCount");
      tx.objectStore("prefs").put(active, "activeTrip");
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      return true;
    });
    assert.equal(seeded, true);

    const dump = () => page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("routebook");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => resolve(req.result);
      });
      const readStore = (name) => new Promise((resolve, reject) => {
        const tx = db.transaction(name, "readonly");
        const store = tx.objectStore(name);
        if (name === "prefs") {
          const keysReq = store.getAllKeys();
          const valsReq = store.getAll();
          let keys;
          let vals;
          let left = 2;
          const finish = () => {
            if (--left) return;
            resolve(keys.map((key, index) => ({ key, value: vals[index] })).sort((a, b) => String(a.key).localeCompare(String(b.key))));
          };
          keysReq.onsuccess = () => { keys = keysReq.result; finish(); };
          valsReq.onsuccess = () => { vals = valsReq.result; finish(); };
          keysReq.onerror = () => reject(keysReq.error);
          valsReq.onerror = () => reject(valsReq.error);
          return;
        }
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result.sort((a, b) => String(a.id).localeCompare(String(b.id))));
        req.onerror = () => reject(req.error);
      });
      const data = {
        vehicles: await readStore("vehicles"),
        purposes: await readStore("purposes"),
        entries: await readStore("entries"),
        prefs: await readStore("prefs"),
      };
      db.close();
      return data;
    });

    const before = stable(await dump());
    page.on("pageerror", (err) => console.error("PAGEERROR", err.message));
    await page.goto(`${origin}/routebook/`, { waitUntil: "networkidle" });
    await page.getByText("Shift in progress").waitFor();
    const afterOpen = stable(await dump());
    assert.deepEqual(afterOpen, before, "startup changed an existing record");

    await page.getByRole("button", { name: "Shifts", exact: true }).evaluate((button) => button.click());
    await page.getByTestId("add-past-trip").click();
    await page.getByTestId("past-miles").fill("12");
    await page.getByRole("radio", { name: /DoorDash/ }).check();
    await page.getByTestId("past-save").click();
    await page.getByRole("heading", { name: "Are you sure you want to add?" }).waitFor();
    const summary = await page.getByRole("dialog").innerText();
    assert.match(summary, /12 mi/);
    assert.match(summary, /DoorDash/);
    assert.match(summary, /Joe Van/);
    assert.doesNotMatch(summary, /\d{1,2}:\d{2}/);
    await page.getByRole("dialog").getByRole("button", { name: "Add trip" }).click();
    const savings = await page.getByTestId("tracking-savings").innerText();
    assert.match(savings, /You've logged/);
    assert.match(savings, /Estimated deduction/);
    assert.match(savings, /2026/);
    await page.getByTestId("past-done").click();

    const afterPast = stable(await dump());
    for (const store of ["vehicles", "purposes", "entries"]) {
      for (const row of before[store]) {
        assert.deepEqual(afterPast[store].find((item) => item.id === row.id), row, `${store} ${row.id} changed when a past trip was added`);
      }
    }
    for (const pref of before.prefs) {
      assert.deepEqual(afterPast.prefs.find((item) => item.key === pref.key), pref, `setting ${pref.key} changed when a past trip was added`);
    }
    assert.equal(afterPast.entries.length, before.entries.length + 1);
    const added = afterPast.entries.find((row) => row.origin === "added-later");
    assert.equal(added.dateOnly, true);
    assert.equal(added.miles, 12);
    assert.equal(added.startOdometer, null);

    const csv = [
      "date,start time,end time,vehicle,start odometer,end odometer,miles,purpose,note,verified",
      "2024-02-02,08:00,09:12,Joe Van,180000,180120,120,DoorDash,kept original,Yes",
      "2024-02-02,01:00,02:00,Joe Van,180000,180120,120,DoorDash,duplicate again,Yes",
      "2024-02-02,,,Joe Van,180000,180120,120,DoorDash,duplicate without times,Yes",
      "2020-03-01,,,Joe Van,,,18,Personal,old glovejot,Yes",
      "2020-04-01,,,Joe Van,10,20,10,,missing purpose,Yes",
    ].join("\n");
    await page.getByRole("button", { name: "More", exact: true }).evaluate((button) => button.click());
    await page.getByTestId("import-csv-open").click();
    await page.getByTestId("import-csv").setInputFiles({
      name: "glovejot-old.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });
    await page.getByTestId("import-preview").waitFor();
    assert.match(await page.getByTestId("import-found").innerText(), /5 rows found/);
    assert.match(await page.getByTestId("import-duplicates").innerText(), /3 duplicates skipped/);
    assert.match(await page.getByTestId("import-ready").innerText(), /1 to be imported/);
    assert.match(await page.getByTestId("import-errors").innerText(), /purpose/i);
    await page.getByTestId("import-confirm").click();
    const imported = await page.getByTestId("import-result").innerText();
    assert.match(imported, /Imported 1 trip/);
    assert.match(imported, /Estimated deduction/);
    assert.match(imported, /2026/);

    const afterImport = stable(await dump());
    for (const store of ["vehicles", "purposes", "entries"]) {
      for (const row of before[store]) {
        assert.deepEqual(afterImport[store].find((item) => item.id === row.id), row, `${store} ${row.id} changed during import`);
      }
    }
    for (const pref of before.prefs) {
      assert.deepEqual(afterImport.prefs.find((item) => item.key === pref.key), pref, `setting ${pref.key} changed during import`);
    }
    assert.deepEqual(afterImport.entries.find((row) => row.id === added.id), added);
    const broughtIn = afterImport.entries.find((row) => row.origin === "imported");
    assert.equal(broughtIn.note, "old glovejot");
    assert.equal(broughtIn.miles, 18);
    assert.equal(broughtIn.dateOnly, true);
    assert.equal(afterImport.entries.length, before.entries.length + 2);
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
      return JSON.stringify(rows);
    });
    assert.match(safety, /kept original/);
    assert.match(safety, /open original/);
  } finally {
    await browser.close();
    server.kill("SIGTERM");
  }
});
