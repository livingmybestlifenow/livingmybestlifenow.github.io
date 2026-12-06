// Android Chrome rejects application/json in the share sheet. Share backup
// must hand the sheet a plain-text file from the tap, and say so if it downloads.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const require = createRequire("/tmp/pw/package.json");
const { chromium } = require("playwright-core");
const PORT = 8794;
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
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.addInitScript(() => {
    navigator.canShare = (data) => {
      const file = data && data.files && data.files[0];
      return Boolean(file && file.type === "text/plain");
    };
    navigator.share = async (data) => {
      const file = data.files[0];
      window.__shared = { name: file.name, type: file.type, text: await file.text() };
    };
  });
  await page.goto(`${ORIGIN}/routebook/`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("log-odometer").waitFor({ timeout: 15000 });
  if (await page.getByTestId("guide-skip").count()) {
    await page.getByTestId("guide-skip").click();
    await page.getByTestId("guide-sheet").waitFor({ state: "detached" });
  }
  await page.getByRole("button", { name: "More" }).click();
  await page.getByTestId("share-backup").waitFor();
  await page.getByTestId("share-backup").evaluate((el) => el.click());
  await page.waitForFunction(() => window.__shared || document.querySelector("[data-testid=share-now]"));
  if (await page.getByTestId("share-now").count()) await page.getByTestId("share-now").evaluate((el) => el.click());
  await page.waitForFunction(() => window.__shared && window.__shared.type === "text/plain");
  const shared = await page.evaluate(() => window.__shared);
  assert.equal(shared.type, "text/plain");
  assert.match(shared.name, /\.json$/);
  assert.match(shared.text, /"kind":"routebook-backup"/);
  const toast = await page.getByTestId("backup-toast").innerText();
  assert.match(toast, /Backup shared/);
  assert.deepEqual(errors, []);
  console.log("SHARE_BACKUP_OK", shared.name);
} finally {
  await browser.close();
  server.kill("SIGTERM");
}
