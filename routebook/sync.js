// Desktop link, WhatsApp Web style. The computer shows a QR code and waits.
// The phone scans it, keeps IndexedDB "routebook", and is the source of truth.
// The computer keeps a separate copy and talks over an encrypted data channel.
import { RELAY_URL } from "/routebook/sync-config.js";
import { PREF_WHITELIST } from "/routebook/backups.js";
import { stopMediaStream } from "/routebook/capture-policy.js";
import {
  DESKTOP_DB, DISCONNECT_TEXT, WIFI_TEXT, STUN_URL, STORES, ROOM_TTL_MS,
  chooseRelay, chunkText, collectChunk, chooseRecord, decodeLink, encodeLink,
  formatRefreshCountdown, importLinkKey, isDesktopClient, keepPhonePhotos, openMessage,
  randomKey, randomRoom, recordTime, refreshDelay, relayWebSocket, sealMessage,
  shouldDelete, snapshotFrom, stripPhotos, tripsToCsv,
} from "/routebook/sync-protocol.js";

const PHONE_STEPS = "On your phone, open TripLog → More → Link a computer → scan this code.";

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
  lastPeer: 0,
  hideTimer: 0,
  reload: 0,
  status: "",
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

function setStatus(text) {
  session.status = text || "";
  paint();
  const banner = document.querySelector("[data-link-banner] [data-status]");
  if (banner) banner.textContent = session.status;
}

function paintBanner() {
  let banner = document.querySelector("[data-link-banner]");
  const show = enabled() && (session.role || linkedName());
  if (!show) {
    banner?.remove();
    return;
  }
  if (!banner) {
    banner = document.createElement("div");
    banner.className = "link-banner";
    banner.dataset.linkBanner = "";
    banner.dataset.testid = "link-banner";
    document.body.appendChild(banner);
  }
  const desktop = session.role === "desktop" || (linkedName() && session.role !== "phone");
  const title = desktop ? "Linked to phone" : "Linked to desktop";
  const disconnected = session.role === "" && linkedName();
  banner.innerHTML = `<div class="mx-auto flex w-full max-w-lg flex-col gap-2 px-4 py-3"><p class="text-base font-semibold">${disconnected ? DISCONNECT_TEXT : title}</p><p data-status class="text-sm" role="status">${session.status || (disconnected ? "" : "Changes on either side update the other while both are open.")}</p><div class="flex flex-wrap gap-2"><button type="button" class="min-h-12 rounded-2xl bg-panel px-4 font-semibold text-cream" data-unlink>Unlink</button>${desktop ? `<button type="button" class="min-h-12 rounded-2xl bg-panel px-4 font-semibold text-cream" data-export>Export CSV</button><label class="flex min-h-12 items-center gap-2 font-semibold"><input type="checkbox" data-keep ${localStorage.getItem("routebook-link-keep") === "1" ? "checked" : ""}/> Keep on this computer</label>` : ""}</div></div>`;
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
  dialog.className = "w-[min(28rem,calc(100vw-2rem))] rounded-3xl border border-line bg-panel p-5 text-cream";
  dialog.innerHTML = `<h2 class="text-xl font-semibold">${title}</h2><div class="mt-3">${body}</div><button type="button" class="mt-4 min-h-12 w-full rounded-2xl border border-line font-semibold" data-cancel>Cancel</button>`;
  document.body.appendChild(dialog);
  const close = () => { dialog.close(); dialog.remove(); };
  dialog.querySelector("[data-cancel]").onclick = close;
  dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(); });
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
  const db = await openDesktopDb();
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
  });
  db.close();
  if (typeof window.routebookUseLink === "function") window.routebookUseLink(true);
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
    setStatus("Linked. Photos stay on the phone. Export CSV when you want a file.");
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
  session.lastPeer = Date.now();
  session.ready = Boolean(withPoll);
  if (withPoll) session.poll = window.setInterval(() => { void poll(); }, 1500);
  session.ping = window.setInterval(() => { void heartbeat(); }, 2000);
}

function stopTimers() {
  window.clearInterval(session.poll);
  window.clearInterval(session.ping);
  session.poll = 0;
  session.ping = 0;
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
}

