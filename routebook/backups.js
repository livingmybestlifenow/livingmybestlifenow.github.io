// Local automatic backups, the 7-day reminder, and encrypted file backups.
// Photos stay out. The passphrase is never stored.

export const AUTO_STORE = "autoSnapshots";
export const SNAPSHOT_KEEP_MS = 30 * 86400000;
export const REMINDER_MS = 7 * 86400000;
export const SNOOZE_MS = 7 * 86400000;
export const PBKDF2_ITERATIONS = 310000;
export const PREF_WHITELIST = [
  "lastVehicleId", "lastPurpose", "lastBackupAt", "lastBackupTripCount", "activeTrip",
  "askCamera", "themeId", "customAccent", "customMode", "customAccent2", "customAngle",
  "guideSeen", "guideBox", "autoSnapshots", "backupSnoozeUntil", "driveAfterTrip",
  "lastImportBatch", "gapDismissed", "yearReadings", "irsRate",
];

const MAGIC = [0x54, 0x4c, 0x47, 0x31];

export function addSnapshotStore(db) {
  if (!db.objectStoreNames.contains(AUTO_STORE)) db.createObjectStore(AUTO_STORE, { keyPath: "id" });
}

export function stripPhotos(entry) {
  if (!entry || typeof entry !== "object") return entry;
  return { ...entry, startPhoto: null, endPhoto: null };
}

export function snapshotPayload(entries, vehicles, purposes, prefs, now = Date.now()) {
  const allow = new Set(PREF_WHITELIST);
  return {
    app: "TripLog Beta",
    kind: "routebook-backup",
    exportedAt: now,
    entries: (entries || []).map(stripPhotos),
    vehicles: vehicles || [],
    purposes: purposes || [],
    prefs: (prefs || []).filter((item) => item && allow.has(item.key)),
  };
}

export function externalBackupReminder({ tripCount, oldestTripAt, lastBackupAt, snoozeUntil, now }) {
  if (!tripCount) return null;
  if (typeof snoozeUntil === "number" && Number.isFinite(snoozeUntil) && now < snoozeUntil) return null;
  const since = typeof lastBackupAt === "number" && Number.isFinite(lastBackupAt) ? lastBackupAt : oldestTripAt;
  if (typeof since !== "number" || !Number.isFinite(since)) return null;
  const days = Math.floor((now - since) / 86400000);
  return days >= 7 ? days : null;
}

export function encryptedSaveLabel(ua = "", platform = "", maxTouch = 0) {
  const ios = /iPad|iPhone|iPod/.test(ua) || (platform === "MacIntel" && maxTouch > 1);
  return ios ? "Save to iCloud Drive" : "Save encrypted backup";
}

export function rowsToPurge(rows, now) {
  const cutoff = now - SNAPSHOT_KEEP_MS;
  return (rows || []).filter((row) => !row || typeof row.at !== "number" || row.at < cutoff).map((row) => row && row.id).filter(Boolean);
}

export async function packPayload(payload) {
  const text = JSON.stringify(payload);
  if (typeof CompressionStream !== "function") return { encoding: "json", bytes: text };
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  const buf = await new Response(stream).arrayBuffer();
  return { encoding: "gzip", bytes: buf };
}

export async function unpackPayload(row) {
  if (!row) throw new Error("That automatic backup is missing.");
  let text = row.bytes;
  if (row.encoding === "gzip") {
    const stream = new Blob([row.bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    text = await new Response(stream).text();
  }
  const payload = JSON.parse(text);
  if (!payload || payload.kind !== "routebook-backup" || !Array.isArray(payload.entries)) {
    throw new Error("That automatic backup could not be read.");
  }
  return payload;
}

async function deriveKey(passphrase, salt) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptBackup(plainBytes, passphrase) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plainBytes);
  const out = new Uint8Array(4 + 16 + 12 + cipher.byteLength);
  out.set(MAGIC, 0);
  out.set(salt, 4);
  out.set(iv, 20);
  out.set(new Uint8Array(cipher), 32);
  return out;
}

