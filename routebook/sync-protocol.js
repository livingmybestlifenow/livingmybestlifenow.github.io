// Pure rules for the desktop link. No network, no database.
import { tripMiles, driveMinutes, formatLocalStamp, entryPurposeLabel } from "./capture-policy.js";

export const DESKTOP_DB = "routebook-desktop-link";
export const PHONE_DB = "routebook";
export const LINK_PREFIX = "triplog:";
export const STUN_URL = "stun:stun.l.google.com:19302";
export const DISCONNECT_TEXT = "Phone disconnected - open TripLog on your phone";
export const WIFI_TEXT = "Could not connect directly. Put the phone and this computer on the same Wi-Fi, then try again.";
// Same four minutes as the relay room. The desktop refreshes the QR before that.
export const ROOM_TTL_MS = 4 * 60 * 1000;
export const ROOM_REFRESH_EARLY_MS = 5 * 1000;

const STORES = ["entries", "vehicles", "purposes"];

export const PAIRING_KEEP_MS = 30 * 24 * 60 * 60 * 1000;
export const STATUS_SYNC = "Linked · syncing";
export const STATUS_RECONNECT = "Reconnecting…";
export const STATUS_PHONE_AWAY = "Phone not open: changes will sync when it is";
export const STATUS_DESK_AWAY = "Computer not open: changes will sync when it is";
export const STATUS_UNLINKED = "Unlinked";

export function relayWebSocket(relayUrl, room, persist = false) {
  const raw = String(relayUrl || "").trim().replace(/\/$/, "");
  if (!raw || !/^[a-f0-9]{32}$/.test(room)) return "";
  const http = raw.replace(/^wss:/, "https:").replace(/^ws:/, "http:");
  let url;
  try { url = new URL(http); } catch { return ""; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "";
  const ws = url.protocol === "https:" ? "wss:" : "ws:";
  return `${ws}//${url.host}/room/${room}${persist ? "?persist=1" : ""}`;
}

export function createPairing(now = Date.now()) {
  return {
    id: randomRoom(),
    secret: bytesToB64(randomKey()),
    createdAt: now,
    until: now + PAIRING_KEEP_MS,
  };
}

export function pairingUsable(record, now = Date.now(), enforceUntil = false) {
  if (!record || typeof record.id !== "string" || typeof record.secret !== "string") return false;
  if (!/^[a-f0-9]{32}$/.test(record.id)) return false;
  if (record.secret.length < 40) return false;
  if (enforceUntil && record.until != null && Number(record.until) <= now) return false;
  return true;
}

export async function persistentRoom(secret, now = Date.now()) {
  const raw = b64ToBytes(secret);
  const day = new Date(now).toISOString().slice(0, 10);
  const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`triplog-persist:${day}`)));
  return [...mac.slice(0, 16)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function randomRoom() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomKey() {
  return crypto.getRandomValues(new Uint8Array(32));
}

function bytesToB64(bytes) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64ToBytes(text) {
  const padded = String(text).replace(/-/g, "+").replace(/_/g, "/");
  const mod = padded.length % 4;
  const base = padded + (mod ? "=".repeat(4 - mod) : "");
  const binary = atob(base);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function relayHttp(relayUrl) {
  const raw = String(relayUrl || "").trim();
  if (!raw) return null;
  const http = raw.replace(/^wss:/i, "https:").replace(/^ws:/i, "http:");
  let url;
  try { url = new URL(http); } catch { return null; }
  if (url.username || url.password || (url.protocol !== "https:" && url.protocol !== "http:")) return null;
  if (!url.host) return null;
  return url;
}

const PAIR_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function randomPairCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  let out = "";
  for (const byte of bytes) out += PAIR_ALPHABET[byte % 32];
  return out;
}

export function normalizePairCode(text) {
  const compact = String(text || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(compact)) return "";
  return compact;
}

export function formatPairCode(code) {
  const compact = normalizePairCode(code);
  if (!compact) return "";
  return `${compact.slice(0, 3)}-${compact.slice(3)}`;
}

export async function roomFromCode(code) {
  const compact = normalizePairCode(code);
  if (!compact) return "";
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`triplog-room-v2:${compact}`)));
  return [...digest.slice(0, 16)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function encodePairingQr(code, expiresAt) {
  const compact = normalizePairCode(code);
  const exp = Math.floor(Number(expiresAt));
  if (!compact || !Number.isFinite(exp) || exp <= 0) throw new Error("The link code is incomplete.");
  return `triplog:${compact}.${exp.toString(16)}`;
}

// ok: a current short code. expiresAt 0 means it was typed, so the room timer is the freshness check.
// reason "old" is a previous long key code. "expired" is a QR whose time has passed.
export function parsePairing(text, now = Date.now()) {
  const raw = String(text || "").trim();
  if (/^triplog:[a-f0-9]{32}\./i.test(raw)) return { ok: false, reason: "old" };
  const qr = /^triplog:([A-Za-z0-9]{6})\.([0-9a-fA-F]+)$/.exec(raw.replace(/\s+/g, ""));
  if (qr) {
    const code = normalizePairCode(qr[1]);
    if (!code) return { ok: false, reason: "ignore" };
    const expiresAt = Number.parseInt(qr[2], 16);
    if (!Number.isFinite(expiresAt)) return { ok: false, reason: "ignore" };
    if (expiresAt <= now) return { ok: false, reason: "expired", code };
    return { ok: true, code, expiresAt };
  }
  if (/^triplog:/i.test(raw)) return { ok: false, reason: "old" };
  const code = normalizePairCode(raw);
  if (code) return { ok: true, code, expiresAt: 0 };
  return { ok: false, reason: "ignore" };
}

export function encodeLink(room, keyBytes, relayUrl = "") {
  if (!/^[a-f0-9]{32}$/.test(room) || !(keyBytes instanceof Uint8Array) || keyBytes.length !== 32) {
    throw new Error("The link code is incomplete.");
  }
  const base = `${LINK_PREFIX}${room}.${bytesToB64(keyBytes)}`;
  const relay = String(relayUrl || "").trim();
  if (!relay || !relayHttp(relay)) return base;
  return `${base}@${bytesToB64(new TextEncoder().encode(relay))}`;
}

export function decodeLink(text) {
  const match = /^triplog:([a-f0-9]{32})\.([A-Za-z0-9_-]{43})(?:@([A-Za-z0-9_-]{4,400}))?$/.exec(String(text || "").trim());
  if (!match) return null;
  let key;
  try { key = b64ToBytes(match[2]); } catch { return null; }
  if (key.length !== 32) return null;
  let relay = "";
  if (match[3]) {
    try {
      const value = new TextDecoder().decode(b64ToBytes(match[3])).trim();
      if (relayHttp(value)) relay = value;
    } catch {
      return null;
    }
  }
  return { room: match[1], key, relay };
}

// The phone follows the relay written in the code when it is this copy's relay
// or a loopback address used for a local test. Anything else stays on the configured relay.
export function chooseRelay(fromCode, configured) {
  const code = relayHttp(fromCode);
  const local = relayHttp(configured);
  const asWs = (url) => {
    if (!url) return "";
    const ws = url.protocol === "https:" ? "wss:" : "ws:";
    return `${ws}//${url.host}`;
  };
  if (code) {
    const loopback = code.hostname === "localhost" || code.hostname === "127.0.0.1";
    const same = Boolean(local && code.host === local.host);
    if (loopback || same) return asWs(code);
    if (!local && code.protocol === "https:" && code.hostname.endsWith(".workers.dev")) return asWs(code);
  }
  return asWs(local);
}

export function refreshDelay(ttl = ROOM_TTL_MS) {
  const life = Number(ttl);
  if (!Number.isFinite(life) || life < 1000) return ROOM_TTL_MS - ROOM_REFRESH_EARLY_MS;
  if (life <= ROOM_REFRESH_EARLY_MS + 1000) return life;
  return life - ROOM_REFRESH_EARLY_MS;
}

export function formatRefreshCountdown(remainingMs) {
  const sec = Math.max(0, Math.ceil(Number(remainingMs) / 1000));
  const minutes = Math.floor(sec / 60);
  const seconds = sec % 60;
  return `Refreshes in ${minutes}:${String(seconds).padStart(2, "0")}`;
}

export async function importLinkKey(keyBytes) {
  return crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function sealMessage(key, payload) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded));
  return JSON.stringify({ v: 1, iv: bytesToB64(iv), ct: bytesToB64(cipher) });
}

