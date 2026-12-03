import assert from "node:assert/strict";
import test from "node:test";
import {
  PBKDF2_ITERATIONS, PREF_WHITELIST, snapshotPayload, externalBackupReminder,
  encryptedSaveLabel, rowsToPurge, packPayload, unpackPayload, encryptBackup,
  decryptBackup, isEncryptedBackup, encFilename, SNAPSHOT_KEEP_MS,
} from "../routebook/backups.js";

test("snapshots drop photos and keep only whitelisted prefs", () => {
  const payload = snapshotPayload(
    [{ id: "t1", startOdometer: 10, startPhoto: "data:image/jpeg;base64,abc", endPhoto: "blob:photo" }],
    [{ id: "v1", name: "Vehicle" }],
    [{ id: "business", name: "Business" }],
    [{ key: "themeId", value: "orange" }, { key: "not-a-real-pref", value: "secret" }],
    1000,
  );
  assert.equal(payload.kind, "routebook-backup");
  assert.equal(payload.entries[0].startPhoto, null);
  assert.equal(payload.entries[0].endPhoto, null);
  assert.deepEqual(payload.prefs, [{ key: "themeId", value: "orange" }]);
  assert.ok(PREF_WHITELIST.includes("guideSeen"));
  assert.ok(PREF_WHITELIST.includes("guideBox"));
  assert.ok(PREF_WHITELIST.includes("autoSnapshots"));
});

test("the home reminder waits 7 days and respects snooze", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  const day = 86400000;
  assert.equal(externalBackupReminder({ tripCount: 0, lastBackupAt: now - 10 * day, now }), null);
  assert.equal(externalBackupReminder({ tripCount: 2, lastBackupAt: now - 3 * day, now }), null);
  assert.equal(externalBackupReminder({ tripCount: 2, lastBackupAt: now - 8 * day, now }), 8);
  assert.equal(externalBackupReminder({ tripCount: 2, oldestTripAt: now - 9 * day, lastBackupAt: null, now }), 9);
  assert.equal(externalBackupReminder({ tripCount: 2, lastBackupAt: now - 8 * day, snoozeUntil: now + day, now }), null);
});

test("iPhone gets the iCloud label and other phones get the generic one", () => {
  assert.equal(encryptedSaveLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", "", 0), "Save to iCloud Drive");
  assert.equal(encryptedSaveLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X)", "MacIntel", 5), "Save to iCloud Drive");
  assert.equal(encryptedSaveLabel("Mozilla/5.0 (Linux; Android 14)", "Linux", 5), "Save encrypted backup");
});

test("old snapshots are the ones purged", () => {
  const now = 1_000_000_000_000;
  const ids = rowsToPurge([
    { id: "old", at: now - SNAPSHOT_KEEP_MS - 1 },
    { id: "keep", at: now - 1000 },
    { id: "bad", at: "nope" },
  ], now);
  assert.deepEqual(ids.sort(), ["bad", "old"]);
});

test("gzip round trip and encryption keep the passphrase off the file", async () => {
  const payload = snapshotPayload([{ id: "t", startOdometer: 1, startPhoto: "nope" }], [], [], [], 5);
  const packed = await packPayload(payload);
  const back = await unpackPayload(packed);
  assert.equal(back.entries[0].startPhoto, null);
  assert.equal(back.entries[0].id, "t");
  const secret = "correct horse battery";
  const file = await encryptBackup(new TextEncoder().encode(JSON.stringify(payload)), secret);
  assert.equal(isEncryptedBackup(file), true);
  assert.equal(new TextDecoder().decode(file).includes(secret), false);
  assert.ok(PBKDF2_ITERATIONS >= 310000);
  const plain = JSON.parse(new TextDecoder().decode(await decryptBackup(file, secret)));
  assert.equal(plain.entries[0].id, "t");
  await assert.rejects(() => decryptBackup(file, "wrong passphrase"), /did not unlock/);
  assert.match(encFilename(Date.parse("2026-12-03T15:00:00")), /^triplog-backup-\d{4}-\d{2}-\d{2}\.enc$/);
});