export function isEncryptedBackup(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return view.length > 32 && MAGIC.every((byte, i) => view[i] === byte);
}

export async function decryptBackup(fileBytes, passphrase) {
  const view = fileBytes instanceof Uint8Array ? fileBytes : new Uint8Array(fileBytes);
  if (!isEncryptedBackup(view)) throw new Error("That file is not an encrypted TripLog backup.");
  const salt = view.slice(4, 20);
  const iv = view.slice(20, 32);
  const cipher = view.slice(32);
  try {
    const key = await deriveKey(passphrase, salt);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipher);
    return new Uint8Array(plain);
  } catch {
    throw new Error("That passphrase did not unlock this backup.");
  }
}

export function encFilename(now = Date.now()) {
  const date = new Date(now);
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  return `triplog-backup-${day}.enc`;
}

async function readDb(db) {
  const [entries, vehicles, purposes, keys] = await Promise.all([
    db.getAll("entries"), db.getAll("vehicles"), db.getAll("purposes"), db.getAllKeys("prefs"),
  ]);
  const prefs = [];
  for (const key of keys) prefs.push({ key, value: await db.get("prefs", key) });
  return snapshotPayload(entries, vehicles, purposes, prefs);
}

export async function recordAutoSnapshot(db, reason, opts = {}) {
  const flag = await db.get("prefs", "autoSnapshots");
  const enabled = opts.force || flag !== false;
  if (enabled) {
    const payload = await readDb(db);
    const packed = await packPayload(payload);
    const row = {
      id: crypto.randomUUID(),
      at: payload.exportedAt,
      tripCount: payload.entries.length,
      reason: reason || "save",
      encoding: packed.encoding,
      bytes: packed.bytes,
    };
    await db.put(AUTO_STORE, row);
    await purgeAutoSnapshots(db, row.at);
  }
  if (!opts.skipDrive && typeof window !== "undefined" && window.routebookDriveAfterTrip) {
    try { await window.routebookDriveAfterTrip(); } catch { /* drive is optional */ }
  }
  if (typeof window !== "undefined" && window.routebookPaintBackups) window.routebookPaintBackups();
}

export const HIDDEN_GAP_MS = 60 * 60 * 1000;

export function sameLocalDay(a, b) {
  const left = new Date(a);
  const right = new Date(b);
  return left.getFullYear() === right.getFullYear() && left.getMonth() === right.getMonth() && left.getDate() === right.getDate();
}

export function shouldTakeHiddenSnapshot(latestAt, now) {
  if (typeof latestAt !== "number" || !Number.isFinite(latestAt)) return true;
  return now - latestAt >= HIDDEN_GAP_MS;
}

export function hasSnapshotToday(rows, now) {
  return (rows || []).some((row) => row && typeof row.at === "number" && sameLocalDay(row.at, now));
}

export function snapshotDigest(payload) {
  return (payload.entries || [])
    .map((row) => {
      const id = row && row.id ? row.id : "";
      const updated = row && row.updatedAt ? row.updatedAt : 0;
      const start = row && row.startOdometer != null ? row.startOdometer : "";
      const end = row && row.endOdometer != null ? row.endOdometer : "";
      return `${id}:${updated}:${start}:${end}`;
    })
    .sort()
    .join("|");
}

async function latestSnapshot(database) {
  let rows = [];
  try { rows = await database.getAll(AUTO_STORE); } catch { return null; }
  return rows.filter((row) => row && typeof row.at === "number").sort((a, b) => b.at - a.at)[0] || null;
}

export async function maybeDailySnapshot(database, now = Date.now()) {
  const flag = await database.get("prefs", "autoSnapshots");
  if (flag === false) return false;
  const [rows, entries] = await Promise.all([
    database.getAll(AUTO_STORE).catch(() => []),
    database.getAll("entries").catch(() => []),
  ]);
  if (!entries.length || hasSnapshotToday(rows, now)) return false;
  await recordAutoSnapshot(database, "daily", { skipDrive: true });
  return true;
}

