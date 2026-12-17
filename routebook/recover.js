// Combine backups, CSVs, and leftover on-device copies. Never deletes a record.
import { entryMatchKey, looksLikeTrip, planCsvImport, purposeLooksBusiness } from "./capture-policy.js";
import { unpackPayload } from "./backups.js";

const NAME_OK = /routebook|glovejot|milezjot|triplog/i;
const SKIP_LOCAL = new Set([
  "routebook-guide-seen", "routebook-theme", "routebook-theme-vars",
  "routebook-link-keep", "routebook-link-discard", "routebook-pairing",
]);
const VEHICLE_LIMIT = 6;

export function recordStamp(row) {
  if (!row) return 0;
  if (typeof row.updatedAt === "number" && Number.isFinite(row.updatedAt)) return row.updatedAt;
  if (typeof row.createdAt === "number" && Number.isFinite(row.createdAt)) return row.createdAt;
  if (typeof row.endTime === "number" && Number.isFinite(row.endTime)) return row.endTime;
  if (typeof row.startTime === "number" && Number.isFinite(row.startTime)) return row.startTime;
  return 0;
}

export function coverageOf(entries) {
  const times = (entries || [])
    .map((row) => row && row.startTime)
    .filter((value) => typeof value === "number" && Number.isFinite(value));
  if (!times.length) return { from: null, to: null };
  return { from: Math.min(...times), to: Math.max(...times) };
}

export function formatCoverage(from, to) {
  if (from == null || to == null) return "No trip dates";
  const fmt = (ms) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  if (from === to) return fmt(from);
  return `${fmt(from)} – ${fmt(to)}`;
}

function matchKey(row) {
  try { return entryMatchKey(row); } catch { return ""; }
}

function notePhotos(bag, id, row) {
  if (!row) return;
  const prev = bag.get(id) || {};
  if (typeof row.startPhoto === "string" && row.startPhoto) prev.startPhoto = row.startPhoto;
  if (typeof row.endPhoto === "string" && row.endPhoto) prev.endPhoto = row.endPhoto;
  bag.set(id, prev);
}

function withPhotos(row, bag) {
  const extra = bag.get(row.id) || {};
  const next = { ...row };
  if (!next.startPhoto && extra.startPhoto) next.startPhoto = extra.startPhoto;
  if (!next.endPhoto && extra.endPhoto) next.endPhoto = extra.endPhoto;
  return next;
}

function normalizeVehicle(row) {
  if (!row || typeof row.id !== "string" || !row.id || typeof row.name !== "string" || !row.name.trim()) return null;
  return { ...row, name: row.name.trim(), createdAt: typeof row.createdAt === "number" ? row.createdAt : 1 };
}

function normalizePurpose(row) {
  if (!row || typeof row.id !== "string" || !row.id || typeof row.name !== "string" || !row.name.trim()) return null;
  return { ...row, name: row.name.trim(), business: row.business === true, hidden: !!row.hidden, createdAt: typeof row.createdAt === "number" ? row.createdAt : 1 };
}

function resolveId(row, keyToId) {
  const key = matchKey(row);
  if (key && keyToId.has(key)) return keyToId.get(key);
  const id = typeof row.id === "string" && row.id ? row.id : `recovered:${key || "row"}`;
  if (key) keyToId.set(key, id);
  return id;
}

