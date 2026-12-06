// Home year card: write-off is the hero, total miles include Personal.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";

const require = createRequire("/tmp/pw/package.json");
const { chromium } = require("playwright-core");
const PORT = 8818;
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
  await page.addInitScript(() => { sessionStorage.setItem("routebook-link-offered", "1"); });
  await page.goto(`${ORIGIN}/routebook/`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("log-odometer").waitFor({ timeout: 15000 });
  if (await page.getByTestId("guide-skip").count()) await page.getByTestId("guide-skip").evaluate((el) => el.click());
  await page.evaluate(async () => {
    const db = await window.routebookDb();
    const vehicle = (await db.getAll("vehicles"))[0];
    await db.put("purposes", { id: "amazon", name: "Amazon", business: true, hidden: false, createdAt: 1 });
    await db.put("purposes", { id: "personal", name: "Personal", business: false, hidden: false, createdAt: 2 });
    const now = new Date();
    const rows = [
      ["amazon", "Amazon", true, 1000, 1111.1, new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9)],
      ["personal", "Personal", false, 0, 13.7, new Date(now.getFullYear(), 0, 4, 9)],
      ["amazon", "Amazon", true, 10, 30, new Date(now.getFullYear() - 1, 11, 31, 9)],
    ];
    for (const [purpose, label, business, start, end, when] of rows) {
      await db.put("entries", {
        id: `${purpose}-${when.getTime()}`,
        vehicleId: vehicle.id,
        vehicleName: vehicle.name,
        purpose,
        purposeLabel: label,
        purposeBusiness: business,
        startOdometer: start,
        endOdometer: end,
        miles: end == null ? null : null,
        startTime: when.getTime(),
        endTime: end == null ? null : when.getTime() + 3600000,
        startVerified: true,
        endVerified: end != null,
      });
    }
    await window.routebookReload();
  });
  const later = page.getByLabel("Install TripLog Beta").getByRole("button", { name: "Not now" });
  if (await later.count()) await later.evaluate((el) => el.click());
  await page.getByTestId("year-summary").waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));

  async function readCard() {
    return page.getByTestId("year-summary").evaluate((el) => {
      const hero = el.querySelector("[data-testid=year-deduction]");
      const week = document.querySelector("p.font-mono.text-4xl");
      const heroSize = parseFloat(getComputedStyle(hero).fontSize);
      const weekSize = week ? parseFloat(getComputedStyle(week).fontSize) : 0;
      return {
        text: el.innerText,
        hero: hero.innerText,
        heroSize,
        weekSize,
        pageWide: document.documentElement.scrollWidth <= window.innerWidth + 1,
        cardWide: el.scrollWidth <= el.clientWidth + 1,
      };
    });
  }

  const dark = await readCard();
  assert.match(dark.hero, /\$80\.55/);
  assert.match(dark.text, /124\.8 mi driven/);
  assert.match(dark.text, /111\.1 business mi/);
  assert.match(dark.text, /2 trips/);
  assertOk(!dark.text.includes("20"), `last year leaked ${dark.text}`);
  assertOk(dark.heroSize > dark.weekSize, `hero ${dark.heroSize} week ${dark.weekSize}`);
  assertOk(dark.pageWide && dark.cardWide, `overflow ${JSON.stringify(dark)}`);
  await page.screenshot({ path: "/opt/cursor/artifacts/home-year-dark.png" });

  const toggle = page.getByRole("button", { name: "Light mode" });
  await toggle.evaluate((el) => el.click());
  await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
  await page.evaluate(() => window.scrollTo(0, 0));
  const light = await readCard();
  assert.match(light.hero, /\$80\.55/);
  assert.match(light.text, /124\.8 mi driven/);
  assertOk(light.pageWide && light.cardWide, `light overflow ${JSON.stringify(light)}`);
  await page.screenshot({ path: "/opt/cursor/artifacts/home-year-light.png" });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => {
    localStorage.setItem("routebook-link-keep", "1");
    localStorage.setItem("routebook-guide-seen", "1");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  if (await page.getByTestId("guide-skip").count()) await page.getByTestId("guide-skip").evaluate((el) => el.click());
  await page.evaluate(async () => {
    const db = await window.routebookDb();
    const vehicles = await db.getAll("vehicles");
    const vehicle = vehicles[0] || { id: "car", name: "Car", createdAt: 1 };
    if (!vehicles[0]) await db.put("vehicles", vehicle);
    const now = new Date();
    await db.put("entries", {
      id: "desk-biz",
      vehicleId: vehicle.id,
      vehicleName: vehicle.name,
      purpose: "amazon",
      purposeLabel: "Amazon",
      purposeBusiness: true,
      startOdometer: 1000,
      endOdometer: 1111.1,
      startTime: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9).getTime(),
      endTime: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 11).getTime(),
      startVerified: true,
      endVerified: true,
    });
    await db.put("entries", {
      id: "desk-personal",
      vehicleId: vehicle.id,
      vehicleName: vehicle.name,
      purpose: "personal",
      purposeLabel: "Personal",
      purposeBusiness: false,
      startOdometer: 0,
      endOdometer: 13.7,
      startTime: new Date(now.getFullYear(), 0, 4, 9).getTime(),
      endTime: new Date(now.getFullYear(), 0, 4, 10).getTime(),
      startVerified: true,
      endVerified: true,
    });
    await window.routebookReload();
  });
  await page.getByTestId("year-summary").waitFor();
  await page.getByTestId("year-deduction").scrollIntoViewIfNeeded();
  const linked = await page.evaluate(() => {
    const year = document.querySelector("[data-testid=year-summary]");
    const week = [...document.querySelectorAll("p")].find((p) => p.textContent.startsWith("This week"));
    const weekCard = week.closest("article");
    const y = year.getBoundingClientRect();
    const w = weekCard.getBoundingClientRect();
    return {
      db: window.routebookDbName,
      hero: year.innerText,
      yearTop: y.top,
      weekTop: w.top,
      yearW: Math.round(y.width),
      weekW: Math.round(w.width),
      pageWide: document.documentElement.scrollWidth <= window.innerWidth + 1,
    };
  });
  assert.equal(linked.db, "routebook-desktop-link");
  assert.match(linked.hero, /\$80\.55/);
  assert.match(linked.hero, /124\.8 mi driven/);
  assertOk(linked.yearTop < linked.weekTop, `year below week ${linked.yearTop} ${linked.weekTop}`);
  assertOk(Math.abs(linked.yearW - linked.weekW) < 4, `widths ${linked.yearW} ${linked.weekW}`);
  assertOk(linked.pageWide, "linked desktop wider than the window");
  await page.screenshot({ path: "/opt/cursor/artifacts/home-year-desktop-linked.png" });
  console.log("YEAR_HOME_OK", dark.hero, linked.yearW, linked.weekW);
} finally {
  await browser.close();
  server.kill("SIGTERM");
}