export async function maybeHiddenSnapshot(database, now = Date.now()) {
  const flag = await database.get("prefs", "autoSnapshots");
  if (flag === false) return false;
  const latest = await latestSnapshot(database);
  if (!shouldTakeHiddenSnapshot(latest && latest.at, now)) return false;
  const entries = await database.getAll("entries").catch(() => []);
  if (!entries.length) return false;
  if (latest) {
    try {
      const previous = await unpackPayload(latest);
      const current = await readDb(database);
      if (snapshotDigest(previous) === snapshotDigest(current)) return false;
    } catch { /* a copy that cannot be read is replaced by a fresh one */ }
  }
  await recordAutoSnapshot(database, "hidden", { skipDrive: true });
  return true;
}

export async function purgeAutoSnapshots(db, now = Date.now()) {
  let rows = [];
  try { rows = await db.getAll(AUTO_STORE); } catch { return; }
  for (const id of rowsToPurge(rows, now)) await db.delete(AUTO_STORE, id);
}

export async function listAutoSnapshots(db) {
  let rows = [];
  try { rows = await db.getAll(AUTO_STORE); } catch { return []; }
  return rows
    .filter((row) => row && typeof row.at === "number")
    .map((row) => ({ id: row.id, at: row.at, tripCount: row.tripCount || 0, reason: row.reason || "save" }))
    .sort((a, b) => b.at - a.at);
}

async function replaceLog(db, payload) {
  const tx = db.transaction(["entries", "vehicles", "purposes", "prefs"], "readwrite");
  const entries = tx.objectStore("entries");
  const vehicles = tx.objectStore("vehicles");
  const purposes = tx.objectStore("purposes");
  const prefs = tx.objectStore("prefs");
  await entries.clear();
  await vehicles.clear();
  await purposes.clear();
  for (const row of payload.entries || []) await entries.put(stripPhotos(row));
  for (const row of payload.vehicles || []) if (row && row.id) await vehicles.put(row);
  for (const row of payload.purposes || []) if (row && row.id) await purposes.put(row);
  for (const item of payload.prefs || []) {
    if (item && PREF_WHITELIST.includes(item.key)) await prefs.put(item.value, item.key);
  }
  await tx.done;
}

export async function restoreSnapshot(db, id) {
  const row = await db.get(AUTO_STORE, id);
  const payload = await unpackPayload(row);
  await recordAutoSnapshot(db, "restore", { force: true, skipDrive: true });
  await replaceLog(db, payload);
  if (typeof window !== "undefined" && window.routebookReload) await window.routebookReload();
}

function whenDom(fn) {
  if (typeof document === "undefined") return;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn);
  else fn();
}

function dialogShell(title, bodyHtml, actions) {
  const dialog = document.createElement("dialog");
  dialog.className = "w-[min(28rem,calc(100vw-2rem))] rounded-3xl border border-line bg-panel p-5 text-cream";
  dialog.innerHTML = `<h2 class="text-xl font-semibold">${title}</h2><div class="mt-2 leading-relaxed text-mist">${bodyHtml}</div><div class="mt-5 flex flex-col gap-3">${actions}</div>`;
  document.body.appendChild(dialog);
  const close = (value) => { dialog.close(); dialog.remove(); finish(value); };
  let finish = () => {};
  dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(null); });
  dialog.querySelectorAll("button").forEach((button) => button.addEventListener("click", () => close(button.dataset.value || null)));
  dialog.showModal();
  const focus = dialog.querySelector("input, button");
  if (focus) focus.focus();
  return new Promise((resolve) => { finish = resolve; });
}

