// Optional Google Drive backup. The Google script loads only after a tap.
// The passphrase stays in memory for this open tab and is never stored.
import { GOOGLE_CLIENT_ID, DRIVE_SCOPE } from "/routebook/google-config.js";
import { encryptBackup, decryptBackup, encFilename, askPassphrase, askUnlock, askConfirm, recordAutoSnapshot, snapshotPayload, PREF_WHITELIST } from "/routebook/backups.js";

const session = { token: "", until: 0, passphrase: "" };

function gis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Google sign-in could not be loaded."));
    document.head.appendChild(script);
  });
}

function tokenValid() {
  return session.token && Date.now() < session.until;
}

async function token() {
  if (tokenValid()) return session.token;
  await gis();
  const access = await new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: DRIVE_SCOPE,
      callback: (resp) => resp && resp.access_token ? resolve(resp) : reject(new Error(resp && resp.error ? resp.error : "Google did not grant access.")),
    });
    client.requestAccessToken();
  });
  session.token = access.access_token;
  session.until = Date.now() + ((access.expires_in || 3600) - 60) * 1000;
  return session.token;
}

async function driveFetch(path, options = {}) {
  const access = await token();
  const response = await fetch(`https://www.googleapis.com${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${access}`, ...(options.headers || {}) },
  });
  if (!response.ok) throw new Error("Google Drive could not finish that request.");
  return response.status === 204 ? null : response.json();
}

async function uploadBytes(bytes, name) {
  const metadata = { name, parents: ["appDataFolder"] };
  const body = new FormData();
  body.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  body.append("file", new Blob([bytes], { type: "application/octet-stream" }));
  await driveFetch("/upload/drive/v3/files?uploadType=multipart", { method: "POST", body });
  const listed = await driveFetch("/drive/v3/files?spaces=appDataFolder&pageSize=100&fields=files(id,name,createdTime)&q=name%20contains%20'triplog-backup-'");
  const cutoff = Date.now() - 30 * 86400000;
  for (const file of listed.files || []) {
    const created = Date.parse(file.createdTime || "");
    if (Number.isFinite(created) && created < cutoff) {
      await driveFetch(`/drive/v3/files/${file.id}`, { method: "DELETE" });
    }
  }
}

async function currentPayload() {
  const database = await window.routebookDb();
  const [entries, vehicles, purposes, keys] = await Promise.all([
    database.getAll("entries"), database.getAll("vehicles"), database.getAll("purposes"), database.getAllKeys("prefs"),
  ]);
  const prefs = [];
  for (const key of keys) prefs.push({ key, value: await database.get("prefs", key) });
  return snapshotPayload(entries, vehicles, purposes, prefs);
}

async function uploadCurrent(passphrase) {
  const payload = await currentPayload();
  const bytes = await encryptBackup(new TextEncoder().encode(JSON.stringify(payload)), passphrase);
  await uploadBytes(bytes, encFilename(payload.exportedAt));
  if (window.routebookMarkExternal) await window.routebookMarkExternal();
}

async function backupNow() {
  const pass = await askPassphrase("Back up to Google Drive");
  if (!pass) return;
  session.passphrase = pass;
  await uploadCurrent(pass);
  paint();
}

