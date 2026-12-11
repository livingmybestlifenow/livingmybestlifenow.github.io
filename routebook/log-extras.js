import { odometerGaps, yearTripMiles, yearOdometerSummary, buildYearReportHtml } from "./capture-policy.js";

const PERSONAL_NOTE = "Miles between logged trips, marked personal.";

function dayLabel(ms) {
  if (typeof ms !== "number") return "the last trip";
  return new Date(ms).toLocaleDateString("en-US", { weekday: "short" });
}

async function database() {
  if (typeof window.routebookDb !== "function") return null;
  return window.routebookDb();
}

async function readPref(key) {
  const db = await database();
  if (!db) return null;
  return db.get("prefs", key);
}

async function writePref(key, value) {
  const db = await database();
  if (!db) return;
  await db.put("prefs", value, key);
  if (typeof window.routebookReload === "function") await window.routebookReload();
}

function panel(html) {
  const el = document.createElement("section");
  el.className = "mx-auto mt-3 w-full max-w-3xl rounded-3xl border border-line bg-panel p-4";
  el.dataset.logExtra = "1";
  el.innerHTML = html;
  return el;
}

async function paintUndo() {
  const screen = document.querySelector("[data-testid=import-screen]");
  const old = document.getElementById("undo-import");
  if (!screen) { old?.remove(); return; }
  const db = await database();
  if (!db) return;
  const batch = await db.get("prefs", "lastImportBatch");
  const entries = await db.getAll("entries");
  const count = batch && batch.id ? entries.filter((entry) => entry && entry.importBatchId === batch.id && (entry.origin === "imported" || entry.startSource === "imported")).length : 0;
  if (!count) { old?.remove(); return; }
  if (old && old.isConnected) return;
  const box = panel(`<h2 class="text-lg font-semibold">Last CSV import</h2><p class="mt-1 text-sm text-mist">${count} imported ${count === 1 ? "trip" : "trips"} can be removed. Logged trips stay.</p><button type="button" class="mt-3 min-h-12 w-full rounded-2xl border border-line font-semibold" data-undo-import>Undo last import</button>`);
  box.id = "undo-import";
  box.querySelector("[data-undo-import]").onclick = async () => {
    if (!window.confirm(`Remove ${count} trip${count === 1 ? "" : "s"} from the last import? Trips you logged yourself stay.`)) return;
    const fresh = await database();
    const current = await fresh.get("prefs", "lastImportBatch");
    const all = await fresh.getAll("entries");
    const gone = all.filter((entry) => entry && current && entry.importBatchId === current.id && (entry.origin === "imported" || entry.startSource === "imported"));
    const tx = fresh.transaction(["entries", "prefs"], "readwrite");
    for (const entry of gone) tx.objectStore("entries").delete(entry.id);
    tx.objectStore("prefs").delete("lastImportBatch");
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
    if (typeof window.routebookReload === "function") await window.routebookReload();
    box.remove();
  };
  const column = screen.querySelector(".flex.flex-col");
  column?.appendChild(box);
}