export async function openMessage(key, packed) {
  const message = JSON.parse(packed);
  if (!message || message.v !== 1 || typeof message.iv !== "string" || typeof message.ct !== "string") {
    throw new Error("The link sent a message this app cannot read.");
  }
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64ToBytes(message.iv) },
    key,
    b64ToBytes(message.ct),
  );
  return JSON.parse(new TextDecoder().decode(plain));
}

// Split a sealed string into pieces a data channel can send.
export function chunkText(text, size = 12000) {
  const id = randomRoom().slice(0, 8);
  const parts = [];
  for (let i = 0; i < text.length; i += size) parts.push(text.slice(i, i + size));
  if (parts.length === 1) return [JSON.stringify({ t: "msg", d: parts[0] })];
  return parts.map((part, index) => JSON.stringify({ t: "part", id, i: index, n: parts.length, d: part }));
}

export function collectChunk(pending, raw) {
  const frame = JSON.parse(raw);
  if (!frame || frame.t === "msg") return frame && typeof frame.d === "string" ? frame.d : null;
  if (frame.t !== "part" || typeof frame.id !== "string" || typeof frame.d !== "string") return null;
  let bag = pending.get(frame.id);
  if (!bag) {
    bag = { n: frame.n, parts: [] };
    pending.set(frame.id, bag);
  }
  bag.parts[frame.i] = frame.d;
  if (bag.parts.filter((part) => typeof part === "string").length < bag.n) return null;
  pending.delete(frame.id);
  return bag.parts.join("");
}

export function recordTime(row) {
  if (!row || typeof row !== "object") return 0;
  const updated = Number(row.updatedAt);
  if (Number.isFinite(updated) && updated > 0) return updated;
  const created = Number(row.createdAt);
  return Number.isFinite(created) && created > 0 ? created : 0;
}

