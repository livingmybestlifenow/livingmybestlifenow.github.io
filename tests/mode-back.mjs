// Home light/dark pill stays in sync with Settings, and More can go back.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const require = createRequire("/tmp/pw/package.json");
const { chromium } = require("playwright-core");
const PORT = 8779;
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

function rgb(hex) {
  const h = hex.replace("#", "");
  return `rgb(${parseInt(h.slice(0, 2), 16)}, ${parseInt(h.slice(2, 4), 16)}, ${parseInt(h.slice(4, 6), 16)})`;
}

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

  async function canvas() {
    return page.evaluate(() => document.documentElement.style.getPropertyValue("--canvas").trim());
  }
  async function themeColor() {
    return page.locator('meta[name="theme-color"]').getAttribute("content");
  }
  async function prefs() {
    return page.evaluate(() => new Promise((resolve, reject) => {
      const req = indexedDB.open("routebook");
      req.onsuccess = () => {
        const db = req.result;
        const keys = db.transaction("prefs", "readonly").objectStore("prefs").getAllKeys();
        keys.onsuccess = () => { resolve(keys.result); db.close(); };
        keys.onerror = () => reject(keys.error);
      };
      req.onerror = () => reject(req.error);
    }));
  }
  const pill = () => page.getByRole("button", { name: /mode$/ });
  const tab = (name) => page.getByRole("button", { name, exact: true }).evaluate((el) => el.click());

  await page.goto(`${ORIGIN}/routebook/robots.txt`);
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${ORIGIN}/routebook/`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("log-odometer").waitFor({ timeout: 15000 });
  if (await page.getByTestId("guide-skip").count()) {
    await page.getByTestId("guide-skip").click();
    await page.getByTestId("guide-sheet").waitFor({ state: "detached" });
  }
  assert.equal(await page.evaluate(() => document.documentElement.dataset.prepaint), "dark");
  assert.equal(await canvas(), "#12140f");
  assert.equal(await pill().innerText(), "Light mode");
  assert.equal(await themeColor(), "#12140f");

  await pill().click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
  assert.equal(await pill().innerText(), "Dark mode");
  assert.equal(await canvas(), "#f3efe4");
  assert.equal(await themeColor(), "#f3efe4");
  assert.equal(await page.evaluate(() => localStorage.getItem("routebook-theme")), "light");
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("routebook-theme-vars")));
  assert.equal(saved.mode, "light");
  assert.equal((await prefs()).includes("themeId"), false);

  await tab("More");
  await page.getByRole("heading", { name: "More" }).waitFor();
  const back = page.getByTestId("screen-back");
  const box = await back.boundingBox();
  assert.ok(box && box.width >= 44 && box.height >= 44, "back target is at least 44px");
  assert.equal(await page.getByRole("button", { name: "Light" }).getAttribute("class").then((c) => c.includes("border-amber")), true);
  await page.screenshot({ path: "/opt/cursor/artifacts/triplog_more_back.png" });
  await page.getByRole("button", { name: "Dark" }).click();
  assert.equal(await canvas(), "#12140f");
  await back.click();
  await page.getByTestId("log-odometer").waitFor();
  assert.equal(await pill().innerText(), "Light mode");
  assert.equal(await canvas(), "#12140f");

  await tab("More");
  await page.getByTestId("theme-gold-yellow").evaluate((el) => el.click());
  await page.getByRole("button", { name: "Light" }).evaluate((el) => el.click());
  await back.click();
  await page.getByTestId("log-odometer").waitFor();
  assert.equal(await canvas(), "#f3f0e4");
  assert.equal(await themeColor(), "#f3f0e4");
  assert.match(await page.getByTestId("log-odometer").evaluate((el) => getComputedStyle(el).backgroundColor), /rgb/);
  await page.screenshot({ path: "/opt/cursor/artifacts/triplog_mode_light.png" });
  await pill().click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
  assert.equal(await canvas(), "#14130f");
  assert.equal(await pill().innerText(), "Light mode");

  await tab("More");
  await page.getByTestId("theme-custom").evaluate((el) => el.click());
  await page.getByTestId("custom-gradient").evaluate((el) => el.click());
  for (const [id, value] of [["custom-accent", "#3366ff"], ["custom-accent-2", "#355e3b"]]) {
    await page.getByTestId(id).evaluate((el, value) => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      set.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }, value);
  }
  await back.click();
  await page.getByTestId("log-odometer").waitFor();
  const gradient = await page.getByTestId("log-odometer").evaluate((el) => getComputedStyle(el).backgroundImage);
  assert.match(gradient, /linear-gradient/);
  const darkCanvas = await canvas();
  await pill().click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
  assert.notEqual(await canvas(), darkCanvas);
  const lightGradient = await page.getByTestId("log-odometer").evaluate((el) => getComputedStyle(el).backgroundImage);
  assert.match(lightGradient, /linear-gradient/);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("routebook-theme-vars")).mode), "light");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("log-odometer").waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.prepaint), "light");
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light");
  assert.match(await page.getByTestId("log-odometer").evaluate((el) => getComputedStyle(el).backgroundImage), /linear-gradient/);
  assert.equal(await pill().innerText(), "Dark mode");

  await page.goto(`${ORIGIN}/routebook/robots.txt`);
  await page.goto(`${ORIGIN}/routebook/`);
  await page.getByTestId("log-odometer").waitFor();
  await page.goBack();
  assert.match(page.url(), /robots\.txt/);
  await page.goForward();
  await page.getByTestId("log-odometer").waitFor();
  await tab("Shifts");
  await page.getByRole("heading", { name: "Shifts" }).waitFor();
  await page.goBack();
  await page.getByTestId("log-odometer").waitFor();
  await tab("More");
  await page.getByTestId("import-csv-open").evaluate((el) => el.click());
  await page.getByTestId("import-screen").waitFor();
  await page.goBack();
  await page.getByRole("heading", { name: "More" }).waitFor();
  assert.equal(await page.getByTestId("import-screen").count(), 0);
  await page.getByTestId("edit-purposes-more").evaluate((el) => el.click());
  await page.getByTestId("purpose-editor").waitFor();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("heading", { name: "More" }).waitFor();
  assert.equal(await page.getByTestId("purpose-editor").count(), 0);
  await page.goBack();
  await page.getByTestId("log-odometer").waitFor();
  await page.goBack();
  assert.match(page.url(), /robots\.txt/);
  console.log("MODE_BACK_OK", rgb("#f3efe4"));
} finally {
  await browser.close();
  server.kill("SIGTERM");
}
