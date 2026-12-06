// Import template download, the CSV guide page, and phone width in both themes.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";
import { CSV_IMPORT_TEMPLATE } from "../routebook/capture-policy.js";

const require = createRequire("/tmp/pw/package.json");
const { chromium } = require("playwright-core");
const PORT = 8815;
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

function assertOk(cond, message) {
  if (!cond) throw new Error(message);
}

try {
  for (let i = 0; i < 40; i += 1) {
    try { if ((await fetch(`${ORIGIN}/routebook/`)).ok) break; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  fs.mkdirSync("/opt/cursor/artifacts", { recursive: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  page.on("pageerror", (err) => { throw err; });
  await page.goto(`${ORIGIN}/routebook/`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("log-odometer").waitFor({ timeout: 15000 });
  if (await page.getByTestId("guide-skip").count()) await page.getByTestId("guide-skip").evaluate((el) => el.click());
  const installLater = page.getByLabel("Install TripLog Beta").getByRole("button", { name: "Not now" });
  if (await installLater.count()) await installLater.evaluate((el) => el.click());
  await page.waitForTimeout(700);
  const linkDialog = page.getByTestId("link-qr-dialog");
  if (await linkDialog.count()) await linkDialog.evaluate((el) => { if (el.open) el.close(); });

  async function setMode(mode) {
    await page.locator("nav.tabbar").getByRole("button", { name: "Home", exact: true }).evaluate((el) => el.click());
    const toggle = page.getByRole("button", { name: /mode$/ });
    await toggle.waitFor();
    const label = mode === "light" ? "Dark mode" : "Light mode";
    if ((await toggle.innerText()) !== label) await toggle.evaluate((el) => el.click());
    await page.waitForFunction((mode) => document.documentElement.dataset.theme === mode, mode);
  }

  await setMode("light");
  await page.getByRole("button", { name: "More", exact: true }).evaluate((el) => el.click());
  await page.getByTestId("import-csv-open").evaluate((el) => el.click());
  await page.getByTestId("import-screen").waitFor();
  await page.getByTestId("import-screen").evaluate((el) => el.scrollIntoView({ block: "start" }));
  await page.getByRole("button", { name: "Download template" }).waitFor();
  await page.getByTestId("import-format-help").waitFor();
  const importFit = await page.getByTestId("import-screen").evaluate((el) => el.scrollWidth <= document.documentElement.clientWidth + 1);
  assertOk(importFit, "import screen wider than the phone");
  await page.screenshot({ path: "/opt/cursor/artifacts/import-csv-template-light.png" });

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("download-template").evaluate((el) => el.click()),
  ]);
  assert.equal(download.suggestedFilename(), "triplog-import-template.csv");
  assert.equal(fs.readFileSync(await download.path(), "utf8"), CSV_IMPORT_TEMPLATE);

  await page.getByTestId("import-format-help").evaluate((el) => el.click());
  await page.getByRole("heading", { name: "Importing a CSV" }).waitFor();
  assert.equal(await page.getByTestId("guide-live").innerText(), "Step 6 of 6");
  const lightFit = await page.getByTestId("guide-sheet").evaluate((el) => {
    const wrap = el.querySelector(".guide-table-wrap");
    const sheet = el.getBoundingClientRect();
    const box = wrap.getBoundingClientRect();
    const paragraphs = [...el.querySelectorAll(".guide-body p")].every((p) => p.scrollWidth <= p.clientWidth + 1);
    return {
      sheet: el.scrollWidth <= el.clientWidth + 1,
      wrap: box.right <= sheet.right + 1 && box.left >= sheet.left - 1,
      wrapH: box.height,
      paragraphs,
      tableScrolls: wrap.scrollWidth > wrap.clientWidth + 1,
    };
  });
  assertOk(lightFit.sheet && lightFit.wrap && lightFit.paragraphs && lightFit.wrapH > 80, `csv guide overflow ${JSON.stringify(lightFit)}`);
  await page.screenshot({ path: "/opt/cursor/artifacts/guide-csv-light.png" });
  await page.locator(".guide-body").evaluate((body) => {
    const wrap = body.querySelector(".guide-table-wrap");
    const top = wrap.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
    body.scrollTop = Math.max(0, top - 8);
  });
  await page.screenshot({ path: "/opt/cursor/artifacts/guide-csv-light-table.png" });
  await page.getByTestId("guide-skip").evaluate((el) => el.click());
  await page.getByTestId("guide-sheet").waitFor({ state: "detached" });
  await page.getByTestId("import-screen").waitFor();

  await page.getByTestId("import-screen").getByTestId("screen-back").evaluate((el) => el.click());
  await setMode("dark");
  await page.getByRole("button", { name: "More", exact: true }).evaluate((el) => el.click());
  await page.getByTestId("import-csv-open").evaluate((el) => el.click());
  await page.getByTestId("import-format-help").evaluate((el) => el.click());
  await page.getByRole("heading", { name: "Importing a CSV" }).waitFor();
  const darkFit = await page.getByTestId("guide-sheet").evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  assertOk(darkFit, "dark csv guide overflows");
  await page.screenshot({ path: "/opt/cursor/artifacts/guide-csv-dark.png" });
  await page.locator(".guide-body").evaluate((body) => {
    const wrap = body.querySelector(".guide-table-wrap");
    const top = wrap.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
    body.scrollTop = Math.max(0, top - 8);
  });
  await page.screenshot({ path: "/opt/cursor/artifacts/guide-csv-dark-table.png" });
  await page.getByTestId("guide-skip").evaluate((el) => el.click());
  console.log("IMPORT_GUIDE_OK");
} finally {
  await browser.close();
  server.kill("SIGTERM");
}
