// On-device color themes. Orange matches the live CSS tokens exactly.
// Missing settings mean Orange. Custom can be one color or a linear gradient.

const ORANGE_DARK = {
  canvas: "#12140f", panel: "#1c2118", panel_2: "#262c20", line: "#3c4332",
  cream: "#f4f1e6", mist: "#a7ad9b", faint: "#7e8572", amber: "#f0b429",
  amber_text: "#f6c453", ink: "#241a06", shadow: "0 18px 50px #00000059",
  good: "#c8ef9b", good_bg: "#243218", bad: "#ffb4a8", bad_bg: "#3a221c",
  warn: "#ffe1a3", warn_bg: "#3a3018",
};
const ORANGE_LIGHT = {
  canvas: "#f3efe4", panel: "#fffdf8", panel_2: "#efe8d8", line: "#ddd4c2",
  cream: "#1c1f16", mist: "#5c6254", faint: "#6e7564", amber: "#f0b429",
  amber_text: "#8a5600", ink: "#241a06", shadow: "0 12px 32px #46371414",
  good: "#1f5c28", good_bg: "#e5f3d4", bad: "#8d2e22", bad_bg: "#fde8e3",
  warn: "#6a4b08", warn_bg: "#fff3d4",
};

function tone(extra) {
  return {
    shadow: extra.dark ? "0 18px 50px #00000059" : "0 12px 32px #46371414",
    good: extra.dark ? "#c8ef9b" : "#1f5c28",
    good_bg: extra.dark ? "#243218" : "#e5f3d4",
    bad: extra.dark ? "#ffb4a8" : "#8d2e22",
    bad_bg: extra.dark ? "#3a221c" : "#fde8e3",
    warn: extra.dark ? "#ffe1a3" : "#6a4b08",
    warn_bg: extra.dark ? "#3a3018" : "#fff3d4",
  };
}

function preset(id, name, dark, light) {
  return {
    id, name,
    dark: { ...tone({ dark: true }), ...dark },
    light: { ...tone({ dark: false }), ...light },
  };
}

