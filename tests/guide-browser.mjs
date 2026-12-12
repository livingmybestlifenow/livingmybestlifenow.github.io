// Phone checks for the first-run guide, existing users, and back navigation.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";
import { PRESETS } from "../routebook/themes.js";

const require = createRequire("/tmp/pw/package.json");
const { chromium } = require("playwright-core");
const PORT = 8781;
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

function lum(r, g, b) {
  const f = (c) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function ratio(a, b) {
  const L1 = lum(...a), L2 = lum(...b);
  const hi = Math.max(L1, L2), lo = Math.min(L1, L2);
  return (hi + 0.05) / (lo + 0.05);
}
function parseRgb(text) {
  const m = String(text).match(/rgba?\((\d+), (\d+), (\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

try {
  for (let i = 0; i < 40; i += 1) {
    try { if ((await fetch(`${ORIGIN}/routebook/`)).ok) break; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  page.on("pageerror", (err) => { throw err; });
  // This browser's user agent counts as a computer, so the link dialog would cover the guide.
  await page.addInitScript(() => { sessionStorage.setItem("routebook-link-offered", "1"); });
  const click = (locator) => locator.evaluate((el) => el.click());
  async function dump() {
    return page.evaluate(() => new Promise((resolve, reject) => {
      const req = indexedDB.open("routebook");
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(["entries", "vehicles", "purposes", "prefs"], "readonly");
        const out = {};
        let left = 4;
        for (const name of ["entries", "vehicles", "purposes"]) {
          const req2 = tx.objectStore(name).getAll();
          req2.onsuccess = () => { out[name] = req2.result; if (--left === 0) { db.close(); resolve(out); } };
        }
        const prefs = tx.objectStore("prefs").getAll();
        const keys = tx.objectStore("prefs").getAllKeys();
        prefs.onsuccess = () => { keys.onsuccess = () => { out.prefs = keys.result.map((key, i) => [key, prefs.result[i]]); if (--left === 0) { db.close(); resolve(out); } }; };
        req.onerror = () => reject(req.error);
      };
    }));
  }
  async function reset() {
    await page.goto(`${ORIGIN}/routebook/robots.txt`);
    await page.evaluate(async () => {
      localStorage.clear();
      const kill = (name) => new Promise((resolve) => {
        const req = indexedDB.deleteDatabase(name);
        let done = false;
        const finish = () => { if (!done) { done = true; resolve(); } };
        req.onsuccess = finish;
        req.onerror = finish;
        setTimeout(finish, 3000);
      });
      await kill("routebook");
      await kill("routebook-safety");
    });
  }

  await reset();
  await page.goto(`${ORIGIN}/routebook/`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("guide-sheet").waitFor();
  assert.equal(await page.getByTestId("guide-live").innerText(), "Welcome");
  assert.equal(await page.locator(".guide-dots span").count(), 5);
  assert.equal(await page.locator(".guide-dots span[data-on='1']").count(), 0);
  assert.match(await page.locator("#guide-title").innerText(), /Welcome to TripLog Beta/);
  await page.setViewportSize({ width: 360, height: 640 });
  const fit = await page.getByTestId("guide-sheet").evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  assert.equal(fit, true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "/opt/cursor/artifacts/triplog_guide_orange.png" });
  await page.getByTestId("guide-skip").click();
  await page.getByTestId("guide-sheet").waitFor({ state: "detached" });
  await page.waitForFunction(() => new Promise((resolve) => {
    const req = indexedDB.open("routebook");
    req.onsuccess = () => {
      const db = req.result;
      const get = db.transaction("prefs").objectStore("prefs").get("guideSeen");
      get.onsuccess = () => { db.close(); resolve(!!(get.result && get.result.v === 1)); };
    };
  }));
  const before = await dump();
  assert.ok(before.prefs.some(([key, value]) => key === "guideSeen" && value.v === 1));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("log-odometer").waitFor();
  assert.equal(await page.getByTestId("guide-sheet").count(), 0);
  await click(page.getByRole("button", { name: "More", exact: true }));
  await click(page.getByTestId("open-tutorial"));
  await page.getByTestId("guide-sheet").waitFor();
  await page.getByTestId("guide-skip").click();
  await page.getByTestId("guide-sheet").waitFor({ state: "detached" });
  assert.deepEqual(await dump(), before);
  await page.getByTestId("screen-back").click();
  await page.getByTestId("log-odometer").waitFor();

  const pill = page.getByRole("button", { name: "Light mode" });
  const pillFit = await pill.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  assert.equal(pillFit, true);
  const help = await page.getByTestId("guide-help").boundingBox();
  assert.ok(help && help.width >= 44 && help.height >= 44);
  await pill.click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
  await page.getByRole("button", { name: "Dark mode" }).click();

  await page.getByTestId("guide-help").click();
  await page.getByRole("button", { name: "Let's set up" }).click();
  assert.equal(await page.getByTestId("guide-live").innerText(), "Step 1 of 5");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  assert.equal(await page.getByTestId("guide-live").innerText(), "Step 2 of 5");
  await page.goBack();
  assert.equal(await page.getByTestId("guide-live").innerText(), "Step 1 of 5");
  await page.goBack();
  assert.equal(await page.getByTestId("guide-live").innerText(), "Welcome");
  await page.goBack();
  await page.getByTestId("log-odometer").waitFor();
  await click(page.getByRole("button", { name: "More", exact: true }));
  await page.getByRole("heading", { name: "More" }).waitFor();
  await page.getByTestId("screen-back").click();
  await page.getByTestId("log-odometer").waitFor();

  await page.setViewportSize({ width: 360, height: 780 });
  await page.getByTestId("guide-help").click();
  const welcomeFit = await page.getByTestId("guide-sheet").evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  assert.equal(welcomeFit, true);
  await page.getByRole("button", { name: "Let's set up" }).click();
  await page.getByRole("button", { name: "Set up my vehicles" }).click();
  await page.getByRole("heading", { name: "Vehicles" }).waitFor();
  assert.match(await page.getByTestId("guide-chip").innerText(), /Guide: step 2 of 5/);
  const focused = await page.evaluate(() => document.activeElement && document.activeElement.textContent);
  assert.match(focused, /Vehicles/);
  await page.getByTestId("guide-continue").click();
  assert.equal(await page.getByTestId("guide-live").innerText(), "Step 2 of 5");
  assert.match(await page.locator("#guide-title").innerText(), /Purposes and look/);
  await page.getByTestId("guide-skip").click();
  await page.evaluate(() => window.routebookGuide.openCsv());
  await page.getByRole("button", { name: "Open Backup & restore" }).click();
  await page.getByRole("heading", { name: "Backup & restore" }).waitFor();
  assert.match(await page.getByTestId("guide-chip").innerText(), /Guide: step 5 of 5/);
  await page.getByTestId("guide-continue").click();
  assert.equal(await page.getByTestId("guide-live").innerText(), "Step 5 of 5");
  assert.match(await page.locator("#guide-title").innerText(), /Keep it on this phone/);
  await page.getByRole("button", { name: "Finish" }).click();
  await page.getByTestId("guide-sheet").waitFor({ state: "detached" });

  await reset();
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
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction(["vehicles", "entries", "purposes"], "readwrite");
    tx.objectStore("vehicles").put({ id: "van", name: "Joe Van", createdAt: 1 });
    tx.objectStore("purposes").put({ id: "business", name: "Business", business: true, hidden: false, createdAt: 1 });
    tx.objectStore("entries").put({
      id: "kept", vehicleId: "van", vehicleName: "Joe Van", purpose: "business", purposeLabel: "Business",
      purposeBusiness: true, startOdometer: 10, endOdometer: 20, startTime: 20, endTime: 30,
      startVerified: true, endVerified: true, startSource: "manual", endSource: "manual", createdAt: 1, updatedAt: 1,
    });
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
    db.close();
  });
  await page.goto(`${ORIGIN}/routebook/`);
  await page.getByTestId("guide-banner").waitFor();
  assert.equal(await page.getByTestId("guide-sheet").count(), 0);
  await page.getByTestId("guide-dismiss").click();
  await page.getByTestId("guide-banner").waitFor({ state: "detached" });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("log-odometer").waitFor();
  assert.equal(await page.getByTestId("guide-banner").count(), 0);
  assert.equal(await page.getByTestId("guide-sheet").count(), 0);

  await click(page.getByRole("button", { name: "More", exact: true }));
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    click(page.getByTestId("save-backup")),
  ]);
  const saved = JSON.parse(fs.readFileSync(await download.path(), "utf8"));
  assert.equal(saved.kind, "routebook-backup");
  assert.ok(saved.prefs.some((item) => item.key === "guideSeen" && item.value.v === 1));

  await reset();
  await page.goto(`${ORIGIN}/routebook/`);
  await page.getByTestId("guide-sheet").waitFor();
  await page.getByTestId("guide-skip").click();
  await page.evaluate(() => { localStorage.removeItem("routebook-guide-seen"); return new Promise((resolve, reject) => {
    const req = indexedDB.open("routebook");
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("prefs", "readwrite");
      tx.objectStore("prefs").delete("guideSeen");
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }); });
  await click(page.getByRole("button", { name: "More", exact: true }));
  const old = { app: "TripLog Beta", kind: "routebook-backup", exportedAt: 1, vehicles: [{ id: "van", name: "Joe Van", createdAt: 1 }], purposes: [{ id: "business", name: "Business", business: true, hidden: false, createdAt: 1 }], entries: [{ id: "old", vehicleId: "van", vehicleName: "Joe Van", purpose: "business", purposeLabel: "Business", purposeBusiness: true, startOdometer: 5, endOdometer: 9, startTime: 5, endTime: 9, startVerified: true, endVerified: true, startSource: "manual", endSource: "manual", createdAt: 1, updatedAt: 1 }], prefs: [{ key: "lastVehicleId", value: "van" }] };
  await page.getByTestId("restore-backup").setInputFiles({ name: "old.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(old)) });
  await page.getByTestId("backup-status").waitFor();
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("open-tutorial").waitFor();
  assert.equal(await page.getByTestId("guide-sheet").count(), 0);
  assert.equal(await page.getByLabel("Name for Joe Van").count(), 1);

  await page.setViewportSize({ width: 390, height: 844 });
  for (const preset of PRESETS) {
    await click(page.getByRole("button", { name: "More", exact: true }));
    await click(page.getByTestId(`theme-${preset.id}`));
    for (const mode of ["Dark", "Light"]) {
      await click(page.getByRole("button", { name: mode, exact: true }));
      await click(page.getByTestId("open-tutorial"));
      await page.getByTestId("guide-sheet").waitFor();
      const colors = await page.getByRole("button", { name: "Let's set up" }).evaluate((el) => {
        const style = getComputedStyle(el);
        return { fg: style.color, bg: style.backgroundColor };
      });
      const fg = parseRgb(colors.fg), bg = parseRgb(colors.bg);
      assert.ok(fg && bg && ratio(fg, bg) >= 4.5, `${preset.id} ${mode} ${colors.fg} on ${colors.bg}`);
      const wide = await page.getByTestId("guide-sheet").evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
      assert.equal(wide, true, preset.id);
      if (preset.id === "blue" && mode === "Light") await page.screenshot({ path: "/opt/cursor/artifacts/triplog_guide_blue.png" });
      await page.getByTestId("guide-skip").click();
      await page.getByTestId("guide-sheet").waitFor({ state: "detached" });
    }
  }
  await click(page.getByTestId("theme-custom"));
  await click(page.getByTestId("custom-gradient"));
  for (const [id, value] of [["custom-accent", "#3366ff"], ["custom-accent-2", "#355e3b"]]) {
    await page.getByTestId(id).evaluate((el, value) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }, value);
  }
  await page.waitForFunction(() => document.documentElement.dataset.gradient === "1");
  await click(page.getByTestId("open-tutorial"));
  await page.screenshot({ path: "/opt/cursor/artifacts/triplog_guide_gradient.png" });
  const grad = await page.getByRole("button", { name: "Let's set up" }).evaluate((el) => getComputedStyle(el).backgroundImage);
  assert.match(grad, /linear-gradient/);
  await page.getByTestId("guide-skip").click();
  console.log("GUIDE_BROWSER_OK");
} finally {
  await browser.close();
  server.kill("SIGTERM");
}
