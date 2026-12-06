// Desktop link, WhatsApp Web style. The computer shows a QR code and waits.
// The phone scans it, keeps IndexedDB "routebook", and is the source of truth.
// The computer keeps a separate copy and talks over an encrypted data channel.
import { RELAY_URL } from "/routebook/sync-config.js";
import { PREF_WHITELIST } from "/routebook/backups.js";
import { stopMediaStream, entryMatchKey, cleanVehicleName, cleanPurposeName } from "/routebook/capture-policy.js";
import {
  DESKTOP_DB, WIFI_TEXT, STUN_URL, STORES, ROOM_TTL_MS,
  PAIRING_KEEP_MS, STATUS_DESK_AWAY, STATUS_PHONE_AWAY, STATUS_RECONNECT, STATUS_SYNC, STATUS_UNLINKED,
  chunkText, collectChunk, chooseRecord, createPairing, formatPairCode, formatRefreshCountdown,
  encodePairingQr, importLinkKey, isDesktopClient, keepPhonePhotos, openMessage,
  pairingUsable, parsePairing, persistentRoom, randomPairCode, recordTime, refreshDelay,
  relayWebSocket, roomFromCode, sealMessage, shouldDelete, snapshotFrom, stripPhotos, tripsToCsv,
} from "/routebook/sync-protocol.js";
import { beginSpake } from "/routebook/sync-pake.js";

const PHONE_STEPS = "On your phone, open TripLog → More → Link a computer → scan this code.";
const REACH_TEXT = "Couldn't reach the computer. Make sure both are on the same Wi-Fi and try again.";
const STATUS_SAVED = "Saved on your phone.";
const OUTBOX_KEY = "routebook-link-outbox";
const OLD_CODE_TEXT = "That code is from an older TripLog. Ask the computer for a new code.";
const EXPIRED_CODE_TEXT = "That code expired. Look at the computer for a new one.";
const MISMATCH_TEXT = "That code didn't match. Look at the computer for a new one.";
const PAIR_KEY = "routebook-pairing";

const ICE = { iceServers: [{ urls: STUN_URL }] };
const session = {
  role: "",
  pc: null,
  channel: null,
  ws: null,
  key: null,
  seen: new Map(),
  prefs: new Map(),
  chunks: new Map(),
  poll: 0,
  ping: 0,
  offerTimer: 0,
  roomTimer: 0,
  generation: 0,
  answered: false,
  candidates: [],
  localSdp: "",
  born: 0,
  qrView: null,
  macTimer: 0,
  linkTimer: 0,
  pointTimer: 0,
  wsPing: 0,
  reconnectTimer: 0,
  backoff: 1000,
  connecting: false,
  connectGen: 0,
  iceRestarting: false,
  unlinked: false,
  pairing: null,
  wantToast: false,
  pairCode: "",
  lastPeer: 0,
  hideTimer: 0,
  reload: 0,
  status: "",
  hold: false,
  pushing: false,
};

function enabled() {
  return Boolean(String(RELAY_URL || "").trim());
}

function desktopNow() {
  return isDesktopClient({
    userAgent: navigator.userAgent,
    width: window.innerWidth,
    maxTouchPoints: navigator.maxTouchPoints || 0,
  });
}

function linkedName() {
  return window.routebookDbName === DESKTOP_DB;
}

function showToast(text) {
  let toast = document.querySelector("[data-link-toast]");
  if (!text) {
    toast?.remove();
    return;
  }
  if (!toast) {
    toast = document.createElement("div");
    toast.className = "link-toast";
    toast.dataset.linkToast = "";
    toast.dataset.testid = "link-toast";
    toast.setAttribute("role", "status");
    document.body.appendChild(toast);
  }
  toast.textContent = text;
}

function setStatus(text) {
  session.status = text || "";
  paint();
  const banner = document.querySelector("[data-link-banner] [data-status]");
  if (banner) banner.textContent = session.status;
  if (!text) {
    session.wantToast = false;
    showToast("");
    return;
  }
  if (session.role === "phone" || session.wantToast) showToast(text);
}