export function askConfirm(title, body) {
  return dialogShell(title, `<p>${body}</p>`, `<button type="button" class="min-h-12 rounded-2xl bg-amber font-semibold text-ink" data-value="yes">Restore</button><button type="button" class="min-h-12 rounded-2xl border border-line font-semibold" data-value="">Cancel</button>`);
}

export function askPassphrase(title) {
  const dialog = document.createElement("dialog");
  dialog.className = "w-[min(28rem,calc(100vw-2rem))] rounded-3xl border border-line bg-panel p-5 text-cream";
  dialog.innerHTML = `<h2 class="text-xl font-semibold">${title}</h2>
    <p class="mt-2 leading-relaxed text-mist">Your backup is encrypted on this phone before it leaves. Only you can unlock it. A forgotten passphrase means this backup cannot be recovered.</p>
    <label class="mt-4 block text-sm text-mist">Passphrase<input data-pass class="mt-1 min-h-12 w-full rounded-2xl border border-line bg-panel px-3 text-cream" type="password" autocomplete="off"></label>
    <label class="mt-3 block text-sm text-mist">Repeat passphrase<input data-again class="mt-1 min-h-12 w-full rounded-2xl border border-line bg-panel px-3 text-cream" type="password" autocomplete="off"></label>
    <p data-err class="mt-2 text-bad" role="alert" hidden></p>
    <div class="mt-5 flex flex-col gap-3">
      <button type="button" class="min-h-12 rounded-2xl bg-amber font-semibold text-ink" data-go>Continue</button>
      <button type="button" class="min-h-12 rounded-2xl border border-line font-semibold" data-cancel>Cancel</button>
    </div>`;
  document.body.appendChild(dialog);
  const done = (value) => { dialog.close(); dialog.remove(); finish(value); };
  let finish = () => {};
  dialog.addEventListener("cancel", (event) => { event.preventDefault(); done(null); });
  dialog.querySelector("[data-cancel]").addEventListener("click", () => done(null));
  dialog.querySelector("[data-go]").addEventListener("click", () => {
    const pass = dialog.querySelector("[data-pass]").value;
    const again = dialog.querySelector("[data-again]").value;
    const err = dialog.querySelector("[data-err]");
    if (pass.length < 8) { err.hidden = false; err.textContent = "Use at least 8 characters."; return; }
    if (pass !== again) { err.hidden = false; err.textContent = "The two passphrases do not match."; return; }
    done(pass);
  });
  dialog.showModal();
  dialog.querySelector("[data-pass]").focus();
  return new Promise((resolve) => { finish = resolve; });
}

export function askUnlock() {
  const dialog = document.createElement("dialog");
  dialog.className = "w-[min(28rem,calc(100vw-2rem))] rounded-3xl border border-line bg-panel p-5 text-cream";
  dialog.innerHTML = `<h2 class="text-xl font-semibold">Unlock backup</h2>
    <p class="mt-2 leading-relaxed text-mist">Enter the passphrase you chose when this backup was saved. It is not stored on this phone.</p>
    <label class="mt-4 block text-sm text-mist">Passphrase<input data-pass class="mt-1 min-h-12 w-full rounded-2xl border border-line bg-panel px-3 text-cream" type="password" autocomplete="off"></label>
    <div class="mt-5 flex flex-col gap-3">
      <button type="button" class="min-h-12 rounded-2xl bg-amber font-semibold text-ink" data-go>Unlock</button>
      <button type="button" class="min-h-12 rounded-2xl border border-line font-semibold" data-cancel>Cancel</button>
    </div>`;
  document.body.appendChild(dialog);
  const done = (value) => { dialog.close(); dialog.remove(); finish(value); };
  let finish = () => {};
  dialog.addEventListener("cancel", (event) => { event.preventDefault(); done(null); });
  dialog.querySelector("[data-cancel]").addEventListener("click", () => done(null));
  dialog.querySelector("[data-go]").addEventListener("click", () => done(dialog.querySelector("[data-pass]").value));
  dialog.showModal();
  dialog.querySelector("[data-pass]").focus();
  return new Promise((resolve) => { finish = resolve; });
}