async function heartbeat() {
  if (document.visibilityState !== "visible") return;
  if (!session.channel || session.channel.readyState !== "open") return;
  await send({ kind: "ping", at: Date.now() });
  if (session.role === "desktop" && session.ready && Date.now() - session.lastPeer > 8000) setStatus(DISCONNECT_TEXT);
}

function closePeer() {
  session.generation += 1;
  stopTimers();
  stopRepeat();
  window.clearInterval(session.roomTimer);
  session.roomTimer = 0;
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
  channel.onmessage = (event) => { void onChannelData(event.data).catch(() => setStatus("A sync message could not be read.")); };
  channel.onclose = () => {
    if (session.channel !== channel) return;
    stopTimers();
    session.channel = null;
    session.role = "";
    if (role === "desktop" || linkedName()) setStatus(DISCONNECT_TEXT);
    else setStatus("Desktop disconnected. Link again from More.");
    paint();
  };
  const opened = () => {
    if (role === "phone") {
      void readLog().then(async (snapshot) => {
        remember(snapshot);
        await send(snapshot);
        startTimers(true);
        setStatus("Linked to desktop.");
      }).catch((err) => setStatus(err.message));
    } else {
      startTimers(false);
      setStatus("Waiting for the phone log…");
    }
    window.setTimeout(() => { try { session.ws?.close(); } catch { /* signaling is finished */ } }, 2000);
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
      const countdown = session.qrView?.dialog.querySelector("[data-testid=link-countdown]");
      if (countdown) countdown.textContent = "Linked. You can close this window.";
    };
    channel.addEventListener("open", markLinked);
    if (channel.readyState === "open") markLinked();
  }
}

function sendOfferBurst(ws) {
  if (!ws || ws.readyState !== WebSocket.OPEN || session.answered || !session.localSdp) return;
  ws.send(JSON.stringify({ t: "offer", sdp: session.localSdp }));
  for (const candidate of session.candidates) ws.send(JSON.stringify({ t: "ice", candidate }));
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
    if (!event.candidate) return;
    const json = event.candidate.toJSON();
    if (role === "desktop") session.candidates.push(json);
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ t: "ice", candidate: json }));
  };
  pc.onconnectionstatechange = () => {
    if (session.pc !== pc) return;
    if (pc.connectionState === "failed" || pc.connectionState === "disconnected") setStatus(WIFI_TEXT);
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
      if (answered) return;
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

function connectSocket(room, role, relay) {
  const url = relayWebSocket(relay || RELAY_URL, room);
  if (!url) return Promise.reject(new Error("The desktop link is not set up on this copy of TripLog yet."));
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let settled = false;
    let timer = 0;
    const fail = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      reject(new Error(WIFI_TEXT));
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
      if (!settled) fail();
      else if (session.ws === ws && !session.channel) setStatus(WIFI_TEXT);
    };
    session.ws = ws;
    session.role = role;
  });
}

function showQrError(view, err) {
  const el = view?.dialog?.querySelector("[data-testid=link-error]");
  if (el) el.textContent = err && err.message ? err.message : "";
}