function activeRelay() {
  const host = location.hostname;
  if ((host === "localhost" || host === "127.0.0.1") && typeof window.__TRIPLOG_RELAY_URL === "string") {
    const raw = window.__TRIPLOG_RELAY_URL.trim();
    if (/^wss?:\/\//.test(raw)) return raw;
  }
  return RELAY_URL;
}

function linkWaitMs() {
  const host = location.hostname;
  if (host === "localhost" || host === "127.0.0.1") {
    const override = window.__TRIPLOG_LINK_WAIT_MS;
    if (typeof override === "number" && override >= 500 && override <= 20000) return override;
  }
  return 20000;
}

function awayStatus() {
  return desktopNow() ? STATUS_PHONE_AWAY : STATUS_DESK_AWAY;
}

async function loadPairing() {
  try {
    if (desktopNow()) {
      const raw = localStorage.getItem(PAIR_KEY);
      if (!raw) return null;
      const record = JSON.parse(raw);
      if (!pairingUsable(record, Date.now(), true)) {
        localStorage.removeItem(PAIR_KEY);
        return null;
      }
      return record;
    }
    const db = await window.routebookDb();
    const record = await db.get("prefs", PAIR_KEY);
    return pairingUsable(record) ? record : null;
  } catch {
    return null;
  }
}

async function savePairing(record) {
  session.pairing = record;
  session.unlinked = false;
  if (desktopNow()) {
    localStorage.setItem(PAIR_KEY, JSON.stringify(record));
    return;
  }
  const db = await window.routebookDb();
  await db.put("prefs", record, PAIR_KEY);
}

async function clearPairing() {
  session.pairing = null;
  try { localStorage.removeItem(PAIR_KEY); } catch { /* private mode */ }
  try {
    const db = await window.routebookDb();
    await db.delete("prefs", PAIR_KEY);
  } catch { /* database is closed */ }
}

let linkPopGuard = false;
let linkDoneTimer = 0;

function dismissQr() {
  window.clearTimeout(linkDoneTimer);
  linkDoneTimer = 0;
  const view = session.qrView;
  if (!view) return;
  session.qrView = null;
  try { view.close(); } catch { /* already closed */ }
}

function scheduleReconnect(delay) {
  if (session.hold || session.unlinked || !session.pairing || session.connecting) return;
  if (document.visibilityState === "hidden") return;
  window.clearTimeout(session.reconnectTimer);
  session.reconnectTimer = window.setTimeout(() => { void reconnectNow(); }, delay);
}

function wakeLink() {
  if (session.hold || session.unlinked || !session.pairing) return;
  if (session.channel && session.channel.readyState === "open") {
    if (!deliveryStatus(session.status)) setStatus(STATUS_SYNC);
    void pushOutbox();
    return;
  }
  setStatus(STATUS_RECONNECT);
  scheduleReconnect(Math.max(1000, session.backoff || 1000));
}

async function reconnectNow() {
  if (session.hold || session.unlinked || !session.pairing || session.connecting) return;
  if (session.channel && session.channel.readyState === "open") return;
  if (document.visibilityState === "hidden") return;
  session.connecting = true;
  const gen = session.connectGen + 1;
  session.connectGen = gen;
  setStatus(STATUS_RECONNECT);
  try {
    await connectPersistent(gen);
    if (gen !== session.connectGen) return;
    session.backoff = 1000;
  } catch (err) {
    if (gen !== session.connectGen || (err && err.message === "replaced")) return;
    session.backoff = Math.min(30000, Math.max(2000, (session.backoff || 1000) * 2));
    setStatus(awayStatus());
  } finally {
    if (gen === session.connectGen) {
      session.connecting = false;
      const open = session.channel && session.channel.readyState === "open";
      if (!open && session.pairing && !session.unlinked && document.visibilityState !== "hidden") {
        scheduleReconnect(session.backoff || 1000);
      }
    }
  }
}

function pairingMessage(parsed) {
  if (parsed?.reason === "old") return OLD_CODE_TEXT;
  if (parsed?.reason === "expired") return EXPIRED_CODE_TEXT;
  return "That code is not a TripLog computer link.";
}

function paintBanner() {
  let banner = document.querySelector("[data-link-banner]");
  const show = enabled() && (session.role || linkedName() || session.pairing) && !session.unlinked;
  if (!show) {
    banner?.remove();
    const root = document.getElementById("root");
    if (root) root.style.paddingTop = "";
    return;
  }
  if (!banner) {
    banner = document.createElement("div");
    banner.className = "link-banner";
    banner.dataset.linkBanner = "";
    banner.dataset.testid = "link-banner";
    document.body.appendChild(banner);
  }
  const desktop = desktopNow() || session.role === "desktop" || (linkedName() && session.role !== "phone");
  const title = desktop ? "Linked to phone" : "Linked to desktop";
  banner.innerHTML = `<div class="mx-auto flex w-full max-w-lg flex-col gap-2 px-4 py-3"><p class="text-base font-semibold">${title}</p><p data-status class="text-sm" role="status">${session.status || STATUS_RECONNECT}</p><div class="flex flex-wrap gap-2"><button type="button" class="min-h-12 rounded-2xl bg-panel px-4 font-semibold text-cream" data-unlink>Unlink</button>${desktop ? `<button type="button" class="min-h-12 rounded-2xl bg-panel px-4 font-semibold text-cream" data-export>Export CSV</button><label class="flex min-h-12 items-center gap-2 font-semibold"><input type="checkbox" data-keep ${localStorage.getItem("routebook-link-keep") === "1" ? "checked" : ""}/> Keep on this computer</label>` : ""}</div></div>`;
  banner.querySelector("[data-unlink]").onclick = () => { void unlink(); };
  const keep = banner.querySelector("[data-keep]");
  if (keep) {
    keep.onchange = () => {
      if (keep.checked) localStorage.setItem("routebook-link-keep", "1");
      else localStorage.removeItem("routebook-link-keep");
    };
  }
  const exp = banner.querySelector("[data-export]");
  if (exp) exp.onclick = () => { void exportCsv(); };
  const root = document.getElementById("root");
  if (root) root.style.paddingTop = `${banner.offsetHeight}px`;
}

function paint() {
  paintBanner();
  const mount = document.querySelector("[data-link-mount]");
  if (!mount) return;
  if (!enabled()) {
    mount.innerHTML = "";
    return;
  }
  const desktop = desktopNow();
  const heading = desktop ? "Link to phone" : "Link a computer";
  const copy = desktop
    ? "This computer shows a QR code. The phone that has the mileage log scans it. Photos stay on the phone."
    : "Scan the QR code on your computer. The phone keeps the log, and this link updates both sides while both are open. Photos stay on the phone.";
  const button = desktop ? "Show QR code" : "Link a computer";
  mount.innerHTML = `<section class="mt-4 border-t border-line pt-4" data-testid="link-desktop"><h3 class="text-lg font-semibold">${heading}</h3><p class="mt-1 text-sm leading-relaxed text-mist">${copy}</p><button type="button" class="mt-3 min-h-12 w-full rounded-2xl bg-amber font-semibold text-ink" data-open>${button}</button><p data-note class="mt-2 text-sm text-mist" role="status"></p></section>`;
  const note = mount.querySelector("[data-note]");
  mount.querySelector("[data-open]").onclick = () => {
    const run = desktop ? showDesktopQr() : scanFromPhone();
    run.catch((err) => { note.textContent = err.message || WIFI_TEXT; });
  };
}

function dialogShell(title, body) {
  const dialog = document.createElement("dialog");
  dialog.className = "triplog-dialog rounded-3xl border border-line bg-panel text-cream";
  dialog.dataset.linkOverlay = "1";
  dialog.innerHTML = `<div class="triplog-dialog-head"><h2 class="text-xl font-semibold">${title}</h2><button type="button" class="triplog-dialog-x" data-cancel data-testid="link-dialog-close" aria-label="Close">×</button></div><div class="triplog-dialog-body">${body}</div><div class="triplog-dialog-foot"><button type="button" class="min-h-12 w-full rounded-2xl border border-line font-semibold" data-cancel>Cancel</button></div>`;
  document.body.appendChild(dialog);
  let pushed = false;
  const close = () => {
    if (dialog.open) dialog.close();
    else dialog.remove();
  };
  dialog.querySelectorAll("[data-cancel]").forEach((button) => { button.onclick = close; });
  dialog.addEventListener("click", (event) => { if (event.target === dialog) close(); });
  dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(); });
  dialog.addEventListener("close", () => {
    dialog.remove();
    if (!pushed) return;
    pushed = false;
    if (dialog.dataset.skipHistory === "1") return;
    linkPopGuard = true;
    try { history.back(); } catch { /* no history entry */ }
  });
  try {
    history.pushState({ routebook: { overlay: "link" } }, "");
    pushed = true;
  } catch { /* private mode */ }
  dialog.showModal();
  return { dialog, close };
}

function qrUrl(text) {
  const maker = globalThis.qrcode;
  if (typeof maker !== "function") throw new Error("The QR code could not be drawn on this browser.");
  const code = maker(0, "M");
  code.addData(text);
  code.make();
  return code.createDataURL(8);
}

function lifetimeMs() {
  const host = location.hostname;
  if (host !== "localhost" && host !== "127.0.0.1") return ROOM_TTL_MS;
  const override = window.__TRIPLOG_ROOM_TTL_MS;
  if (typeof override === "number" && override >= 1500 && override <= ROOM_TTL_MS) return override;
  return ROOM_TTL_MS;
}

function stopRepeat() {
  window.clearInterval(session.offerTimer);
  session.offerTimer = 0;
}

function guideBlocking() {
  const root = document.querySelector(".guide-root");
  if (!root || root.hidden) return false;
  return Boolean(root.querySelector("[data-testid=guide-sheet]"));
}

async function readLog() {
  const db = await window.routebookDb();
  const [entries, vehicles, purposes, keys] = await Promise.all([
    db.getAll("entries"), db.getAll("vehicles"), db.getAll("purposes"), db.getAllKeys("prefs"),
  ]);
  const prefs = [];
  for (const key of keys) {
    if (!PREF_WHITELIST.includes(key)) continue;
    const value = await db.get("prefs", key);
    prefs.push({ key, value, updatedAt: session.prefs.get(key) || Date.now() });
    session.prefs.set(key, JSON.stringify(value));
  }
  return snapshotFrom(entries, vehicles, purposes, prefs);
}

function remember(snapshot) {
  session.seen.clear();
  for (const store of STORES) {
    for (const row of snapshot[store] || []) {
      if (row && row.id != null) session.seen.set(`${store}:${row.id}`, recordTime(row));
    }
  }
  for (const pref of snapshot.prefs || []) session.seen.set(`prefs:${pref.key}`, pref.updatedAt || snapshot.at);
}

function deliveryStatus(text) {
  return text === STATUS_SAVED || /^Sending \d+ trips to your phone…$/.test(text || "");
}

function emptyOutbox() {
  return {
    known: { entries: {}, vehicles: {}, purposes: {}, vehicleNames: {}, purposeNames: {}, tripKeys: {} },
    pending: { entries: {}, vehicles: {}, purposes: {} },
  };
}

function loadOutbox() {
  try {
    const raw = localStorage.getItem(OUTBOX_KEY);
    const box = raw ? JSON.parse(raw) : null;
    const empty = emptyOutbox();
    if (!box || typeof box !== "object") return empty;
    for (const key of Object.keys(empty.known)) {
      if (box.known && box.known[key] && typeof box.known[key] === "object") empty.known[key] = box.known[key];
    }
    for (const key of Object.keys(empty.pending)) {
      if (box.pending && box.pending[key] && typeof box.pending[key] === "object") empty.pending[key] = box.pending[key];
    }
    return empty;
  } catch {
    return emptyOutbox();
  }
}

function saveOutbox(box) {
  try { localStorage.setItem(OUTBOX_KEY, JSON.stringify(box)); } catch { /* private mode */ }
}

function outboxHas(box) {
  return ["entries", "vehicles", "purposes"].some((name) => Object.keys(box.pending[name] || {}).length > 0);
}

function sendingStatus(box) {
  const count = Object.keys(box.pending.entries || {}).length;
  return `Sending ${count} ${count === 1 ? "trip" : "trips"} to your phone…`;
}

function queueRow(box, store, row) {
  if (!row || row.id == null) return;
  const id = String(row.id);
  if (box.known[store] && box.known[store][id]) return;
  if (store === "entries") {
    const key = entryMatchKey(row, []);
    if (key && box.known.tripKeys[key]) return;
  } else if (store === "vehicles") {
    const name = cleanVehicleName(row.name).toLocaleLowerCase();
    if (name && box.known.vehicleNames[name]) return;
  } else if (store === "purposes") {
    const name = cleanPurposeName(row.name).toLocaleLowerCase();
    if (name && box.known.purposeNames[name]) return;
  }
  box.pending[store][id] = stripPhotos(row);
}

