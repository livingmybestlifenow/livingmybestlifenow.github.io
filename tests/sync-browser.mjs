// Phone layout, real QR scan, short-code link, and a visible status.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import http from "node:http";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs";
import { signalAllowed } from "../triplog-relay/src/protocol.js";

const require = createRequire("/tmp/pw/package.json");
const { chromium } = require("playwright-core");
const HTTP_PORT = 8824;
const RELAY_PORT = 8825;
const ORIGIN = `http://127.0.0.1:${HTTP_PORT}`;
const RELAY = `ws://127.0.0.1:${RELAY_PORT}`;
const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";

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
    };
    socket.on("end", drop);
    socket.on("close", drop);
    socket.on("error", drop);
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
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
  if (await page.getByTestId("guide-skip").count()) {
    await page.getByTestId("guide-skip").evaluate((el) => el.click());
    await page.getByTestId("guide-sheet").waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  }
  return errors;
}

async function openMore(page) {
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("heading", { name: "More" }).waitFor();
}

function fits(box, viewport) {
  assert.ok(box, "dialog has no box");
  assert.ok(box.x >= -1 && box.y >= -1, `dialog origin ${box.x},${box.y}`);
  assert.ok(box.x + box.width <= viewport.width + 1, `dialog spills right ${box.x + box.width} > ${viewport.width}`);
  assert.ok(box.y + box.height <= viewport.height + 1, `dialog spills bottom ${box.y + box.height}`);
}

async function pageFits(page) {
  const overflow = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    cw: document.documentElement.clientWidth,
  }));
  assert.ok(overflow.sw <= overflow.cw + 1, `page is ${overflow.sw}px wide in a ${overflow.cw}px viewport`);
}