export const PRESETS = [
  preset("orange", "Orange", ORANGE_DARK, ORANGE_LIGHT),
  preset("silver", "Silver", {
    canvas: "#0f1114", panel: "#181d22", panel_2: "#20262d", line: "#323a44", cream: "#e7ecf3", mist: "#9ba3ad", faint: "#757e8a", amber: "#b4bcc6", amber_text: "#b4bcc6", ink: "#10141a",
  }, {
    canvas: "#e4ebf3", panel: "#f8fbff", panel_2: "#d8e2ee", line: "#c2cedd", cream: "#161a1f", mist: "#525860", faint: "#5e656e", amber: "#b4bcc6", amber_text: "#5d6a7a", ink: "#10141a",
  }),
  preset("gold-yellow", "Gold / Yellow", {
    canvas: "#14130f", panel: "#222018", panel_2: "#2d2a20", line: "#444032", cream: "#f3f0e7", mist: "#ada99b", faint: "#908c7a", amber: "#ffe135", amber_text: "#ffe135", ink: "#2a2100",
  }, {
    canvas: "#f3f0e4", panel: "#fffdf8", panel_2: "#eeead8", line: "#ddd8c2", cream: "#1f1d16", mist: "#605e52", faint: "#6e6b5e", amber: "#ffe135", amber_text: "#766615", ink: "#2a2100",
  }),
  preset("blue", "Blue", {
    canvas: "#0f1114", panel: "#181c22", panel_2: "#20252d", line: "#323944", cream: "#e7ecf3", mist: "#9ba2ad", faint: "#757d8a", amber: "#4489f8", amber_text: "#4489f8", ink: "#021028",
  }, {
    canvas: "#e4eaf3", panel: "#f8fbff", panel_2: "#d8e1ee", line: "#c2ccdd", cream: "#16191f", mist: "#525860", faint: "#5e646e", amber: "#4489f8", amber_text: "#095de6", ink: "#021028",
  }),
  preset("green", "Green", {
    canvas: "#0f1411", panel: "#18221c", panel_2: "#202d24", line: "#324438", cream: "#e7f3eb", mist: "#9bada1", faint: "#758a7d", amber: "#2a9a52", amber_text: "#2b9d54", ink: "#092111",
  }, {
    canvas: "#e4f3ea", panel: "#f8fffb", panel_2: "#d8eee0", line: "#c2ddcc", cream: "#161f19", mist: "#526057", faint: "#5e6e64", amber: "#2a9a52", amber_text: "#217a41", ink: "#092111",
  }),
  preset("hunter-green", "Hunter Green", {
    canvas: "#0d1210", panel: "#16211b", panel_2: "#1d2b24", line: "#31483c", cream: "#e7f3eb", mist: "#9bada3", faint: "#7d9488", amber: "#355e3b", amber_text: "#8fbf9a", ink: "#f4f1e6",
  }, {
    canvas: "#e7f0ea", panel: "#f7fbf8", panel_2: "#d7e6dc", line: "#c0d4c6", cream: "#142018", mist: "#4d5e54", faint: "#5d7064", amber: "#355e3b", amber_text: "#234028", ink: "#f4f1e6",
  }),
  preset("olive", "Olive", {
    canvas: "#12140e", panel: "#1d2116", panel_2: "#272c1d", line: "#3e452e", cream: "#f1f3e6", mist: "#a8ad96", faint: "#868b72", amber: "#5f6b24", amber_text: "#c5d07a", ink: "#f4f1e6",
  }, {
    canvas: "#f0f1e4", panel: "#fcfdf6", panel_2: "#e4e6d4", line: "#d2d6be", cream: "#1c1e14", mist: "#5a5e4c", faint: "#6a6e58", amber: "#5f6b24", amber_text: "#3f4814", ink: "#f4f1e6",
  }),
  preset("white", "White", {
    canvas: "#1c1c1e", panel: "#2a2a2c", panel_2: "#333336", line: "#4e4e52", cream: "#f5f5f7", mist: "#c6c6ca", faint: "#a3a3a8", amber: "#ffffff", amber_text: "#ffffff", ink: "#1c1c1e",
  }, {
    canvas: "#f6f6f7", panel: "#ffffff", panel_2: "#efeff1", line: "#c9c9cd", cream: "#161616", mist: "#5c5c61", faint: "#6f6f74", amber: "#d5d6da", amber_text: "#2a2a2e", ink: "#161616", accent_edge: "#9a9aa0",
  }),
  preset("purple", "Purple", {
    canvas: "#110f14", panel: "#1c1822", panel_2: "#25202d", line: "#393244", cream: "#ece7f3", mist: "#a29bad", faint: "#81798e", amber: "#6d28d9", amber_text: "#9a6ae5", ink: "#f4f1e6",
  }, {
    canvas: "#eae4f3", panel: "#fbf8ff", panel_2: "#e1d8ee", line: "#cdc2dd", cream: "#1a161f", mist: "#585260", faint: "#645e6e", amber: "#6d28d9", amber_text: "#6d28d9", ink: "#f4f1e6",
  }),
  preset("pink", "Pink", {
    canvas: "#140f11", panel: "#22181c", panel_2: "#2d2025", line: "#443239", cream: "#f3e7ec", mist: "#ad9ba2", faint: "#8c7780", amber: "#ff5a9e", amber_text: "#ff5a9e", ink: "#2a0011",
  }, {
    canvas: "#f3e4ea", panel: "#fff8fb", panel_2: "#eed8e2", line: "#ddc2cd", cream: "#1f161a", mist: "#605258", faint: "#6e5e65", amber: "#ff5a9e", amber_text: "#ce0055", ink: "#2a0011",
  }),
];

export const GOLD_ACCENT = "#ffe135";
export const HUNTER_ACCENT = "#355e3b";
export const OLIVE_ACCENT = "#5f6b24";

const STRUCT = ["canvas", "panel", "panel_2", "line", "cream", "mist", "faint"];

