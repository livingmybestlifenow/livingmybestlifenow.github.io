// Phone-sized check for themes, the shifts row, backups, and untouched vehicles.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const require = createRequire("/tmp/pw/package.json");
const { chromium } = require("playwright-core");
const PORT = 8778;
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
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    userAgent: "Mozilla/5.0 (Linux; Android 14; SM-S911U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  });
  page.on("pageerror", (err) => { throw err; });

  await page.goto(`${ORIGIN}/routebook/`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("log-odometer").waitFor({ timeout: 15000 });
  if (await page.getByTestId("guide-skip").count()) {
    await page.getByTestId("guide-skip").click();
    await page.getByTestId("guide-sheet").waitFor({ state: "detached" });
  }
  assert.match(await page.locator("body").innerText(), /start the vehicle/);
  assert.equal(await page.getByText("start the van").count(), 0);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByLabel("Name for Vehicle").waitFor();
  const freshPrefs = await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open("routebook");
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("prefs", "readonly");
      const keys = tx.objectStore("prefs").getAllKeys();
      keys.onsuccess = () => { resolve(keys.result); db.close(); };
      keys.onerror = () => reject(keys.error);
    };
    req.onerror = () => reject(req.error);
  }));
  assert.equal(freshPrefs.includes("themeId"), false);

  await page.goto(`${ORIGIN}/routebook/robots.txt`);
  await page.evaluate(async () => {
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
    const tx = db.transaction(["vehicles", "entries", "prefs", "purposes"], "readwrite");
    tx.objectStore("vehicles").put({ id: "joe-van", name: "Joe Van", createdAt: 50 });
    for (const [id, name, business, createdAt] of [
      ["business", "Business", true, 1],
      ["personal", "Personal", false, 2],
      ["commute", "Commute", false, 3],
      ["dash", "DoorDash", true, 4],
      ["amazon", "Amazon", true, 5],
    ]) tx.objectStore("purposes").put({ id, name, business, hidden: false, createdAt });
    tx.objectStore("entries").put({
      id: "kept-1", vehicleId: "joe-van", vehicleName: "Joe Van", purpose: "dash",
      purposeLabel: "DoorDash", purposeBusiness: true, note: "kept original",
      startOdometer: 180000, endOdometer: 180120,
      startTime: Date.parse("2024-02-02T08:00:00"), endTime: Date.parse("2024-02-02T09:12:00"),
      startVerified: true, endVerified: true, startSource: "photo", endSource: "photo",
      startPhoto: null, endPhoto: null, createdAt: 70, updatedAt: 70,
    });
    tx.objectStore("prefs").put("joe-van", "lastVehicleId");
    tx.objectStore("prefs").put(Date.parse("2026-12-01T15:00:00"), "lastBackupAt");
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
    db.close();
  });
  await page.goto(`${ORIGIN}/routebook/`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("log-odometer").waitFor();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByLabel("Name for Joe Van").waitFor();
  assert.equal(await page.getByLabel("Name for Vehicle").count(), 0);
  await page.getByTestId("last-backup").scrollIntoViewIfNeeded();
  assert.match(await page.getByTestId("last-backup").innerText(), /Last backup:/);

  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByRole("button", { name: "Shifts", exact: true }).evaluate((el) => el.click());
  await page.getByTestId("group-purposes").waitFor();
  const boxes = await page.evaluate(() => {
    const group = document.querySelector("[data-testid=group-purposes]").getBoundingClientRect();
    const chips = [...document.querySelectorAll("[data-testid=purpose-filter], [data-testid=purpose-filter-all]")].map((el) => el.getBoundingClientRect());
    return { group, chips };
  });
  for (const chip of boxes.chips) {
    const overlap = !(groupBottom(boxes.group, chip));
    assert.equal(overlap, false, "group overlaps a purpose chip");
  }
  await page.screenshot({ path: "/opt/cursor/artifacts/triplog_shifts_360.png" });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "More", exact: true }).evaluate((el) => el.click());
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("save-backup").click(),
  ]);
  assert.match(download.suggestedFilename(), /^triplog-backup-\d{4}-\d{2}-\d{2}\.json$/);
  await page.getByTestId("last-backup").scrollIntoViewIfNeeded();
  const stamp = await page.getByTestId("last-backup").innerText();
  assert.match(stamp, /Last backup:/);
  const [again] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("save-backup").click(),
  ]);
  assert.match(again.suggestedFilename(), /^triplog-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
  console.log("backups", download.suggestedFilename(), again.suggestedFilename());

  await page.getByTestId("theme-grid").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "/opt/cursor/artifacts/triplog_theme_picker.png" });
  const ids = ["orange", "silver", "gold-yellow", "blue", "green", "hunter-green", "olive", "white", "purple", "pink"];
  for (const id of ids) {
    await page.getByTestId(`theme-${id}`).click();
    await page.getByRole("button", { name: "Light" }).click();
    await page.getByRole("button", { name: "Home", exact: true }).evaluate((el) => el.click());
    await page.getByTestId("log-odometer").waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
    if (id === "gold-yellow") await page.screenshot({ path: "/opt/cursor/artifacts/triplog_theme_gold.png" });
    if (id === "hunter-green") await page.screenshot({ path: "/opt/cursor/artifacts/triplog_theme_hunter.png" });
    if (id === "olive") await page.screenshot({ path: "/opt/cursor/artifacts/triplog_theme_olive.png" });
    await page.getByRole("button", { name: "Shifts", exact: true }).evaluate((el) => el.click());
    await page.getByRole("heading", { name: "Shifts" }).waitFor();
    await page.getByRole("button", { name: "More", exact: true }).evaluate((el) => el.click());
    await page.getByRole("button", { name: "Dark" }).click();
    await page.getByRole("button", { name: "Home", exact: true }).evaluate((el) => el.click());
    await page.getByTestId("log-odometer").waitFor();
    await page.getByRole("button", { name: "More", exact: true }).evaluate((el) => el.click());
    await page.getByTestId("theme-grid").scrollIntoViewIfNeeded();
  }

  await page.getByTestId("theme-custom").click();
  await page.getByTestId("custom-accent").evaluate((el) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(el, "#3366ff");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.getByTestId("custom-gradient").click();
  await page.getByTestId("custom-accent-2").evaluate((el) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(el, "#355e3b");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.getByTestId("gradient-preview").waitFor();
  const preview = await page.getByTestId("gradient-preview").evaluate((el) => getComputedStyle(el).backgroundImage);
  assert.match(preview, /linear-gradient/);
  await page.getByTestId("gradient-preview").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "/opt/cursor/artifacts/triplog_theme_gradient_picker.png" });
  await page.getByRole("button", { name: "Home", exact: true }).evaluate((el) => el.click());
  await page.evaluate(() => window.scrollTo(0, 0));
  const buttonBg = await page.getByTestId("log-odometer").evaluate((el) => getComputedStyle(el).backgroundImage);
  assert.match(buttonBg, /linear-gradient/);
  await page.screenshot({ path: "/opt/cursor/artifacts/triplog_theme_gradient.png" });

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("log-odometer").waitFor();
  const kept = await page.getByTestId("log-odometer").evaluate((el) => getComputedStyle(el).backgroundImage);
  assert.match(kept, /linear-gradient/);
  await page.getByRole("button", { name: "More", exact: true }).evaluate((el) => el.click());
  await page.getByLabel("Name for Joe Van").waitFor();
  assert.equal(await page.getByTestId("theme-custom").getAttribute("aria-pressed"), "true");
  console.log("THEME_BROWSER_OK");
} finally {
  await browser.close();
  server.kill("SIGTERM");
}

function groupBottom(group, chip) {
  return group.top >= chip.bottom - 1 || chip.top >= group.bottom - 1 || group.left >= chip.right - 1 || chip.left >= group.right - 1;
}
