import assert from "node:assert/strict";
import test from "node:test";
import {
  chooseRecord, chooseRelay, chunkText, collectChunk, decodeLink, encodeLink,
  encodePairingQr, formatPairCode, formatRefreshCountdown, importLinkKey, isDesktopClient,
  keepPhonePhotos, normalizePairCode, openMessage, pairingUsable, parsePairing, persistentRoom,
  randomKey, randomPairCode, randomRoom, recordTime, refreshDelay, relayWebSocket, roomFromCode,
  sealMessage, shouldDelete, stripPhotos, tripsToCsv, ROOM_TTL_MS as CLIENT_ROOM_TTL_MS,
  createPairing, PAIRING_KEEP_MS,
} from "../routebook/sync-protocol.js";
import { beginSpake, bytesToHex, spake2Fixture } from "../routebook/sync-pake.js";
import { roomAlarmAction, roomFresh, signalAllowed, ROOM_TTL_MS } from "../triplog-relay/src/protocol.js";

test("the relay only forwards session descriptions and ice candidates", () => {
  assert.equal(ROOM_TTL_MS < 10 * 60 * 1000, true);
  assert.equal(roomFresh(1_000, 1_000 + ROOM_TTL_MS - 1), true);
  assert.equal(roomFresh(1_000, 1_000 + ROOM_TTL_MS), false);
  assert.equal(signalAllowed(JSON.stringify({ t: "offer", sdp: "v=0" })), true);
  assert.equal(signalAllowed(JSON.stringify({ t: "answer", sdp: "v=0" })), true);
  assert.equal(signalAllowed(JSON.stringify({ t: "ice", candidate: { candidate: "a 1 udp", sdpMid: "0" } })), true);
  assert.equal(signalAllowed(JSON.stringify({ t: "ice", candidate: null })), true);
  assert.equal(signalAllowed(JSON.stringify({ t: "pake", p: "A".repeat(88) })), true);
  assert.equal(signalAllowed(JSON.stringify({ t: "mac", m: "B".repeat(43) })), true);
  assert.equal(signalAllowed(JSON.stringify({ t: "ping" })), true);
  assert.equal(signalAllowed(JSON.stringify({ t: "ping", extra: 1 })), false);
  assert.equal(signalAllowed(JSON.stringify({ t: "pake", p: "short" })), false);
  assert.equal(signalAllowed(JSON.stringify({ t: "pake", p: "A".repeat(88), extra: 1 })), false);
  assert.equal(signalAllowed(JSON.stringify({ kind: "snapshot", entries: [{ id: "trip" }] })), false);
  assert.equal(signalAllowed("not json"), false);
  assert.equal(signalAllowed(JSON.stringify({ t: "offer", sdp: "v=0", extra: 1 })), false);
});

test("a persistent room stays up only while someone is connected", async () => {
  assert.equal(roomAlarmAction({ mode: "persist", sockets: 2 }), "hold");
  assert.equal(roomAlarmAction({ mode: "persist", sockets: 0 }), "expire");
  assert.equal(roomAlarmAction({ mode: "pair", sockets: 2 }), "expire");
  const pairing = createPairing(1_000);
  assert.equal(pairing.until - pairing.createdAt, PAIRING_KEEP_MS);
  assert.equal(pairingUsable(pairing, pairing.until - 1, true), true);
  assert.equal(pairingUsable(pairing, pairing.until + 1, true), false);
  assert.equal(pairingUsable(pairing, pairing.until + 1, false), true);
  const room = await persistentRoom(pairing.secret, Date.UTC(2026, 5, 2));
  assert.equal(room, await persistentRoom(pairing.secret, Date.UTC(2026, 5, 2, 18)));
  assert.notEqual(room, await persistentRoom(pairing.secret, Date.UTC(2026, 5, 3)));
  const other = createPairing(1_000);
  assert.notEqual(room, await persistentRoom(other.secret, Date.UTC(2026, 5, 2)));
});

