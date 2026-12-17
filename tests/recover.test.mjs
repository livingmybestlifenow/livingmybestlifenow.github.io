import assert from "node:assert/strict";
import test from "node:test";
import {
  planCombine, entriesFromCsvText, payloadFromUnknown, sourcesFromLocalStorage,
  missingVehicleSource, formatCoverage, recordStamp,
} from "../routebook/recover.js";
import { hasSnapshotToday, shouldTakeHiddenSnapshot, snapshotDigest, HIDDEN_GAP_MS } from "../routebook/backups.js";

const trip = (id, stamp, extra = {}) => ({
  id,
  vehicleId: "van",
  vehicleName: "Old Van",
  purpose: "amazon",
  purposeLabel: "Amazon",
  startOdometer: 10,
  endOdometer: 20,
  startTime: extra.startTime || stamp,
  updatedAt: stamp,
  createdAt: stamp,
  ...extra,
});

test("combine keeps the newest copy and does not drop current trips", () => {
  const current = {
    entries: [
      trip("a", 500, { note: "current", startPhoto: "pic", startTime: new Date(2026, 0, 2).getTime() }),
      trip("d", 50, { note: "only here", startTime: new Date(2026, 0, 5).getTime() }),
    ],
    vehicles: [{ id: "van", name: "Old Van", createdAt: 1 }],
    purposes: [],
  };
  const sources = [
    {
      id: "safety",
      label: "Safety",
      entries: [trip("a", 800, { note: "newer", startPhoto: null, startTime: new Date(2026, 0, 2).getTime() })],
      vehicles: [],
      purposes: [],
    },
    {
      id: "auto",
      label: "Auto",
      entries: [
        trip("a", 100, { note: "old", startTime: new Date(2026, 0, 2).getTime() }),
        trip("b", 200, { note: "march", startTime: new Date(2026, 2, 2).getTime() }),
      ],
      vehicles: [],
      purposes: [],
    },
    {
      id: "local",
      label: "Browser",
      entries: [trip("c", 900, { note: "may", startTime: new Date(2026, 4, 2).getTime() })],
      vehicles: [],
      purposes: [],
    },
  ];
  const plan = planCombine(current, sources);
  const ids = plan.entries.map((row) => row.id).sort();
  assert.deepEqual(ids, ["a", "b", "c"]);
  const saved = plan.entries.find((row) => row.id === "a");
  assert.equal(saved.note, "newer");
  assert.equal(saved.startPhoto, "pic");
  assert.equal(plan.entries.some((row) => row.id === "d"), false);
  const safety = plan.sources.find((row) => row.id === "safety");
  const auto = plan.sources.find((row) => row.id === "auto");
  const local = plan.sources.find((row) => row.id === "local");
  assert.equal(safety.updated, 1);
  assert.equal(safety.added, 0);
  assert.equal(auto.added, 1);
  assert.equal(auto.skipped, 1);
  assert.equal(local.added, 1);
  assert.equal(plan.totals.added, 2);
  assert.equal(plan.totals.updated, 1);
  assert.match(formatCoverage(auto.from, auto.to), /Mar/);
  assert.match(formatCoverage(local.from, local.to), /May/);
  assert.equal(recordStamp({ id: "x", startOdometer: 1, createdAt: 99, startTime: 10 }), 99);
  assert.equal(recordStamp({ id: "x", startOdometer: 1, updatedAt: 4, createdAt: 99 }), 4);
});

test("an older copy does not replace a newer trip", () => {
  const current = { entries: [trip("a", 900, { note: "live" })], vehicles: [], purposes: [] };
  const plan = planCombine(current, [{ id: "old", label: "Old", entries: [trip("a", 100, { note: "stale" })], vehicles: [], purposes: [] }]);
  assert.equal(plan.entries.length, 0);
  assert.equal(plan.sources[0].skipped, 1);
  assert.equal(plan.sources[0].updated, 0);
  assert.equal(plan.totals.added, 0);
});

test("csv files union by the trip itself and a seventh vehicle is not added", () => {
  const csv = entriesFromCsvText("date,vehicle,start odometer,end odometer,miles,purpose,note\n2026-02-02,Old Van,10,20,,Amazon,from csv\n");
  assert.equal(csv.entries.length, 1);
  const again = entriesFromCsvText("date,vehicle,start odometer,end odometer,miles,purpose,note\n2026-02-02,Old Van,10,20,,Amazon,from csv\n");
  const plan = planCombine({ entries: [], vehicles: [], purposes: [] }, [
    { id: "one", label: "one.csv", ...csv },
    { id: "two", label: "two.csv", ...again },
  ]);
  assert.equal(plan.totals.added, 1);
  assert.equal(plan.sources[1].skipped, 1);
  const vehicles = Array.from({ length: 6 }, (_, index) => ({ id: `v${index}`, name: `Van ${index}`, createdAt: 1 }));
  const crowded = planCombine(
    { entries: [], vehicles, purposes: [] },
    [{ id: "extra", label: "Extra", entries: [trip("new", 5, { vehicleId: "v9" })], vehicles: [{ id: "v9", name: "Ninth", createdAt: 2 }], purposes: [] }],
  );
  assert.equal(crowded.vehicles.length, 0);
  assert.equal(crowded.entries.length, 1);
});

test("leftover browser data and a missing vehicle are recoverable", () => {
  const safety = payloadFromUnknown({
    id: "routebook-v2",
    stores: [{ name: "entries", records: [{ key: "old", value: trip("old", 10, { startTime: new Date(2025, 5, 1).getTime() }) }] }],
  });
  assert.equal(safety.entries[0].id, "old");
  const sources = sourcesFromLocalStorage([
    ["routebook-theme", "\"light\""],
    ["glovejot-export", JSON.stringify({ kind: "routebook-backup", entries: [trip("g", 20)] })],
  ]);
  assert.equal(sources.length, 1);
  assert.equal(sources[0].entries[0].id, "g");
  const missing = missingVehicleSource(
    [trip("a", 1, { vehicleId: "gone", vehicleName: "Old Truck" })],
    [{ id: "van", name: "Old Van", createdAt: 1 }],
  );
  assert.equal(missing.vehicles[0].name, "Old Truck");
  assert.equal(formatCoverage(null, null), "No trip dates");
});

test("a hidden snapshot waits an hour and a daily copy is once per day", () => {
  const now = new Date(2026, 11, 14, 15).getTime();
  assert.equal(shouldTakeHiddenSnapshot(now - HIDDEN_GAP_MS + 1000, now), false);
  assert.equal(shouldTakeHiddenSnapshot(now - HIDDEN_GAP_MS - 1, now), true);
  assert.equal(hasSnapshotToday([{ at: now - 1000 }], now), true);
  assert.equal(hasSnapshotToday([{ at: new Date(2026, 11, 13, 23).getTime() }], now), false);
  const withPhoto = { entries: [{ id: "a", updatedAt: 5, startOdometer: 1, endOdometer: 2, startPhoto: "pic" }] };
  const stripped = { entries: [{ id: "a", updatedAt: 5, startOdometer: 1, endOdometer: 2, startPhoto: null }] };
  assert.equal(snapshotDigest(withPhoto), snapshotDigest(stripped));
});
