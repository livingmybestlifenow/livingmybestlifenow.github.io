// Desktop CSV imports survive a reload and reach the phone.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import http from "node:http";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs";
import { signalAllowed } from "../triplog-relay/src/protocol.js";

const require = createRequire("/tmp/pw/package.json");
const { chromium } = require("playwright-core");
const HTTP_PORT = 8844;
const RELAY_PORT = 8845;
const ORIGIN = `http://127.0.0.1:${HTTP_PORT}`;
const RELAY = `ws://127.0.0.1:${RELAY_PORT}`;
const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
const DESKTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

function readFrame(peer) {
  const buf = peer.buf;
  if (buf.length < 2) return null;
  const opcode = buf[0] & 0x0f;
  const masked = (buf[1] & 0x80) !== 0;
  let length = buf[1] & 0x7f;
  let offset = 2;
  if (length === 126) {
    if (buf.length < 4) return null;
    length = buf.readUInt16BE(2);
    offset = 4;
  } else if (length === 127) return null;
  const maskLen = masked ? 4 : 0;
  if (buf.length < offset + maskLen + length) return null;
  let payload = buf.subarray(offset + maskLen, offset + maskLen + length);
  if (masked) {
    const mask = buf.subarray(offset, offset + 4);
    payload = Buffer.from(payload);
    for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
  }
  peer.buf = buf.subarray(offset + maskLen + length);
  return { opcode, payload };
}

function writeText(socket, text) {
  const payload = Buffer.from(text);
  const header = payload.length < 126
    ? Buffer.from([0x81, payload.length])
    : Buffer.from([0x81, 126, (payload.length >> 8) & 0xff, payload.length & 0xff]);
  socket.write(Buffer.concat([header, payload]));
}