function noteDesktopChanges(change) {
  if (!change || typeof change !== "object" || !desktopNow()) return;
  const box = loadOutbox();
  if (change.upsertEntry) queueRow(box, "entries", change.upsertEntry);
  if (Array.isArray(change.entries)) change.entries.forEach((row) => queueRow(box, "entries", row));
  if (Array.isArray(change.vehicles)) change.vehicles.forEach((row) => queueRow(box, "vehicles", row));
  if (Array.isArray(change.purposes)) change.purposes.forEach((row) => queueRow(box, "purposes", row));
  saveOutbox(box);
  if (outboxHas(box)) setStatus(sendingStatus(box));
  void pushOutbox();
}

function rememberPhone(box, snapshot) {
  const prior = {
    entries: { ...box.pending.entries },
    vehicles: { ...box.pending.vehicles },
    purposes: { ...box.pending.purposes },
  };
  box.known = emptyOutbox().known;
  box.pending = emptyOutbox().pending;
  for (const row of snapshot.entries || []) {
    if (!row || row.id == null) continue;
    box.known.entries[String(row.id)] = 1;
    const key = entryMatchKey(row, snapshot.purposes || []);
    if (key) box.known.tripKeys[key] = 1;
  }
  for (const row of snapshot.vehicles || []) {
    if (!row || row.id == null) continue;
    box.known.vehicles[String(row.id)] = 1;
    const name = cleanVehicleName(row.name).toLocaleLowerCase();
    if (name) box.known.vehicleNames[name] = 1;
  }
  for (const row of snapshot.purposes || []) {
    if (!row || row.id == null) continue;
    box.known.purposes[String(row.id)] = 1;
    const name = cleanPurposeName(row.name).toLocaleLowerCase();
    if (name) box.known.purposeNames[name] = 1;
  }
  for (const store of ["entries", "vehicles", "purposes"]) {
    for (const row of Object.values(prior[store])) queueRow(box, store, row);
  }
}

function keepLocalRows(box, entries, vehicles, purposes) {
  for (const row of entries || []) queueRow(box, "entries", row);
  for (const row of vehicles || []) queueRow(box, "vehicles", row);
  for (const row of purposes || []) queueRow(box, "purposes", row);
}

function idbAll(db, store) {
  return new Promise((resolve, reject) => {
    if (!db.objectStoreNames.contains(store)) { resolve([]); return; }
    const request = db.transaction(store, "readonly").objectStore(store).getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

function acknowledgeSaved(payload) {
  if (session.role !== "desktop" || !payload || payload.id == null) return;
  const store = payload.store;
  if (store !== "entries" && store !== "vehicles" && store !== "purposes") return;
  const box = loadOutbox();
  const id = String(payload.id);
  const row = box.pending[store][id];
  if (row) {
    box.known[store][id] = 1;
    if (store === "entries") {
      const key = entryMatchKey(row, []);
      if (key) box.known.tripKeys[key] = 1;
    } else if (store === "vehicles") {
      const name = cleanVehicleName(row.name).toLocaleLowerCase();
      if (name) box.known.vehicleNames[name] = 1;
    } else {
      const name = cleanPurposeName(row.name).toLocaleLowerCase();
      if (name) box.known.purposeNames[name] = 1;
    }
    delete box.pending[store][id];
  }
  saveOutbox(box);
  if (!outboxHas(box)) setStatus(STATUS_SAVED);
  else setStatus(sendingStatus(box));
}

async function pushOutbox() {
  if (session.pushing || session.role !== "desktop") return;
  if (!session.channel || session.channel.readyState !== "open" || !session.key) return;
  const box = loadOutbox();
  const vehicles = Object.values(box.pending.vehicles);
  const purposes = Object.values(box.pending.purposes);
  const entries = Object.values(box.pending.entries);
  if (!vehicles.length && !purposes.length && !entries.length) return;
  session.pushing = true;
  setStatus(sendingStatus(box));
  try {
    for (const row of vehicles) await send({ kind: "put", store: "vehicles", record: row });
    for (const row of purposes) await send({ kind: "put", store: "purposes", record: row });
    for (const row of entries) await send({ kind: "put", store: "entries", record: stripPhotos(row) });
  } finally {
    session.pushing = false;
  }
}

async function adoptPhoneRecord(db, store, record) {
  if (!record || record.id == null) return null;
  if (store === "vehicles") {
    const all = await db.getAll("vehicles");
    const name = cleanVehicleName(record.name).toLocaleLowerCase();
    if (all.some((row) => cleanVehicleName(row.name).toLocaleLowerCase() === name)) return record.id;
    if (all.length >= 6) return record.id;
    await db.put("vehicles", record);
    return record.id;
  }
  if (store === "purposes") {
    const all = await db.getAll("purposes");
    const name = cleanPurposeName(record.name).toLocaleLowerCase();
    if (all.some((row) => cleanPurposeName(row.name).toLocaleLowerCase() === name)) return record.id;
    await db.put("purposes", record);
    return record.id;
  }
  if (store !== "entries") return null;
  const vehicles = await db.getAll("vehicles");
  const purposes = await db.getAll("purposes");
  const vehicleName = cleanVehicleName(record.vehicleName);
  let vehicle = vehicles.find((row) => cleanVehicleName(row.name).toLocaleLowerCase() === vehicleName.toLocaleLowerCase());
  if (!vehicle && vehicleName && vehicles.length < 6) {
    vehicle = { id: record.vehicleId || crypto.randomUUID(), name: vehicleName, createdAt: record.createdAt || Date.now() };
    await db.put("vehicles", vehicle);
    vehicles.push(vehicle);
  }
  const label = cleanPurposeName(record.purposeLabel || "");
  let purpose = purposes.find((row) => cleanPurposeName(row.name).toLocaleLowerCase() === label.toLocaleLowerCase());
  if (!purpose && label) {
    purpose = {
      id: typeof record.purpose === "string" ? record.purpose : crypto.randomUUID(),
      name: label,
      business: !!record.purposeBusiness,
      hidden: false,
      createdAt: record.createdAt || Date.now(),
    };
    await db.put("purposes", purpose);
    purposes.push(purpose);
  }
  const next = { ...stripPhotos(record) };
  if (vehicle) {
    next.vehicleId = vehicle.id;
    next.vehicleName = vehicle.name;
  }
  if (purpose) {
    next.purpose = purpose.id;
    next.purposeLabel = purpose.name;
    next.purposeBusiness = !!purpose.business;
  }
  const entries = await db.getAll("entries");
  const key = entryMatchKey(next, purposes);
  const twin = entries.find((row) => row.id !== next.id && entryMatchKey(row, purposes) === key);
  if (twin) {
    const choice = chooseRecord(twin, { ...next, id: twin.id }, "phone");
    if (choice.take) await db.put("entries", choice.record);
    return record.id;
  }
  const current = await db.get("entries", next.id);
  const choice = chooseRecord(current, next, "phone");
  if (choice.take) await db.put("entries", choice.record);
  return record.id;
}

async function openDesktopDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DESKTOP_DB, 3);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("vehicles")) db.createObjectStore("vehicles", { keyPath: "id" });
      if (!db.objectStoreNames.contains("entries")) db.createObjectStore("entries", { keyPath: "id" });
      if (!db.objectStoreNames.contains("prefs")) db.createObjectStore("prefs");
      if (!db.objectStoreNames.contains("purposes")) db.createObjectStore("purposes", { keyPath: "id" });
      if (!db.objectStoreNames.contains("autoSnapshots")) db.createObjectStore("autoSnapshots", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
  });
}