test("a link code carries the room, the relay, and the encryption key", () => {
  assert.equal(CLIENT_ROOM_TTL_MS, ROOM_TTL_MS);
  const room = randomRoom();
  const key = randomKey();
  const relay = "wss://triplog-relay.example.workers.dev";
  const text = encodeLink(room, key, relay);
  const decoded = decodeLink(text);
  assert.equal(decoded.room, room);
  assert.deepEqual(decoded.key, key);
  assert.equal(decoded.relay, relay);
  assert.equal(decodeLink(encodeLink(room, key)).relay, "");
  assert.equal(decodeLink("https://example.test"), null);
  assert.equal(chooseRelay(decoded.relay, relay), relay);
  assert.equal(chooseRelay("wss://evil.example", relay), relay);
  assert.equal(chooseRelay("ws://127.0.0.1:8799", relay), "ws://127.0.0.1:8799");
  assert.equal(relayWebSocket("wss://triplog-relay.example.workers.dev", room), `wss://triplog-relay.example.workers.dev/room/${room}`);
  assert.equal(relayWebSocket("https://triplog-relay.example.workers.dev/", room), `wss://triplog-relay.example.workers.dev/room/${room}`);
  assert.equal(relayWebSocket("", room), "");
  assert.equal(refreshDelay(ROOM_TTL_MS), ROOM_TTL_MS - 5000);
  assert.equal(refreshDelay(3000), 3000);
  assert.equal(formatRefreshCountdown(61000), "Refreshes in 1:01");
  assert.equal(formatRefreshCountdown(0), "Refreshes in 0:00");
});

test("a short pairing code replaces the long key, and an old code is refused", async () => {
  const code = randomPairCode();
  assert.equal(code.length, 6);
  assert.equal(formatPairCode(` ${code.slice(0, 3).toLowerCase()}-${code.slice(3)} `), formatPairCode(code));
  assert.equal(normalizePairCode("K7P-4QX"), "K7P4QX");
  assert.equal(normalizePairCode("K7P-0QX"), "");
  const exp = Date.now() + 60_000;
  const qr = encodePairingQr(code, exp);
  assert.equal(parsePairing(qr, exp - 1).code, normalizePairCode(code));
  assert.equal(parsePairing(qr, exp + 1).reason, "expired");
  assert.equal(parsePairing("triplog:abc.not-a-key").reason, "old");
  const old = encodeLink(randomRoom(), randomKey(), "wss://triplog-relay.example.workers.dev");
  assert.equal(parsePairing(old).reason, "old");
  assert.equal(await roomFromCode(code), await roomFromCode(formatPairCode(code)));
  assert.notEqual(await roomFromCode(code), await roomFromCode("ZZZZZZ"));
});

test("SPAKE2 matches the RFC vector and a wrong code does not", async () => {
  const got = await spake2Fixture({
    w: 0x2ee57912099d31560b3a44b1184b9b4866e904c49d12ac5042c97dca461b1a5fn,
    x: 0x43dd0fd7215bdcb482879fca3220c6a968e66d70b1356cac18bb26c84a78d729n,
    y: 0xdcb60106f276b02606d8ef0a328c02e4b629f84f89786af5befb0bc75b6e66ben,
    idA: "server",
    idB: "client",
  });
  assert.equal(bytesToHex(got.pA), "04a56fa807caaa53a4d28dbb9853b9815c61a411118a6fe516a8798434751470f9010153ac33d0d5f2047ffdb1a3e42c9b4e6be662766e1eeb4116988ede5f912c");
  assert.equal(bytesToHex(got.K), "0412af7e89717850671913e6b469ace67bd90a4df8ce45c2af19010175e37eed69f75897996d539356e2fa6a406d528501f907e04d97515fbe83db277b715d3325");
  assert.equal(bytesToHex(got.macA), "58ad4aa88e0b60d5061eb6b5dd93e80d9c4f00d127c65b3b35b1b5281fee38f0");
  const desk = await beginSpake("desktop", "K7P4QX");
  const phone = await beginSpake("phone", "K7P4QX");
  const wrong = await beginSpake("phone", "K7P4QY");
  const fromDesk = await desk.finish(phone.point);
  const fromPhone = await phone.finish(desk.point);
  const fromWrong = await wrong.finish(desk.point);
  assert.equal(fromDesk.matches(fromPhone.confirm), true);
  assert.equal(fromPhone.matches(fromDesk.confirm), true);
  assert.equal(fromDesk.matches(fromWrong.confirm), false);
  assert.deepEqual(fromDesk.aes, fromPhone.aes);
});