// Current records are the base. A source replaces one only when its stamp is newer.
// The same id is never written twice, and records missing from a source stay put.
export function planCombine(current, sources) {
  const entries = (current && current.entries) || [];
  const vehicles = (current && current.vehicles) || [];
  const purposes = (current && current.purposes) || [];
  const keyToId = new Map();
  for (const row of entries) {
    if (row && row.id) {
      const key = matchKey(row);
      if (key) keyToId.set(key, row.id);
    }
  }
  const photos = new Map();
  const winners = new Map();
  const currentIds = new Set();
  for (const row of entries) {
    if (!looksLikeTrip(row)) continue;
    const id = resolveId(row, keyToId);
    currentIds.add(id);
    notePhotos(photos, id, row);
    winners.set(id, { row: { ...row, id }, stamp: recordStamp(row), sourceId: "" });
  }
  const vehicleWinners = new Map();
  for (const row of vehicles) {
    const vehicle = normalizeVehicle(row);
    if (vehicle) vehicleWinners.set(vehicle.id, { row: vehicle, stamp: recordStamp(vehicle), sourceId: "" });
  }
  const purposeWinners = new Map();
  for (const row of purposes) {
    const purpose = normalizePurpose(row);
    if (purpose) purposeWinners.set(purpose.id, { row: purpose, stamp: recordStamp(purpose), sourceId: "" });
  }
  const reports = (sources || []).map((source) => ({
    id: source.id,
    label: source.label,
    ...coverageOf(source.entries),
    added: 0,
    updated: 0,
    skipped: 0,
    vehiclesAdded: 0,
    sample: [],
  }));
  const reportById = new Map(reports.map((report) => [report.id, report]));
  const credit = new Map();

  function give(sourceId, kind) {
    const report = reportById.get(sourceId);
    if (!report) return;
    report[kind] += 1;
  }
  function take(sourceId, kind) {
    const report = reportById.get(sourceId);
    if (report && report[kind] > 0) report[kind] -= 1;
  }

  for (const source of sources || []) {
    const report = reportById.get(source.id);
    for (const raw of source.entries || []) {
      if (!looksLikeTrip(raw)) continue;
      const id = resolveId(raw, keyToId);
      const row = { ...raw, id };
      notePhotos(photos, id, row);
      const stamp = recordStamp(row);
      const prev = winners.get(id);
      if (!prev) {
        winners.set(id, { row, stamp, sourceId: source.id });
        credit.set(id, { sourceId: source.id, kind: "added" });
        give(source.id, "added");
        if (report && report.sample.length < 3) report.sample.push(sampleLabel(row));
        continue;
      }
      if (stamp > prev.stamp) {
        const previousCredit = credit.get(id);
        if (previousCredit) take(previousCredit.sourceId, previousCredit.kind);
        const kind = currentIds.has(id) ? "updated" : "added";
        winners.set(id, { row, stamp, sourceId: source.id });
        credit.set(id, { sourceId: source.id, kind });
        give(source.id, kind);
        if (report && report.sample.length < 3 && kind === "added") report.sample.push(sampleLabel(row));
      } else {
        give(source.id, "skipped");
      }
    }
    for (const raw of source.vehicles || []) {
      const vehicle = normalizeVehicle(raw);
      if (!vehicle) continue;
      const prev = vehicleWinners.get(vehicle.id);
      if (!prev) {
        if (vehicleWinners.size >= VEHICLE_LIMIT) continue;
        vehicleWinners.set(vehicle.id, { row: vehicle, stamp: recordStamp(vehicle), sourceId: source.id });
        if (report) report.vehiclesAdded += 1;
      } else if (recordStamp(vehicle) > prev.stamp) {
        vehicleWinners.set(vehicle.id, { row: vehicle, stamp: recordStamp(vehicle), sourceId: source.id });
      }
    }
    for (const raw of source.purposes || []) {
      const purpose = normalizePurpose(raw);
      if (!purpose) continue;
      const prev = purposeWinners.get(purpose.id);
      if (!prev || recordStamp(purpose) > prev.stamp) {
        purposeWinners.set(purpose.id, { row: purpose, stamp: recordStamp(purpose), sourceId: source.id });
      }
    }
  }

  const entryPuts = [];
  for (const [id, winner] of winners) {
    if (!winner.sourceId) continue;
    entryPuts.push(withPhotos(winner.row, photos));
    void id;
  }
  const vehiclePuts = [];
  for (const winner of vehicleWinners.values()) if (winner.sourceId) vehiclePuts.push(winner.row);
  const purposePuts = [];
  for (const winner of purposeWinners.values()) if (winner.sourceId) purposePuts.push(winner.row);
  const totals = reports.reduce((sum, report) => ({
    added: sum.added + report.added,
    updated: sum.updated + report.updated,
    skipped: sum.skipped + report.skipped,
  }), { added: 0, updated: 0, skipped: 0 });
  return { entries: entryPuts, vehicles: vehiclePuts, purposes: purposePuts, totals, sources: reports };
}

function sampleLabel(row) {
  const when = typeof row.startTime === "number" ? formatCoverage(row.startTime, row.startTime) : "Undated";
  return `${row.vehicleName || "Vehicle"} · ${when}`;
}