async function replaceDesktop(snapshot) {
  const box = loadOutbox();
  const db = await openDesktopDb();
  const [localEntries, localVehicles, localPurposes] = await Promise.all([
    idbAll(db, "entries"), idbAll(db, "vehicles"), idbAll(db, "purposes"),
  ]);
  rememberPhone(box, snapshot);
  keepLocalRows(box, localEntries, localVehicles, localPurposes);
  saveOutbox(box);
  await new Promise((resolve, reject) => {
    const tx = db.transaction(["entries", "vehicles", "purposes", "prefs"], "readwrite");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    for (const name of ["entries", "vehicles", "purposes", "prefs"]) tx.objectStore(name).clear();
    for (const row of snapshot.entries || []) if (row && row.id) tx.objectStore("entries").put(stripPhotos(row));
    for (const row of snapshot.vehicles || []) if (row && row.id) tx.objectStore("vehicles").put(row);
    for (const row of snapshot.purposes || []) if (row && row.id) tx.objectStore("purposes").put(row);
    for (const pref of snapshot.prefs || []) {
      if (pref && PREF_WHITELIST.includes(pref.key)) tx.objectStore("prefs").put(pref.value, pref.key);
    }
    for (const row of Object.values(box.pending.vehicles)) if (row && row.id) tx.objectStore("vehicles").put(row);
    for (const row of Object.values(box.pending.purposes)) if (row && row.id) tx.objectStore("purposes").put(row);
    for (const row of Object.values(box.pending.entries)) if (row && row.id) tx.objectStore("entries").put(stripPhotos(row));
  });
  db.close();
  await showDesktopCopy();
  if (outboxHas(box)) setStatus(sendingStatus(box));
  void pushOutbox();
}

async function showDesktopCopy() {
  const switched = window.routebookDbName !== DESKTOP_DB;
  if (switched && typeof window.routebookUseLink === "function") window.routebookUseLink(true);
  if (typeof window.routebookReload === "function") await window.routebookReload();
}

function scheduleReload() {
  window.clearTimeout(session.reload);
  session.reload = window.setTimeout(() => {
    if (typeof window.routebookReload === "function") void window.routebookReload();
  }, 300);
}

async function applyPayload(payload) {
  if (!payload || typeof payload !== "object") return;
  if (payload.kind === "ping") {
    session.lastPeer = Date.now();
    if (!deliveryStatus(session.status)) setStatus(STATUS_SYNC);
    return;
  }
  if (payload.kind === "saved") {
    acknowledgeSaved(payload);
    return;
  }
  if (payload.kind === "pair" && pairingUsable({ id: payload.id, secret: payload.secret, until: payload.until || Date.now() + PAIRING_KEEP_MS })) {
    await savePairing({
      id: payload.id,
      secret: payload.secret,
      createdAt: payload.createdAt || Date.now(),
      until: payload.until || Date.now() + PAIRING_KEEP_MS,
    });
    return;
  }
  if (payload.kind === "unlink") {
    await unlink(false);
    return;
  }
  if (payload.kind === "snapshot") {
    if (session.role !== "desktop") return;
    session.lastPeer = Date.now();
    await replaceDesktop(payload);
    remember(payload);
    for (const pref of payload.prefs || []) session.prefs.set(pref.key, JSON.stringify(pref.value));
    startTimers(true);
    setStatus(STATUS_SYNC);
    return;
  }
  if (payload.kind !== "put" && payload.kind !== "delete") return;
  session.lastPeer = Date.now();
  const db = await window.routebookDb();
  if (payload.store === "prefs") {
    const key = payload.record?.key || payload.id;
    if (!PREF_WHITELIST.includes(key)) return;
    const localAt = session.seen.get(`prefs:${key}`) || 0;
    const remoteAt = payload.kind === "delete" ? payload.updatedAt : payload.record.updatedAt;
    const decision = payload.kind === "delete"
      ? shouldDelete({ updatedAt: localAt }, remoteAt, session.role)
      : chooseRecord({ updatedAt: localAt }, { updatedAt: remoteAt }, session.role).take;
    if (!decision) return;
    if (payload.kind === "delete") await db.delete("prefs", key);
    else {
      await db.put("prefs", payload.record.value, key);
      session.prefs.set(key, JSON.stringify(payload.record.value));
    }
    session.seen.set(`prefs:${key}`, remoteAt || Date.now());
    scheduleReload();
    return;
  }
  if (!STORES.includes(payload.store)) return;
  const id = payload.kind === "delete" ? payload.id : payload.record?.id;
  if (id == null) return;
  const local = await db.get(payload.store, id);
  if (payload.kind === "delete") {
    if (!shouldDelete(local, payload.updatedAt, session.role)) return;
    if (local) await db.delete(payload.store, id);
    session.seen.delete(`${payload.store}:${id}`);
    scheduleReload();
    return;
  }
  let incoming = payload.record;
  if (payload.store === "entries") incoming = session.role === "phone" ? keepPhonePhotos(local, incoming) : stripPhotos(incoming);
  if (session.role === "phone") {
    const ackId = await adoptPhoneRecord(db, payload.store, incoming);
    if (ackId != null) await send({ kind: "saved", store: payload.store, id: String(ackId) });
    scheduleReload();
    return;
  }
  const choice = chooseRecord(local, incoming, session.role);
  if (!choice.take) return;
  await db.put(payload.store, choice.record);
  session.seen.set(`${payload.store}:${id}`, recordTime(choice.record));
  scheduleReload();
}

async function send(payload) {
  const channel = session.channel;
  if (!channel || channel.readyState !== "open" || !session.key) return;
  const sealed = await sealMessage(session.key, payload);
  for (const part of chunkText(sealed)) channel.send(part);
}

async function onChannelData(raw) {
  const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
  const sealed = collectChunk(session.chunks, text);
  if (!sealed) return;
  const payload = await openMessage(session.key, sealed);
  await applyPayload(payload);
}

function startTimers(withPoll) {
  window.clearInterval(session.poll);
  window.clearInterval(session.ping);
  window.clearInterval(session.wsPing);
  session.lastPeer = Date.now();
  session.ready = Boolean(withPoll);
  if (withPoll) session.poll = window.setInterval(() => { void poll(); }, 1500);
  session.ping = window.setInterval(() => { void heartbeat(); }, 20000);
  session.wsPing = window.setInterval(() => {
    const ws = session.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try { ws.send(JSON.stringify({ t: "ping" })); } catch { /* closed */ }
  }, 20000);
}

function stopTimers() {
  window.clearInterval(session.poll);
  window.clearInterval(session.ping);
  window.clearInterval(session.wsPing);
  session.poll = 0;
  session.ping = 0;
  session.wsPing = 0;
  session.ready = false;
}

async function poll() {
  if (!session.ready || document.visibilityState !== "visible" || !session.channel || session.channel.readyState !== "open") return;
  if (session.role === "desktop" && !linkedName()) return;
  const db = await window.routebookDb();
  for (const store of STORES) {
    const rows = await db.getAll(store);
    const present = new Set();
    for (const row of rows) {
      if (!row || row.id == null) continue;
      present.add(String(row.id));
      const key = `${store}:${row.id}`;
      const time = recordTime(row);
      if (session.seen.get(key) === time) continue;
      session.seen.set(key, time);
      await send({ kind: "put", store, record: stripPhotos(row) });
    }
    for (const key of [...session.seen.keys()]) {
      if (!key.startsWith(`${store}:`)) continue;
      const id = key.slice(store.length + 1);
      if (present.has(id)) continue;
      session.seen.delete(key);
      await send({ kind: "delete", store, id, updatedAt: Date.now() });
    }
  }
  const keys = await db.getAllKeys("prefs");
  const presentPrefs = new Set();
  for (const key of keys) {
    if (!PREF_WHITELIST.includes(key)) continue;
    presentPrefs.add(key);
    const value = await db.get("prefs", key);
    const json = JSON.stringify(value);
    if (session.prefs.get(key) === json) continue;
    session.prefs.set(key, json);
    const at = Date.now();
    session.seen.set(`prefs:${key}`, at);
    await send({ kind: "put", store: "prefs", record: { key, value, updatedAt: at } });
  }
  if (session.role === "desktop") await pushOutbox();
}

async function heartbeat() {
  if (!session.channel || session.channel.readyState !== "open") return;
  await send({ kind: "ping", at: Date.now() });
  if (Date.now() - session.lastPeer > 60000) setStatus(awayStatus());
}

function closePeer() {
  session.generation += 1;
  stopTimers();
  stopRepeat();
  window.clearInterval(session.roomTimer);
  window.clearTimeout(session.macTimer);
  window.clearTimeout(session.linkTimer);
  window.clearInterval(session.pointTimer);
  session.roomTimer = 0;
  session.macTimer = 0;
  session.linkTimer = 0;
  session.pointTimer = 0;
  const ws = session.ws;
  session.ws = null;
  try { session.channel?.close(); } catch { /* closed */ }
  try { session.pc?.close(); } catch { /* closed */ }
  try { ws?.close(); } catch { /* closed */ }
  session.channel = null;
  session.pc = null;
  session.key = null;
  session.role = "";
  session.answered = false;
  session.candidates = [];
  session.localSdp = "";
  session.born = 0;
}

