// The link stays hidden until a relay is configured, and the phone log is untouched.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const require = createRequire("/tmp/pw/package.json");
const { chromium } = require("playwright-core");
const PORT = 8791;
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
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto(`${ORIGIN}/routebook/`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("log-odometer").waitFor({ timeout: 15000 });
  if (await page.getByTestId("guide-skip").count()) {
    await page.getByTestId("guide-skip").click();
    await page.getByTestId("guide-sheet").waitFor({ state: "detached" });
  }
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("heading", { name: "More" }).waitFor();
  assert.equal(await page.getByTestId("link-desktop").count(), 0);
  assert.equal(await page.getByTestId("link-banner").count(), 0);
  const names = await page.evaluate(async () => {
    const listed = indexedDB.databases ? await indexedDB.databases() : [];
    return listed.map((db) => db.name);
  });
  assert.ok(names.includes("routebook"));
  assert.equal(names.includes("routebook-desktop-link"), false);
  const qr = await page.evaluate(() => typeof qrcode === "function" && typeof jsQR === "function");
  assert.equal(qr, true);
  assert.deepEqual(errors, []);
  console.log("SYNC_BROWSER_OK");
} finally {
  await browser.close();
  server.kill("SIGTERM");
}
