// A paired phone and desktop reconnect without a new code.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import http from "node:http";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs";
import { signalAllowed } from "../triplog-relay/src/protocol.js";

const require = createRequire("/tmp/pw/package.json");
const { chromium } = require("playwright-core");
const HTTP_PORT = 8834;
const RELAY_PORT = 8835;
const ORIGIN = `http://127.0.0.1:${HTTP_PORT}`;
const RELAY = `ws://127.0.0.1:${RELAY_PORT}`;
const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
const DESKTOP_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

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

const openSockets = new Set();
function startRelay(port) {
  const rooms = new Map();
  const server = http.createServer((_req, res) => { res.writeHead(426); res.end("websocket required"); });
  server.on("upgrade", (req, socket) => {
    const match = String(req.url || "").match(/^\/room\/([a-f0-9]{32})(?:\?persist=1)?$/);
    const key = req.headers["sec-websocket-key"];
    if (!match || !key) { console.log("BAD ROOM", req.url); socket.end("HTTP/1.1 404 Not Found\r\n\r\n"); return; }
    const accept = crypto.createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    openSockets.add(socket);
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
        if (!signalAllowed(text)) { console.log("REJECT", text.slice(0, 80)); socket.end(); return; }
        if (JSON.parse(text).t === "ping") { writeText(socket, JSON.stringify({ t: "pong" })); continue; }
        for (const other of peers) if (other !== peer) writeText(other.socket, text);
      }
    });
    const drop = () => {
      openSockets.delete(socket);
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

function dropSockets() {
  for (const socket of openSockets) {
    try { socket.end(); } catch { /* already gone */ }
  }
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
  await page.waitForFunction(() => /Linked · syncing/.test(document.querySelector("[data-link-banner] [data-status], [data-link-toast]")?.textContent || ""), { timeout: 20000 });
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
  await phone.evaluate(async () => {
    const db = await window.routebookDb();
    await db.put("entries", {
      id: "persist-trip",
      vehicleName: "Joe Van",
      note: "kept-across-drops",
      startOdometer: 10,
      endOdometer: 18,
      startTime: Date.now() - 3600000,
      endTime: Date.now() - 1800000,
      updatedAt: Date.now(),
      createdAt: Date.now(),
      startPhoto: "data:image/jpeg;base64,phonephoto",
      endPhoto: null,
    });
  });
  await desk.getByTestId("link-code").waitFor({ timeout: 15000 });
  await desk.setViewportSize({ width: 1100, height: 640 });
  const closeBox = await desk.getByRole("button", { name: "Close" }).boundingBox();
  assert.ok(closeBox && closeBox.y >= 0 && closeBox.y + closeBox.height <= 640, "close control is off screen");
  await desk.screenshot({ path: "/opt/cursor/artifacts/dialog_before_link.png" });
  await desk.setViewportSize({ width: 1100, height: 800 });
  const code = (await desk.getByTestId("link-code").innerText()).replace(/\s/g, "");
  await phone.getByRole("button", { name: "More" }).click();
  await phone.getByTestId("link-desktop").scrollIntoViewIfNeeded();
  await phone.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("denied", "NotAllowedError"); };
  });
  await phone.getByRole("button", { name: "Link a computer" }).evaluate((el) => el.click());
  await phone.getByRole("button", { name: "Close" }).waitFor();
  await phone.getByRole("button", { name: "Cancel" }).waitFor();
  await phone.getByTestId("link-manual").fill(code);
  await phone.getByTestId("link-manual-go").click();
  await phone.getByTestId("link-confirm").click();
  await desk.getByTestId("link-done").waitFor({ timeout: 20000 });
  await desk.screenshot({ path: "/opt/cursor/artifacts/dialog_after_link.png" });
  await desk.getByTestId("link-qr-dialog").waitFor({ state: "detached", timeout: 5000 });
  await linked(phone);
  await linked(desk);
  await desk.screenshot({ path: "/opt/cursor/artifacts/linked_syncing.png" });
  assert.equal(await desk.getByTestId("link-qr-dialog").count(), 0);

  await Promise.all([desk.evaluate(() => window.__triplogDropLink()), phone.evaluate(() => window.__triplogDropLink())]);
  await desk.locator("[data-status], [data-link-toast]").filter({ hasText: "Reconnecting" }).first().waitFor({ timeout: 5000 });
  await desk.screenshot({ path: "/opt/cursor/artifacts/reconnecting.png" });
  try {
    await linked(desk);
    await linked(phone);
  } catch (err) {
    console.log("DESK", await desk.locator("[data-status], [data-link-toast]").allInnerTexts());
    console.log("PHONE", await phone.locator("[data-status], [data-link-toast]").allInnerTexts());
    console.log("ERR", deskErrors, phoneErrors);
    throw err;
  }
  assert.equal(await desk.getByTestId("link-qr-dialog").count(), 0);

  await desk.context().setOffline(true);
  await phone.context().setOffline(true);
  await desk.evaluate(() => window.__triplogDropLink()).catch(() => {});
  await new Promise((r) => setTimeout(r, 1500));
  await desk.context().setOffline(false);
  await phone.context().setOffline(false);
  await linked(desk);
  await linked(phone);

  await desk.reload({ waitUntil: "domcontentloaded" });
  await desk.getByTestId("log-odometer").waitFor({ timeout: 15000 });
  await linked(desk);
  assert.equal(await desk.getByTestId("link-qr-dialog").count(), 0);
  await desk.waitForFunction(async () => {
    const db = await window.routebookDb();
    const row = await db.get("entries", "persist-trip");
    return row && row.note === "kept-across-drops" && row.startPhoto == null;
  }, { timeout: 20000 });
  await desk.screenshot({ path: "/opt/cursor/artifacts/desktop_refreshed.png" });

  const phoneCdp = await phone.context().newCDPSession(phone);
  await phoneCdp.send("Page.setWebLifecycleState", { state: "frozen" }).catch(() => {});
  await new Promise((r) => setTimeout(r, 5 * 60 * 1000));
  const scary = await desk.locator("[data-status]").innerText();
  assert.equal(/disconnected|Wi-Fi|Link again/i.test(scary), false);
  await desk.screenshot({ path: "/opt/cursor/artifacts/phone_not_open.png" });
  await phoneCdp.send("Page.setWebLifecycleState", { state: "active" }).catch(() => {});
  await phone.bringToFront();
  await linked(phone);
  await linked(desk);
  assert.equal(await desk.getByTestId("link-qr-dialog").count(), 0);

  await desk.getByRole("button", { name: "Unlink" }).click();
  await desk.locator("[data-status], [data-link-toast]").filter({ hasText: "Unlinked" }).first().waitFor({ timeout: 10000 });
  await phone.locator("[data-status], [data-link-toast]").filter({ hasText: "Unlinked" }).first().waitFor({ timeout: 10000 });
  await desk.screenshot({ path: "/opt/cursor/artifacts/unlinked.png" });
  const wiped = await phone.evaluate(async () => {
    const db = await window.routebookDb();
    const secret = await db.get("prefs", "routebook-pairing");
    const row = await db.get("entries", "persist-trip");
    return { secret: secret || null, note: row && row.note };
  });
  assert.equal(wiped.secret, null);
  assert.equal(wiped.note, "kept-across-drops");
  assert.equal(await desk.evaluate(() => localStorage.getItem("routebook-pairing")), null);

  await desk.reload({ waitUntil: "domcontentloaded" });
  await desk.getByTestId("log-odometer").waitFor({ timeout: 15000 });
  await desk.getByRole("button", { name: "More" }).click();
  await desk.getByRole("button", { name: "Show QR code" }).click();
  await desk.getByTestId("link-code").waitFor({ timeout: 15000 });
  const again = (await desk.getByTestId("link-code").innerText()).replace(/\s/g, "");
  if (!(await phone.getByTestId("link-desktop").isVisible().catch(() => false))) {
    await phone.getByRole("button", { name: "More" }).click();
  }
  await phone.getByTestId("link-desktop").scrollIntoViewIfNeeded();
  await phone.getByRole("button", { name: "Link a computer" }).evaluate((el) => el.click());
  await phone.getByTestId("link-manual").fill(again);
  await phone.getByTestId("link-manual-go").click();
  await phone.getByTestId("link-confirm").click();
  await linked(desk);
  await desk.evaluate(() => {
    const record = JSON.parse(localStorage.getItem("routebook-pairing"));
    record.secret = record.secret.replace(/[A-Za-z]/g, (ch) => (ch === "A" || ch === "a" ? "B" : "A"));
    localStorage.setItem("routebook-pairing", JSON.stringify(record));
  });
  await desk.reload({ waitUntil: "domcontentloaded" });
  await desk.getByTestId("log-odometer").waitFor({ timeout: 15000 });
  await phone.evaluate(async () => {
    const db = await window.routebookDb();
    const row = await db.get("entries", "persist-trip");
    row.note = "should-not-cross";
    row.updatedAt = Date.now() + 5000;
    await db.put("entries", row);
  });
  await new Promise((r) => setTimeout(r, 8000));
  const deskStatus = await desk.locator("[data-status]").innerText().catch(() => "");
  assert.equal(/Linked · syncing/.test(deskStatus), false);
  assert.equal(await desk.getByTestId("link-qr-dialog").count(), 0);
  const leaked = await desk.evaluate(async () => {
    const db = await window.routebookDb();
    const row = await db.get("entries", "persist-trip");
    return row && row.note;
  });
  assert.notEqual(leaked, "should-not-cross");
  assert.deepEqual(deskErrors, []);
  assert.deepEqual(phoneErrors, []);
  console.log("PERSIST_BROWSER_OK");
} finally {
  await browser.close();
  relay.close();
  httpServer.kill("SIGTERM");
}