function bindChannel(channel, role, key) {
  session.channel = channel;
  session.role = role;
  session.key = key;
  let inbound = Promise.resolve();
  channel.onmessage = (event) => {
    inbound = inbound.then(() => onChannelData(event.data)).catch(() => setStatus("A sync message could not be read."));
  };
  channel.onclose = () => {
    if (session.channel !== channel) return;
    stopTimers();
    session.channel = null;
    const pc = session.pc;
    session.pc = null;
    try { pc?.close(); } catch { /* closed */ }
    if (session.pairing && !session.unlinked) {
      setStatus(STATUS_RECONNECT);
      session.backoff = 1000;
      scheduleReconnect(1000);
      paint();
      return;
    }
    session.role = "";
    setStatus(session.unlinked ? STATUS_UNLINKED : awayStatus());
    paint();
  };
  const opened = () => {
    session.lastPeer = Date.now();
    session.backoff = 1000;
    if (role === "phone") {
      void readLog().then(async (snapshot) => {
        if (!session.pairing) {
          const created = createPairing();
          await savePairing(created);
          await send({ kind: "pair", ...created });
        }
        remember(snapshot);
        await send(snapshot);
        startTimers(true);
        setStatus(STATUS_SYNC);
      }).catch((err) => setStatus(err.message));
    } else {
      startTimers(false);
      setStatus(STATUS_SYNC);
      showLinkedDone();
    }
  };
  channel.onopen = opened;
  if (channel.readyState === "open") opened();
  if (role === "desktop") {
    const markLinked = () => {
      if (session.channel !== channel || channel.readyState !== "open") return;
      stopRepeat();
      window.clearInterval(session.roomTimer);
      session.roomTimer = 0;
      session.answered = true;
      showLinkedDone();
    };
    channel.addEventListener("open", markLinked);
    if (channel.readyState === "open") markLinked();
  }
}

function sendOfferBurst(ws, force = false) {
  if (!ws || ws.readyState !== WebSocket.OPEN || !session.localSdp) return;
  if (session.answered && !force) return;
  ws.send(JSON.stringify({ t: "offer", sdp: session.localSdp }));
  for (const candidate of session.candidates) ws.send(JSON.stringify({ t: "ice", candidate }));
}

async function recoverIce(pc, ws, role) {
  if (session.unlinked || session.pc !== pc || session.connecting) return;
  setStatus(STATUS_RECONNECT);
  if (!session.iceRestarting && role === "desktop" && ws && ws.readyState === WebSocket.OPEN && pc.signalingState === "stable") {
    session.iceRestarting = true;
    session.answered = false;
    try {
      const offer = await pc.createOffer({ iceRestart: true });
      if (session.pc !== pc) return;
      await pc.setLocalDescription(offer);
      session.localSdp = pc.localDescription?.sdp || "";
      sendOfferBurst(ws, true);
      await new Promise((resolve) => window.setTimeout(resolve, 3000));
      if (session.pc !== pc || session.connecting) return;
      if (pc.connectionState === "connected" || pc.connectionState === "connecting") return;
    } catch { /* a full rejoin follows */ }
    finally { session.iceRestarting = false; }
  }
  if (session.pc !== pc || session.connecting) return;
  if (!session.pairing || session.channel?.readyState === "open") return;
  try { pc.close(); } catch { /* closed */ }
  if (session.pc === pc) session.pc = null;
  session.backoff = 1000;
  scheduleReconnect(1000);
}

function wirePeer(pc, ws, role) {
  const pending = [];
  let remote = false;
  let answered = false;
  let answering = false;
  const flush = async () => {
    if (!remote) return;
    while (pending.length) {
      const candidate = pending.shift();
      try { await pc.addIceCandidate(candidate); } catch { /* a late candidate can miss */ }
    }
  };
  pc.onicecandidate = (event) => {
    if (session.pc !== pc || !event.candidate) return;
    const json = event.candidate.toJSON();
    if (role === "desktop") session.candidates.push(json);
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ t: "ice", candidate: json }));
  };
  pc.onconnectionstatechange = () => {
    if (session.pc !== pc) return;
    const state = pc.connectionState;
    if (state === "connected") {
      session.wasConnected = true;
      setStatus(STATUS_SYNC);
      return;
    }
    if (state === "disconnected" || state === "failed") {
      if (!session.wasConnected && Date.now() - (session.pcBorn || 0) < 8000) return;
      void recoverIce(pc, ws, role);
    }
  };
  ws.onmessage = async (event) => {
    if (session.pc !== pc) return;
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (!message) return;
    if (message.t === "offer" && role === "phone") {
      if (answered || answering) return;
      answering = true;
      try {
        await pc.setRemoteDescription({ type: "offer", sdp: message.sdp });
        remote = true;
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: "answer", sdp: pc.localDescription.sdp }));
        answered = true;
        await flush();
      } catch {
        answering = false;
      }
    } else if (message.t === "answer" && role === "desktop") {
      if (session.answered && !session.iceRestarting) return;
      try {
        await pc.setRemoteDescription({ type: "answer", sdp: message.sdp });
        remote = true;
        answered = true;
        session.answered = true;
        stopRepeat();
        await flush();
      } catch { /* a repeated answer can arrive while the first one is applied */ }
    } else if (message.t === "ice" && message.candidate) {
      pending.push(message.candidate);
      await flush();
    }
  };
}

function connectSocket(room, role, relay, persist = false) {
  const url = relayWebSocket(relay || activeRelay(), room, persist);
  const failText = role === "phone" ? REACH_TEXT : WIFI_TEXT;
  if (!url) return Promise.reject(new Error("The desktop link is not set up on this copy of TripLog yet."));
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let settled = false;
    let timer = 0;
    const fail = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      reject(new Error(failText));
    };
    timer = window.setTimeout(() => { try { ws.close(); } catch { /* closing */ } fail(); }, 20000);
    ws.onerror = () => fail();
    ws.onopen = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(ws);
    };
    ws.onclose = () => {
      if (!settled) {
        fail();
        return;
      }
      if (session.ws !== ws || session.unlinked || !session.pairing) return;
      session.ws = null;
      setStatus(STATUS_RECONNECT);
      session.backoff = 1000;
      if (session.channel) {
        try { session.channel.close(); } catch { /* the channel close schedules the rejoin */ }
        return;
      }
      scheduleReconnect(300);
    };
    session.ws = ws;
    session.role = role;
  });
}

function showQrError(view, err) {
  const el = view?.dialog?.querySelector("[data-testid=link-error]");
  if (el) el.textContent = err && err.message ? err.message : "";
}

function paintQr(view, text, code) {
  const img = view.dialog.querySelector("[data-testid=link-qr]");
  if (img) {
    img.src = qrUrl(text);
    img.alt = "QR code to link this computer";
  }
  const shown = formatPairCode(code);
  const label = view.dialog.querySelector("[data-testid=link-code]");
  if (label) label.textContent = shown;
  view.dialog.dataset.code = shown;
}

function startCountdown(view, gen) {
  window.clearInterval(session.roomTimer);
  const delay = refreshDelay(lifetimeMs());
  const tick = () => {
    if (gen !== session.generation || session.qrView !== view) return;
    const left = session.born + delay - Date.now();
    const el = view.dialog.querySelector("[data-testid=link-countdown]");
    if (el) el.textContent = left <= 0 ? "Refreshing code…" : formatRefreshCountdown(left);
    if (left <= 0) {
      window.clearInterval(session.roomTimer);
      session.roomTimer = 0;
      void rotateDesktopRoom(view).catch((err) => showQrError(view, err));
    }
  };
  tick();
  session.roomTimer = window.setInterval(tick, 250);
}

function burnPairing(view, gen) {
  if (gen !== session.generation || session.qrView !== view) return;
  session.burnNote = "That code didn't match. A new code is ready.";
  void rotateDesktopRoom(view);
}

async function startDesktopChannel(view, gen, ws) {
  const pc = new RTCPeerConnection(ICE);
  session.pc = pc;
  session.pcBorn = Date.now();
  session.wasConnected = false;
  const channel = pc.createDataChannel("triplog");
  bindChannel(channel, "desktop", session.key);
  wirePeer(pc, ws, "desktop");
  const offer = await pc.createOffer();
  if (gen !== session.generation || session.pc !== pc) {
    try { pc.close(); } catch { /* replaced */ }
    return;
  }
  await pc.setLocalDescription(offer);
  session.localSdp = pc.localDescription?.sdp || "";
  sendOfferBurst(ws);
  stopRepeat();
  session.offerTimer = window.setInterval(() => sendOfferBurst(session.ws), 1000);
  setStatus(session.pairing ? STATUS_RECONNECT : "Waiting for the phone to scan the code.");
}