test("payloads are sealed with the QR key", async () => {
  const key = await importLinkKey(randomKey());
  const packed = await sealMessage(key, { kind: "ping", at: 5 });
  assert.equal(JSON.parse(packed).ct.length > 10, true);
  assert.deepEqual(await openMessage(key, packed), { kind: "ping", at: 5 });
  const other = await importLinkKey(randomKey());
  await assert.rejects(() => openMessage(other, packed));
  const parts = chunkText(packed, 20);
  const pending = new Map();
  let joined = null;
  for (const part of parts) joined = collectChunk(pending, part) || joined;
  assert.equal(joined, packed);
});

test("the phone wins a tie and a newer edit wins on either side", () => {
  const older = { id: "a", name: "Van", updatedAt: 10 };
  const newer = { id: "a", name: "Truck", updatedAt: 20 };
  assert.equal(chooseRecord(older, newer, "phone").record.name, "Truck");
  assert.equal(chooseRecord(newer, older, "desktop").take, false);
  const tie = { id: "a", name: "Phone", updatedAt: 20 };
  const same = { id: "a", name: "Desk", updatedAt: 20 };
  assert.equal(chooseRecord(tie, same, "phone").take, false);
  assert.equal(chooseRecord(tie, same, "desktop").record.name, "Desk");
  assert.equal(recordTime({ createdAt: 4 }), 4);
  assert.equal(recordTime({}), 0);
  assert.equal(shouldDelete({ updatedAt: 5 }, 9, "phone"), true);
  assert.equal(shouldDelete({ updatedAt: 9 }, 9, "phone"), false);
  assert.equal(shouldDelete({ updatedAt: 9 }, 9, "desktop"), true);
  const kept = keepPhonePhotos({ id: "e", startPhoto: "blob:a", endPhoto: "blob:b", updatedAt: 1 }, { id: "e", startPhoto: null, endPhoto: null, note: "desk", updatedAt: 2 });
  assert.equal(kept.startPhoto, "blob:a");
  assert.equal(kept.note, "desk");
  assert.equal(stripPhotos({ id: "e", startPhoto: "x" }).startPhoto, null);
});

test("desktop csv uses the same columns as the phone export", () => {
  const csv = tripsToCsv([{
    id: "t1",
    startTime: new Date(2026, 5, 2, 8, 30).getTime(),
    endTime: new Date(2026, 5, 2, 9, 0).getTime(),
    vehicleName: "Joe Van",
    startOdometer: 100,
    endOdometer: 112.5,
    purposeLabel: "Business",
    note: "dock",
    startVerified: true,
    endVerified: true,
  }], []);
  assert.match(csv, /"date","start time","end time","vehicle","start odometer"/);
  assert.match(csv, /Joe Van/);
  assert.match(csv, /112\.5/);
  assert.match(csv, /Business/);
  assert.equal(isDesktopClient({ userAgent: "Mozilla/5.0 (Windows NT 10.0)", width: 1280, maxTouchPoints: 0 }), true);
  assert.equal(isDesktopClient({ userAgent: "Mozilla/5.0 (Windows NT 10.0)", width: 640, maxTouchPoints: 0 }), true);
  assert.equal(isDesktopClient({ userAgent: "Mozilla/5.0 (X11; Linux x86_64)", width: 500, maxTouchPoints: 0 }), true);
  assert.equal(isDesktopClient({ userAgent: "", width: 1024, maxTouchPoints: 0 }), true);
  assert.equal(isDesktopClient({ userAgent: "", width: 640, maxTouchPoints: 0 }), false);
  assert.equal(isDesktopClient({ userAgent: "Mozilla/5.0 (Linux; Android 14)", width: 1280, maxTouchPoints: 5 }), false);
  assert.equal(isDesktopClient({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", width: 390, maxTouchPoints: 5 }), false);
  assert.equal(isDesktopClient({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", width: 1024, maxTouchPoints: 5 }), false);
});
