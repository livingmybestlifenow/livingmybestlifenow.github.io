// Week accordions on Home and Shifts, including a month boundary and filters.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";

const require = createRequire("/tmp/pw/package.json");
const { chromium } = require("playwright-core");
const PORT = 8802;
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
  if (await page.getByTestId("guide-skip").count()) {
    await page.getByTestId("guide-skip").evaluate((el) => el.click());
  }
  await page.evaluate(async () => {
    const db = await window.routebookDb();
    const vehicles = await db.getAll("vehicles");
    const vehicle = vehicles[0];
    const purposes = [
      { id: "amazon", name: "Amazon", business: true, hidden: false, createdAt: 1 },
      { id: "dash", name: "DoorDash", business: true, hidden: false, createdAt: 2 },
      { id: "personal", name: "Personal", business: false, hidden: false, createdAt: 3 },
    ];
    for (const purpose of purposes) await db.put("purposes", purpose);
    const weekStart = (date) => {
      const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
      day.setDate(day.getDate() - day.getDay());
      return day;
    };
    const now = new Date();
    const current = weekStart(now);
    const last = new Date(current);
    last.setDate(last.getDate() - 7);
    const older = new Date(current);
    older.setDate(older.getDate() - 14);
    const boundary = new Date(2026, 11, 31, 9);
    const rows = [
      ["Amazon", "amazon", true, 0, 111.1, new Date(current.getFullYear(), current.getMonth(), current.getDate() + 1, 9)],
      ["DoorDash", "dash", true, 0, 27.7, new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1, 9)],
      ["Personal", "personal", false, 0, 13.7, new Date(last.getFullYear(), last.getMonth(), last.getDate() + 2, 9)],
      ["Amazon", "amazon", true, 200, 210, new Date(older.getFullYear(), older.getMonth(), older.getDate() + 1, 9)],
      ["Personal", "personal", false, 0, 4, boundary],
    ];
    for (const [label, purpose, business, start, end, when] of rows) {
      await db.put("entries", {
        id: `${purpose}-${when.getTime()}`,
        vehicleId: vehicle.id,
        vehicleName: vehicle.name,
        purpose,
        purposeLabel: label,
        purposeBusiness: business,
        startOdometer: start,
        endOdometer: end,
        startTime: when.getTime(),
        endTime: when.getTime() + 3600000,
        startVerified: true,
        endVerified: true,
      });
    }
    await window.routebookReload();
  });
  const installLater = page.getByLabel("Install TripLog Beta").getByRole("button", { name: "Not now" });
  if (await installLater.count()) await installLater.evaluate((el) => el.click());
  // This browser's user agent is a computer, so the desktop link dialog opens on its own.
  await page.waitForTimeout(700);
  const linkDialog = page.getByTestId("link-qr-dialog");
  if (await linkDialog.count()) await linkDialog.evaluate((el) => { if (el.open) el.close(); });
  await page.getByTestId("week-group").first().waitFor();
  await page.getByRole("heading", { name: "Recent shifts" }).scrollIntoViewIfNeeded();
  const homeOpen = await page.getByTestId("week-toggle").evaluateAll((els) => {
    const current = els.find((el) => el.innerText.startsWith("This week"));
    return current ? current.getAttribute("aria-expanded") : "missing";
  });
  assertOk(homeOpen === "true", `this week starts open on Home (${homeOpen})`);
  assertOk((await page.getByRole("button", { name: "All shifts" }).count()) === 1, "All shifts stays");
  await page.screenshot({ path: "/opt/cursor/artifacts/week-groups-home-light.png" });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const beforeAll = await page.evaluate(() => window.scrollY);
  assertOk(beforeAll > 80, `home starts scrolled (${beforeAll})`);
  await page.getByRole("button", { name: "All shifts" }).evaluate((el) => el.click());
  await page.getByRole("heading", { name: "Shifts" }).waitFor();
  await page.waitForFunction(() => window.scrollY === 0);
  const afterAll = await page.evaluate(() => ({
    y: window.scrollY,
    top: document.querySelector("h1").getBoundingClientRect().top,
    root: document.getElementById("root").scrollTop,
  }));
  assertOk(afterAll.y === 0 && afterAll.root === 0, `All shifts scroll ${JSON.stringify(afterAll)}`);
  assertOk(afterAll.top >= 0 && afterAll.top < 80, `Shifts heading on screen (${afterAll.top})`);
  const fromHome = await page.getByTestId("week-toggle").evaluateAll((els) => els.map((el) => el.getAttribute("aria-expanded")));
  assertOk(fromHome.every((value) => value === "false"), `shifts stay collapsed from All shifts ${fromHome}`);
  await page.screenshot({ path: "/opt/cursor/artifacts/shifts-after-all-shifts.png" });
  await page.getByRole("button", { name: "Home", exact: true }).evaluate((el) => el.click());
  await page.getByRole("heading", { name: "Recent shifts" }).waitFor();
  await page.waitForFunction(() => window.scrollY === 0);
  const homeOpenAgain = await page.getByTestId("week-toggle").evaluateAll((els) => {
    const current = els.find((el) => el.innerText.startsWith("This week"));
    return current ? current.getAttribute("aria-expanded") : "missing";
  });
  assertOk(homeOpenAgain === "true", `this week stays open on Home (${homeOpenAgain})`);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  assertOk(await page.evaluate(() => window.scrollY) > 80, "home scrolled again");
  await page.getByRole("button", { name: "Shifts", exact: true }).evaluate((el) => el.click());
  await page.getByRole("heading", { name: "Shifts" }).waitFor();
  await page.waitForFunction(() => window.scrollY === 0);
  await page.getByTestId("add-past-trip").waitFor();
  await page.getByTestId("purpose-filters").waitFor();
  await page.getByTestId("group-purposes").waitFor();
  await page.getByTestId("week-group").first().scrollIntoViewIfNeeded();
  const shiftsOpen = await page.getByTestId("week-toggle").evaluateAll((els) => els.map((el) => el.getAttribute("aria-expanded")));
  assertOk(shiftsOpen.every((value) => value === "false"), `shifts start collapsed ${shiftsOpen}`);
  const titles = await page.getByTestId("week-toggle").evaluateAll((els) => els.map((el) => el.innerText));
  assertOk(titles.some((title) => title.startsWith("This week ·")), titles.join(" | "));
  assertOk(titles.some((title) => title.startsWith("Last week ·")), titles.join(" | "));
  assertOk(titles.some((title) => /Dec 27 – Jan 2, 2027/.test(title)), titles.join(" | "));
  await page.screenshot({ path: "/opt/cursor/artifacts/week-groups-shifts-collapsed.png" });
  await page.getByTestId("week-toggle").first().evaluate((el) => el.click());
  assertOk(await page.getByTestId("week-toggle").first().getAttribute("aria-expanded") === "true", "header expands");
  await page.screenshot({ path: "/opt/cursor/artifacts/week-groups-shifts-open.png" });
  await page.locator("[data-testid=purpose-filter]").filter({ hasText: "Personal" }).evaluate((el) => el.click());
  await page.getByTestId("week-categories").first().waitFor();
  const personal = await page.getByTestId("week-categories").first().innerText();
  assertOk(personal.startsWith("Personal") && !personal.includes("$"), personal);
  await page.getByTestId("purpose-filter-all").evaluate((el) => el.click());
  await page.getByRole("button", { name: "Home", exact: true }).evaluate((el) => el.click());
  const mode = page.getByRole("button", { name: /mode$/ });
  await mode.waitFor();
  if ((await mode.innerText()) === "Dark mode") await mode.evaluate((el) => el.click());
  await page.getByRole("button", { name: "Shifts", exact: true }).evaluate((el) => el.click());
  await page.getByTestId("week-toggle").first().waitFor();
  await page.screenshot({ path: "/opt/cursor/artifacts/week-groups-shifts-dark.png" });
  await page.getByRole("button", { name: "Home", exact: true }).evaluate((el) => el.click());
  if ((await mode.innerText()) === "Light mode") await mode.evaluate((el) => el.click());
  await page.getByRole("button", { name: "Shifts", exact: true }).evaluate((el) => el.click());
  await page.getByTestId("week-toggle").first().waitFor();
  await page.screenshot({ path: "/opt/cursor/artifacts/week-groups-shifts-light.png" });
  const keys = await page.evaluate(() => Object.keys(localStorage));
  assertOk(!keys.some((key) => key.startsWith("routebook-weeks")), keys.join(","));
  console.log("WEEK_GROUPS_OK", titles.join(" | "));
} finally {
  await browser.close();
  server.kill("SIGTERM");
}