export function entriesFromCsvText(text, now = Date.now()) {
  const planned = planCsvImport({ text, entries: [], vehicles: [], purposes: [], now });
  if (!planned.ok) return { error: planned.errors && planned.errors[0] ? planned.errors[0].reason : "That CSV could not be read.", entries: [], vehicles: [], purposes: [] };
  const vehicles = (planned.newVehicles || []).map((row) => ({ id: `csv-vehicle:${row.name.toLocaleLowerCase()}`, name: row.name, createdAt: 1 }));
  const purposes = (planned.newPurposes || []).map((row) => ({
    id: `csv-purpose:${row.name.toLocaleLowerCase()}`,
    name: row.name,
    business: row.business === true || purposeLooksBusiness(row.name),
    hidden: false,
    createdAt: 1,
  }));
  const entries = (planned.rows || []).map((row) => ({
    id: `csv:${row.identity}`,
    vehicleName: row.vehicleName,
    vehicleId: `csv-vehicle:${String(row.vehicleName || "").toLocaleLowerCase()}`,
    purposeLabel: row.purposeName,
    purpose: `csv-purpose:${String(row.purposeName || "").toLocaleLowerCase()}`,
    purposeBusiness: purposeLooksBusiness(row.purposeName),
    note: row.note || "",
    startOdometer: row.startOdometer,
    endOdometer: row.endOdometer,
    miles: row.miles,
    startTime: row.startTime,
    endTime: row.endTime,
    dateOnly: !!row.dateOnly,
    origin: "imported",
    startSource: "imported",
    createdAt: row.startTime || 0,
    updatedAt: row.startTime || 0,
  }));
  return { entries, vehicles, purposes, duplicates: planned.duplicates || 0 };
}

export function payloadFromUnknown(value) {
  if (!value || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    const entries = value.filter(looksLikeTrip);
    return entries.length ? { entries, vehicles: [], purposes: [] } : null;
  }
  if (Array.isArray(value.stores)) {
    const entries = [];
    const vehicles = [];
    const purposes = [];
    for (const store of value.stores) {
      const records = store && Array.isArray(store.records) ? store.records : [];
      for (const record of records) {
        const row = record && record.value !== undefined ? record.value : record;
        if (!row || typeof row !== "object") continue;
        if ((store.name === "entries" || looksLikeTrip(row)) && looksLikeTrip(row)) entries.push(row);
        else if (store.name === "vehicles" || (row.name && row.createdAt && row.business === undefined && row.startOdometer === undefined)) {
          const vehicle = normalizeVehicle(row);
          if (vehicle) vehicles.push(vehicle);
        } else if (store.name === "purposes" || typeof row.business === "boolean") {
          const purpose = normalizePurpose(row);
          if (purpose) purposes.push(purpose);
        }
      }
    }
    if (!entries.length && !vehicles.length && !purposes.length) return null;
    return { entries, vehicles, purposes };
  }
  const entries = Array.isArray(value.entries) ? value.entries.filter(looksLikeTrip) : [];
  const vehicles = Array.isArray(value.vehicles) ? value.vehicles.map(normalizeVehicle).filter(Boolean) : [];
  const purposes = Array.isArray(value.purposes) ? value.purposes.map(normalizePurpose).filter(Boolean) : [];
  if (!entries.length && !vehicles.length && !purposes.length) return null;
  return { entries, vehicles, purposes };
}

export function sourcesFromLocalStorage(pairs) {
  const sources = [];
  for (const [key, raw] of pairs || []) {
    if (!key || SKIP_LOCAL.has(key) || key.startsWith("routebook-weeks")) continue;
    if (!NAME_OK.test(key)) continue;
    let parsed;
    try { parsed = JSON.parse(raw); } catch { continue; }
    const payload = payloadFromUnknown(parsed);
    if (!payload) continue;
    sources.push({ id: `local:${key}`, label: `Saved browser data · ${key}`, ...payload });
  }
  return sources;
}

export function databaseNameLooksLikeLog(name) {
  return typeof name === "string" && NAME_OK.test(name);
}

export function missingVehicleSource(entries, vehicles) {
  const known = new Set((vehicles || []).map((row) => row && row.id));
  const vehiclesOut = [];
  const seen = new Set();
  for (const entry of entries || []) {
    if (!looksLikeTrip(entry) || !entry.vehicleId || known.has(entry.vehicleId) || seen.has(entry.vehicleId)) continue;
    seen.add(entry.vehicleId);
    vehiclesOut.push({ id: entry.vehicleId, name: entry.vehicleName || "Vehicle", createdAt: entry.createdAt || 1 });
  }
  if (!vehiclesOut.length) return null;
  return { id: "orphans:vehicles", label: "Vehicle names on trips that have no vehicle record", entries: [], vehicles: vehiclesOut, purposes: [] };
}