try {
  await waitUp();
  fs.mkdirSync("/opt/cursor/artifacts", { recursive: true });
  const init = { viewport: null };
  async function contextFor({ width, height, userAgent, mobile }) {
    const context = await browser.newContext({
      viewport: { width, height },
      userAgent,
      isMobile: Boolean(mobile),
      hasTouch: Boolean(mobile),
    });
    await context.addInitScript((relayUrl) => { window.__TRIPLOG_RELAY_URL = relayUrl; }, RELAY);
    return context;
  }

  for (const size of [{ width: 360, height: 800 }, { width: 412, height: 915 }]) {
    const context = await contextFor({ ...size, userAgent: ANDROID, mobile: true });
    const page = await context.newPage();
    const errors = await boot(page);
    await page.evaluate(async () => {
      const db = await window.routebookDb();
      const names = ["Amazon", "Business", "Personal", "Commute", "DoorDash", "Medical"];
      for (let i = 0; i < names.length; i += 1) {
        await db.put("purposes", { id: names[i].toLowerCase(), name: names[i], business: i < 3, hidden: false, createdAt: i + 1 });
      }
      if (typeof window.routebookReload === "function") await window.routebookReload();
    });
    await openMore(page);
    const chips = page.getByTestId("export-purposes");
    await chips.waitFor({ timeout: 10000 });
    await chips.scrollIntoViewIfNeeded();
    await pageFits(page);
    const commute = page.getByRole("button", { name: "Commute" });
    await commute.scrollIntoViewIfNeeded();
    const commuteBox = await commute.boundingBox();
    assert.ok(commuteBox && commuteBox.x + commuteBox.width <= size.width + 1, "Commute chip is cut off");
    await page.screenshot({ path: `/opt/cursor/artifacts/more_chips_${size.width}.png` });
    await page.getByRole("button", { name: "Shifts", exact: true }).click();
    await page.getByTestId("purpose-filters").waitFor();
    await pageFits(page);
    assert.deepEqual(errors, []);
    await context.close();
  }

  for (const size of [{ width: 360, height: 800 }, { width: 412, height: 915 }]) {
    const context = await contextFor({ ...size, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" });
    const page = await context.newPage();
    await boot(page);
    await page.getByTestId("link-code").waitFor({ timeout: 15000 });
    await page.waitForFunction(() => /Refreshes in \d+:\d{2}/.test(document.querySelector("[data-testid=link-countdown]")?.textContent || ""));
    const code = (await page.getByTestId("link-code").innerText()).trim();
    assert.match(code, /^[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}$/);
    const hint = await page.getByTestId("link-type-hint").innerText();
    assert.match(hint, /Can't scan\? Type this code on the phone:/);
    assert.match(hint, new RegExp(code.replace("-", "\\-")));
    const box = await page.getByTestId("link-qr-dialog").boundingBox();
    fits(box, size);
    await pageFits(page);
    await page.screenshot({ path: `/opt/cursor/artifacts/desktop_qr_${size.width}.png` });
    await context.close();
  }

  const deskContext = await contextFor({ width: 1280, height: 800, userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36" });
  const desk = await deskContext.newPage();
  await boot(desk);
  await desk.getByTestId("link-code").waitFor({ timeout: 15000 });
  const shown = (await desk.getByTestId("link-code").innerText()).replace(/\s/g, "");
  const qrText = await desk.evaluate(() => {
    const img = document.querySelector("[data-testid=link-qr]");
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return { text: window.jsQR(image.data, image.width, image.height)?.data || "", url: img.src };
  });
  assert.match(qrText.text, new RegExp(`^triplog:${shown.replace("-", "")}\\.[0-9a-f]+$`));

async function phonePage(width, height) {
  const context = await contextFor({ width, height, userAgent: ANDROID, mobile: true });
  const page = await context.newPage();
  const errors = await boot(page);
  return { context, page, errors };
}

  const blank = await phonePage(360, 800);
  await blank.page.evaluate(() => {
    window.BarcodeDetector = class {
      async detect() { return [{ rawValue: `triplog:${"ab".repeat(16)}.${"A".repeat(43)}` }]; }
    };
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 240, height: 240 });
      const ctx = canvas.getContext("2d");
      const draw = () => {
        ctx.fillStyle = "#222";
        ctx.fillRect(0, 0, 240, 240);
        for (let i = 0; i < 40; i += 1) {
          ctx.fillStyle = i % 2 ? "#eee" : "#111";
          ctx.fillRect((i * 17) % 220, (i * 29) % 220, 12, 12);
        }
      };
      draw();
      setInterval(draw, 100);
      return canvas.captureStream(8);
    };
  });
  await openMore(blank.page);
  await blank.page.getByTestId("link-desktop").scrollIntoViewIfNeeded();
  await blank.page.getByRole("button", { name: "Link a computer" }).evaluate((el) => el.click());
  await blank.page.getByTestId("link-scan-guide").waitFor();
  await blank.page.waitForTimeout(1500);
  assert.equal(await blank.page.getByTestId("link-confirm").count(), 0);
  await blank.page.getByText("older TripLog").waitFor({ timeout: 8000 });
  await blank.page.screenshot({ path: "/opt/cursor/artifacts/scanner_360.png" });
  const scanBox = await blank.page.getByTestId("link-scan-dialog").boundingBox();
  fits(scanBox, { width: 360, height: 800 });
  await blank.context.close();

  async function scanExact(width, height, mode, host, codeText, imageUrl) {
    const phone = await phonePage(width, height);
    await phone.page.evaluate(async ({ url, mode }) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const board = Object.assign(document.createElement("canvas"), { width: 360, height: 360 });
      const btx = board.getContext("2d");
      const draw = () => {
        btx.fillStyle = "#fff";
        btx.fillRect(0, 0, 360, 360);
        btx.drawImage(img, 40, 40, 280, 280);
      };
      draw();
      setInterval(draw, 80);
      navigator.mediaDevices.getUserMedia = async () => board.captureStream(12);
      if (mode === "absent") {
        delete window.BarcodeDetector;
        return;
      }
      const Native = window.BarcodeDetector;
      window.__nativeSaw = "";
      window.BarcodeDetector = class {
        constructor(opts) { this.inner = typeof Native === "function" ? new Native(opts) : null; }
        async detect(source) {
          if (this.inner) {
            try {
              const found = await this.inner.detect(source);
              if (found?.[0]?.rawValue) {
                window.__nativeSaw = found[0].rawValue;
                return found;
              }
            } catch { /* the canvas decoder below still runs */ }
          }
          const canvas = source;
          const image = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
          const found = window.jsQR(image.data, image.width, image.height);
          return found ? [{ rawValue: found.data }] : [];
        }
      };
    }, { url: imageUrl, mode });
    await openMore(phone.page);
    await phone.page.getByTestId("link-desktop").scrollIntoViewIfNeeded();
    await phone.page.getByRole("button", { name: "Link a computer" }).evaluate((el) => el.click());
    await phone.page.getByTestId("link-confirm").waitFor({ timeout: 15000 });
    const found = await phone.page.getByTestId("link-found").innerText();
    assert.match(found, new RegExp(`Found computer code ending …${codeText.replace("-", "").slice(-4)}`));
    const confirmBox = await phone.page.locator("dialog[open]").last().boundingBox();
    fits(confirmBox, { width, height });
    await phone.page.screenshot({ path: `/opt/cursor/artifacts/confirm_${width}.png` });
    await phone.page.getByTestId("link-confirm").click();
    await phone.page.getByTestId("link-toast").waitFor();
    await phone.page.waitForFunction(() => /Connecting to the computer/.test(document.querySelector("[data-link-toast]")?.textContent || ""));
    try {
      await host.waitForFunction(() => /Linked/.test(document.querySelector("[data-link-banner] [data-status]")?.textContent || ""), { timeout: 12000 });
    } catch (err) {
      console.log("DESK", await host.locator("[data-status]").allInnerTexts());
      console.log("DESK ERR", await host.getByTestId("link-error").innerText().catch(() => ""));
      console.log("PHONE", await phone.page.locator("[data-link-toast]").innerText().catch(() => ""));
      console.log("PHONE ERR", phone.errors);
      throw err;
    }
    await phone.page.waitForFunction(() => /Linked · syncing/.test(document.querySelector("[data-link-toast], [data-link-banner] [data-status]")?.textContent || ""), { timeout: 20000 });
    assert.deepEqual(phone.errors, []);
    const nativeSaw = mode === "present" ? await phone.page.evaluate(() => window.__nativeSaw || "") : "";
    await phone.page.screenshot({ path: `/opt/cursor/artifacts/phone_linked_${width}.png` });
    await phone.context.close();
    return nativeSaw;
  }

  const nativeSaw = await scanExact(360, 800, "absent", desk, shown, qrText.url);
  assert.equal(nativeSaw, "");
  await desk.screenshot({ path: "/opt/cursor/artifacts/desktop_linked.png" });

  const freshDeskContext = await contextFor({ width: 1100, height: 800, userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36" });
  const freshDesk = await freshDeskContext.newPage();
  await boot(freshDesk);
  await freshDesk.getByTestId("link-code").waitFor({ timeout: 15000 });
  const typed = (await freshDesk.getByTestId("link-code").innerText()).replace(/\s/g, "");
  const freshQr = await freshDesk.evaluate(() => document.querySelector("[data-testid=link-qr]").src);
  const nativeResult = await scanExact(412, 915, "present", freshDesk, typed, freshQr);
  const manualDeskContext = await contextFor({ width: 1100, height: 800, userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36" });
  const manualDesk = await manualDeskContext.newPage();
  await boot(manualDesk);
  await manualDesk.getByTestId("link-code").waitFor({ timeout: 15000 });
  const manualCode = (await manualDesk.getByTestId("link-code").innerText()).replace(/\s/g, "");
  const manual = await phonePage(412, 915);
  await manual.page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("denied", "NotAllowedError"); };
  });
  await openMore(manual.page);
  await manual.page.getByTestId("link-desktop").scrollIntoViewIfNeeded();
  await manual.page.getByRole("button", { name: "Link a computer" }).evaluate((el) => el.click());
  await manual.page.getByTestId("link-manual").waitFor();
  await manual.page.getByTestId("link-manual").fill(manualCode.toLowerCase());
  await manual.page.getByTestId("link-manual-go").click();
  await manual.page.getByTestId("link-found").waitFor();
  assert.match(await manual.page.getByTestId("link-found").innerText(), new RegExp(`Found computer code ending …${manualCode.replace("-", "").slice(-4)}`));
  await manual.page.getByTestId("link-confirm").click();
  await manual.page.waitForFunction(() => /Linked · syncing/.test(document.querySelector("[data-link-toast], [data-link-banner] [data-status]")?.textContent || ""), { timeout: 20000 });
  await manualDesk.waitForFunction(() => /Linked/.test(document.querySelector("[data-link-banner] [data-status]")?.textContent || ""), { timeout: 20000 });
  console.log("SYNC_BROWSER_OK", { nativeSaw, nativeResult });
} finally {
  await browser.close();
  relay.close();
  httpServer.kill("SIGTERM");
}