function stamp(ms) {
  return new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

async function db() {
  if (typeof window === "undefined" || typeof window.routebookDb !== "function") throw new Error("The log is not open yet.");
  return window.routebookDb();
}

export function canShareFile(file) {
  if (typeof navigator === "undefined" || typeof navigator.canShare !== "function" || !file) return false;
  try { return navigator.canShare({ files: [file] }) === true; } catch { return false; }
}

// Android Chrome will not share application/json. text/plain with a .json
// name still restores. If the browser also rejects that name, use .txt.
export function chooseJsonShareFile(name, text, allow = canShareFile) {
  const jsonName = /\.json$/i.test(name) ? name : `${name}.json`;
  const jsonFile = new File([text], jsonName, { type: "text/plain" });
  if (allow(jsonFile)) return jsonFile;
  const txtFile = new File([text], jsonName.replace(/\.json$/i, ".txt"), { type: "text/plain" });
  if (allow(txtFile)) return txtFile;
  return jsonFile;
}

// Prefer the binary type. Fall back to text/plain with the same .enc name
// when this Chrome build will not share octet-stream.
export function chooseEncShareFile(name, bytes, allow = canShareFile) {
  const binary = new File([bytes], name, { type: "application/octet-stream" });
  if (allow(binary)) return binary;
  const plain = new File([bytes], name, { type: "text/plain" });
  if (allow(plain)) return plain;
  return binary;
}

export function downloadFile(file) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function shareResultMessage(result) {
  if (!result || result.mode === "canceled" || result.mode === "ready") return "";
  if (result.message) return result.message;
  if (result.mode === "shared") return "Backup shared.";
  if (result.mode === "downloaded") return `Saved to your Downloads folder as ${result.name}.`;
  return "Could not share the backup.";
}

export function showBackupNotice(message, action) {
  if (typeof document === "undefined") return;
  let el = document.querySelector("[data-backup-toast]");
  if (!message) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement("div");
    el.dataset.backupToast = "";
    el.dataset.testid = "backup-toast";
    el.setAttribute("role", "status");
    el.className = "backup-toast";
    document.body.appendChild(el);
  }
  el.replaceChildren();
  const text = document.createElement("p");
  text.textContent = message;
  el.appendChild(text);
  if (action && action.label && action.onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.testid = "share-now";
    button.className = "min-h-12 rounded-2xl bg-amber font-semibold text-ink";
    button.textContent = action.label;
    button.addEventListener("click", () => action.onClick());
    el.appendChild(button);
  }
}

// Call this from the tap itself. Do not await IndexedDB or encryption first.
export async function sharePreparedFile(file, deps = {}) {
  const allow = deps.canShare || canShareFile;
  const share = deps.share || ((data) => navigator.share(data));
  const save = deps.download || downloadFile;
  let target = file;
  if (!allow(file)) {
    const plain = new File([file], file.name, { type: "text/plain" });
    if (file.type !== "text/plain" && allow(plain)) target = plain;
  }
  if (allow(target)) {
    try {
      await share({ files: [target], title: target.name });
      return { mode: "shared", name: target.name };
    } catch (err) {
      if (err && err.name === "AbortError") return { mode: "canceled", name: target.name };
      save(target);
      return { mode: "downloaded", name: target.name, message: `Could not open the share sheet. Saved to your Downloads folder as ${target.name}.` };
    }
  }
  save(target);
  return { mode: "downloaded", name: target.name };
}

