import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { APP_NAME, STEPS } from "../routebook/guide.js";
import { PRESETS, contrast, themeTokens } from "../routebook/themes.js";

test("guide copy keeps the approved titles and buttons", () => {
  assert.equal(APP_NAME, "TripLog Beta");
  assert.equal(STEPS.length, 6);
  assert.deepEqual(STEPS.map((step) => step.title), [
    "Welcome to TripLog Beta",
    "Add your vehicles",
    "Purposes and look",
    "Log a trip in seconds",
    "Back up your log",
    "Importing a CSV",
  ]);
  assert.equal(STEPS[0].primary, "Let's set up");
  assert.equal(STEPS[1].primary, "Set up my vehicles");
  assert.equal(STEPS[1].next, "Next");
  assert.equal(STEPS[2].primary, "Open Purposes");
  assert.equal(STEPS[3].primary, "Next");
  assert.equal(STEPS[4].primary, "Next");
  assert.equal(STEPS[4].next, "Open Backup & restore");
  assert.equal(STEPS[5].id, "csv");
  assert.equal(STEPS[5].primary, "Finish");
  const csv = STEPS[5].html;
  assert.match(csv, /aren't case-sensitive/);
  assert.match(csv, /any order/);
  assert.match(csv, /both odometer readings or the miles/);
  assert.match(csv, /leave miles blank/);
  assert.match(csv, /just one reading is flagged/);
  assert.match(csv, /2026-12-01 or 12\/1\/2026/);
  assert.match(csv, /24-hour or AM\/PM/);
  assert.match(csv, /up to 6 vehicles/);
  assert.match(csv, /32 characters/);
  assert.match(csv, /40 characters/);
  assert.match(csv, /problem rows/);
  assert.match(csv, /More → Import CSV/);
  assert.match(csv, /Download template/);
  assert.match(csv, /2026-12-03/);
  assert.match(csv, /5:20 PM/);
  assert.match(csv, /13\.7/);
  assert.match(csv, /Route 4/);
});

test("guide colors stay readable in every theme", () => {
  for (const preset of PRESETS) {
    for (const mode of ["dark", "light"]) {
      const tokens = themeTokens(preset.id, mode);
      assert.ok(contrast(tokens.cream, tokens.panel) >= 4.5, `${preset.id} ${mode} cream`);
      assert.ok(contrast(tokens.mist, tokens.panel) >= 4.5, `${preset.id} ${mode} mist`);
      assert.ok(contrast(tokens.ink, tokens.amber) >= 4.5, `${preset.id} ${mode} ink`);
      const custom = themeTokens("custom", mode, { mode: "gradient", accent: "#3366ff", accent2: "#355e3b", angle: 135 });
      assert.ok(contrast(custom.ink, custom.amber) >= 4.5);
    }
  }
});

test("guideSeen is whitelisted and the manifest is unchanged", () => {
  const bundle = fs.readFileSync(new URL("../routebook/assets/index-wkPW9_Pu.js", import.meta.url), "utf8");
  assert.match(bundle, /`guideSeen`/);
  const manifest = JSON.parse(fs.readFileSync(new URL("../routebook/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(manifest.id, "/routebook/");
  assert.equal(manifest.start_url, "/routebook/");
  assert.equal(manifest.scope, "/routebook/");
});
