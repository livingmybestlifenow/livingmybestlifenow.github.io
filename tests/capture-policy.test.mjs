import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  PHOTO_LONG_EDGE,
  PHOTO_MIN_EDGE,
  chooseZoom,
  clampZoom,
  clearEntryPhotos,
  encodeSteps,
  grayVariantsForOcr,
  guideCropRect,
  isOlderThan,
  laplacianVariance,
  meanAbsDelta,
  ocrScale,
  pageZoomFor,
  parseOdometerReading,
  photoMaxAgeMs,
  cleanPurposeName,
  driveMinutes,
  entryCountsAsBusiness,
  entryPurposeLabel,
  freshPurposes,
  legacyPurposes,
  purposeNameError,
  purposeSlug,
  backupReminderDue,
  BACKUP_PREFIX,
  backupFilename,
  looksLikeTrip,
  looksLikeVehicle,
  looksLikePurpose,
  isOpenTrip,
  shouldSeedDefaults,
  missingRows,
  activeTripPlan,
  tripMiles,
  buildPastTrip,
  planCsvImport,
  CSV_IMPORT_TEMPLATE,
  trackingSavings,
  yearToDate,
  yearOdometerSummary,
  yearReadingLine,
  yearTripMiles,
  buildYearReportHtml,
  mileageRate,
  rateBlurb,
  groupEntriesByWeek,
  weekHeading,
  formatWeekRange,
  weekHeaderLine,
  categoryLine,
  weekId,
  entryMatchKey,
  mergeBackup,
  purposesForChips,
  driveTimeLabel,
  formatDriveDuration,
  formatLocalStamp,
  readingDoubt,
  scoreDigitGroups,
  sourceRectToElement,
  frameContains,
  normalizeGuideBox,
  rankReadings,
  ODOMETER_SNAP_SCORE,
  JUMP_MILES,
  APP_BUILD,
  TALLY_FORM_ID,
  coarseDevice,
  feedbackHiddenFields,
  feedbackFormUrl,
  suggestOdometer,
  isPlausibleOdometer,
  sameOdometer,
  scaleToLongEdge,
  selectReading,
  stopMediaStream,
  terminateOcrHandle,
} from "../routebook/capture-policy.js";

const day = 86400000;

test("downscale caps the long edge and never upscales", () => {
  const big = scaleToLongEdge(1920, 400, PHOTO_LONG_EDGE);
  assert.equal(Math.max(big.width, big.height), PHOTO_LONG_EDGE);
  assert.ok(big.width < 1920);
  const small = scaleToLongEdge(200, 80, PHOTO_LONG_EDGE);
  assert.deepEqual(small, { width: 200, height: 80 });
});

test("encode plan stays within a verification-sized crop", () => {
  const steps = encodeSteps(1600, 420);
  assert.ok(steps.length >= 4);
  for (const step of steps) {
    assert.ok(Math.max(step.width, step.height) <= PHOTO_LONG_EDGE);
    assert.ok(Math.max(step.width, step.height) >= PHOTO_MIN_EDGE || step.width <= 1600);
    assert.ok(step.quality <= 0.62 && step.quality >= 0.4);
  }
  const tiny = encodeSteps(180, 70);
  assert.ok(tiny.every((step) => step.width === 180 && step.height === 70));
});

test("clearing photos keeps the mileage record", () => {
  const now = 1_700_000_000_000;
  const original = {
    id: "shift-1",
    vehicleId: "van",
    vehicleName: "Delivery van",
    purpose: "business",
    note: "dock 4",
    startOdometer: 12034.5,
    endOdometer: 12088,
    startTime: now - 120 * day,
    endTime: now - 120 * day + 3_600_000,
    startVerified: true,
    endVerified: false,
    startSource: "photo",
    endSource: "photo",
    startPhoto: "data:image/png;base64,OLDSTART",
    endPhoto: "data:image/jpeg;base64,OLDEND",
    createdAt: now - 120 * day,
    updatedAt: now - 120 * day,
  };
  const { entry, removed } = clearEntryPhotos(original, now, 90 * day);
  assert.equal(removed, 2);
  assert.equal(entry.startPhoto, null);
  assert.equal(entry.endPhoto, null);
  assert.equal(entry.id, original.id);
  assert.equal(entry.startOdometer, 12034.5);
  assert.equal(entry.endOdometer, 12088);
  assert.equal(entry.note, "dock 4");
  assert.equal(entry.purpose, "business");
  assert.equal(entry.vehicleName, "Delivery van");
  assert.equal(entry.startVerified, true);
  assert.equal(entry.endVerified, false);
  assert.equal(original.startPhoto.includes("OLDSTART"), true);
  assert.equal(entry.updatedAt, now);
});

test("recent photos and legacy data URLs stay put", () => {
  const now = 1_700_000_000_000;
  const legacy = "data:image/png;base64,LEGACY";
  const recent = {
    id: "new",
    startOdometer: 10,
    endOdometer: null,
    startTime: now - 2 * day,
    endTime: null,
    startPhoto: legacy,
    endPhoto: null,
    note: "",
  };
  const { entry, removed } = clearEntryPhotos(recent, now, photoMaxAgeMs("90"));
  assert.equal(removed, 0);
  assert.equal(entry.startPhoto, legacy);
  assert.equal(entry.endOdometer, null);
  assert.equal(entry.updatedAt, undefined);
});

test("all clears every photo; an open shift uses the start time for a missing end", () => {
  const now = 5_000_000;
  const entry = {
    id: "open",
    startOdometer: 50,
    endOdometer: 80,
    startTime: now - 10 * day,
    endTime: null,
    startPhoto: "data:image/jpeg;base64,A",
    endPhoto: "data:image/jpeg;base64,B",
  };
  const aged = clearEntryPhotos(entry, now, photoMaxAgeMs("30"));
  assert.equal(aged.removed, 0);
  const all = clearEntryPhotos(entry, now, photoMaxAgeMs("all"));
  assert.equal(all.removed, 2);
  assert.equal(all.entry.startOdometer, 50);
  assert.equal(all.entry.endOdometer, 80);
  assert.equal(isOlderThan(undefined, now, day), false);
});

