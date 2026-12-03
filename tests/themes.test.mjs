import assert from "node:assert/strict";
import test from "node:test";
import { PRESETS, GOLD_ACCENT, HUNTER_ACCENT, OLIVE_ACCENT, contrast, themeTokens, cssVars } from "../routebook/themes.js";

const TEXT = ["cream", "mist", "faint", "amber_text"];

function checkText(tokens, label) {
  for (const role of TEXT) {
    for (const bg of ["canvas", "panel"]) {
      const ratio = contrast(tokens[role], tokens[bg]);
      assert.ok(ratio >= 4.5, `${label} ${role} on ${bg} is ${ratio.toFixed(2)}`);
    }
  }
  assert.ok(contrast(tokens.ink, tokens.amber) >= 4.5, `${label} ink ${contrast(tokens.ink, tokens.amber).toFixed(2)}`);
}

test("orange matches the live tokens and stays the default", () => {
  const orange = PRESETS[0];
  assert.equal(orange.id, "orange");
  assert.equal(orange.dark.canvas, "#12140f");
  assert.equal(orange.dark.amber, "#f0b429");
  assert.equal(orange.light.canvas, "#f3efe4");
  assert.equal(orange.light.amber_text, "#8a5600");
  assert.equal(themeTokens("missing", "dark").amber, "#f0b429");
});

test("presets stay in order and gold is a lemon yellow", () => {
  assert.deepEqual(PRESETS.map((item) => item.id), [
    "orange", "silver", "gold-yellow", "blue", "green", "hunter-green", "olive", "white", "purple", "pink",
  ]);
  assert.equal(PRESETS.find((item) => item.id === "gold-yellow").dark.amber, GOLD_ACCENT);
  assert.ok(contrast(GOLD_ACCENT, "#f0b429") > contrast("#ffcc00", "#f0b429"));
  assert.equal(HUNTER_ACCENT, "#355e3b");
  assert.equal(OLIVE_ACCENT, "#5f6b24");
  assert.ok(contrast(HUNTER_ACCENT, "#2a9a52") > 1.5);
  assert.ok(contrast(OLIVE_ACCENT, HUNTER_ACCENT) > 1.2);
});

test("hunter, olive, gold, and custom text clear 4.5:1", () => {
  for (const id of ["gold-yellow", "hunter-green", "olive"]) {
    for (const mode of ["dark", "light"]) checkText(themeTokens(id, mode), `${id} ${mode}`);
  }
  for (const mode of ["dark", "light"]) {
    checkText(themeTokens("custom", mode, { accent: "#3366ff" }), `custom ${mode}`);
    const gradient = themeTokens("custom", mode, { mode: "gradient", accent: "#ff5a9e", accent2: "#355e3b", angle: 135 });
    checkText(gradient, `gradient ${mode}`);
    assert.match(gradient.gradient, /^linear-gradient\(135deg, /);
    assert.ok(contrast(gradient.ink, gradient.gradientStart) >= 4.5);
    assert.ok(contrast(gradient.ink, gradient.gradientEnd) >= 4.5);
  }
});

test("css vars use the live custom property names", () => {
  const vars = cssVars(themeTokens("orange", "dark"));
  assert.equal(vars["--canvas"], "#12140f");
  assert.equal(vars["--panel-2"], "#262c20");
  assert.equal(vars["--amber-text"], "#f6c453");
  assert.equal(vars["--amber-gradient"], "none");
});