export function photoOrphanSource(entries) {
  const rows = (entries || []).filter((row) => row && !looksLikeTrip(row) && (row.startPhoto || row.endPhoto));
  if (!rows.length) return null;
  return { id: "orphans:photos", label: "Photo records that are not trips", entries: rows.filter((row) => typeof row.id === "string"), vehicles: [], purposes: [] };
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
}

function openReadonly(name) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name);
    req.onerror = () => reject(req.error);
    req.onupgradeneeded = () => { try { req.transaction.abort(); } catch { /* leave an unknown database alone */ } reject(new Error("skip upgrade")); };
    req.onsuccess = () => resolve(req.result);
  });
}

async function readStore(db, name) {
  if (!db.objectStoreNames.contains(name)) return [];
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, "readonly");
    const req = tx.objectStore(name).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function sourcesFromOtherDatabase(info) {
  const db = await openReadonly(info.name);
  try {
    const sources = [];
    const version = info.version ? ` · version ${info.version}` : "";
    const snapshots = await readStore(db, "snapshots");
    for (const row of snapshots) {
      const payload = payloadFromUnknown(row);
      if (!payload) continue;
      const when = typeof row.savedAt === "number" ? row.savedAt : typeof row.at === "number" ? row.at : null;
      sources.push({
        id: `db:${info.name}:${row.id || sources.length}`,
        label: `On-phone copy · ${info.name}${version}${when ? ` · ${formatCoverage(when, when)}` : ""}`,
        ...payload,
      });
    }
    const auto = await readStore(db, "autoSnapshots");
    for (const row of auto) {
      try {
        const payload = await unpackPayload(row);
        sources.push({
          id: `db:${info.name}:auto:${row.id}`,
          label: `Automatic backup in ${info.name}`,
          entries: payload.entries || [],
          vehicles: payload.vehicles || [],
          purposes: payload.purposes || [],
        });
      } catch { /* a copy that cannot be read stays where it is */ }
    }
    const entries = (await readStore(db, "entries")).filter(looksLikeTrip);
    const vehicles = (await readStore(db, "vehicles")).map(normalizeVehicle).filter(Boolean);
    const purposes = (await readStore(db, "purposes")).map(normalizePurpose).filter(Boolean);
    if (entries.length || vehicles.length) {
      sources.push({ id: `db:${info.name}:live`, label: `Other log · ${info.name}${version}`, entries, vehicles, purposes });
    }
    return sources;
  } finally {
    db.close();
  }
}

async function currentDb() {
  if (typeof window.routebookDb !== "function") return null;
  return window.routebookDb();
}

async function gatherSources() {
  const database = await currentDb();
  if (!database) return [];
  const [entries, vehicles, purposes, autos] = await Promise.all([
    database.getAll("entries"),
    database.getAll("vehicles"),
    database.getAll("purposes"),
    database.getAll("autoSnapshots").catch(() => []),
  ]);
  const currentName = database.name || "routebook";
  const sources = [];
  for (const row of autos || []) {
    try {
      const payload = await unpackPayload(row);
      const when = typeof row.at === "number" ? formatCoverage(row.at, row.at) : "";
      sources.push({
        id: `auto:${row.id}`,
        label: `Automatic backup${when ? ` · ${when}` : ""}`,
        entries: payload.entries || [],
        vehicles: payload.vehicles || [],
        purposes: payload.purposes || [],
      });
    } catch { /* skip a snapshot that cannot be read */ }
  }
  if (typeof indexedDB.databases === "function") {
    let listed = [];
    try { listed = await indexedDB.databases(); } catch { listed = []; }
    for (const info of listed) {
      if (!info || !databaseNameLooksLikeLog(info.name) || info.name === currentName) continue;
      try { sources.push(...await sourcesFromOtherDatabase(info)); } catch { /* read only; skip failures */ }
    }
  }
  const pairs = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    pairs.push([key, localStorage.getItem(key)]);
  }
  sources.push(...sourcesFromLocalStorage(pairs));
  const missing = missingVehicleSource(entries, vehicles);
  if (missing) sources.push(missing);
  const photos = photoOrphanSource(entries);
  if (photos) sources.push(photos);
  return { entries, vehicles, purposes, sources: sources.filter((source) => worthShowing(source, entries, vehicles)) };
}