export async function saveEncryptedFile() {
  const pass = await askPassphrase("Save encrypted backup");
  if (!pass) return null;
  const database = await db();
  const payload = await readDb(database);
  const bytes = await encryptBackup(new TextEncoder().encode(JSON.stringify(payload)), pass);
  const name = encFilename(payload.exportedAt);
  const file = chooseEncShareFile(name, bytes);
  // Encryption used up the tap. The next tap opens the sheet.
  return new Promise((resolve) => {
    showBackupNotice("Encrypted backup is ready. Tap Share now.", {
      label: "Share now",
      onClick: () => {
        sharePreparedFile(file).then(async (result) => {
          if (result.mode === "canceled") {
            showBackupNotice("");
            resolve(null);
            return;
          }
          if (result.mode === "shared" || result.mode === "downloaded") {
            if (window.routebookMarkExternal) await window.routebookMarkExternal();
          }
          showBackupNotice(shareResultMessage(result));
          resolve(result.mode);
        }).catch((err) => {
          const message = err instanceof Error ? err.message : "Could not share the backup.";
          showBackupNotice(message);
          resolve(null);
        });
      },
    });
  });
}

export async function restoreUploadedFile(file) {
  const database = await db();
  const raw = new Uint8Array(await file.arrayBuffer());
  if (isEncryptedBackup(raw) || /\.enc$/i.test(file.name || "")) {
    const pass = await askUnlock();
    if (!pass) return null;
    const plain = await decryptBackup(raw, pass);
    const payload = JSON.parse(new TextDecoder().decode(plain));
    if (!payload || payload.kind !== "routebook-backup") throw new Error("That file is not a TripLog Beta backup.");
    const yes = await askConfirm("Restore this backup?", "Your current log is saved as an automatic backup first. A forgotten passphrase cannot be used later.");
    if (!yes) return null;
    await recordAutoSnapshot(database, "restore", { force: true, skipDrive: true });
    await replaceLog(database, payload);
    if (window.routebookReload) await window.routebookReload();
    if (window.routebookMarkExternal) await window.routebookMarkExternal();
    return `Restored ${payload.entries.length} ${payload.entries.length === 1 ? "trip" : "trips"}.`;
  }
  let payload;
  try { payload = JSON.parse(new TextDecoder().decode(raw)); } catch { throw new Error("That file is not a TripLog Beta backup."); }
  if (typeof window.routebookRestoreJson !== "function") throw new Error("Could not restore that backup.");
  const count = await window.routebookRestoreJson(payload);
  return count ? `Restored ${count} ${count === 1 ? "trip" : "trips"}.` : "That backup is already in this log.";
}