function startRelay(port) {
  const rooms = new Map();
  const server = http.createServer((_req, res) => { res.writeHead(426); res.end("websocket required"); });
  server.on("upgrade", (req, socket) => {
    const match = String(req.url || "").match(/^\/room\/([a-f0-9]{32})(?:\?persist=1)?$/);
    const key = req.headers["sec-websocket-key"];
    if (!match || !key) { socket.end("HTTP/1.1 404 Not Found\r\n\r\n"); return; }
    const accept = crypto.createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const peers = rooms.get(match[1]) || [];
    if (peers.length >= 2) { socket.end(); return; }
    const peer = { socket, buf: Buffer.alloc(0) };
    peers.push(peer);
    rooms.set(match[1], peers);
    socket.on("data", (chunk) => {
      peer.buf = Buffer.concat([peer.buf, chunk]);
      for (;;) {
        const frame = readFrame(peer);
        if (!frame) break;
        if (frame.opcode === 8) { socket.end(); return; }
        if (frame.opcode !== 1) continue;
        const text = frame.payload.toString("utf8");
        if (!signalAllowed(text)) { socket.end(); return; }
        if (JSON.parse(text).t === "ping") { writeText(socket, JSON.stringify({ t: "pong" })); continue; }
        for (const other of peers) if (other !== peer) writeText(other.socket, text);
      }
    });
    const drop = () => {
      const left = (rooms.get(match[1]) || []).filter((item) => item !== peer);
      if (left.length) rooms.set(match[1], left);
      else rooms.delete(match[1]);
      if (left.length === 1 && String(req.url).includes("persist")) {
        try { left[0].socket.end(); } catch { /* already gone */ }
      }
    };
    socket.on("end", drop);
    socket.on("close", drop);
    socket.on("error", drop);
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

function joeCsv() {
  const vehicles = ["Chrysler Van", "Kia SUV", "Toyota Car"];
  const purposes = ["Amazon Deliveries", "Spark", "Doordash"];
  const lines = ["date,start time,end time,vehicle,start odometer,end odometer,miles,purpose,note"];
  for (let i = 0; i < 131; i += 1) {
    const start = 100000 + i * 30;
    const note = i % 5 === 0 ? String(100 + i) : "";
    lines.push(`6/${(i % 27) + 1}/2025,,,${vehicles[i % 3]},${start},${start + 4},,${purposes[i % 3]},${note}`);
  }
  for (let i = 0; i < 63; i += 1) lines.push(",,,,,,,");
  return lines.join("\n");
}

const httpServer = spawn("python3", ["-m", "http.server", String(HTTP_PORT), "--bind", "127.0.0.1"], {
  cwd: new URL("..", import.meta.url),
  stdio: "ignore",
});
const relay = await startRelay(RELAY_PORT);
const browser = await chromium.launch({
  executablePath: "/usr/local/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-features=WebRtcHideLocalIpsWithMdns", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
});

async function waitUp() {
  for (let i = 0; i < 40; i += 1) {
    try { if ((await fetch(`${ORIGIN}/routebook/`)).ok) return; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("routebook did not start");
}

async function boot(page) {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto(`${ORIGIN}/routebook/`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("log-odometer").waitFor({ timeout: 15000 });
  if (await page.getByTestId("guide-skip").count()) await page.getByTestId("guide-skip").evaluate((el) => el.click());
  return errors;
}

async function linked(page) {
  await page.waitForFunction(() => /Linked · syncing|Saved on your phone|Sending \d+ trips/.test(document.querySelector("[data-link-banner] [data-status], [data-link-toast]")?.textContent || ""), { timeout: 25000 });
}

async function importedCount(page) {
  return page.evaluate(async () => {
    const db = await window.routebookDb();
    const rows = await db.getAll("entries");
    return rows.filter((row) => row && row.origin === "imported").length;
  });
}

try {
  await waitUp();
  fs.mkdirSync("/opt/cursor/artifacts", { recursive: true });
  const deskContext = await browser.newContext({ viewport: { width: 1100, height: 800 }, userAgent: DESKTOP_UA });
  const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: ANDROID, isMobile: true, hasTouch: true });
  for (const context of [deskContext, phoneContext]) {
    await context.addInitScript((relayUrl) => { window.__TRIPLOG_RELAY_URL = relayUrl; }, RELAY);
  }
  const desk = await deskContext.newPage();
  const phone = await phoneContext.newPage();
  const deskErrors = await boot(desk);
  const phoneErrors = await boot(phone);
  await desk.getByTestId("link-code").waitFor({ timeout: 15000 });
  const code = (await desk.getByTestId("link-code").innerText()).replace(/\s/g, "");
  await phone.getByRole("button", { name: "More" }).click();
  await phone.getByTestId("link-desktop").scrollIntoViewIfNeeded();
  await phone.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("denied", "NotAllowedError"); };
  });
  await phone.getByRole("button", { name: "Link a computer" }).evaluate((el) => el.click());
  await phone.getByTestId("link-manual").fill(code);
  await phone.getByTestId("link-manual-go").click();
  await phone.getByTestId("link-confirm").click();
  await linked(desk);
  await linked(phone);

  await phone.evaluate(() => window.__triplogHoldLink(true));
  await Promise.all([
    desk.evaluate(() => window.__triplogDropLink()),
    phone.evaluate(() => window.__triplogDropLink()),
  ]);
  await desk.getByRole("button", { name: "More" }).click();
  await desk.getByTestId("import-csv-open").click();
  await desk.getByTestId("import-csv").setInputFiles({
    name: "joe.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(joeCsv()),
  });
  await desk.getByTestId("import-found").waitFor();
  assert.match(await desk.getByTestId("import-found").innerText(), /^131 rows found/);
  assert.match(await desk.getByTestId("import-errors").innerText(), /No problem rows/);
  await desk.getByTestId("import-confirm").click();
  await desk.getByTestId("import-result").waitFor({ timeout: 20000 });
  assert.match(await desk.getByTestId("import-result").innerText(), /Imported 131 trips/);
  const queued = await desk.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("routebook-link-outbox")).pending.entries).length);
  assert.equal(queued, 131);

  await desk.reload({ waitUntil: "domcontentloaded" });
  await desk.waitForFunction(async () => {
    const db = await window.routebookDb();
    const rows = await db.getAll("entries");
    return rows.filter((row) => row && row.origin === "imported").length === 131;
  }, { timeout: 20000 });
  assert.equal(await importedCount(desk), 131);
  await phone.evaluate(() => window.__triplogHoldLink(false));
  await desk.evaluate(() => window.__triplogHoldLink(false));
  await desk.locator("[data-status]").filter({ hasText: "Saved on your phone" }).waitFor({ timeout: 30000 });
  await desk.screenshot({ path: "/opt/cursor/artifacts/import_saved_on_phone.png" });
  await phone.waitForFunction(async () => {
    const db = await window.routebookDb();
    const rows = await db.getAll("entries");
    return rows.filter((row) => row && row.origin === "imported").length === 131;
  }, { timeout: 30000 });
  const phoneLog = await phone.evaluate(async () => {
    const db = await window.routebookDb();
    const entries = await db.getAll("entries");
    const vehicles = await db.getAll("vehicles");
    const purposes = await db.getAll("purposes");
    const imported = entries.filter((row) => row && row.origin === "imported");
    return {
      count: imported.length,
      vehicles: vehicles.map((row) => row.name).sort(),
      purposes: purposes.map((row) => ({ name: row.name, business: !!row.business })),
      note: imported.find((row) => row.note === "100") ? "100" : "",
    };
  });
  assert.equal(phoneLog.count, 131);
  assert.ok(phoneLog.vehicles.includes("Chrysler Van"));
  assert.ok(phoneLog.vehicles.includes("Kia SUV"));
  assert.ok(phoneLog.vehicles.includes("Toyota Car"));
  assert.ok(phoneLog.purposes.some((row) => row.name === "Amazon Deliveries"));
  assert.ok(phoneLog.purposes.some((row) => row.name === "Spark"));
  assert.ok(phoneLog.purposes.some((row) => row.name === "Doordash"));
  assert.equal(phoneLog.note, "100");
  assert.equal(await importedCount(desk), 131);

  if (await desk.getByTestId("import-screen").count()) {
    await desk.getByTestId("import-screen").getByTestId("screen-back").evaluate((el) => el.click());
  }
  await desk.getByTestId("import-csv-open").evaluate((el) => el.click());
  await desk.getByTestId("import-csv").setInputFiles({
    name: "one-more.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("date,start time,end time,vehicle,start odometer,end odometer,miles,purpose,note\n7/4/2025,,,Toyota Car,900000,900010,,Spark,online\n"),
  });
  await desk.getByTestId("import-confirm").evaluate((el) => el.click());
  await phone.waitForFunction(async () => {
    const db = await window.routebookDb();
    const rows = await db.getAll("entries");
    return rows.some((row) => row && row.note === "online");
  }, { timeout: 20000 });
  await desk.locator("[data-status]").filter({ hasText: "Saved on your phone" }).waitFor({ timeout: 20000 });
  assert.equal(await importedCount(desk), 132);
  assert.deepEqual(deskErrors, []);
  assert.deepEqual(phoneErrors, []);
  console.log("IMPORT_SYNC_OK");
} finally {
  await browser.close();
  relay.close();
  httpServer.kill("SIGTERM");
}
