import assert from "node:assert/strict";
import test from "node:test";
import {
  chooseRecord, chunkText, collectChunk, decodeLink, encodeLink, importLinkKey,
  isDesktopClient, keepPhonePhotos, openMessage, randomKey, randomRoom, recordTime,
  relayWebSocket, sealMessage, shouldDelete, stripPhotos, tripsToCsv,
} from "../routebook/sync-protocol.js";
import { roomFresh, signalAllowed, ROOM_TTL_MS } from "../triplog-relay/src/protocol.js";

test("the relay only forwards session descriptions and ice candidates", () => {
  assert.equal(ROOM_TTL_MS < 10 * 60 * 1000, true);
  assert.equal(roomFresh(1_000, 1_000 + ROOM_TTL_MS - 1), true);
  assert.equal(roomFresh(1_000, 1_000 + ROOM_TTL_MS), false);
  assert.equal(signalAllowed(JSON.stringify({ t: "offer", sdp: "v=0" })), true);
  assert.equal(signalAllowed(JSON.stringify({ t: "answer", sdp: "v=0" })), true);
  assert.equal(signalAllowed(JSON.stringify({ t: "ice", candidate: { candidate: "a 1 udp", sdpMid: "0" } })), true);
  assert.equal(signalAllowed(JSON.stringify({ t: "ice", candidate: null })), true);
  assert.equal(signalAllowed(JSON.stringify({ kind: "snapshot", entries: [{ id: "trip" }] })), false);
  assert.equal(signalAllowed("not json"), false);
  assert.equal(signalAllowed(JSON.stringify({ t: "offer", sdp: "v=0", extra: 1 })), false);
});

test("a link code carries the room and the encryption key", () => {
  const room = randomRoom();
  const key = randomKey();
  const text = encodeLink(room, key);
  const decoded = decodeLink(text);
  assert.equal(decoded.room, room);
  assert.deepEqual(decoded.key, key);
  assert.equal(decodeLink("https://example.test"), null);
  assert.equal(relayWebSocket("wss://triplog-relay.example.workers.dev", room), `wss://triplog-relay.example.workers.dev/room/${room}`);
  assert.equal(relayWebSocket("https://triplog-relay.example.workers.dev/", room), `wss://triplog-relay.example.workers.dev/room/${room}`);
  assert.equal(relayWebSocket("", room), "");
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
  assert.equal(isDesktopClient({ userAgent: "Mozilla/5.0 (Linux; Android 14)", width: 1280, maxTouchPoints: 5 }), false);
  assert.equal(isDesktopClient({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", width: 390, maxTouchPoints: 5 }), false);
});