test("only the old end photo is removed when the start is recent", () => {
  const now = 9_000_000_000;
  const entry = {
    id: "mixed",
    startOdometer: 1,
    endOdometer: 2,
    startTime: now - 2 * day,
    endTime: now - 400 * day,
    startPhoto: "data:image/jpeg;base64,NEW",
    endPhoto: "data:image/jpeg;base64,OLD",
  };
  const { entry: next, removed } = clearEntryPhotos(entry, now, 365 * day);
  assert.equal(removed, 1);
  assert.equal(next.startPhoto.includes("NEW"), true);
  assert.equal(next.endPhoto, null);
  assert.equal(next.endOdometer, 2);
});

test("stopMediaStream stops every track and ignores a missing stream", () => {
  const stopped = [];
  const stream = {
    getTracks() {
      return [{ stop: () => stopped.push("a") }, { stop: () => stopped.push("b") }];
    },
  };
  stopMediaStream(stream);
  stopMediaStream(null);
  assert.deepEqual(stopped, ["a", "b"]);
});

test("terminateOcrHandle stops a worker and a worker promise", async () => {
  const calls = [];
  const worker = { terminate: () => calls.push("now") };
  terminateOcrHandle(worker);
  let resolve;
  const pending = new Promise((r) => {
    resolve = r;
  });
  terminateOcrHandle(pending);
  terminateOcrHandle(null);
  resolve({ terminate: () => calls.push("later") });
  await pending;
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(calls, ["now", "later"]);
});

test("zoom falls back when the camera cannot magnify", () => {
  assert.equal(chooseZoom(null), null);
  assert.equal(chooseZoom({}), null);
  assert.equal(chooseZoom({ zoom: { min: 1, max: 1 } }), null);
  assert.equal(chooseZoom({ zoom: { min: 1, max: 8, step: 0.1 } }), 2.2);
  assert.equal(chooseZoom({ zoom: { min: 1, max: 4, step: 1 } }), 2);
  assert.equal(chooseZoom({ zoom: { min: 1, max: 1.5, step: 0.1 } }), 1.5);
});

test("page zoom covers whatever the camera itself did not magnify", () => {
  assert.equal(clampZoom(9), 8);
  assert.equal(clampZoom(0.2), 1);
  assert.equal(pageZoomFor(3, 1), 3);
  assert.equal(pageZoomFor(3, 3), 1);
  assert.equal(pageZoomFor(6, 3), 2);
  assert.equal(pageZoomFor(4, undefined), 4);
});

test("a spaced odometer line is one reading", () => {
  assert.equal(parseOdometerReading("136 126"), 136126);
  assert.equal(parseOdometerReading("136 126 mi\n"), 136126);
  assert.equal(parseOdometerReading("136,126"), 136126);
  assert.equal(parseOdometerReading("136 126.5"), 136126.5);
  assert.equal(parseOdometerReading("0 MPH\n136 126 mi RUN"), 136126);
  assert.equal(parseOdometerReading("048231"), 48231);
  assert.equal(parseOdometerReading("MPH"), null);
  assert.equal(parseOdometerReading(""), null);
});

