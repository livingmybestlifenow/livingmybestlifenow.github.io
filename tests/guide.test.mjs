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
    "Log a trip",
    "Backup, CSV, and the report",
    "Keep it on this phone",
  ]);
  assert.equal(STEPS[0].intro, true);
  assert.equal(STEPS.filter((step) => step.intro).length, 1);
  assert.equal(STEPS[0].primary, "Let's set up");
  assert.equal(STEPS[1].primary, "Set up my vehicles");
  assert.equal(STEPS[1].next, "Next");
  assert.equal(STEPS[2].primary, "Open Purposes");
  assert.equal(STEPS[3].primary, "Next");
  assert.match(STEPS[3].body, /unverified/);
  assert.match(STEPS[3].body, /light/);
  assert.equal(STEPS[4].primary, "Next");
  assert.equal(STEPS[4].next, "Open Backup & restore");
  assert.equal(STEPS[4].id, "csv");
  assert.match(STEPS[4].body, /Undo last import/);
  assert.match(STEPS[4].body, /figures out personal miles/);
  assert.match(STEPS[4].body, /not tax advice/);
  assert.doesNotMatch(STEPS.map((step) => step.body).join(" "), /unaccounted|Mark them Personal|gap/i);
  assert.equal(STEPS[5].primary, "Finish");
  assert.match(STEPS[5].body, /home screen/);
  assert.match(STEPS[5].body, /clear older photos/);
  assert.match(STEPS[4].body, /Import CSV/);
  assert.match(STEPS[4].body, /Recover data/);
  assert.match(STEPS[4].body, /nothing is deleted/);
  assert.match(STEPS[4].body, /each day you open the app/);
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