export function stripPhotos(row) {
  if (!row || typeof row !== "object") return row;
  if (!("startPhoto" in row) && !("endPhoto" in row)) return row;
  return { ...row, startPhoto: null, endPhoto: null };
}

// Phone wins a tie. The receiver is "phone" or "desktop".
export function chooseRecord(local, remote, role) {
  if (!remote) return { record: local, take: false };
  if (!local) return { record: remote, take: true };
  const localTime = recordTime(local);
  const remoteTime = recordTime(remote);
  if (remoteTime > localTime) return { record: remote, take: true };
  if (remoteTime < localTime) return { record: local, take: false };
  if (role === "desktop") return { record: remote, take: true };
  return { record: local, take: false };
}

export function shouldDelete(local, deletedAt, role) {
  if (!local) return true;
  const localTime = recordTime(local);
  if (deletedAt > localTime) return true;
  if (deletedAt < localTime) return false;
  return role === "desktop";
}

export function keepPhonePhotos(local, incoming) {
  if (!local) return stripPhotos(incoming);
  return { ...stripPhotos(incoming), startPhoto: local.startPhoto ?? null, endPhoto: local.endPhoto ?? null };
}

export function isDesktopClient({ userAgent = "", width = 0, maxTouchPoints = 0 } = {}) {
  const ua = String(userAgent || "");
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return false;
  if (maxTouchPoints > 1 && /Mac/i.test(ua)) return false;
  if (width >= 900) return true;
  return /Windows|Macintosh|Mac OS X|Linux|CrOS|X11/i.test(ua);
}

function csvCell(value) {
  const text = value == null ? "" : String(value);
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

function verifiedLabel(entry) {
  if (entry.origin === "imported" || entry.startSource === "imported") return "Imported";
  if (entry.origin === "added-later" || entry.startSource === "added-later") return "Added later";
  const open = entry.endOdometer == null && typeof entry.miles !== "number";
  const startOpen = !entry.startVerified;
  const endOpen = !open && entry.endVerified === false;
  if (open) return startOpen ? "Unverified" : "In progress";
  return startOpen || endOpen ? "Unverified" : "Yes";
}

export function tripsToCsv(entries, purposes = []) {
  const header = ["date", "start time", "end time", "vehicle", "start odometer", "end odometer", "miles", "purpose", "note", "verified", "Start time", "End time", "Duration (minutes)"];
  const rows = [...(entries || [])].sort((a, b) => (a.startTime || 0) - (b.startTime || 0));
  const lines = [header.map(csvCell).join(",")];
  for (const entry of rows) {
    const timed = !entry.dateOnly;
    const clock = (value) => timed && typeof value === "number" && Number.isFinite(value);
    const miles = tripMiles(entry);
    const minutes = !entry.dateOnly ? driveMinutes(entry.startTime, entry.endTime) : null;
    const date = typeof entry.startTime === "number" ? new Date(entry.startTime) : null;
    const ymd = date && !Number.isNaN(date.getTime())
      ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
      : "";
    const hm = (value) => {
      const when = new Date(value);
      return `${String(when.getHours()).padStart(2, "0")}:${String(when.getMinutes()).padStart(2, "0")}`;
    };
    const tenth = (value) => {
      const rounded = Math.round(value * 10) / 10;
      return Math.abs(rounded - Math.round(rounded)) < 0.001 ? String(Math.round(rounded)) : rounded.toFixed(1);
    };
    lines.push([
      ymd,
      clock(entry.startTime) ? hm(entry.startTime) : "",
      clock(entry.endTime) ? hm(entry.endTime) : "",
      entry.vehicleName || "",
      typeof entry.startOdometer === "number" ? tenth(entry.startOdometer) : "",
      typeof entry.endOdometer === "number" ? tenth(entry.endOdometer) : "",
      miles == null ? "" : tenth(miles),
      entryPurposeLabel(entry, purposes),
      entry.note || "",
      verifiedLabel(entry),
      clock(entry.startTime) ? formatLocalStamp(entry.startTime) : "",
      clock(entry.endTime) ? formatLocalStamp(entry.endTime) : "",
      minutes == null ? "" : String(minutes),
    ].map(csvCell).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function snapshotFrom(entries, vehicles, purposes, prefs, now = Date.now()) {
  return {
    kind: "snapshot",
    at: now,
    entries: (entries || []).map(stripPhotos),
    vehicles: vehicles || [],
    purposes: purposes || [],
    prefs: prefs || [],
  };
}

export function diffRecords(previous, rows, store) {
  const puts = [];
  const deletes = [];
  const next = new Map();
  for (const row of rows || []) {
    if (!row || row.id == null) continue;
    next.set(String(row.id), row);
    const before = previous.get(`${store}:${row.id}`);
    if (before !== recordTime(row)) puts.push(stripPhotos(row));
  }
  for (const key of previous.keys()) {
    if (!key.startsWith(`${store}:`)) continue;
    const id = key.slice(store.length + 1);
    if (!next.has(id)) deletes.push(id);
  }
  return { puts, deletes, next };
}

export { STORES };
