// Desktop link. The phone keeps IndexedDB "routebook". A computer keeps a
// separate copy and talks to the phone over an encrypted data channel.
import { RELAY_URL } from "/routebook/sync-config.js";
import { PREF_WHITELIST } from "/routebook/backups.js";
import { stopMediaStream } from "/routebook/capture-policy.js";
import {
  DESKTOP_DB, DISCONNECT_TEXT, WIFI_TEXT, STUN_URL, STORES,
  chunkText, collectChunk, chooseRecord, decodeLink, encodeLink, importLinkKey,
  isDesktopClient, keepPhonePhotos, openMessage, randomKey, randomRoom, recordTime,
  relayWebSocket, sealMessage, shouldDelete, snapshotFrom, stripPhotos, tripsToCsv,
} from "/routebook/sync-protocol.js";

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
  mount.innerHTML = `<section class="mt-4 border-t border-line pt-4" data-testid="link-desktop"><h3 class="text-lg font-semibold">Link a desktop</h3><p class="mt-1 text-sm leading-relaxed text-mist">${desktop ? "Show a QR code on this computer. Scan it with the phone that has the mileage log. Photos stay on the phone." : "Scan the QR code on your computer. The phone keeps the log, and this link updates both sides while both are open. Photos stay on the phone."}</p><button type="button" class="mt-3 min-h-12 w-full rounded-2xl bg-amber font-semibold text-ink" data-open>${desktop ? "Show QR code" : "Scan QR code"}</button><p data-note class="mt-2 text-sm text-mist" role="status"></p></section>`;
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
  return code.createDataURL(6, 0);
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
  stopTimers();
  try { session.channel?.close(); } catch { /* closed */ }
  try { session.pc?.close(); } catch { /* closed */ }
  try { session.ws?.close(); } catch { /* closed */ }
  session.channel = null;
  session.pc = null;
  session.ws = null;
  session.key = null;
  session.role = "";
}

function bindChannel(channel, role, key) {
  session.channel = channel;
  session.role = role;
  session.key = key;
  channel.onmessage = (event) => { void onChannelData(event.data).catch(() => setStatus("A sync message could not be read.")); };
  channel.onclose = () => {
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
}

function wirePeer(pc, ws, role) {
  const pending = [];
  let remote = false;
  const flush = async () => {
    if (!remote) return;
    while (pending.length) {
      const candidate = pending.shift();
      try { await pc.addIceCandidate(candidate); } catch { /* a late candidate can miss */ }
    }
  };
  pc.onicecandidate = (event) => {
    if (!event.candidate || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ t: "ice", candidate: event.candidate.toJSON() }));
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "failed" || pc.connectionState === "disconnected") setStatus(WIFI_TEXT);
  };
  ws.onmessage = async (event) => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (!message) return;
    if (message.t === "offer" && role === "phone") {
      await pc.setRemoteDescription({ type: "offer", sdp: message.sdp });
      remote = true;
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      ws.send(JSON.stringify({ t: "answer", sdp: pc.localDescription.sdp }));
      await flush();
    } else if (message.t === "answer" && role === "desktop") {
      await pc.setRemoteDescription({ type: "answer", sdp: message.sdp });
      remote = true;
      await flush();
    } else if (message.t === "ice" && message.candidate) {
      pending.push(message.candidate);
      await flush();
    }
  };
}

function connectSocket(room, role) {
  const url = relayWebSocket(RELAY_URL, room);
  if (!url) return Promise.reject(new Error("The desktop link is not set up on this copy of TripLog yet."));
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = window.setTimeout(() => { ws.close(); reject(new Error(WIFI_TEXT)); }, 20000);
    ws.onerror = () => { window.clearTimeout(timer); reject(new Error(WIFI_TEXT)); };
    ws.onopen = () => { window.clearTimeout(timer); resolve(ws); };
    ws.onclose = () => {
      if (!session.channel) setStatus(WIFI_TEXT);
    };
    session.ws = ws;
    session.role = role;
  });
}

async function showDesktopQr() {
  closePeer();
  const room = randomRoom();
  const keyBytes = randomKey();
  const text = encodeLink(room, keyBytes);
  const key = await importLinkKey(keyBytes);
  const view = dialogShell("Link a desktop", `<p class="text-sm leading-relaxed text-mist">On the phone, open More, choose Link a desktop, and scan this code. The computer does not keep a second log unless you ask it to.</p><img alt="QR code for the desktop link" class="mx-auto mt-4 w-64 max-w-full bg-white p-2" data-testid="link-qr" src="${qrUrl(text)}"/>`);
  try {
    const ws = await connectSocket(room, "desktop");
    const pc = new RTCPeerConnection(ICE);
    session.pc = pc;
    const channel = pc.createDataChannel("triplog");
    bindChannel(channel, "desktop", key);
    wirePeer(pc, ws, "desktop");
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    ws.send(JSON.stringify({ t: "offer", sdp: pc.localDescription.sdp }));
    view.dialog.addEventListener("close", () => {
      if (!session.channel || session.channel.readyState !== "open") closePeer();
    }, { once: true });
  } catch (err) {
    view.close();
    closePeer();
    throw err;
  }
}

async function scanCode(video) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const detector = typeof BarcodeDetector === "function" ? new BarcodeDetector({ formats: ["qr_code"] }) : null;
  const started = Date.now();
  while (Date.now() - started < 60000) {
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

async function scanFromPhone() {
  let stream = null;
  const view = dialogShell("Scan the desktop code", `<video data-testid="link-scan" class="w-full rounded-2xl bg-black" autoplay playsinline muted></video><p class="mt-2 text-sm text-mist">The camera turns off as soon as the code is read.</p>`);
  const video = view.dialog.querySelector("video");
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
    video.srcObject = stream;
    await video.play();
    const text = await scanCode(video);
    stopMediaStream(stream);
    stream = null;
    view.close();
    await acceptScan(text);
  } catch (err) {
    view.close();
    throw err;
  } finally {
    stopMediaStream(stream);
    if (video) video.srcObject = null;
  }
}

async function acceptScan(text) {
  const decoded = decodeLink(text);
  if (!decoded) throw new Error("That QR code is not a TripLog desktop link.");
  closePeer();
  const key = await importLinkKey(decoded.key);
  const ws = await connectSocket(decoded.room, "phone");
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
    closePeer();
    if (!linkedName()) return;
    try {
      if (localStorage.getItem("routebook-link-keep") === "1") return;
      localStorage.setItem("routebook-link-discard", "1");
    } catch { /* private mode */ }
  });
}

function maybeOfferDesktop() {
  if (!enabled() || !desktopNow() || session.role || linkedName()) return;
  if (sessionStorage.getItem("routebook-link-offered") === "1") return;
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