function worthShowing(source, entries, vehicles) {
  if (source.id && source.id.startsWith("orphans:")) return true;
  const ids = new Map((entries || []).filter((row) => row && row.id).map((row) => [row.id, row]));
  const keys = new Map();
  for (const row of entries || []) {
    if (!looksLikeTrip(row)) continue;
    const key = matchKey(row);
    if (key) keys.set(key, row);
  }
  const vehicleIds = new Set((vehicles || []).map((row) => row && row.id));
  for (const row of source.entries || []) {
    if (!looksLikeTrip(row)) continue;
    const existing = (row.id && ids.get(row.id)) || keys.get(matchKey(row));
    if (!existing || recordStamp(row) > recordStamp(existing)) return true;
  }
  for (const row of source.vehicles || []) {
    if (row && row.id && !vehicleIds.has(row.id)) return true;
  }
  return false;
}

function sourceLine(report) {
  const range = formatCoverage(report.from, report.to);
  const vehicles = report.vehiclesAdded ? ` · ${report.vehiclesAdded} vehicle${report.vehiclesAdded === 1 ? "" : "s"}` : "";
  const sample = report.sample && report.sample.length ? `<br><span class="text-mist">${esc(report.sample.join(" · "))}</span>` : "";
  return `<p class="font-semibold">${esc(report.label)}</p><p class="text-sm">Covers ${esc(range)}</p><p class="text-sm">Adds ${report.added} · updates ${report.updated} · ${report.skipped} already in this log${esc(vehicles)}</p>${sample}`;
}

function renderPreview(box, plan) {
  const preview = box.querySelector("[data-preview]");
  if (!plan || !plan.sources.length) {
    preview.innerHTML = `<p class="text-sm text-mist">Nothing selected yet.</p>`;
    return;
  }
  preview.innerHTML = plan.sources.map((report) => `<div class="rounded-2xl border border-line p-3" data-testid="recover-source">${sourceLine(report)}</div>`).join("");
  const totals = box.querySelector("[data-totals]");
  totals.textContent = `Together: add ${plan.totals.added}, update ${plan.totals.updated}, leave ${plan.totals.skipped} as they are. Nothing is deleted.`;
}

async function paintRecover() {
  const heading = [...document.querySelectorAll("h2")].find((el) => el.textContent === "Backup & restore");
  const existing = document.getElementById("recover-card");
  if (!heading) { existing?.remove(); return; }
  if (existing && existing.isConnected) return;
  const section = heading.closest("section") || heading.parentElement;
  const card = document.createElement("section");
  card.id = "recover-card";
  card.dataset.testid = "recover-card";
  card.className = "rounded-3xl border border-line bg-panel p-4";
  card.innerHTML = `<h2 class="text-lg font-semibold">Recover data</h2><p class="mt-1 text-sm leading-relaxed text-mist">Combine backup files, CSVs, automatic copies, and anything left on this phone from an earlier build. The newest copy of each trip is kept. Nothing is deleted.</p><div class="mt-3 flex flex-col gap-2"><button type="button" class="min-h-12 rounded-2xl bg-amber font-semibold text-ink" data-open-recover data-testid="recover-open">Recover data</button><button type="button" class="min-h-12 rounded-2xl border border-line font-semibold" data-download data-testid="download-backup">Download backup</button></div>`;
  card.querySelector("[data-download]").onclick = () => {
    if (window.routebookSaveBackup) window.routebookSaveBackup();
  };
  card.querySelector("[data-open-recover]").onclick = () => openRecover();
  section.parentElement.insertBefore(card, section);
}

let dialogNode = null;