async function startDesktopRoom(view, gen) {
  const code = randomPairCode();
  const room = await roomFromCode(code);
  const expiresAt = Date.now() + lifetimeMs();
  const text = encodePairingQr(code, expiresAt);
  const spake = await beginSpake("desktop", code);
  if (gen !== session.generation || session.qrView !== view) return;
  session.pairCode = code;
  session.key = null;
  session.born = Date.now();
  session.answered = false;
  session.candidates = [];
  session.localSdp = "";
  session.pakeUsed = false;
  paintQr(view, text, code);
  showQrError(view, { message: session.burnNote || "" });
  session.burnNote = "";
  startCountdown(view, gen);
  let ws;
  try {
    ws = await connectSocket(room, "desktop", activeRelay());
  } catch (err) {
    if (gen === session.generation && session.qrView === view) showQrError(view, err);
    return;
  }
  if (gen !== session.generation || session.qrView !== view) {
    try { ws.close(); } catch { /* replaced */ }
    if (session.ws === ws) session.ws = null;
    return;
  }
  let step = null;
  const sendPake = () => {
    if (session.key || !session.ws || session.ws.readyState !== WebSocket.OPEN) return;
    session.ws.send(JSON.stringify({ t: "pake", p: spake.point }));
  };
  const sendMac = () => {
    if (!step || session.key || !session.ws || session.ws.readyState !== WebSocket.OPEN) return;
    session.ws.send(JSON.stringify({ t: "mac", m: step.confirm }));
  };
  sendPake();
  stopRepeat();
  session.offerTimer = window.setInterval(() => {
    if (session.key) {
      sendOfferBurst(session.ws);
      return;
    }
    // Keep sending the blinded point until the phone has answered. The relay
    // does not remember it, and the phone cannot confirm without it.
    sendPake();
    if (step) sendMac();
  }, 400);
  ws.addEventListener("message", (event) => {
    void (async () => {
      if (gen !== session.generation || session.ws !== ws) return;
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (!message) return;
      if (message.t === "pake" && !session.pakeUsed) {
        session.pakeUsed = true;
        try {
          step = await spake.finish(message.p);
        } catch {
          burnPairing(view, gen);
          return;
        }
        sendMac();
        window.clearTimeout(session.macTimer);
        session.macTimer = window.setTimeout(() => {
          if (gen === session.generation && !session.key) burnPairing(view, gen);
        }, 8000);
        return;
      }
      if (message.t === "mac" && step && !session.key) {
        window.clearTimeout(session.macTimer);
        const ok = step.matches(message.m);
        if (!ok) {
          burnPairing(view, gen);
          return;
        }
        try {
          session.key = await importLinkKey(step.aes);
          await startDesktopChannel(view, gen, ws);
        } catch (err) {
          if (gen === session.generation) showQrError(view, err);
        }
      }
    })();
  });
}

async function rotateDesktopRoom(view) {
  if (session.channel && session.channel.readyState === "open") return;
  const gen = session.generation + 1;
  session.generation = gen;
  stopRepeat();
  window.clearInterval(session.roomTimer);
  session.roomTimer = 0;
  const oldWs = session.ws;
  session.ws = null;
  session.channel = null;
  const pc = session.pc;
  session.pc = null;
  try { pc?.close(); } catch { /* closed */ }
  try { oldWs?.close(); } catch { /* closed */ }
  session.answered = false;
  session.candidates = [];
  session.localSdp = "";
  session.born = 0;
  await startDesktopRoom(view, gen);
}

function qrDialogBody() {
  return `<p class="text-sm leading-relaxed text-mist" data-testid="link-steps">${PHONE_STEPS}</p><p class="mt-2 text-sm text-mist">Photos stay on the phone. This computer does not keep a second log unless you ask it to.</p><img alt="QR code to link this computer" data-testid="link-qr" class="mx-auto mt-4 max-w-full bg-white p-2" style="width:min(20rem,100%);height:auto" /><p data-testid="link-countdown" class="mt-3 text-center text-sm font-semibold" role="status">Connecting…</p><button type="button" data-refresh data-testid="link-refresh" class="mt-3 min-h-12 w-full rounded-2xl border border-line font-semibold">New code</button><p class="mt-4 text-sm text-mist" data-testid="link-type-hint">Can't scan? Type this code on the phone: <span data-testid="link-code" class="link-code"></span></p><p data-testid="link-error" class="mt-2 text-sm" role="status"></p>`;
}

function showLinkedDone() {
  const view = session.qrView;
  if (!view?.dialog?.isConnected) return;
  const countdown = view.dialog.querySelector("[data-testid=link-countdown]");
  if (countdown) countdown.hidden = true;
  const refresh = view.dialog.querySelector("[data-testid=link-refresh]");
  if (refresh) refresh.hidden = true;
  const foot = view.dialog.querySelector(".triplog-dialog-foot");
  if (foot && !foot.querySelector("[data-testid=link-done]")) {
    foot.innerHTML = `<button type="button" class="min-h-12 w-full rounded-2xl bg-amber font-semibold text-ink" data-testid="link-done">Done</button>`;
    foot.querySelector("button").onclick = () => dismissQr();
  }
  window.clearTimeout(linkDoneTimer);
  linkDoneTimer = window.setTimeout(() => {
    linkDoneTimer = 0;
    dismissQr();
  }, 2000);
}

async function showDesktopQr() {
  if (session.pairing || (session.channel && session.channel.readyState === "open")) {
    const note = document.querySelector("[data-link-mount] [data-note]");
    if (note) note.textContent = "This computer is already linked to the phone.";
    return;
  }
  if (session.qrView && session.qrView.dialog.isConnected) {
    if (!session.qrView.dialog.open) session.qrView.dialog.showModal();
    return;
  }
  const view = dialogShell("Link to phone", qrDialogBody());
  view.dialog.dataset.testid = "link-qr-dialog";
  session.qrView = view;
  view.dialog.querySelector("[data-refresh]").onclick = () => {
    void rotateDesktopRoom(view).catch((err) => showQrError(view, err));
  };
  view.dialog.addEventListener("close", () => {
    if (session.qrView === view) session.qrView = null;
    window.clearInterval(session.roomTimer);
    session.roomTimer = 0;
    stopRepeat();
    const paired = session.pairing || (session.channel && session.channel.readyState === "open");
    if (!paired) closePeer();
  }, { once: true });
  await rotateDesktopRoom(view);
}

async function openLinkCamera() {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
    throw new DOMException("Camera API missing", "NotFoundError");
  }
  const attempts = [
    { audio: false, video: { facingMode: { ideal: "environment" } } },
    { audio: false, video: true },
  ];
  let last;
  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      last = err;
      const name = err && err.name;
      if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") throw err;
    }
  }
  throw last instanceof Error ? last : new Error("No camera available");
}

function cameraLinkMessage(err) {
  const name = err && err.name;
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
    return "Camera access is blocked. Allow the camera in the browser’s site settings, or type the code.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") {
    return "No usable camera was found on this device. Type the code instead.";
  }
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
    return "The camera is busy in another app. Close it, or type the code.";
  }
  if (typeof window !== "undefined" && !window.isSecureContext) {
    return "The camera needs a secure page (https). Type the code, or open the installed app.";
  }
  return (err && err.message) || "The camera could not be opened. Type the code instead.";
}

function frameHasDetail(image) {
  const data = image?.data;
  if (!data || data.length < 64) return false;
  const base = data[0];
  let samples = 0;
  let differ = 0;
  for (let i = 0; i < data.length; i += 64) {
    samples += 1;
    if (Math.abs(data[i] - base) > 18 || Math.abs(data[i + 1] - base) > 18 || Math.abs(data[i + 2] - base) > 18) differ += 1;
  }
  return samples > 8 && differ / samples > 0.04;
}