function hexToRgb(hex) {
  const h = String(hex || "").replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  if (!Number.isFinite(n)) return [0, 0, 0];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToHex(r, g, b) {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;
}
function lin(c) {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}
export function contrast(a, b) {
  const lum = (hex) => {
    const [r, g, bl] = hexToRgb(hex);
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(bl);
  };
  const x = lum(a);
  const y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
function rgbToHsl(hex) {
  let [r, g, b] = hexToRgb(hex);
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [h * 360, s, l];
}
function hslToHex(h, s, l) {
  h = ((h % 360) + 360) % 360;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
  };
  return rgbToHex(f(0) * 255, f(8) * 255, f(4) * 255);
}
function mix(a, b, t) {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return rgbToHex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t);
}
export function mixHex(a, b) {
  return mix(a, b, 0.5);
}
function hueShift(hex, hue) {
  const [, s, l] = rgbToHsl(hex);
  return hslToHex(hue, s, l);
}
function passes(hex, surfaces) {
  return surfaces.every((bg) => contrast(hex, bg) >= 4.5);
}
function nudge(hex, surfaces, lighten) {
  const [h, s, l] = rgbToHsl(hex);
  if (passes(hex, surfaces)) return hex;
  for (let i = 1; i <= 30; i += 1) {
    const next = Math.min(0.96, Math.max(0.05, l + (lighten ? 1 : -1) * i * 0.025));
    const color = hslToHex(h, Math.min(s, 0.85), next);
    if (passes(color, surfaces)) return color;
  }
  return lighten ? "#f7f4ea" : "#14160f";
}
function darkInk(accent) {
  return mix(accent, "#000000", 0.84);
}
export function pickInk(accent, cream = "#f4f1e6") {
  const dark = darkInk(accent);
  if (contrast(dark, accent) >= 4.5) return dark;
  if (contrast(cream, accent) >= 4.5) return cream;
  if (contrast("#ffffff", accent) >= 4.5) return "#ffffff";
  return contrast("#ffffff", accent) >= contrast("#000000", accent) ? "#ffffff" : "#000000";
}
function passesBoth(ink, a, b) {
  return contrast(ink, a) >= 4.5 && contrast(ink, b) >= 4.5;
}
// Dark ink, then cream, then white. If none clears both ends, walk the ends lighter
// and darker until one ink does.
export function gradientEnds(start, end, cream = "#f4f1e6") {
  let a = start;
  let b = end;
  const choose = (x, y) => {
    const dark = darkInk(mixHex(x, y));
    if (passesBoth(dark, x, y)) return dark;
    if (passesBoth(cream, x, y)) return cream;
    if (passesBoth("#ffffff", x, y)) return "#ffffff";
    return "";
  };
  let ink = choose(a, b);
  if (ink) return { start: a, end: b, ink };
  for (let i = 1; i <= 12; i += 1) {
    const lightA = mix(a, "#ffffff", 0.12);
    const lightB = mix(b, "#ffffff", 0.12);
    ink = choose(lightA, lightB);
    if (ink) return { start: lightA, end: lightB, ink };
    const darkA = mix(a, "#000000", 0.1);
    const darkB = mix(b, "#000000", 0.1);
    ink = choose(darkA, darkB);
    if (ink) return { start: darkA, end: darkB, ink };
    a = lightA;
    b = lightB;
  }
  return { start: a, end: b, ink: "#14160f" };
}

function derive(accent, mode) {
  const base = mode === "light" ? ORANGE_LIGHT : ORANGE_DARK;
  const hue = rgbToHsl(accent)[0];
  const tokens = { ...tone({ dark: mode !== "light" }) };
  for (const key of STRUCT) tokens[key] = hueShift(base[key], hue);
  const lighten = mode !== "light";
  tokens.cream = nudge(tokens.cream, [tokens.canvas, tokens.panel], lighten);
  tokens.mist = nudge(tokens.mist, [tokens.canvas, tokens.panel], lighten);
  tokens.faint = nudge(tokens.faint, [tokens.canvas, tokens.panel], lighten);
  tokens.amber = accent.toLowerCase();
  tokens.amber_text = nudge(accent, [tokens.canvas, tokens.panel], lighten);
  tokens.ink = pickInk(accent, "#f4f1e6");
  tokens.gradient = "none";
  return tokens;
}

export function normalizeHex(value) {
  const raw = String(value || "").trim();
  const match = raw.match(/^#?([0-9a-fA-F]{6})$/);
  return match ? `#${match[1].toLowerCase()}` : "";
}

export function themeById(id) {
  return PRESETS.find((item) => item.id === id) || PRESETS[0];
}

export function themeTokens(id, mode, options = {}) {
  const look = mode === "light" ? "light" : "dark";
  if (id !== "custom") {
    const found = themeById(id);
    return { ...found[look], gradient: "none" };
  }
  const accent = normalizeHex(options.accent) || "#f0b429";
  if (options.mode !== "gradient") return derive(accent, look);
  const second = normalizeHex(options.accent2) || mix(accent, "#000000", 0.35);
  const ends = gradientEnds(accent, second);
  const mid = mixHex(ends.start, ends.end);
  const tokens = derive(mid, look);
  const angle = Number.isFinite(options.angle) ? Math.round(options.angle) : 135;
  tokens.amber = mid;
  tokens.ink = ends.ink;
  tokens.gradient = `linear-gradient(${((angle % 360) + 360) % 360}deg, ${ends.start}, ${ends.end})`;
  tokens.gradientStart = ends.start;
  tokens.gradientEnd = ends.end;
  return tokens;
}

const CSS_KEYS = {
  canvas: "--canvas", panel: "--panel", panel_2: "--panel-2", line: "--line",
  cream: "--cream", mist: "--mist", faint: "--faint", amber: "--amber",
  amber_text: "--amber-text", ink: "--ink", shadow: "--shadow", good: "--good",
  good_bg: "--good-bg", bad: "--bad", bad_bg: "--bad-bg", warn: "--warn", warn_bg: "--warn-bg",
  accent_edge: "--accent-edge",
};

export function cssVars(tokens) {
  const vars = {};
  for (const [key, name] of Object.entries(CSS_KEYS)) {
    if (tokens[key]) vars[name] = tokens[key];
  }
  vars["--amber-gradient"] = tokens.gradient && tokens.gradient !== "none" ? tokens.gradient : "none";
  if (!vars["--accent-edge"]) vars["--accent-edge"] = "transparent";
  return vars;
}