function openRecover() {
  if (dialogNode && dialogNode.isConnected) return;
  const dialog = document.createElement("dialog");
  dialogNode = dialog;
  dialog.dataset.testid = "recover-screen";
  dialog.className = "w-[min(28rem,calc(100vw-1.5rem))] max-h-[90dvh] overflow-auto rounded-3xl border border-line bg-panel p-5 text-cream";
  dialog.innerHTML = `<h2 class="text-xl font-semibold">Recover data</h2><p class="mt-2 text-sm leading-relaxed text-mist">Pick every copy you want. Trips are matched by their id. When two copies exist, the newest one is kept and the rest stay. This list stays on this screen.</p><div class="mt-3 flex flex-col gap-2" data-list></div><label class="mt-3 block text-sm text-mist">Backup files and CSVs<input data-files data-testid="recover-files" class="mt-1 block w-full text-sm" type="file" accept=".json,.csv,.txt,application/json,text/csv" multiple></label><div class="mt-4 flex flex-col gap-2" data-preview data-testid="recover-preview"></div><p class="mt-3 text-sm" data-totals data-testid="recover-totals"></p><p class="mt-2 text-sm" data-summary data-testid="recover-summary"></p><div class="mt-4 flex flex-col gap-2"><button type="button" class="min-h-12 rounded-2xl bg-amber font-semibold text-ink" data-merge data-testid="recover-merge">Merge into this log</button><button type="button" class="min-h-12 rounded-2xl border border-line font-semibold" data-close>Close</button></div>`;
  document.body.appendChild(dialog);
  const state = { device: [], files: [] };
  const selected = new Set();
  const close = () => { dialog.close(); dialog.remove(); if (dialogNode === dialog) dialogNode = null; };
  dialog.querySelector("[data-close]").onclick = close;
  dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(); });
  const refresh = (base) => {
    const chosen = [...state.device, ...state.files].filter((source) => selected.has(source.id));
    const plan = planCombine(base, chosen);
    renderPreview(dialog, plan);
    dialog.querySelector("[data-merge]").onclick = async () => {
      const summary = dialog.querySelector("[data-summary]");
      if (!chosen.length) { summary.textContent = "Select at least one copy."; return; }
      const database = await currentDb();
      if (!database) return;
      const tx = database.transaction(["entries", "vehicles", "purposes"], "readwrite");
      for (const row of plan.entries) tx.objectStore("entries").put(row);
      for (const row of plan.vehicles) tx.objectStore("vehicles").put(row);
      for (const row of plan.purposes) tx.objectStore("purposes").put(row);
      await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
      summary.textContent = `Added ${plan.totals.added}, updated ${plan.totals.updated}, left ${plan.totals.skipped} unchanged. Nothing was deleted.`;
      if (window.routebookReload) await window.routebookReload();
    };
  };
  const drawList = (base) => {
    const list = dialog.querySelector("[data-list]");
    const all = [...state.device, ...state.files];
    if (!all.length) {
      list.innerHTML = `<p class="text-sm text-mist" data-testid="recover-empty">Nothing else was found on this phone. Add backup files or CSVs above.</p>`;
      refresh(base);
      return;
    }
    list.innerHTML = all.map((source) => `<label class="flex min-h-12 items-start gap-2 text-sm"><input type="checkbox" data-id="${esc(source.id)}" ${selected.has(source.id) ? "checked" : ""}/> <span>${esc(source.label)} · ${(source.entries || []).length} trips</span></label>`).join("");
    list.querySelectorAll("input").forEach((input) => {
      input.onchange = () => {
        if (input.checked) selected.add(input.dataset.id);
        else selected.delete(input.dataset.id);
        refresh(base);
      };
    });
    refresh(base);
  };
  dialog.querySelector("[data-files]").onchange = async (event) => {
    const base = dialog._base;
    const files = [...event.target.files];
    for (const file of files) {
      const text = await file.text();
      const id = `file:${file.name}:${state.files.length}`;
      let payload = null;
      if (/\.csv$/i.test(file.name) || /^date,/i.test(text.trim())) payload = entriesFromCsvText(text);
      else {
        try { payload = payloadFromUnknown(JSON.parse(text)); } catch { payload = { error: "That file could not be read." }; }
      }
      if (!payload || payload.error || (!payload.entries && !payload.vehicles)) {
        state.files.push({ id, label: `${file.name} could not be read`, entries: [], vehicles: [], purposes: [] });
      } else {
        state.files.push({ id, label: file.name, entries: payload.entries || [], vehicles: payload.vehicles || [], purposes: payload.purposes || [] });
        selected.add(id);
      }
    }
    drawList(base);
  };
  dialog.showModal();
  gatherSources().then((found) => {
    dialog._base = { entries: found.entries, vehicles: found.vehicles, purposes: found.purposes };
    state.device = found.sources;
    for (const source of found.sources) selected.add(source.id);
    drawList(dialog._base);
  }).catch(() => {
    dialog.querySelector("[data-list]").innerHTML = `<p class="text-sm">The scan could not be finished. Your log was not changed.</p>`;
  });
}

function watch() {
  let timer = 0;
  let painting = false;
  const run = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(async () => {
      if (painting) return;
      painting = true;
      try { await paintRecover(); } finally { painting = false; }
    }, 50);
  };
  run();
  window.addEventListener("routebook-screen", run);
  const root = document.getElementById("root");
  if (root) new MutationObserver(run).observe(root, { childList: true, subtree: true });
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", watch);
  else watch();
}