async function readFrameCode(detector, canvas, ctx) {
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  if (!frameHasDetail(image)) return "";
  if (detector) {
    try {
      const codes = await detector.detect(canvas);
      const raw = codes && codes[0] && codes[0].rawValue;
      if (raw) return String(raw);
    } catch { /* jsQR still looks at this frame */ }
  }
  if (typeof globalThis.jsQR === "function") {
    const found = globalThis.jsQR(image.data, image.width, image.height);
    if (found?.data) return String(found.data);
  }
  return "";
}

async function scanCode(video, stopped, onNote) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const detector = typeof BarcodeDetector === "function" ? new BarcodeDetector({ formats: ["qr_code"] }) : null;
  const started = Date.now();
  let last = "";
  let hits = 0;
  while (Date.now() - started < 60000) {
    if (stopped()) return null;
    if (video.readyState >= 2 && ctx && video.videoWidth > 0) {
      const width = Math.min(640, video.videoWidth);
      const height = Math.max(1, Math.round(video.videoHeight * (width / video.videoWidth)));
      canvas.width = width;
      canvas.height = height;
      ctx.drawImage(video, 0, 0, width, height);
      const raw = await readFrameCode(detector, canvas, ctx);
      const parsed = raw ? parsePairing(raw) : { ok: false, reason: "ignore" };
      if (parsed.reason === "old" || parsed.reason === "expired") {
        onNote(pairingMessage(parsed));
        last = "";
        hits = 0;
      } else if (parsed.ok && parsed.expiresAt > Date.now()) {
        if (raw === last) hits += 1;
        else { last = raw; hits = 1; }
        if (hits >= 2) return parsed;
      } else {
        last = "";
        hits = 0;
      }
    }
    await new Promise((resolve) => window.setTimeout(resolve, 160));
  }
  throw new Error("No TripLog QR code was found. Hold the code in the frame and try again.");
}

function showManualEntry(view) {
  const video = view.dialog.querySelector("video");
  const form = view.dialog.querySelector("[data-manual]");
  if (video) video.hidden = true;
  if (form) form.hidden = false;
  view.dialog.querySelector("[data-testid=link-manual]")?.focus();
}

async function scanFromPhone() {
  let stream = null;
  let stopped = false;
  const view = dialogShell("Link a computer", `<div class="link-scan-stage"><video data-testid="link-scan" class="w-full rounded-2xl bg-black" autoplay playsinline muted></video><div class="link-scan-guide" data-testid="link-scan-guide"></div></div><p class="mt-2 text-sm text-mist" data-testid="link-scan-note">Point the camera at the code on the computer. The camera stays on until a TripLog code is read.</p><p data-testid="link-cam-error" class="mt-2 text-sm" role="status"></p><button type="button" class="mt-3 min-h-12 w-full rounded-2xl border border-line font-semibold" data-type data-testid="link-type">Type the code instead</button><form data-manual hidden class="mt-3"><label class="block text-sm text-mist">Type the code from the computer<input data-testid="link-manual" class="mt-2 w-full rounded-2xl border border-line bg-ink p-3 text-center text-2xl font-semibold" autocomplete="off" spellcheck="false" autocapitalize="characters" inputmode="text" /></label><button type="submit" class="mt-3 min-h-12 w-full rounded-2xl bg-amber font-semibold text-ink" data-testid="link-manual-go">Use this code</button></form>`);
  view.dialog.dataset.testid = "link-scan-dialog";
  const video = view.dialog.querySelector("video");
  const form = view.dialog.querySelector("[data-manual]");
  const stopCamera = () => {
    stopped = true;
    stopMediaStream(stream);
    stream = null;
    if (video) video.srcObject = null;
  };
  view.dialog.addEventListener("close", stopCamera);
  const note = view.dialog.querySelector("[data-testid=link-cam-error]");
  const useParsed = async (parsed) => {
    if (!parsed?.ok) {
      if (note) note.textContent = pairingMessage(parsed);
      return;
    }
    stopCamera();
    if (view.dialog.isConnected) view.close();
    const yes = await confirmLink(parsed.code);
    if (!yes) return;
    try {
      await connectPhone(parsed.code);
    } catch (err) {
      session.wantToast = true;
      const message = err && err.message ? err.message : REACH_TEXT;
      showToast(message);
      setStatus(message);
    }
  };
  view.dialog.querySelector("[data-type]").onclick = () => {
    stopCamera();
    showManualEntry(view);
  };
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = view.dialog.querySelector("[data-testid=link-manual]").value;
    const parsed = parsePairing(text);
    if (!parsed.ok) {
      if (note) note.textContent = pairingMessage(parsed);
      return;
    }
    void useParsed(parsed);
  });
  try {
    stream = await openLinkCamera();
    if (stopped) {
      stopMediaStream(stream);
      stream = null;
      return;
    }
    video.srcObject = stream;
    await video.play();
    const parsed = await scanCode(video, () => stopped || !view.dialog.isConnected, (message) => {
      if (note) note.textContent = message;
    });
    if (!parsed || stopped) return;
    await useParsed(parsed);
  } catch (err) {
    if (stopped || !view.dialog.isConnected) return;
    stopCamera();
    showManualEntry(view);
    if (note) note.textContent = cameraLinkMessage(err);
    showToast(cameraLinkMessage(err));
  }
}

function confirmLink(code) {
  const ending = formatPairCode(code).replace("-", "").slice(-4);
  return new Promise((resolve) => {
    const view = dialogShell("Link this computer?", `<p class="text-sm leading-relaxed text-mist" data-testid="link-found">Found computer code ending …${ending}</p><p class="mt-2 text-sm leading-relaxed text-mist">Trips sync both ways while TripLog is open on both. Photos stay on this phone.</p><button type="button" class="mt-4 min-h-12 w-full rounded-2xl bg-amber font-semibold text-ink" data-confirm data-testid="link-confirm">Link</button>`);
    let settled = false;
    const finish = (yes) => {
      if (settled) return;
      settled = true;
      resolve(yes);
    };
    view.dialog.querySelector("[data-confirm]").onclick = () => {
      finish(true);
      view.close();
    };
    view.dialog.addEventListener("close", () => finish(false), { once: true });
  });
}

async function connectPhone(code) {
  session.wantToast = true;
  showToast("Connecting to the computer…");
  closePeer();
  session.wantToast = true;
  const room = await roomFromCode(code);
  const spake = await beginSpake("phone", code);
  const ws = await connectSocket(room, "phone", activeRelay());
  setStatus("Connecting to the computer…");
  let step = null;
  let queuedMac = "";
  let finished = false;
  const giveUp = (text) => {
    if (finished) return;
    finished = true;
    window.clearInterval(session.pointTimer);
    window.clearTimeout(session.linkTimer);
    closePeer();
    session.wantToast = true;
    showToast(text);
    setStatus(text);
  };
  session.linkTimer = window.setTimeout(() => {
    if (session.channel && session.channel.readyState === "open") return;
    giveUp(REACH_TEXT);
  }, linkWaitMs());
  const sendPoint = () => {
    if (!session.ws || session.ws.readyState !== WebSocket.OPEN || session.channel) return;
    session.ws.send(JSON.stringify({ t: "pake", p: spake.point }));
    if (step) session.ws.send(JSON.stringify({ t: "mac", m: step.confirm }));
  };
  sendPoint();
  session.pointTimer = window.setInterval(sendPoint, 1000);
  ws.addEventListener("message", (event) => {
    void (async () => {
      if (finished || session.ws !== ws) return;
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (!message) return;
      try {
        if (message.t === "pake" && !step) {
          step = await spake.finish(message.p);
          if (queuedMac) await takeMac(queuedMac);
          return;
        }
        if (message.t === "mac") {
          if (!step) queuedMac = message.m;
          else await takeMac(message.m);
        }
      } catch (err) {
        giveUp(err && err.message ? err.message : MISMATCH_TEXT);
      }
    })();
  });
  async function takeMac(mac) {
    if (!step || session.key || finished) return;
    if (!step.matches(mac)) throw new Error(MISMATCH_TEXT);
    session.key = await importLinkKey(step.aes);
    sendPoint();
    const pc = new RTCPeerConnection(ICE);
    session.pc = pc;
    session.pcBorn = Date.now();
    session.wasConnected = false;
    pc.ondatachannel = (event) => {
      bindChannel(event.channel, "phone", session.key);
      window.clearTimeout(session.linkTimer);
      window.clearInterval(session.pointTimer);
    };
    wirePeer(pc, ws, "phone");
  }
}