async function paintGaps() {
  const heading = [...document.querySelectorAll("h2")].find((el) => el.textContent === "Recent shifts");
  if (!heading) return;
  const db = await database();
  if (!db) return;
  const [entries, purposes, dismissed] = await Promise.all([db.getAll("entries"), db.getAll("purposes"), db.get("prefs", "gapDismissed")]);
  const hidden = new Set(Array.isArray(dismissed) ? dismissed : []);
  const gaps = odometerGaps(entries).filter((gap) => !hidden.has(gap.id));
  const wanted = gaps.map((gap) => gap.id).sort().join("|");
  const have = [...document.querySelectorAll("[data-gap-card]")].map((el) => el.dataset.gapCard).sort().join("|");
  if (have === wanted) return;
  document.querySelectorAll("[data-gap-card]").forEach((el) => el.remove());
  for (const gap of gaps) {
    const miles = Math.abs(gap.miles);
    const text = gap.typo
      ? `Odometer on ${gap.vehicleName} goes back ${miles} mi since ${dayLabel(gap.since)}. Possible typo.`
      : `${miles} mi unaccounted for on ${gap.vehicleName} since ${dayLabel(gap.since)}.`;
    const extra = gap.unverified ? " One of these readings is unverified." : "";
    const card = panel(`<p class="text-base" data-testid="odo-gap">${text}${extra}</p><div class="mt-3 flex flex-wrap gap-2">${gap.typo ? "" : `<button type="button" class="min-h-12 rounded-2xl bg-amber px-4 font-semibold text-ink" data-personal>Mark as Personal</button>`}<button type="button" class="min-h-12 rounded-2xl border border-line px-4 font-semibold" data-dismiss>Dismiss</button></div>`);
    card.dataset.gapCard = gap.id;
    card.querySelector("[data-dismiss]")?.addEventListener("click", async () => {
      hidden.add(gap.id);
      await writePref("gapDismissed", [...hidden]);
    });
    card.querySelector("[data-personal]")?.addEventListener("click", async () => {
      const personal = (purposes || []).find((item) => item && item.business === false && /personal/i.test(item.name)) || (purposes || []).find((item) => item && item.business === false);
      const prev = entries.find((item) => item.id === gap.prevId);
      const next = entries.find((item) => item.id === gap.nextId);
      if (!prev || !next) return;
      const start = (prev.endTime || prev.startTime || next.startTime) + 1000;
      const end = Math.max(start + 1000, (next.startTime || start) - 1000);
      await db.put("entries", {
        id: crypto.randomUUID(),
        vehicleId: gap.vehicleId,
        vehicleName: gap.vehicleName,
        purpose: personal ? personal.id : "personal",
        purposeLabel: personal ? personal.name : "Personal",
        purposeBusiness: false,
        startOdometer: gap.from,
        endOdometer: gap.to,
        miles: null,
        startTime: start,
        endTime: end,
        dateOnly: false,
        origin: "added-later",
        startSource: "added-later",
        endSource: "added-later",
        startVerified: false,
        endVerified: false,
        note: PERSONAL_NOTE,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      if (typeof window.routebookReload === "function") await window.routebookReload();
    });
    const block = heading.closest("section") || parent;
    block.parentElement.insertBefore(card, block);
  }
}

async function paintYear() {
  const old = document.getElementById("year-tools");
  const title = [...document.querySelectorAll("h1")].find((el) => el.textContent === "Summary");
  if (!title) { old?.remove(); return; }
  if (old && old.isConnected) return;
  const db = await database();
  if (!db) return;
  const [vehicles, entries, purposes, readings, ratePref] = await Promise.all([
    db.getAll("vehicles"), db.getAll("entries"), db.getAll("purposes"), db.get("prefs", "yearReadings"), db.get("prefs", "irsRate"),
  ]);
  const yearNow = new Date().getFullYear();
  const saved = Array.isArray(readings) ? readings : [];
  const box = panel(`<h2 class="text-lg font-semibold">Year-end</h2><p class="mt-1 text-sm text-mist">Optional odometer readings for a tax year. Nothing is changed on your trips.</p><label class="mt-3 block text-sm text-mist">Year <input data-year class="mt-1 w-full rounded-2xl border border-line bg-panel p-3 text-cream" type="number" min="1990" max="2100" value="${yearNow}"></label><div data-vehicles class="mt-3 flex flex-col gap-3"></div><label class="mt-3 block text-sm text-mist">Report <select data-filter class="mt-1 w-full rounded-2xl border border-line bg-panel p-3 text-cream"><option value="all">All trips</option><option value="vehicle">One vehicle</option><option value="purpose">One purpose</option></select></label><label class="mt-3 block text-sm text-mist">Which <select data-which class="mt-1 w-full rounded-2xl border border-line bg-panel p-3 text-cream"></select></label><label class="mt-3 block text-sm text-mist">IRS rate per business mile <input data-rate class="mt-1 w-full rounded-2xl border border-line bg-panel p-3 text-cream" inputmode="decimal" placeholder="enter current IRS rate" value="${typeof ratePref === "number" ? ratePref : ""}"></label><button type="button" class="mt-3 min-h-12 w-full rounded-2xl bg-amber font-semibold text-ink" data-print>Print year-end report</button><p class="mt-2 text-sm text-mist">Estimate only, not tax advice.</p>`);
  box.id = "year-tools";
  const yearInput = box.querySelector("[data-year]");
  const list = box.querySelector("[data-vehicles]");
  function drawVehicles() {
    const year = Number(yearInput.value);
    list.innerHTML = "";
    for (const vehicle of vehicles || []) {
      const reading = saved.find((item) => item.vehicleId === vehicle.id && item.year === year) || {};
      const stats = yearTripMiles(entries, purposes, vehicle.id, year);
      const summary = yearOdometerSummary({ start: reading.start ?? null, end: reading.end ?? null, businessMiles: stats.business });
      const note = summary.missing === "end" ? "Add an end-of-year reading" : summary.missing === "start" ? "Add a start-of-year reading" : summary.typo ? "End reading is lower than the start" : `${summary.total} mi total · ${summary.personal} personal · ${summary.percent}% business`;
      const row = document.createElement("div");
      row.innerHTML = `<p class="font-semibold">${vehicle.name}</p><p class="text-sm text-mist">${stats.business} business mi logged. ${note}</p><div class="mt-2 grid grid-cols-2 gap-2"><label class="text-sm text-mist">Start <input data-start class="mt-1 w-full rounded-2xl border border-line bg-panel p-3" inputmode="decimal" value="${reading.start ?? ""}"></label><label class="text-sm text-mist">End <input data-end class="mt-1 w-full rounded-2xl border border-line bg-panel p-3" inputmode="decimal" value="${reading.end ?? ""}"></label></div><button type="button" class="mt-2 min-h-12 w-full rounded-2xl border border-line font-semibold" data-save>Save readings</button>`;
      row.querySelector("[data-save]").onclick = async () => {
        const startRaw = row.querySelector("[data-start]").value.trim();
        const endRaw = row.querySelector("[data-end]").value.trim();
        const start = startRaw === "" ? null : Number(startRaw);
        const end = endRaw === "" ? null : Number(endRaw);
        if ((startRaw !== "" && !Number.isFinite(start)) || (endRaw !== "" && !Number.isFinite(end))) return;
        const next = saved.filter((item) => !(item.vehicleId === vehicle.id && item.year === year));
        next.push({ vehicleId: vehicle.id, year, start, end });
        saved.splice(0, saved.length, ...next);
        await writePref("yearReadings", next);
        drawVehicles();
      };
      list.appendChild(row);
    }
  }
  yearInput.addEventListener("change", drawVehicles);
  drawVehicles();
  const filter = box.querySelector("[data-filter]");
  const which = box.querySelector("[data-which]");
  function drawWhich() {
    which.innerHTML = "";
    const mode = filter.value;
    const options = mode === "vehicle" ? (vehicles || []).map((item) => [item.id, item.name]) : mode === "purpose" ? (purposes || []).map((item) => [item.id, item.name]) : [["", "Everything"]];
    for (const [id, name] of options) {
      const option = document.createElement("option");
      option.value = id;
      option.textContent = name;
      which.appendChild(option);
    }
  }
  filter.addEventListener("change", drawWhich);
  drawWhich();
  box.querySelector("[data-print]").onclick = async () => {
    const raw = box.querySelector("[data-rate]").value.trim();
    const rate = raw === "" ? null : Number(raw);
    if (raw !== "" && !Number.isFinite(rate)) return;
    if (rate != null) await writePref("irsRate", rate);
    const year = Number(yearInput.value);
    const html = buildYearReportHtml({
      year,
      entries,
      vehicles,
      purposes,
      readings: saved,
      rate,
      vehicleId: filter.value === "vehicle" ? which.value : "",
      purposeId: filter.value === "purpose" ? which.value : "",
    });
    let mount = document.getElementById("year-report-mount");
    if (!mount) {
      mount = document.createElement("div");
      mount.id = "year-report-mount";
      document.body.appendChild(mount);
    }
    mount.innerHTML = html;
    window.print();
  };
  title.parentElement.insertAdjacentElement("afterend", box);
}

let painting = false;
async function paint() {
  if (painting) return;
  painting = true;
  try {
    await paintUndo();
    await paintGaps();
    await paintYear();
  } finally {
    painting = false;
  }
}

function watch() {
  let timer = 0;
  const run = () => { window.clearTimeout(timer); timer = window.setTimeout(() => { paint().catch(() => {}); }, 50); };
  run();
  window.addEventListener("routebook-screen", run);
  const root = document.getElementById("root");
  if (root) new MutationObserver(run).observe(root, { childList: true, subtree: true });
}

if (typeof document !== "undefined") {
  const style = document.createElement("style");
  style.textContent = `@media print { body * { visibility: hidden; } #year-report, #year-report * { visibility: visible; } #year-report { position: absolute; left: 0; top: 0; width: 100%; background: #fff; color: #111; } #year-report table { width: 100%; border-collapse: collapse; } #year-report td, #year-report th { border: 1px solid #ccc; padding: 4px; text-align: left; } }`;
  document.head.appendChild(style);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", watch);
  else watch();
}