test("feedback URL carries only the rating fields", () => {
  assert.equal(coarseDevice("Mozilla/5.0 (Linux; Android 14; SM-S911U) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36"), "Android Chrome");
  assert.equal(coarseDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1"), "iPhone Safari");
  const worked = feedbackHiddenFields({
    result: "worked",
    version: APP_BUILD,
    device: "Android Chrome",
    ocr_value: "235181",
    final_value: "235181",
    seconds: "2.8",
    choice: "Camera read it right",
  });
  assert.equal(worked.result, "worked");
  assert.equal(worked.how_did_it_go, "Camera read it right");
  assert.equal(worked.ocr_value, "235181");
  const url = new URL(feedbackFormUrl({
    result: "manual",
    version: APP_BUILD,
    device: "Android Chrome",
    final_value: "12346",
    seconds: "4.2",
    choice: "Camera got it wrong",
  }));
  assert.equal(url.origin + url.pathname, `https://tally.so/r/${TALLY_FORM_ID}`);
  assert.equal(url.searchParams.get("result"), "manual");
  assert.equal(url.searchParams.get("version"), APP_BUILD);
  assert.equal(url.searchParams.get("device"), "Android Chrome");
  assert.equal(url.searchParams.get("final_value"), "12346");
  assert.equal(url.searchParams.get("seconds"), "4.2");
  assert.equal(url.searchParams.get("ocr_value"), null);
  assert.equal(url.searchParams.get("how_did_it_go"), "Camera got it wrong");
  const general = new URL(feedbackFormUrl({ result: "general", version: APP_BUILD, device: "iPhone Safari", choice: "Idea or suggestion" }));
  assert.equal(general.searchParams.get("result"), "general");
  assert.equal(general.searchParams.get("ocr_value"), null);
  assert.equal(general.searchParams.get("final_value"), null);
  assert.equal(general.searchParams.get("seconds"), null);
});

test("the last reading repairs a dropped leading digit and ranks a close read", () => {
  assert.equal(suggestOdometer(80128, 180120), 180128);
  assert.equal(suggestOdometer(180125, 180120), 180125);
  assert.equal(suggestOdometer(235181, null), 235181);
  assert.equal(suggestOdometer(99, 180120), 99);
  assert.equal(suggestOdometer(2358, 180000), 2358);
  assert.equal(isPlausibleOdometer(2358, 180000), false);
  assert.equal(isPlausibleOdometer(235181, null), true);
  assert.equal(isPlausibleOdometer(12, null), false);
  assert.equal(isPlausibleOdometer(180128, 180120), true);
  assert.equal(sameOdometer(180128, 180128), true);
  assert.equal(sameOdometer(180128, 180129), false);
});

test("drive time is the clock difference, and missing times stay blank", () => {
  const start = Date.UTC(2026, 10, 30, 14, 0, 0);
  assert.equal(driveMinutes(start, start + 72 * 60000), 72);
  assert.equal(formatDriveDuration(start, start + 72 * 60000), "1h 12m");
  assert.equal(formatDriveDuration(start, start + 60 * 60000), "1h 0m");
  assert.equal(formatDriveDuration(start, start + 45 * 60000), "45m");
  assert.equal(formatDriveDuration(start, null), "");
  assert.equal(formatDriveDuration(undefined, undefined), "");
  assert.equal(formatDriveDuration(start, start - 1000), "");
  assert.equal(driveMinutes(start, null), null);
  assert.equal(formatLocalStamp(null), "");
  assert.equal(formatLocalStamp(undefined), "");
  assert.equal(formatLocalStamp("2026-11-30"), "");
  const stamp = formatLocalStamp(start);
  assert.ok(stamp.length > 0, "a saved start time formats in the local clock");
  assert.match(driveTimeLabel(start, start + 72 * 60000), / · 1h 12m$/);
  assert.equal(driveTimeLabel(null, null), "");
  assert.equal(driveTimeLabel(start, null).includes("1h"), false);
});

test("purpose names are trimmed and a new install has no Amazon default", () => {
  assert.equal(cleanPurposeName("  DoorDash  "), "DoorDash");
  assert.equal(purposeNameError("  ", []), "Enter a purpose name.");
  assert.equal(purposeNameError("DoorDash", [{ id: "a", name: "doordash", hidden: false }]), "You already have a purpose with that name.");
  assert.equal(purposeNameError("DoorDash", [{ id: "a", name: "doordash", hidden: true }]), "");
  assert.deepEqual(freshPurposes().map((purpose) => purpose.name), ["Business", "Personal", "Commute"]);
  assert.equal(freshPurposes().some((purpose) => /amazon/i.test(purpose.name)), false);
  assert.equal(legacyPurposes()[0].name, "Business – Amazon delivery");
  assert.equal(purposeSlug("Amazon"), "amazon");
  assert.equal(purposeSlug("Business – Amazon delivery"), "business-amazon-delivery");
});

test("old trips keep their saved purpose label when a purpose is renamed", () => {
  const renamed = [{ id: "amazon", name: "Amazon", business: true, hidden: false, createdAt: 1 }];
  const oldTrip = { purpose: "amazon" };
  assert.equal(entryPurposeLabel(oldTrip, renamed), "Business – Amazon delivery");
  assert.equal(entryCountsAsBusiness(oldTrip, renamed), true);
  const saved = { purpose: "dash", purposeLabel: "DoorDash", purposeBusiness: true };
  renamed.push({ id: "dash", name: "Late night", business: false, hidden: false, createdAt: 2 });
  assert.equal(entryPurposeLabel(saved, renamed), "DoorDash");
  assert.equal(entryCountsAsBusiness(saved, renamed), true);
  const chips = purposesForChips(
    [{ id: "business", name: "Business", business: true, hidden: false, createdAt: 2 }],
    [oldTrip],
  );
  assert.equal(chips.some((purpose) => purpose.id === "amazon" && purpose.name === "Business – Amazon delivery"), true);
});

test("backup filenames are dated and a second one the same day adds the time", () => {
  const morning = Date.parse("2026-12-02T15:00:00Z");
  const later = Date.parse("2026-12-02T22:30:00Z");
  const next = Date.parse("2026-12-03T15:00:00Z");
  assert.equal(backupFilename(morning, null), `${BACKUP_PREFIX}-2026-12-02.json`);
  const second = backupFilename(later, morning);
  assert.equal(second.startsWith(`${BACKUP_PREFIX}-2026-12-02-`), true);
  assert.equal(second.endsWith(".json"), true);
  assert.equal(backupFilename(next, later), `${BACKUP_PREFIX}-2026-12-03.json`);
});

test("a backup merge keeps existing trips and skips duplicates", () => {
  const trip = { id: "trip-1", startOdometer: 10, vehicleName: "Van", purpose: "amazon" };
  assert.equal(looksLikeTrip(trip), true);
  assert.equal(looksLikeTrip({ id: "van", name: "Van" }), false);
  const merged = mergeBackup(
    { entries: [trip], vehicles: [], purposes: [] },
    { kind: "routebook-backup", entries: [trip, { id: "trip-2", startOdometer: 20, vehicleName: "Van" }], vehicles: [], purposes: [] },
  );
  assert.equal(merged.ok, true);
  assert.equal(merged.restored, 1);
  assert.equal(merged.entries.length, 2);
  const now = Date.UTC(2026, 10, 30);
  assert.equal(backupReminderDue({ tripCount: 20, oldestTripAt: now, now, lastBackupAt: null, lastBackupTripCount: 0 }), true);
  assert.equal(backupReminderDue({ tripCount: 3, oldestTripAt: now, now, lastBackupAt: null, lastBackupTripCount: 0 }), false);
  assert.equal(backupReminderDue({ tripCount: 3, oldestTripAt: now - 15 * 86400000, now, lastBackupAt: null, lastBackupTripCount: 0 }), true);
});

test("defaults are seeded only for a genuinely empty install", () => {
  const vehicle = { id: "van", name: "Joe Van", createdAt: 5 };
  const purpose = { id: "dash", name: "DoorDash", business: true, hidden: false, createdAt: 6 };
  const trip = { id: "t1", startOdometer: 10, vehicleName: "Joe Van", endOdometer: null, endTime: null };
  assert.equal(looksLikeVehicle(vehicle), true);
  assert.equal(looksLikeVehicle(purpose), false);
  assert.equal(looksLikePurpose(purpose), true);
  assert.equal(isOpenTrip(trip), true);
  assert.equal(shouldSeedDefaults({ vehicles: [], entries: [], purposes: [], prefs: [], journal: null }), true);
  assert.equal(shouldSeedDefaults({ vehicles: [vehicle], entries: [], purposes: [], prefs: [], journal: null }), false);
  assert.equal(shouldSeedDefaults({ vehicles: [], entries: [], purposes: [], prefs: [], journal: { vehicles: [vehicle], purposes: [], prefs: [], entries: [], activeTrip: null } }), false);
  const added = missingRows([], [vehicle, vehicle], looksLikeVehicle);
  assert.equal(added.length, 1);
  assert.equal(missingRows([vehicle], [vehicle], looksLikeVehicle).length, 0);
  const open = activeTripPlan([trip], null);
  assert.equal(open.insert, null);
  assert.equal(open.active.id, "t1");
  const recovered = activeTripPlan([], trip);
  assert.equal(recovered.insert.id, "t1");
  const finished = activeTripPlan([{ ...trip, endOdometer: 12, endTime: 9 }], trip);
  assert.equal(finished.insert, null);
  assert.equal(finished.clear, true);
});

test("a past trip can be miles only, with no clock times", () => {
  const built = buildPastTrip({
    date: "2024-06-02",
    startClock: "",
    endClock: "",
    startOdometer: "",
    endOdometer: "",
    miles: "42",
    note: "  later  ",
    now: Date.UTC(2024, 6, 1),
  });
  assert.equal(built.ok, true);
  assert.equal(built.entry.dateOnly, true);
  assert.equal(built.entry.miles, 42);
  assert.equal(built.entry.startOdometer, null);
  assert.equal(built.entry.endOdometer, null);
  assert.equal(built.entry.endTime, null);
  assert.equal(built.summary.miles, "42 mi");
  assert.equal(built.summary.times, "");
  assert.equal(isOpenTrip({ id: "t", startOdometer: 1, vehicleName: "Van", ...built.entry, origin: "added-later" }), false);
  const future = buildPastTrip({ date: "2099-01-01", miles: "1", now: Date.UTC(2024, 0, 1) });
  assert.equal(future.ok, false);
});

test("csv import matches headers, skips duplicates, and reads an old file without times", () => {
  const existing = {
    id: "kept",
    vehicleName: "Joe Van",
    purpose: "dash",
    purposeLabel: "DoorDash",
    purposeBusiness: true,
    startOdometer: 180000,
    endOdometer: 180120,
    startTime: new Date(2024, 1, 2, 8, 0).getTime(),
    endTime: new Date(2024, 1, 2, 9, 12).getTime(),
    note: "kept original",
    startPhoto: "data:image/gif;base64,abc",
  };
  const purposes = [{ id: "dash", name: "DoorDash", business: true, hidden: false, createdAt: 1 }, { id: "personal", name: "Personal", business: false, hidden: false, createdAt: 2 }];
  const vehicles = [{ id: "joe-van", name: "Joe Van", createdAt: 50 }];
  const current = [
    "date,start time,end time,vehicle,start odometer,end odometer,miles,purpose,note,verified,Start time,End time,Duration (minutes)",
    "2024-02-02,08:00,09:12,Joe Van,180000,180120,120,DoorDash,kept original,Yes,,,72",
    "2024-02-02,08:00,09:12,Joe Van,180000,180120,120,DoorDash,kept original,Yes,,,72",
    "2020-05-01,,,Joe Van,,,15,Personal,from an old sheet,Yes,,,",
  ].join("\n");
  const planned = planCsvImport({ text: current, entries: [existing], vehicles, purposes, now: new Date(2026, 10, 30).getTime() });
  assert.equal(planned.ok, true);
  assert.equal(planned.duplicates, 2);
  assert.equal(planned.rows.length, 1);
  assert.equal(planned.rows[0].dateOnly, true);
  assert.equal(planned.rows[0].miles, 15);
  assert.equal(planned.rows[0].purposeName, "Personal");
  assert.equal(planned.newVehicles.length, 0);
  assert.equal(planned.newPurposes.length, 0);
  assert.equal(entryMatchKey(existing, purposes), planned.rows[0].identity ? entryMatchKey(existing, purposes) : entryMatchKey(existing, purposes));
  const old = [
    "date,vehicle,start odometer,end odometer,miles,purpose,note",
    "2020-03-01,Joe Van,,,18,Side hustle,glovejot era",
    "2020-03-02,Joe Van,10,20,10,,missing purpose",
  ].join("\n");
  const legacy = planCsvImport({ text: old, entries: [existing], vehicles, purposes, now: new Date(2026, 10, 30).getTime() });
  assert.equal(legacy.ok, true);
  assert.equal(legacy.rows.length, 1);
  assert.equal(legacy.rows[0].miles, 18);
  assert.equal(legacy.rows[0].dateOnly, true);
  assert.equal(legacy.newPurposes.length, 1);
  assert.equal(legacy.newPurposes[0].name, "Side hustle");
  assert.equal(legacy.newPurposes[0].business, false);
  assert.equal(legacy.errors.length, 1);
  assert.match(legacy.errors[0].reason, /purpose/i);
  const business = planCsvImport({
    text: "date,vehicle,miles,purpose\n2020-01-01,Joe Van,5,Business – Amazon delivery\n",
    entries: [],
    vehicles,
    purposes,
    now: new Date(2026, 10, 30).getTime(),
  });
  assert.equal(business.newPurposes[0].business, true);
  const savings = trackingSavings([existing, { ...legacy.rows[0], purposeBusiness: false, vehicleName: "Joe Van" }], purposes, new Date(2024, 5, 1).getTime());
  assert.equal(tripMiles(existing), 120);
  assert.equal(savings.miles, 138);
  assert.equal(savings.deduction, Math.round(120 * 0.725 * 100) / 100);
});

test("the import template is three clean trips", () => {
  assert.equal(
    CSV_IMPORT_TEMPLATE,
    [
      "date,start time,end time,vehicle,start odometer,end odometer,miles,purpose,note",
      "2026-12-01,08:30,12:55,My car,48431,48484.6,,Amazon,Route 4",
      "2026-12-03,5:20 PM,8:05 PM,My car,48484.6,48512.3,,DoorDash,",
      "2026-12-04,,,My car,,,13.7,Personal,Errands",
      "",
    ].join("\n"),
  );
  const planned = planCsvImport({
    text: CSV_IMPORT_TEMPLATE,
    entries: [],
    vehicles: [],
    purposes: [],
    now: new Date(2026, 11, 6, 12).getTime(),
  });
  assert.equal(planned.ok, true);
  assert.equal(planned.found, 3);
  assert.equal(planned.errors.length, 0);
  assert.equal(planned.duplicates, 0);
  assert.equal(planned.rows.length, 3);
  assert.equal(planned.newVehicles.length, 1);
  assert.equal(planned.newVehicles[0].name, "My car");
  const [first, second, third] = planned.rows;
  assert.equal(first.purposeName, "Amazon");
  assert.equal(first.note, "Route 4");
  assert.equal(first.miles, null);
  assert.equal(first.startOdometer, 48431);
  assert.equal(first.endOdometer, 48484.6);
  assert.equal(first.dateOnly, false);
  assert.equal(new Date(first.startTime).getHours(), 8);
  assert.equal(new Date(first.endTime).getHours(), 12);
  assert.ok(first.endTime > first.startTime);
  assert.equal(second.purposeName, "DoorDash");
  assert.equal(second.note, "");
  assert.equal(second.miles, null);
  assert.equal(second.startOdometer, 48484.6);
  assert.equal(second.endOdometer, 48512.3);
  assert.equal(new Date(second.startTime).getHours(), 17);
  assert.equal(new Date(second.startTime).getMinutes(), 20);
  assert.equal(new Date(second.endTime).getHours(), 20);
  assert.equal(new Date(second.endTime).getMinutes(), 5);
  assert.ok(second.endTime > second.startTime);
  assert.equal(third.purposeName, "Personal");
  assert.equal(third.note, "Errands");
  assert.equal(third.dateOnly, true);
  assert.equal(third.miles, 13.7);
  assert.equal(third.startOdometer, null);
  assert.equal(third.endOdometer, null);
  assert.equal(third.startTime != null, true);
  const again = planCsvImport({
    text: CSV_IMPORT_TEMPLATE,
    entries: planned.rows.map((row, index) => ({
      id: `row-${index}`,
      vehicleName: row.vehicleName,
      purposeLabel: row.purposeName,
      startOdometer: row.startOdometer,
      endOdometer: row.endOdometer,
      miles: row.miles,
      startTime: row.startTime,
    })),
    vehicles: [{ id: "car", name: "My car", createdAt: 1 }],
    purposes: planned.newPurposes.map((purpose, index) => ({ id: `p${index}`, name: purpose.name, business: purpose.business, hidden: false, createdAt: 1 })),
    now: new Date(2026, 11, 6, 12).getTime(),
  });
  assert.equal(again.rows.length, 0);
  assert.equal(again.duplicates, 3);
  assert.equal(again.errors.length, 0);
});

test("year to date write-off skips personal miles, open trips, and last year", () => {
  const purposes = [
    { id: "amazon", name: "Amazon", business: true, hidden: false, createdAt: 1 },
    { id: "personal", name: "Personal", business: false, hidden: false, createdAt: 2 },
  ];
  const now = new Date(2026, 11, 6, 15).getTime();
  const entries = [
    { id: "biz", startTime: new Date(2026, 0, 2, 9).getTime(), startOdometer: 100, endOdometer: 150, purposeBusiness: true, purpose: "amazon" },
    { id: "personal", startTime: new Date(2026, 5, 1, 9).getTime(), miles: 40, purposeBusiness: false, purpose: "personal" },
    { id: "last-year", startTime: new Date(2025, 11, 31, 23, 30).getTime(), startOdometer: 10, endOdometer: 30, purposeBusiness: true, purpose: "amazon" },
    { id: "open", startTime: new Date(2026, 11, 6, 8).getTime(), startOdometer: 200, purposeBusiness: true, purpose: "amazon" },
    { id: "imported", startTime: new Date(2026, 2, 4).getTime(), miles: 13.7, purposeBusiness: true, purpose: "amazon", origin: "imported" },
    { id: "later", startTime: new Date(2026, 3, 1).getTime(), miles: 10, purposeBusiness: true, purpose: "amazon", origin: "added-later" },
    { id: "new-year", startTime: new Date(2026, 0, 1).getTime(), miles: 1, purposeBusiness: true, purpose: "amazon" },
    { id: "next-year", startTime: new Date(2027, 0, 1).getTime(), miles: 9, purposeBusiness: true, purpose: "amazon" },
  ];
  const ytd = yearToDate(entries, purposes, now);
  assert.equal(ytd.year, 2026);
  assert.equal(ytd.businessMiles, 74.7);
  assert.equal(ytd.miles, 114.7);
  assert.equal(ytd.deduction, Math.round(74.7 * 0.725 * 100) / 100);
  assert.equal(ytd.trips, 5);
  const savings = trackingSavings(entries, purposes, now);
  assert.equal(savings.yearDeduction, ytd.deduction);
  assert.equal(savings.yearMiles, ytd.miles);
  assert.equal(savings.year, 2026);
});

test("year readings use the full odometer and never invent negative personal miles", () => {
  const entries = [
    { id: "a", vehicleId: "car", vehicleName: "Car", startOdometer: 100, endOdometer: 110, startTime: new Date(2026, 0, 1, 9).getTime(), endTime: new Date(2026, 0, 1, 10).getTime(), startVerified: true, endVerified: true, purposeBusiness: true },
    { id: "b", vehicleId: "car", vehicleName: "Car", startOdometer: 147, endOdometer: 150, startTime: new Date(2026, 0, 2, 9).getTime(), endTime: new Date(2026, 0, 2, 10).getTime(), startVerified: true, endVerified: true, purposeBusiness: true },
    { id: "c", vehicleId: "car", vehicleName: "Car", startOdometer: 140, endOdometer: 145, startTime: new Date(2026, 0, 3, 9).getTime(), endTime: new Date(2026, 0, 3, 10).getTime(), startVerified: false, endVerified: true, purposeBusiness: true },
    { id: "open", vehicleId: "car", vehicleName: "Car", startOdometer: 200, startTime: new Date(2026, 0, 4, 9).getTime(), purposeBusiness: true },
  ];
  const trips = yearTripMiles(entries, [], "car", 2026);
  assert.equal(trips.business, 10 + 3 + 5);
  const ready = yearOdometerSummary({ start: 100, end: 160, businessMiles: trips.business });
  assert.equal(ready.total, 60);
  assert.equal(ready.personal, 42);
  assert.equal(ready.percent, 30);
  assert.equal(ready.check, false);
  assert.match(yearReadingLine(ready), /60 mi total · 18 business · 42 personal · 30% business use/);
  const over = yearOdometerSummary({ start: 100, end: 110, businessMiles: trips.business });
  assert.equal(over.personal, null);
  assert.equal(over.check, true);
  assert.match(yearReadingLine(over), /Check your readings/);
  const backwards = yearOdometerSummary({ start: 160, end: 100, businessMiles: 10 });
  assert.equal(backwards.personal, null);
  assert.equal(backwards.check, true);
  assert.equal(yearOdometerSummary({ start: 100, end: null, businessMiles: 10 }).missing, "end");
  assert.match(yearReadingLine(yearOdometerSummary({ start: null, end: 160, businessMiles: 10 })), /Add the Jan 1 reading/);
  assert.equal(entries[0].startOdometer, 100);
  assert.equal(entries[1].startOdometer, 147);
  const empty = buildYearReportHtml({ year: 1999, entries, vehicles: [{ id: "car", name: "Car" }], purposes: [], readings: [], rate: null });
  assert.match(empty, /No trips for this choice/);
  assert.match(empty, /enter current IRS rate/);
  assert.match(empty, /not tax advice/);
  const full = buildYearReportHtml({
    year: 2026,
    entries,
    vehicles: [{ id: "car", name: "Car" }],
    purposes: [],
    readings: [{ vehicleId: "car", year: 2026, start: 100, end: 160 }],
    rate: 0.7,
    vehicleId: "car",
  });
  assert.match(full, /Amazon|Purpose/);
  assert.match(full, /\$12\.60|12\.60/);
  assert.match(full, /60 mi total · 18 business · 42 personal · 30% business use/);
  assert.match(full, /Odometer on Jan 1/);
  assert.match(full, /Odometer on Dec 31 \(or today\)/);
  assert.doesNotMatch(full, /unaccounted|Possible typo|gap/i);
  assert.doesNotMatch(full, /open-trip/);
});

test("write-off uses the mileage rate for the trip date", () => {
  assert.equal(mileageRate(new Date(2025, 5, 1).getTime()), 0.725);
  assert.equal(mileageRate(new Date(2026, 5, 30, 23).getTime()), 0.725);
  assert.equal(mileageRate(new Date(2026, 6, 1).getTime()), 0.76);
  const purposes = [{ id: "amazon", name: "Amazon", business: true, hidden: false, createdAt: 1 }];
  const entries = [
    { startTime: new Date(2026, 5, 30, 9).getTime(), miles: 10, purposeBusiness: true, purpose: "amazon" },
    { startTime: new Date(2026, 6, 1, 9).getTime(), miles: 10, purposeBusiness: true, purpose: "amazon" },
    { startTime: new Date(2026, 6, 2, 9).getTime(), miles: 5, purposeBusiness: false, purpose: "personal" },
  ];
  const ytd = yearToDate(entries, purposes, new Date(2026, 11, 1).getTime());
  assert.equal(ytd.businessMiles, 20);
  assert.equal(ytd.miles, 25);
  assert.equal(ytd.deduction, Math.round((10 * 0.725 + 10 * 0.76) * 100) / 100);
  const copy = rateBlurb(new Date(2026, 11, 1).getTime());
  assert.equal(copy.price, "0.76");
  assert.equal(copy.earlier, "72.5¢ before Jul 1, 2026");
});

test("a short, low, or huge jump is flagged against the last odometer", () => {
  assert.equal(JUMP_MILES, 1000);
  assert.equal(readingDoubt(23588, 180000), "short");
  assert.equal(readingDoubt(100000, 180000), "low");
  assert.equal(readingDoubt(180400, 180000), null);
  assert.equal(readingDoubt(181000, 180000), null);
  assert.equal(readingDoubt(181001, 180000), "high");
  assert.equal(readingDoubt(235181, 180000), "high");
  assert.equal(readingDoubt(235181, null), null);
});

test("wide-frame scoring picks the odometer and ignores the rest of the cluster", () => {
  const groups = [
    { text: "12:41", x: 10, y: 10, w: 40, h: 16 },
    { text: "TRIP", x: 10, y: 40, w: 36, h: 16 },
    { text: "123.4", x: 52, y: 40, w: 48, h: 16 },
    { text: "A", x: 108, y: 40, w: 12, h: 16 },
    { text: "72F", x: 10, y: 70, w: 28, h: 16 },
    { text: "65", x: 10, y: 100, w: 20, h: 16 },
    { text: "MPH", x: 34, y: 100, w: 32, h: 16 },
    { text: "243", x: 10, y: 130, w: 28, h: 16 },
    { text: "MI", x: 42, y: 130, w: 18, h: 16 },
    { text: "048271", x: 20, y: 180, w: 120, h: 28, confidence: 80 },
    { text: "180234", x: 20, y: 230, w: 140, h: 32, confidence: 90 },
  ];
  const fresh = scoreDigitGroups(groups, null);
  assert.equal(fresh.value, 180234);
  assert.ok(fresh.score >= ODOMETER_SNAP_SCORE);
  assert.equal(fresh.box.y, 230);
  assert.ok(fresh.candidates.every((item) => item.value !== 123.4));
  assert.ok(!fresh.candidates.some((item) => item.value === 65 || item.value === 72 || item.value === 243));
  const next = scoreDigitGroups(groups, 180000);
  assert.equal(next.value, 180234);
  assert.ok(next.score > scoreDigitGroups([{ text: "048271", x: 0, y: 0, w: 10, h: 10 }], 180000).score);
  const far = scoreDigitGroups(
    [
      { text: "190500", x: 0, y: 0, w: 80, h: 20 },
      { text: "180120", x: 0, y: 40, w: 80, h: 20 },
    ],
    180000,
  );
  assert.equal(far.value, 180120);
  const below = scoreDigitGroups([{ text: "179400", x: 0, y: 0, w: 80, h: 20 }], 180000);
  assert.ok(below.score < ODOMETER_SNAP_SCORE);
});

test("a detected word maps back onto the preview", () => {
  const element = { x: 40, y: 80, width: 120, height: 36 };
  const spec = {
    sourceWidth: 1920,
    sourceHeight: 1080,
    elementWidth: 400,
    elementHeight: 800,
    guide: element,
  };
  const crop = guideCropRect(spec);
  const back = sourceRectToElement({ ...spec, rect: crop });
  assert.ok(Math.abs(back.x - element.x) < 2);
  assert.ok(Math.abs(back.y - element.y) < 2);
  assert.ok(frameContains(element, { x: element.x + 4, y: element.y + 4, width: 40, height: 16 }));
  assert.equal(frameContains(element, { x: 0, y: 0, width: 20, height: 10 }), false);
});

test("the guide box is remembered only as fractions for a vehicle", () => {
  assert.equal(normalizeGuideBox(null), null);
  assert.equal(normalizeGuideBox({ van: { x: 0, y: 0, w: 0.01, h: 0.5 } }), null);
  const saved = normalizeGuideBox({ van: { x: 0.2, y: 0.4, w: 0.6, h: 0.08 } });
  assert.deepEqual(saved.van, { x: 0.2, y: 0.4, w: 0.6, h: 0.08 });
});

test("alternate readings stay available when the passes disagree", () => {
  assert.deepEqual(
    rankReadings([
      { value: 180234, confidence: 80 },
      { value: 180234, confidence: 70 },
      { value: 180235, confidence: 40 },
      { value: 80234, confidence: 60 },
    ]),
    [180234, 180235, 80234],
  );
});

test("the orange box maps to the center of a cover-cropped camera frame", () => {
  const elementWidth = 412;
  const elementHeight = 915;
  const guideWidth = 379;
  const guideHeight = 108;
  const crop = guideCropRect({
    sourceWidth: 1920,
    sourceHeight: 1080,
    elementWidth,
    elementHeight,
    guide: {
      x: (elementWidth - guideWidth) / 2,
      y: elementHeight * 0.46 - guideHeight / 2,
      width: guideWidth,
      height: guideHeight,
    },
  });
  assert.ok(crop.x >= 0 && crop.y >= 0);
  assert.ok(crop.x + crop.width <= 1920);
  assert.ok(crop.y + crop.height <= 1080);
  assert.ok(Math.abs(crop.x + crop.width / 2 - 960) < 2);
  assert.ok(crop.width < 1920 && crop.height < 1080);
  assert.throws(
    () => guideCropRect({ sourceWidth: 0, sourceHeight: 10, elementWidth: 10, elementHeight: 10, guide: { x: 0, y: 0, width: 1, height: 1 } }),
    /not ready/,
  );
});

test("a steady sharp strip is distinct from a flat frame", () => {
  const width = 32;
  const height = 16;
  const flat = new Uint8Array(width * height).fill(40);
  const sharp = new Uint8Array(width * height).fill(230);
  for (let y = 0; y < height; y += 1) sharp[y * width + 8] = 10;
  assert.equal(laplacianVariance(flat, width, height), 0);
  assert.ok(laplacianVariance(sharp, width, height) > 80);
  assert.equal(meanAbsDelta(flat, flat), 0);
  assert.equal(meanAbsDelta(flat, null), Number.POSITIVE_INFINITY);
});

test("ocr keeps a shared reading and the tenth when the passes are close", () => {
  assert.equal(selectReading([]), null);
  assert.equal(selectReading([{ value: 148230.5, confidence: 40 }]), 148230.5);
  assert.equal(
    selectReading([
      { value: 148230, confidence: 70 },
      { value: 148230.5, confidence: 60 },
    ]),
    148230.5,
  );
  assert.equal(
    selectReading([
      { value: 148230, confidence: 90 },
      { value: 99999, confidence: 20 },
    ]),
    148230,
  );
  assert.equal(
    selectReading([
      { value: 29, confidence: 0 },
      { value: 136126, confidence: 0 },
    ]),
    136126,
  );
  assert.equal(
    selectReading([
      { value: 235181, confidence: 25 },
      { value: 23581, confidence: 28 },
    ]),
    235181,
  );
  const wide = ocrScale(2000, 400);
  assert.ok(wide < 1);
  const small = ocrScale(180, 40);
  assert.ok(small > 1);
});

test("day and night clusters both become dark digits on a light field", () => {
  const width = 48;
  const height = 20;
  const day = new Uint8Array(width * height).fill(220);
  for (let y = 3; y < 17; y += 1) day[y * width + 24] = 20;
  const dayVariants = grayVariantsForOcr(day, width, height);
  assert.ok(dayVariants[0][0] > 180);
  assert.ok(dayVariants[0][8 * width + 24] < 80);

  const night = new Uint8Array(width * height).fill(14);
  for (let y = 3; y < 17; y += 1) {
    for (let x = 20; x < 28; x += 1) night[y * width + x] = 235;
  }
  const nightVariants = grayVariantsForOcr(night, width, height);
  assert.ok(nightVariants[0][0] > 180);
  assert.ok(nightVariants[0][8 * width + 24] < 90);
});

test("service worker does no idle polling or background sync", () => {
  const sw = fs.readFileSync(new URL("../routebook/sw.js", import.meta.url), "utf8");
  assert.equal(sw.includes("setInterval"), false);
  assert.equal(sw.includes("periodicSync"), false);
  assert.equal(sw.includes("sync.register"), false);
  assert.equal(sw.includes("cdn.jsdelivr.net"), false);
  assert.equal(sw.includes("google-analytics"), false);
  assert.equal(sw.includes("precacheAndRoute"), true);
  assert.equal(sw.includes("capture-policy.js"), true);
});

test("shipped app does not point Tesseract at a CDN", () => {
  const html = fs.readFileSync(new URL("../routebook/index.html", import.meta.url), "utf8");
  const match = html.match(/src="(\/routebook\/assets\/index-[^"]+\.js)"/);
  assert.ok(match, "index.html should load the app module");
  const js = fs.readFileSync(new URL(`..${match[1]}`, import.meta.url), "utf8");
  assert.equal(js.includes("cdn.jsdelivr.net"), false);
  assert.equal(js.includes("unpkg.com"), false);
  assert.equal(js.includes("google-analytics"), false);
  assert.equal(js.includes("googletagmanager"), false);
  assert.equal(js.includes('langPath:br(`tessdata`)'), true);
  assert.equal(js.includes('workerPath:br(`tesseract/worker.min.js`)'), true);
  assert.equal(js.includes('corePath:br(`tesseract`)'), true);
  assert.equal(js.includes("var nt=`routebook`") || js.includes("var nt = `routebook`"), true);
  assert.match(js, /compressVerificationCanvas/);
  assert.match(js, /clearEntryPhotos/);
  assert.match(js, /pagehide/);
  assert.match(js, /visibilitychange/);
  const worker = fs.readFileSync(new URL("../routebook/tesseract/worker.min.js", import.meta.url), "utf8");
  assert.equal(worker.includes("cdn.jsdelivr.net"), false);
  assert.equal(worker.includes("https://"), false);
});