async function restoreNow() {
  await gis();
  const listed = await driveFetch("/drive/v3/files?spaces=appDataFolder&pageSize=100&fields=files(id,name,createdTime)&orderBy=createdTime%20desc&q=name%20contains%20'triplog-backup-'");
  const files = listed.files || [];
  if (!files.length) throw new Error("There is no TripLog backup in the private Drive folder yet.");
  const choice = await new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "w-[min(28rem,calc(100vw-2rem))] rounded-3xl border border-line bg-panel p-5 text-cream";
    dialog.innerHTML = `<h2 class="text-xl font-semibold">Restore from Google Drive</h2><div class="mt-3 flex flex-col gap-2">${files.map((file) => `<button type="button" class="min-h-12 rounded-2xl border border-line px-3 text-left font-semibold" data-id="${file.id}">${file.name}</button>`).join("")}<button type="button" class="min-h-12 rounded-2xl border border-line font-semibold" data-cancel>Cancel</button></div>`;
    document.body.appendChild(dialog);
    const close = (value) => { dialog.close(); dialog.remove(); resolve(value); };
    dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(null); });
    dialog.querySelector("[data-cancel]").onclick = () => close(null);
    dialog.querySelectorAll("[data-id]").forEach((button) => { button.onclick = () => close(button.dataset.id); });
    dialog.showModal();
  });
  if (!choice) return;
  const pass = await askUnlock();
  if (!pass) return;
  const access = await token();
  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${choice}?alt=media`, { headers: { Authorization: `Bearer ${access}` } });
  if (!response.ok) throw new Error("That Drive backup could not be downloaded.");
  const plain = await decryptBackup(new Uint8Array(await response.arrayBuffer()), pass);
  const payload = JSON.parse(new TextDecoder().decode(plain));
  const yes = await askConfirm("Restore this Drive backup?", "Your current log is saved as an automatic backup first.");
  if (!yes) return;
  const database = await window.routebookDb();
  await recordAutoSnapshot(database, "restore", { force: true, skipDrive: true });
  const tx = database.transaction(["entries", "vehicles", "purposes", "prefs"], "readwrite");
  await tx.objectStore("entries").clear();
  await tx.objectStore("vehicles").clear();
  await tx.objectStore("purposes").clear();
  for (const row of payload.entries || []) await tx.objectStore("entries").put({ ...row, startPhoto: null, endPhoto: null });
  for (const row of payload.vehicles || []) if (row && row.id) await tx.objectStore("vehicles").put(row);
  for (const row of payload.purposes || []) if (row && row.id) await tx.objectStore("purposes").put(row);
  for (const item of payload.prefs || []) if (item && PREF_WHITELIST.includes(item.key)) await tx.objectStore("prefs").put(item.value, item.key);
  await tx.done;
  if (window.routebookReload) await window.routebookReload();
}

async function paint() {
  const mount = document.querySelector("[data-drive-mount]");
  if (!mount || !GOOGLE_CLIENT_ID) {
    if (mount) mount.innerHTML = "";
    return;
  }
  let on = false;
  try {
    const database = await window.routebookDb();
    on = (await database.get("prefs", "driveAfterTrip")) === true;
  } catch { /* store still opening */ }
  mount.innerHTML = `<div class="mt-4 border-t border-line pt-4" data-testid="drive-backup"><h3 class="text-lg font-semibold">Back up to Google Drive</h3><p class="mt-1 text-sm leading-relaxed text-mist">Your backup is encrypted on this phone before upload. Only you can unlock it. A forgotten passphrase means the cloud backup cannot be recovered.</p><div class="mt-3 flex flex-col gap-2"><button type="button" class="min-h-12 rounded-2xl bg-amber font-semibold text-ink" data-up>Back up to Google Drive</button><button type="button" class="min-h-12 rounded-2xl border border-line font-semibold" data-down>Restore from Google Drive</button><button type="button" class="min-h-12 rounded-2xl border border-line font-semibold" data-auto>Back up to Drive after each trip: ${on ? "On" : "Off"}</button></div><p data-status class="mt-2 text-sm text-mist" role="status"></p></div>`;
  const status = mount.querySelector("[data-status]");
  mount.querySelector("[data-up]").onclick = () => backupNow().then(() => { status.textContent = "Encrypted backup saved in the private Drive folder."; }).catch((err) => { status.textContent = err.message; });
  mount.querySelector("[data-down]").onclick = () => restoreNow().catch((err) => { status.textContent = err.message; });
  mount.querySelector("[data-auto]").onclick = async () => {
    const database = await window.routebookDb();
    if (on) {
      await database.put("prefs", false, "driveAfterTrip");
      session.passphrase = "";
    } else {
      const pass = session.passphrase || await askPassphrase("Back up to Google Drive");
      if (!pass) return;
      session.passphrase = pass;
      await database.put("prefs", true, "driveAfterTrip");
    }
    paint();
  };
}

if (typeof window !== "undefined") {
  window.routebookDriveAfterTrip = async () => {
    if (!GOOGLE_CLIENT_ID || !tokenValid() || !session.passphrase) return;
    const database = await window.routebookDb();
    if ((await database.get("prefs", "driveAfterTrip")) !== true) return;
    await uploadCurrent(session.passphrase);
  };
  const start = () => { paint(); window.addEventListener("routebook-screen", () => paint()); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
}