function paintQr(view, text) {
  const img = view.dialog.querySelector("[data-testid=link-qr]");
  if (img) {
    img.src = qrUrl(text);
    img.alt = "QR code to link this computer";
  }
  const code = view.dialog.querySelector("[data-testid=link-code]");
  if (code) code.value = text;
  view.dialog.dataset.code = text;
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

async function startDesktopRoom(view, gen) {
  const room = randomRoom();
  const keyBytes = randomKey();
  const text = encodeLink(room, keyBytes, RELAY_URL);
  const key = await importLinkKey(keyBytes);
  if (gen !== session.generation || session.qrView !== view) return;
  session.key = key;
  session.born = Date.now();
  session.answered = false;
  session.candidates = [];
  session.localSdp = "";
  paintQr(view, text);
  showQrError(view, { message: "" });
  startCountdown(view, gen);
  let ws;
  try {
    ws = await connectSocket(room, "desktop", RELAY_URL);
  } catch (err) {
    if (gen === session.generation && session.qrView === view) showQrError(view, err);
    return;
  }
  if (gen !== session.generation || session.qrView !== view) {
    try { ws.close(); } catch { /* replaced */ }
    if (session.ws === ws) session.ws = null;
    return;
  }
  const pc = new RTCPeerConnection(ICE);
  session.pc = pc;
  const channel = pc.createDataChannel("triplog");
  bindChannel(channel, "desktop", key);
  wirePeer(pc, ws, "desktop");
  try {
    const offer = await pc.createOffer();
    if (gen !== session.generation || session.pc !== pc) {
      try { pc.close(); } catch { /* replaced */ }
      try { ws.close(); } catch { /* replaced */ }
      return;
    }
    await pc.setLocalDescription(offer);
    session.localSdp = pc.localDescription?.sdp || "";
    sendOfferBurst(ws);
    stopRepeat();
    session.offerTimer = window.setInterval(() => sendOfferBurst(session.ws), 1000);
    setStatus("Waiting for the phone to scan the code.");
  } catch (err) {
    if (gen === session.generation) showQrError(view, err);
  }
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
  return `<p class="text-sm leading-relaxed text-mist" data-testid="link-steps">${PHONE_STEPS}</p><p class="mt-2 text-sm text-mist">Photos stay on the phone. This computer does not keep a second log unless you ask it to.</p><img alt="QR code to link this computer" data-testid="link-qr" class="mx-auto mt-4 max-w-full bg-white p-2" style="width:min(20rem,100%);height:auto" /><p data-testid="link-countdown" class="mt-3 text-center text-sm font-semibold" role="status">Connecting…</p><button type="button" data-refresh data-testid="link-refresh" class="mt-3 min-h-12 w-full rounded-2xl border border-line font-semibold">New code</button><label class="mt-4 block text-sm text-mist">Can’t scan? Type this code on the phone.<textarea data-testid="link-code" readonly rows="3" class="mt-2 w-full rounded-2xl border border-line bg-ink p-2 text-xs" spellcheck="false"></textarea></label><p data-testid="link-error" class="mt-2 text-sm" role="status"></p>`;
}

async function showDesktopQr() {
  if (session.channel && session.channel.readyState === "open") {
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
    if (!session.channel || session.channel.readyState !== "open") closePeer();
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

async function scanCode(video, stopped) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const detector = typeof BarcodeDetector === "function" ? new BarcodeDetector({ formats: ["qr_code"] }) : null;
  const started = Date.now();
  while (Date.now() - started < 60000) {
    if (stopped()) return "";
    if (video.readyState >= 2 && ctx) {
      const width = Math.min(640, video.videoWidth || 640);
      const height = Math.max(1, Math.round((video.videoHeight || 480) * (width / (video.videoWidth || width))));
      canvas.width = width;
      canvas.height = height;
      ctx.drawImage(video, 0, 0, width, height);
      if (detector) {
        try {
          const codes = await detector.detect(canvas);
          if (codes[0]?.rawValue) return codes[0].rawValue;
        } catch { /* the software decoder below still runs */ }
      }
      if (typeof globalThis.jsQR === "function") {
        const image = ctx.getImageData(0, 0, width, height);
        const found = globalThis.jsQR(image.data, image.width, image.height);
        if (found?.data) return found.data;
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
  const view = dialogShell("Link a computer", `<video data-testid="link-scan" class="w-full rounded-2xl bg-black" autoplay playsinline muted></video><p class="mt-2 text-sm text-mist" data-testid="link-scan-note">Point the camera at the code on the computer. The camera turns off as soon as the code is read.</p><p data-testid="link-cam-error" class="mt-2 text-sm" role="status"></p><button type="button" class="mt-3 min-h-12 w-full rounded-2xl border border-line font-semibold" data-type data-testid="link-type">Type the code instead</button><form data-manual hidden class="mt-3"><label class="block text-sm text-mist">Paste or type the code<textarea data-testid="link-manual" rows="3" class="mt-2 w-full rounded-2xl border border-line bg-ink p-2 text-sm" autocomplete="off" spellcheck="false"></textarea></label><button type="submit" class="mt-3 min-h-12 w-full rounded-2xl bg-amber font-semibold text-ink" data-testid="link-manual-go">Use this code</button></form>`);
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
  const finish = async (text) => {
    stopCamera();
    if (view.dialog.isConnected) view.close();
    await acceptScan(text);
  };
  view.dialog.querySelector("[data-type]").onclick = () => {
    stopCamera();
    showManualEntry(view);
  };
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = view.dialog.querySelector("[data-testid=link-manual]").value;
    if (!decodeLink(text)) {
      const note = view.dialog.querySelector("[data-testid=link-cam-error]");
      if (note) note.textContent = "That code is not a TripLog computer link.";
      return;
    }
    void finish(text).catch((err) => setStatus(err.message || WIFI_TEXT));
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
    const text = await scanCode(video, () => stopped || !view.dialog.isConnected);
    if (!text) return;
    await finish(text);
  } catch (err) {
    if (stopped || !view.dialog.isConnected) return;
    stopCamera();
    showManualEntry(view);
    const note = view.dialog.querySelector("[data-testid=link-cam-error]");
    if (note) note.textContent = cameraLinkMessage(err);
  }
}

function confirmLink() {
  return new Promise((resolve) => {
    const view = dialogShell("Link this computer?", `<p class="text-sm leading-relaxed text-mist">Trips sync both ways while TripLog is open on both. Photos stay on this phone.</p><button type="button" class="mt-4 min-h-12 w-full rounded-2xl bg-amber font-semibold text-ink" data-confirm data-testid="link-confirm">Link</button>`);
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

async function acceptScan(text) {
  const decoded = decodeLink(text);
  if (!decoded) throw new Error("That code is not a TripLog computer link.");
  const yes = await confirmLink();
  if (!yes) return;
  closePeer();
  const key = await importLinkKey(decoded.key);
  const relay = chooseRelay(decoded.relay, RELAY_URL);
  const ws = await connectSocket(decoded.room, "phone", relay);
  const pc = new RTCPeerConnection(ICE);
  session.pc = pc;
  pc.ondatachannel = (event) => bindChannel(event.channel, "phone", key);
  wirePeer(pc, ws, "phone");
  setStatus("Connecting to the computer…");
}

async function unlink(tellPeer = true) {
  if (tellPeer) {
    try { await send({ kind: "unlink" }); } catch { /* the other side will time out */ }
  }
  const wasDesktop = session.role === "desktop" || linkedName();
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
  setStatus("");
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
  document.addEventListener("visibilitychange", () => {
    window.clearTimeout(session.hideTimer);
    if (document.visibilityState === "visible") return;
    session.hideTimer = window.setTimeout(() => {
      if (document.visibilityState !== "visible" && session.channel) {
        closePeer();
        if (linkedName()) setStatus(DISCONNECT_TEXT);
      }
    }, 15000);
  });
  window.addEventListener("pagehide", () => {
    document.querySelector("[data-testid=link-scan-dialog]")?.close();
    closePeer();
    if (!linkedName()) return;
    try {
      if (localStorage.getItem("routebook-link-keep") === "1") return;
      localStorage.setItem("routebook-link-discard", "1");
    } catch { /* private mode */ }
  });
}

function maybeOfferDesktop() {
  if (!enabled() || !desktopNow() || session.role || linkedName() || session.qrView) return;
  if (sessionStorage.getItem("routebook-link-offered") === "1") return;
  if (guideBlocking()) {
    window.setTimeout(maybeOfferDesktop, 400);
    return;
  }
  sessionStorage.setItem("routebook-link-offered", "1");
  void showDesktopQr().catch((err) => setStatus(err.message || WIFI_TEXT));
}

function boot() {
  paint();
  watchVisibility();
  window.addEventListener("routebook-screen", () => {
    paint();
    // The tab render lands after this event, so paint again once the mount exists.
    requestAnimationFrame(() => paint());
  });
  window.setTimeout(maybeOfferDesktop, 400);
}

if (typeof window !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
}