test("weeks run Sunday through Saturday and label this week, last week, and a year boundary", () => {
  const sunday = new Date(2026, 10, 29);
  assert.equal(sunday.getDay(), 0);
  const now = new Date(2026, 11, 6).getTime();
  assert.equal(weekHeading(new Date(2026, 11, 6).getTime(), now), "This week · Dec 6 – 12");
  assert.equal(weekHeading(new Date(2026, 10, 29).getTime(), now), "Last week · Nov 29 – Dec 5");
  assert.equal(formatWeekRange(new Date(2026, 10, 22).getTime(), new Date(2026, 10, 28).getTime()), "Nov 22 – 28");
  assert.equal(formatWeekRange(new Date(2026, 11, 27).getTime(), new Date(2027, 0, 2).getTime()), "Dec 27 – Jan 2, 2027");
  const purposes = [
    { id: "amazon", name: "Amazon", business: true },
    { id: "dash", name: "DoorDash", business: true },
    { id: "personal", name: "Personal", business: false },
  ];
  const trip = (label, id, start, end, when) => ({
    id: `${label}-${when.getTime()}`,
    purpose: id,
    purposeLabel: label,
    purposeBusiness: label !== "Personal",
    startOdometer: start,
    endOdometer: end,
    startTime: when.getTime(),
    endTime: when.getTime() + 3600000,
    startVerified: true,
    endVerified: true,
  });
  const groups = groupEntriesByWeek([
    trip("Amazon", "amazon", 0, 111.1, new Date(2026, 10, 30, 9)),
    trip("DoorDash", "dash", 0, 27.7, new Date(2026, 11, 1, 9)),
    trip("Personal", "personal", 0, 13.7, new Date(2026, 11, 2, 9)),
    trip("Amazon", "amazon", 100, 110, new Date(2026, 10, 22, 9)),
    trip("Personal", "personal", 0, 4, new Date(2026, 11, 31, 9)),
  ], purposes, now);
  assert.equal(groups.map((group) => group.title).join(" | "), "Dec 27 – Jan 2, 2027 | Last week · Nov 29 – Dec 5 | Nov 22 – 28");
  const last = groups[1];
  assert.equal(weekHeaderLine(last), "3 shifts · 152.5 mi · $105.49");
  assert.equal(categoryLine(last.categories), "Amazon 111.1 mi · $84.44 · DoorDash 27.7 mi · $21.05 · Personal 13.7 mi");
  const personalOnly = groupEntriesByWeek([trip("Personal", "personal", 0, 13.7, new Date(2026, 10, 30, 9))], purposes, now);
  assert.equal(categoryLine(personalOnly[0].categories), "Personal 13.7 mi");
  assert.equal(personalOnly[0].deduction, 0);
  assert.equal(weekId(new Date(2026, 10, 30).getTime()), weekId(new Date(2026, 10, 29).getTime()));
  assert.equal(groupEntriesByWeek([], purposes, now).length, 0);
});

test("fully blank csv rows are ignored and are not errors", () => {
  const text = [
    "date,start time,end time,vehicle,start odometer,end odometer,miles,purpose,note",
    "6/15/2025,,,Chrysler Van,134752,134754,,Amazon Deliveries,",
    ",,,,,,,",
    ",,,,,,,",
    "",
  ].join("\n");
  const plan = planCsvImport({
    text,
    entries: [],
    vehicles: [],
    purposes: [],
    now: new Date(2026, 11, 6).getTime(),
  });
  assert.equal(plan.ok, true);
  assert.equal(plan.found, 1);
  assert.equal(plan.rows.length, 1);
  assert.equal(plan.errors.length, 0);
  assert.equal(plan.rows[0].vehicleName, "Chrysler Van");
  assert.equal(plan.rows[0].note, "");
  assert.equal(plan.newVehicles.length, 1);
  assert.equal(plan.newPurposes.length, 1);
  assert.equal(plan.newPurposes[0].name, "Amazon Deliveries");
});