function waitForChannel(gen, ws) {
  if (session.channel && session.channel.readyState === "open") return Promise.resolve();
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => finish(new Error(REACH_TEXT)), linkWaitMs());
    const tick = window.setInterval(() => {
      if (gen !== session.connectGen) finish(new Error("replaced"));
      else if (session.channel && session.channel.readyState === "open") finish(null);
      else if (!ws || ws.readyState !== WebSocket.OPEN) finish(new Error(REACH_TEXT));
    }, 200);
    function finish(error) {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      window.clearInterval(tick);
      if (error) reject(error);
      else resolve();
    }
  });
}

async function connectPersistent(gen) {
  const pairing = session.pairing;
  if (!pairing || session.unlinked) return;
  if (gen !== session.connectGen) return;
  session.generation += 1;
  stopRepeat();
  window.clearInterval(session.pointTimer);
  session.pointTimer = 0;
  window.clearTimeout(session.linkTimer);
  session.linkTimer = 0;
  window.clearTimeout(session.macTimer);
  session.macTimer = 0;
  session.answered = false;
  session.candidates = [];
  session.localSdp = "";
  session.wasConnected = false;
  const previous = session.ws;
  session.ws = null;
  session.channel = null;
  const oldPc = session.pc;
  session.pc = null;
  try { previous?.close(); } catch { /* replaced */ }
  try { oldPc?.close(); } catch { /* replaced */ }
  await new Promise((resolve) => window.setTimeout(resolve, 200));
  if (gen !== session.connectGen || session.unlinked || session.pairing !== pairing) return;
  const role = desktopNow() ? "desktop" : "phone";
  const room = await persistentRoom(pairing.secret);
  const ws = await connectSocket(room, role, activeRelay(), true);
  if (gen !== session.connectGen || session.unlinked || session.pairing !== pairing) {
    try { ws.close(); } catch { /* replaced */ }
    if (session.ws === ws) session.ws = null;
    return;
  }
  const key = await runHandshake(ws, role, pairing.secret);
  if (gen !== session.connectGen || session.unlinked || session.pairing !== pairing) {
    try { ws.close(); } catch { /* replaced */ }
    if (session.ws === ws) session.ws = null;
    return;
  }
  session.key = key;
  session.role = role;
  if (role === "desktop") await startDesktopChannel(null, session.generation, ws);
  else {
    const pc = new RTCPeerConnection(ICE);
    session.pc = pc;
    session.pcBorn = Date.now();
    session.wasConnected = false;
    pc.ondatachannel = (event) => bindChannel(event.channel, "phone", key);
    wirePeer(pc, ws, "phone");
  }
  if (gen !== session.connectGen) return;
  await waitForChannel(gen, ws);
}

async function runHandshake(ws, role, password) {
  const spake = await beginSpake(role, password);
  let step = null;
  let queued = "";
  let done = false;
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => finish(new Error(REACH_TEXT)), linkWaitMs());
    const sendPoint = () => {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (session.channel && session.channel.readyState === "open") {
        window.clearInterval(session.pointTimer);
        session.pointTimer = 0;
        return;
      }
      ws.send(JSON.stringify({ t: "pake", p: spake.point }));
      if (step) ws.send(JSON.stringify({ t: "mac", m: step.confirm }));
    };
    window.clearInterval(session.pointTimer);
    session.pointTimer = window.setInterval(sendPoint, 400);
    const onMsg = (event) => { void handle(event); };
    function finish(error, key) {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      ws.removeEventListener("message", onMsg);
      if (error) {
        window.clearInterval(session.pointTimer);
        session.pointTimer = 0;
        reject(error);
      } else resolve(key);
    }
    async function handle(event) {
      if (done) return;
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (!message || message.t === "ping" || message.t === "pong") return;
      try {
        if (message.t === "pake" && !step) {
          step = await spake.finish(message.p);
          if (queued) await takeMac(queued);
          return;
        }
        if (message.t === "mac") {
          if (!step) queued = message.m;
          else await takeMac(message.m);
        }
      } catch (err) {
        finish(err instanceof Error ? err : new Error("stale"));
      }
    }
    async function takeMac(mac) {
      if (!step || done || !step.matches(mac)) return;
      finish(null, await importLinkKey(step.aes));
    }
    ws.addEventListener("message", onMsg);
    sendPoint();
  });
}

async function unlink(tellPeer = true) {
  if (tellPeer) {
    try { await send({ kind: "unlink" }); } catch { /* the other side will time out */ }
  }
  const wasDesktop = session.role === "desktop" || linkedName() || desktopNow();
  session.unlinked = true;
  window.clearTimeout(session.reconnectTimer);
  await clearPairing();
  closePeer();
  if (wasDesktop) {
    try { localStorage.removeItem("routebook-link-keep"); } catch { /* private mode */ }
    try { localStorage.setItem("routebook-link-discard", "1"); } catch { /* private mode */ }
    if (typeof window.routebookUseLink === "function") window.routebookUseLink(false);
    await new Promise((resolve) => {
      const request = indexedDB.deleteDatabase(DESKTOP_DB);
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
      request.onblocked = () => resolve();
    });
    try { localStorage.removeItem("routebook-link-discard"); } catch { /* private mode */ }
    if (typeof window.routebookReload === "function") await window.routebookReload();
  }
  session.wantToast = true;
  setStatus(STATUS_UNLINKED);
  showToast(STATUS_UNLINKED);
  paint();
}

async function exportCsv() {
  const db = await window.routebookDb();
  const [entries, purposes] = await Promise.all([db.getAll("entries"), db.getAll("purposes")]);
  const text = tripsToCsv(entries, purposes);
  const name = `triplog-mileage-${new Date().toISOString().slice(0, 10)}.csv`;
  const blob = new Blob([text], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function watchVisibility() {
  const wake = () => { if (document.visibilityState !== "hidden") wakeLink(); };
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("online", () => {
    if (session.unlinked || !session.pairing) return;
    if (session.channel && session.channel.readyState === "open") {
      setStatus(STATUS_SYNC);
      return;
    }
    session.connectGen += 1;
    session.connecting = false;
    session.backoff = 1000;
    setStatus(STATUS_RECONNECT);
    scheduleReconnect(500);
  });
  window.addEventListener("pageshow", wake);
  window.addEventListener("focus", wake);
  window.addEventListener("pagehide", () => {
    document.querySelector("[data-testid=link-scan-dialog]")?.close();
    try { session.ws?.close(); } catch { /* the page is going away */ }
    try { session.channel?.close(); } catch { /* the page is going away */ }
    try { session.pc?.close(); } catch { /* the page is going away */ }
    if (!linkedName()) return;
    try {
      if (localStorage.getItem("routebook-link-keep") === "1") return;
      localStorage.setItem("routebook-link-discard", "1");
    } catch { /* private mode */ }
  });
}

function maybeOfferDesktop() {
  if (!enabled() || !desktopNow() || session.role || linkedName() || session.qrView || session.pairing) return;
  if (sessionStorage.getItem("routebook-link-offered") === "1") return;
  if (guideBlocking()) {
    window.setTimeout(maybeOfferDesktop, 400);
    return;
  }
  sessionStorage.setItem("routebook-link-offered", "1");
  void showDesktopQr().catch((err) => setStatus(err.message || WIFI_TEXT));
}

function boot() {
  window.addEventListener("popstate", () => {
    if (linkPopGuard) {
      linkPopGuard = false;
      return;
    }
    const open = document.querySelector("dialog[data-link-overlay][open]");
    if (!open) return;
    open.dataset.skipHistory = "1";
    open.close();
  });
  paint();
  watchVisibility();
  window.addEventListener("routebook-screen", () => {
    paint();
    requestAnimationFrame(() => paint());
  });
  if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
    window.__triplogDropLink = () => {
      try { session.channel?.close(); } catch { /* already closed */ }
      try { session.pc?.close(); } catch { /* already closed */ }
      try { session.ws?.close(); } catch { /* already closed */ }
    };
    window.__triplogHoldLink = (hold) => {
      session.hold = !!hold;
      if (!hold) {
        session.backoff = 1000;
        session.connectGen += 1;
        session.connecting = false;
        wakeLink();
      }
    };
  }
  void loadPairing().then((record) => {
    session.pairing = record;
    if (record) {
      setStatus(STATUS_RECONNECT);
      scheduleReconnect(1000);
      return;
    }
    window.setTimeout(maybeOfferDesktop, 400);
  });
}

if (typeof window !== "undefined") {
  window.routebookNoteDesktopChanges = noteDesktopChanges;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
}