export async function paintBackups() {
  if (typeof document === "undefined" || typeof window.routebookDb !== "function") return;
  let database;
  try { database = await window.routebookDb(); } catch { return; }
  const prefs = {
    last: await database.get("prefs", "lastBackupAt"),
    snooze: await database.get("prefs", "backupSnoozeUntil"),
    auto: await database.get("prefs", "autoSnapshots"),
  };
  const entries = await database.getAll("entries");
  const oldest = entries.reduce((min, row) => typeof row.startTime === "number" && (min == null || row.startTime < min) ? row.startTime : min, null);
  const days = externalBackupReminder({ tripCount: entries.length, oldestTripAt: oldest, lastBackupAt: prefs.last, snoozeUntil: prefs.snooze, now: Date.now() });
  const reminder = document.querySelector("[data-external-reminder]");
  if (reminder) {
    reminder.innerHTML = days == null ? "" : `<section class="rounded-3xl border border-amber/50 bg-panel p-4" data-testid="external-backup-card"><p class="font-semibold">It's been ${days} ${days === 1 ? "day" : "days"} since your last backup</p><div class="mt-3 grid grid-cols-2 gap-2"><button type="button" class="min-h-12 rounded-2xl bg-amber font-semibold text-ink" data-save>Save backup</button><button type="button" class="min-h-12 rounded-2xl border border-line font-semibold" data-snooze>Not now</button></div></section>`;
    const save = reminder.querySelector("[data-save]");
    const snooze = reminder.querySelector("[data-snooze]");
    if (save) save.onclick = () => window.routebookSaveBackup && window.routebookSaveBackup();
    if (snooze) snooze.onclick = async () => {
      await database.put("prefs", Date.now() + SNOOZE_MS, "backupSnoozeUntil");
      paintBackups();
    };
  }
  const mount = document.querySelector("[data-auto-backup-mount]");
  if (!mount) return;
  const rows = await listAutoSnapshots(database);
  const label = encryptedSaveLabel(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);
  const on = prefs.auto !== false;
  mount.innerHTML = `<div class="mt-4 border-t border-line pt-4" data-testid="auto-backups"><h3 class="text-lg font-semibold">Automatic backups</h3><p class="mt-1 text-sm leading-relaxed text-mist">A copy is saved on this phone when a trip ends, and when you save, edit, or delete one. Photos are left out. Copies older than 30 days are removed.</p><button type="button" class="mt-3 min-h-12 w-full rounded-2xl border border-line font-semibold" data-toggle data-testid="auto-backup-toggle">Automatic backups: ${on ? "On" : "Off"}</button><div class="mt-3 flex flex-col gap-2">${rows.length ? rows.map((row) => `<div class="flex items-center justify-between gap-2"><p class="text-sm text-mist">${stamp(row.at)} · ${row.tripCount} ${row.tripCount === 1 ? "trip" : "trips"}</p><button type="button" class="min-h-12 shrink-0 rounded-2xl border border-line px-3 font-semibold" data-restore="${row.id}">Restore</button></div>`).join("") : `<p class="text-sm text-mist">No automatic backups yet.</p>`}</div><button type="button" class="mt-3 min-h-12 w-full rounded-2xl bg-amber font-semibold text-ink" data-enc data-testid="save-encrypted">${label}</button><p class="mt-2 text-sm leading-relaxed text-mist">Your backup is encrypted on this phone before it is saved. Only you can unlock it. On iPhone, choose Save to Files, then iCloud Drive.</p></div>`;
  mount.querySelector("[data-toggle]").onclick = async () => {
    if (on) await database.put("prefs", false, "autoSnapshots");
    else await database.delete("prefs", "autoSnapshots");
    paintBackups();
  };
  mount.querySelector("[data-enc]").onclick = () => saveEncryptedFile().catch((err) => showBackupNotice(err instanceof Error ? err.message : "Could not share the backup."));
  mount.querySelectorAll("[data-restore]").forEach((button) => {
    button.onclick = async () => {
      const yes = await askConfirm("Restore this automatic backup?", "Your current log is saved as a new automatic backup first.");
      if (!yes) return;
      await restoreSnapshot(database, button.dataset.restore);
    };
  });
}

if (typeof window !== "undefined") {
  window.routebookSnapshot = async (reason) => {
    try { await recordAutoSnapshot(await db(), reason); } catch { /* a snapshot must not block the trip */ }
  };
  window.routebookPurgeSnapshots = async () => {
    try { await purgeAutoSnapshots(await db()); } catch { /* store may be opening */ }
  };
  window.routebookRestoreFile = (file) => restoreUploadedFile(file);
  window.routebookPaintBackups = () => { paintBackups(); };
  window.routebookChooseJsonFile = chooseJsonShareFile;
  window.routebookShareFile = sharePreparedFile;
  window.routebookShowBackupNotice = showBackupNotice;
  window.routebookShareMessage = shareResultMessage;
  whenDom(() => {
    const onScreen = () => {
      paintBackups();
      if (window.routebookPrimeBackup) window.routebookPrimeBackup();
      requestAnimationFrame(() => {
        paintBackups();
        if (window.routebookPrimeBackup) window.routebookPrimeBackup();
      });
    };
    window.addEventListener("routebook-screen", onScreen);
    paintBackups();
    if (window.routebookPrimeBackup) window.routebookPrimeBackup();
    db().then((database) => maybeDailySnapshot(database)).catch(() => {});
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "hidden") return;
      db().then((database) => maybeHiddenSnapshot(database)).catch(() => {});
    });
  });
}
