// On-device photo and capture policy.
// Mileage records stay in IndexedDB "routebook". Only photo fields are cleared.

export const PHOTO_LONG_EDGE = 640;
export const PHOTO_MIN_EDGE = 320;
export const PHOTO_TARGET_CHARS = 48000;
export const PHOTO_QUALITIES = [0.62, 0.54, 0.46, 0.4];
export const DAY_MS = 86400000;

export function scaleToLongEdge(width, height, maxEdge) {
  const long = Math.max(1, width, height);
  const scale = Math.min(1, maxEdge / long);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

// Smallest useful JPEG first. Never upscales. Shrinks only if the file is still large.
export function encodeSteps(width, height) {
  const steps = [];
  const seen = new Set();
  let edge = PHOTO_LONG_EDGE;
  for (let guard = 0; guard < 6; guard += 1) {
    const size = scaleToLongEdge(width, height, edge);
    const key = `${size.width}x${size.height}`;
    if (!seen.has(key)) {
      seen.add(key);
      for (const quality of PHOTO_QUALITIES) steps.push({ ...size, quality });
    }
    const long = Math.max(size.width, size.height);
    if (long <= PHOTO_MIN_EDGE) break;
    const next = Math.max(PHOTO_MIN_EDGE, Math.round(long * 0.75));
    if (next >= long) break;
    edge = next;
  }
  return steps;
}

export function compressVerificationCanvas(source) {
  if (!source || !(source.width > 0) || !(source.height > 0)) return null;
  if (typeof document === "undefined") return null;
  const steps = encodeSteps(source.width, source.height);
  let best = null;
  let canvas = null;
  let lastKey = "";
  for (const step of steps) {
    const key = `${step.width}x${step.height}`;
    if (key !== lastKey) {
      canvas = document.createElement("canvas");
      canvas.width = step.width;
      canvas.height = step.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return best;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(source, 0, 0, step.width, step.height);
      lastKey = key;
    }
    let url;
    try {
      url = canvas.toDataURL("image/jpeg", step.quality);
    } catch {
      return best;
    }
    if (!url || url === "data:,") return best;
    best = url;
    if (url.length <= PHOTO_TARGET_CHARS) return url;
  }
  return best;
}

export function isStoredPhoto(value) {
  return typeof value === "string" && value.length > 0;
}

// null maxAgeMs clears every stored photo. Invalid timestamps are kept.
export function isOlderThan(takenAt, now, maxAgeMs) {
  if (maxAgeMs == null) return true;
  if (typeof takenAt !== "number" || !Number.isFinite(takenAt)) return false;
  return now - takenAt >= maxAgeMs;
}

export function photoMaxAgeMs(choice) {
  if (choice === "all") return null;
  const days = Number(choice);
  if (!Number.isFinite(days) || days <= 0) {
    throw new Error("Choose how old the photos should be.");
  }
  return days * DAY_MS;
}

export function clearEntryPhotos(entry, now, maxAgeMs) {
  const next = { ...entry };
  let removed = 0;
  if (isStoredPhoto(next.startPhoto) && isOlderThan(next.startTime, now, maxAgeMs)) {
    next.startPhoto = null;
    removed += 1;
  }
  const endAt = next.endTime == null ? next.startTime : next.endTime;
  if (isStoredPhoto(next.endPhoto) && isOlderThan(endAt, now, maxAgeMs)) {
    next.endPhoto = null;
    removed += 1;
  }
  if (removed > 0) next.updatedAt = now;
  return { entry: next, removed };
}

export function stopMediaStream(stream) {
  if (!stream || typeof stream.getTracks !== "function") return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      /* already ended */
    }
  }
}

export async function extinguishTorch(track) {
  if (
    !track ||
    typeof track.getCapabilities !== "function" ||
    typeof track.applyConstraints !== "function"
  ) {
    return;
  }
  let caps;
  try {
    caps = track.getCapabilities();
  } catch {
    return;
  }
  if (!caps || caps.torch !== true) return;
  try {
    await track.applyConstraints({ advanced: [{ torch: false }] });
  } catch {
    /* light is already off */
  }
}

export async function releaseWakeLock(lock) {
  if (!lock || typeof lock.release !== "function") return;
  try {
    await lock.release();
  } catch {
    /* already released */
  }
}

export function terminateOcrHandle(handle) {
  if (!handle) return;
  if (typeof handle.then === "function") {
    handle.then((worker) => terminateOcrHandle(worker)).catch(() => {});
    return;
  }
  if (typeof handle.terminate !== "function") return;
  try {
    const result = handle.terminate();
    if (result && typeof result.catch === "function") result.catch(() => {});
  } catch {
    /* worker already stopped */
  }
}

// How far the preview magnifies when the camera cannot zoom on its own.
// The orange box still maps onto this magnified picture.
export const TARGET_ZOOM = 2.2;
export const DEFAULT_ZOOM = 3;
export const MAX_ZOOM = 8;
export const SHARP_VARIANCE = 80;
export const STEADY_DELTA = 10;

export function clampZoom(value) {
  if (!Number.isFinite(value)) return DEFAULT_ZOOM;
  const clamped = Math.min(MAX_ZOOM, Math.max(1, value));
  return Math.round(clamped * 10) / 10;
}

export function nativeZoomRange(capabilities) {
  const zoom = capabilities && capabilities.zoom;
  if (!zoom || typeof zoom.min !== "number" || typeof zoom.max !== "number") return null;
  if (!(zoom.max > zoom.min) || !(zoom.max > 1.05)) return null;
  const step = typeof zoom.step === "number" && zoom.step > 0 ? zoom.step : 0;
  return { min: zoom.min, max: zoom.max, step };
}

export function snapNativeZoom(value, range) {
  if (!range) return null;
  let next = Math.min(range.max, Math.max(range.min, value));
  if (range.step) {
    const steps = Math.round((next - range.min) / range.step);
    next = range.min + steps * range.step;
    next = Math.min(range.max, Math.max(range.min, next));
  }
  if (!(next > 1.01)) return null;
  return Math.round(next * 1000) / 1000;
}

// The camera's reported zoom is trusted only after getSettings confirms it.
// Anything the sensor did not actually apply is magnified by the page instead,
// so a later torch or focus change cannot leave the preview at 1x.
export function pageZoomFor(desired, appliedNative) {
  const want = clampZoom(desired);
  const applied = typeof appliedNative === "number" && appliedNative > 1.02 ? appliedNative : 1;
  const page = want / applied;
  if (page < 1.02) return 1;
  return Math.round(Math.min(MAX_ZOOM, page) * 100) / 100;
}

// Joins "136 126" and "136,126" before picking the longest digit run.
export function parseOdometerReading(text) {
  if (text == null) return null;
  let source = String(text).replace(/[Oo]/g, "0").replace(/[Il|]/g, "1");
  if (!source.trim()) return null;
  source = source.replace(/\d{1,3}(?:[, \t\u00a0\u202f]\d{3})+(?:\.\d+)?/g, (group) =>
    group.replace(/[, \t\u00a0\u202f]/g, ""),
  );
  source = source.replace(/(?:^|[^\d])((?:\d[ \t]+){3,6}\d)(?=$|[^\d])/g, (all, inner) =>
    all.replace(inner, inner.replace(/[ \t]+/g, "")),
  );
  source = source.replace(/[^0-9.]+/g, " ").trim();
  if (!source || /\d{8,}/.test(source)) return null;
  const decimals = source.match(/\d{4,7}\.\d\b/g) ?? [];
  const ints = source.match(/\d{2,7}/g) ?? [];
  if (decimals.length === 0 && ints.length === 0) return null;
  const longest = (list) =>
    list.reduce((best, item) => (item.replace(".", "").length > best.replace(".", "").length ? item : best));
  if (decimals.length > 0) {
    const best = longest(decimals);
    if (best.replace(".", "").length >= (ints.length > 0 ? longest(ints).length : 0)) return Number(best);
  }
  return Number(longest(ints));
}

// A short OCR result often dropped the leading digits. If putting the last
// reading's missing prefix back makes a number near that last reading, use it.
export function suggestOdometer(value, last) {
  if (!Number.isFinite(value) || value < 0) return null;
  if (!Number.isFinite(last)) return value;
  const lastInt = Math.trunc(Math.abs(last));
  const gotInt = Math.trunc(Math.abs(value));
  const lastStr = String(lastInt);
  const gotStr = String(gotInt);
  const near = (candidate) => candidate >= lastInt * 0.97 && candidate <= lastInt + 1500;
  if (near(gotInt)) return value;
  // One dropped leading digit, usually a thin 1. Two missing digits is a partial read.
  if (gotStr.length === lastStr.length - 1 && gotStr.length >= 4) {
    const repaired = Number(lastStr[0] + gotStr);
    if (Number.isFinite(repaired) && near(repaired)) {
      const fraction = Math.round((value - gotInt) * 10) / 10;
      return repaired + (fraction > 0 ? fraction : 0);
    }
  }
  return value;
}

export function isPlausibleOdometer(value, last) {
  const suggested = suggestOdometer(value, last);
  if (!Number.isFinite(suggested) || suggested < 0 || suggested > 9999999) return false;
  const digits = String(Math.trunc(Math.abs(suggested))).length;
  if (digits < 2 || digits > 7) return false;
  if (Number.isFinite(last)) {
    const lastDigits = String(Math.trunc(Math.abs(last))).length;
    if (digits < lastDigits - 1) return false;
  } else if (digits < 4) return false;
  return true;
}

export function sameOdometer(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return Math.round(a * 10) === Math.round(b * 10);
}

export function driveMinutes(start, end) {
  if (typeof start !== "number" || typeof end !== "number") return null;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return Math.round((end - start) / 60000);
}

export function formatDriveDuration(start, end) {
  const minutes = driveMinutes(start, end);
  if (minutes == null) return "";
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours <= 0) return `${mins}m`;
  return `${hours}h ${mins}m`;
}

export function formatLocalStamp(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "";
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function driveTimeLabel(start, end) {
  const started = formatLocalStamp(start);
  const ended = formatLocalStamp(end);
  const duration = formatDriveDuration(start, end);
  const span = started && ended ? `${started} – ${ended}` : started || ended;
  if (duration && span) return `${span} · ${duration}`;
  return duration || span;
}

// A jump past this is shown on the confirm screen instead of being saved quietly.
export const JUMP_MILES = 1000;
// Wide-frame guesses below this stay off the preview so a clock cannot move the box.
export const ODOMETER_SNAP_SCORE = 70;

// "short" means a thin digit was probably dropped. "low" means the number
// fell more than 3% under the last reading. "high" means it jumped more
// than 1,000 miles.
export function readingDoubt(value, lastValue) {
  if (!Number.isFinite(value) || !Number.isFinite(lastValue)) return null;
  const digits = (n) => String(Math.trunc(Math.abs(n))).length;
  if (digits(value) < digits(lastValue)) return "short";
  if (value < lastValue * 0.97) return "low";
  if (value > lastValue + JUMP_MILES) return "high";
  return null;
}

function clusterLines(groups) {
  const items = [];
  for (const group of groups || []) {
    if (!group || typeof group.text !== "string" || !group.text.trim()) continue;
    items.push({
      text: group.text.trim(),
      x: Number(group.x) || 0,
      y: Number(group.y) || 0,
      w: Math.max(0, Number(group.w) || 0),
      h: Math.max(1, Number(group.h) || 1),
      confidence: Number(group.confidence) || 0,
    });
  }
  const used = new Set();
  const lines = [];
  const order = items.map((item, index) => ({ item, index })).sort((a, b) => a.item.y - b.item.y);
  for (const entry of order) {
    if (used.has(entry.index)) continue;
    const line = [entry.item];
    used.add(entry.index);
    const mid = entry.item.y + entry.item.h / 2;
    for (const other of order) {
      if (used.has(other.index)) continue;
      const otherMid = other.item.y + other.item.h / 2;
      const tolerance = Math.max(entry.item.h, other.item.h) * 0.65;
      if (Math.abs(otherMid - mid) <= tolerance) {
        used.add(other.index);
        line.push(other.item);
      }
    }
    line.sort((a, b) => a.x - b.x);
    lines.push(line);
  }
  return lines;
}

function nearbyWords(line, index) {
  return [line[index - 1]?.text, line[index + 1]?.text].filter(Boolean).join(" ");
}

function clockText(text) {
  return /\d{1,2}:\d{2}/.test(String(text).replace(/\s/g, ""));
}

function tripText(text) {
  return /\bTRIP\b/i.test(text);
}

function tempText(text) {
  return /°|℉|℃|\bTEMP\b|\bTEMPERATURE\b|\d\s*°?\s*[FC]\b/i.test(text);
}

function speedText(text) {
  return /\bMPH\b|\bKPH\b|\bKM\/?H\b|\bSPEED\b/i.test(text);
}

function fuelText(text) {
  return /\bRANGE\b|\bFUEL\b|\bMPG\b|\bGAL\b|\bGALLONS?\b/i.test(text);
}

function numberTokens(text) {
  const source = String(text).replace(/[Oo]/g, "0").replace(/[Il|]/g, "1");
      if (clockText(source)) return [];
  const found = [];
  const pattern = /\d{1,7}(?:\.\d)?/g;
  let match;
  while ((match = pattern.exec(source))) {
    const raw = match[0];
    const whole = raw.split(".")[0];
    found.push({
      value: Number(raw),
      digits: whole.length,
      decimal: raw.includes("."),
    });
  }
  return found.filter((token) => Number.isFinite(token.value));
}

// Pick the odometer out of every digit group on a wide frame.
// Clocks, trip meters, temperatures, speeds, and fuel range lose.
// With a last reading, the closest value at or above it (within a plausible
// jump) wins. With none, the largest 5–7 digit integer wins.
export function scoreDigitGroups(groups, last) {
  const found = [];
  for (const line of clusterLines(groups)) {
    for (let index = 0; index < line.length; index += 1) {
      const word = line[index];
      const near = nearbyWords(line, index);
      const side = `${word.text} ${near}`;
      const tripSide = /^[ABab]$/.test(line[index - 1]?.text || "") || /^[ABab]$/.test(line[index + 1]?.text || "");
      for (const token of numberTokens(word.text)) {
        if (tripText(side) && (token.decimal || token.digits < 5)) continue;
        if (tripSide && (token.decimal || token.digits < 5)) continue;
        if (token.decimal && token.digits <= 4) continue;
        if (tempText(side) && token.digits <= 3) continue;
        if (speedText(side) && token.digits <= 3) continue;
        if (fuelText(side) && token.digits < 5) continue;
        if (/\b(MI|MILES)\b/i.test(near) && token.digits <= 3) continue;
        const band = token.digits >= 5 && token.digits <= 7;
        let score = 0;
        if (band && !token.decimal) score += 80;
        else if (band && token.decimal) score += 35;
        else if (token.digits === 4 && !token.decimal) score += 8;
        else score -= 40;
        if (Number.isFinite(last)) {
          if (token.value >= last && token.value <= last + JUMP_MILES) {
            score += 55 - Math.min(45, (token.value - last) / 40);
          } else if (token.value < last) score -= 35;
          else score -= 25;
        } else if (band && !token.decimal) {
          score += 20 + token.value / 10000;
        }
        score += Math.max(0, Math.min(100, word.confidence)) / 25;
        found.push({
          value: token.value,
          score,
          box: { x: word.x, y: word.y, w: word.w, h: word.h },
        });
      }
    }
  }
  found.sort((a, b) => b.score - a.score || b.value - a.value);
  if (!found.length) return null;
  const candidates = [];
  for (const item of found) {
    if (item.score < 10) continue;
    if (candidates.some((other) => Math.round(other.value * 10) === Math.round(item.value * 10))) continue;
    candidates.push({ value: item.value, score: item.score, box: item.box });
    if (candidates.length >= 3) break;
  }
  return { value: found[0].value, score: found[0].score, box: found[0].box, candidates };
}

// Inverse of the cover-crop used by the orange box, so a word's pixels
// can be drawn back onto the preview.
export function sourceRectToElement(spec) {
  if (!spec || !spec.rect) return null;
  const sourceWidth = spec.sourceWidth;
  const sourceHeight = spec.sourceHeight;
  const elementWidth = spec.elementWidth;
  const elementHeight = spec.elementHeight;
  const rect = spec.rect;
  if (!(sourceWidth > 0) || !(sourceHeight > 0) || !(elementWidth > 0) || !(elementHeight > 0)) return null;
  const sourceAspect = sourceWidth / sourceHeight;
  const elementAspect = elementWidth / elementHeight;
  let displayWidth;
  let displayHeight;
  let offsetX;
  let offsetY;
  if (sourceAspect > elementAspect) {
    displayHeight = elementHeight;
    displayWidth = elementHeight * sourceAspect;
    offsetX = (displayWidth - elementWidth) / 2;
    offsetY = 0;
  } else {
    displayWidth = elementWidth;
    displayHeight = elementWidth / sourceAspect;
    offsetX = 0;
    offsetY = (displayHeight - elementHeight) / 2;
  }
  const scaleX = sourceWidth / displayWidth;
  const scaleY = sourceHeight / displayHeight;
  return {
    x: rect.x / scaleX - offsetX,
    y: rect.y / scaleY - offsetY,
    width: rect.width / scaleX,
    height: rect.height / scaleY,
  };
}

export function frameContains(frame, inner) {
  if (!frame || !inner || !(inner.width > 0) || !(inner.height > 0)) return false;
  const x1 = Math.max(frame.x, inner.x);
  const y1 = Math.max(frame.y, inner.y);
  const x2 = Math.min(frame.x + frame.width, inner.x + inner.width);
  const y2 = Math.min(frame.y + frame.height, inner.y + inner.height);
  if (x2 <= x1 || y2 <= y1) return false;
  return ((x2 - x1) * (y2 - y1)) / (inner.width * inner.height) >= 0.7;
}

// Fractions of the camera preview, saved only after the box actually moves.
export function normalizeGuideBox(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const out = {};
  for (const [id, box] of Object.entries(value)) {
    if (!id || !box || typeof box !== "object") continue;
    const x = Number(box.x);
    const y = Number(box.y);
    const w = Number(box.w);
    const h = Number(box.h);
    if (![x, y, w, h].every(Number.isFinite)) continue;
    if (w < 0.08 || w > 0.98 || h < 0.025 || h > 0.55) continue;
    if (x < -0.02 || y < -0.02 || x > 1 || y > 1) continue;
    out[id] = {
      x: Math.min(0.92, Math.max(0, x)),
      y: Math.min(0.92, Math.max(0, y)),
      w: Math.min(0.98, w),
      h: Math.min(0.55, h),
    };
  }
  return Object.keys(out).length ? out : null;
}

export function chooseZoom(capabilities) {
  const zoom = capabilities && capabilities.zoom;
  if (!zoom || typeof zoom.min !== "number" || typeof zoom.max !== "number") return null;
  if (!(zoom.max > 1.05) || !(zoom.max > zoom.min)) return null;
  const step = typeof zoom.step === "number" && zoom.step > 0 ? zoom.step : 0;
  let value = Math.min(zoom.max, Math.max(zoom.min, TARGET_ZOOM));
  if (step) {
    const steps = Math.round((value - zoom.min) / step);
    value = zoom.min + steps * step;
    if (value < zoom.min) value = zoom.min;
    if (value > zoom.max) value = zoom.max;
  }
  if (!(value > 1.01)) return null;
  return Math.round(value * 1000) / 1000;
}

export function focusModeContinuous(capabilities) {
  const mode = capabilities && capabilities.focusMode;
  if (!mode) return false;
  if (typeof mode === "string") return mode === "continuous";
  if (typeof mode.includes === "function") return mode.includes("continuous");
  return false;
}

export function pointsOfInterestSupported(capabilities) {
  return Boolean(capabilities && capabilities.pointsOfInterest);
}

// object-fit: cover, object-position: center. Guide coordinates are CSS pixels
// relative to the video element's border box.
export function guideCropRect(spec) {
  const sourceWidth = spec.sourceWidth;
  const sourceHeight = spec.sourceHeight;
  const elementWidth = spec.elementWidth;
  const elementHeight = spec.elementHeight;
  const guide = spec.guide;
  if (sourceWidth <= 0 || sourceHeight <= 0 || elementWidth <= 0 || elementHeight <= 0) {
    throw new Error("The camera frame is not ready yet.");
  }
  const sourceAspect = sourceWidth / sourceHeight;
  const elementAspect = elementWidth / elementHeight;
  let displayWidth;
  let displayHeight;
  let offsetX;
  let offsetY;
  if (sourceAspect > elementAspect) {
    displayHeight = elementHeight;
    displayWidth = elementHeight * sourceAspect;
    offsetX = (displayWidth - elementWidth) / 2;
    offsetY = 0;
  } else {
    displayWidth = elementWidth;
    displayHeight = elementWidth / sourceAspect;
    offsetX = 0;
    offsetY = (displayHeight - elementHeight) / 2;
  }
  const scaleX = sourceWidth / displayWidth;
  const scaleY = sourceHeight / displayHeight;
  let x = (guide.x + offsetX) * scaleX;
  let y = (guide.y + offsetY) * scaleY;
  let width = guide.width * scaleX;
  let height = guide.height * scaleY;
  if (x < 0) {
    width += x;
    x = 0;
  }
  if (y < 0) {
    height += y;
    y = 0;
  }
  if (x + width > sourceWidth) width = sourceWidth - x;
  if (y + height > sourceHeight) height = sourceHeight - y;
  return {
    x: Math.max(0, Math.round(x)),
    y: Math.max(0, Math.round(y)),
    width: Math.max(1, Math.round(width)),
    height: Math.max(1, Math.round(height)),
  };
}

export function laplacianVariance(gray, width, height) {
  if (!gray || width < 3 || height < 3) return 0;
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  const step = width * height > 80000 ? 2 : 1;
  for (let y = 1; y < height - 1; y += step) {
    for (let x = 1; x < width - 1; x += step) {
      const index = y * width + x;
      const lap =
        gray[index] * 4 - gray[index - 1] - gray[index + 1] - gray[index - width] - gray[index + width];
      sum += lap;
      sumSq += lap * lap;
      count += 1;
    }
  }
  if (!count) return 0;
  const mean = sum / count;
  return sumSq / count - mean * mean;
}

export function meanAbsDelta(previous, next) {
  if (!previous || !next || previous.length !== next.length || previous.length === 0) {
    return Number.POSITIVE_INFINITY;
  }
  let sum = 0;
  for (let i = 0; i < previous.length; i += 1) sum += Math.abs(previous[i] - next[i]);
  return sum / previous.length;
}

export function assessGuide(canvas, previous) {
  const empty = { variance: 0, sample: null, sharp: false, steady: false, supported: false };
  if (!canvas || canvas.width < 3 || canvas.height < 3 || typeof document === "undefined") return empty;
  const width = 64;
  const height = 32;
  const sampleCanvas = document.createElement("canvas");
  sampleCanvas.width = width;
  sampleCanvas.height = height;
  const ctx = sampleCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return empty;
  ctx.drawImage(canvas, 0, 0, width, height);
  let image;
  try {
    image = ctx.getImageData(0, 0, width, height);
  } catch {
    return empty;
  }
  const gray = new Uint8Array(width * height);
  const data = image.data;
  for (let i = 0, p = 0; i < gray.length; i += 1, p += 4) {
    gray[i] = Math.round(data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114);
  }
  const variance = laplacianVariance(gray, width, height);
  const delta = meanAbsDelta(previous, gray);
  return {
    variance,
    sample: gray,
    sharp: variance >= SHARP_VARIANCE,
    steady: delta <= STEADY_DELTA,
    supported: true,
  };
}

function average(gray) {
  if (!gray.length) return 0;
  let sum = 0;
  for (let i = 0; i < gray.length; i += 1) sum += gray[i];
  return sum / gray.length;
}

function invertGray(gray) {
  const out = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i += 1) out[i] = 255 - gray[i];
  return out;
}

function percentile(hist, total, fraction, fromTop) {
  const target = Math.max(1, total * fraction);
  let seen = 0;
  if (fromTop) {
    for (let i = 255; i >= 0; i -= 1) {
      seen += hist[i];
      if (seen >= target) return i;
    }
    return 255;
  }
  for (let i = 0; i < 256; i += 1) {
    seen += hist[i];
    if (seen >= target) return i;
  }
  return 0;
}

function contrastStretch(gray) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i += 1) hist[gray[i]] += 1;
  let low = percentile(hist, gray.length, 0.02, false);
  let high = percentile(hist, gray.length, 0.02, true);
  const median = percentile(hist, gray.length, 0.5, false);
  // A thin row of digits is often less than 2% of the crop. The percentile
  // then lands on the dashboard and the stretch turns the whole photo black.
  if (median - low < 25) {
    for (let i = 0; i < 256; i += 1) {
      if (hist[i]) {
        low = i;
        break;
      }
    }
  }
  if (high - median < 12) {
    for (let i = 255; i >= 0; i -= 1) {
      if (hist[i]) {
        high = i;
        break;
      }
    }
  }
  if (high <= low + 8) {
    low = 0;
    high = 255;
  }
  const span = high - low || 1;
  const out = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i += 1) {
    let value = ((gray[i] - low) * 255) / span;
    if (value < 0) value = 0;
    if (value > 255) value = 255;
    out[i] = value;
  }
  return out;
}

function mildSharpen(gray, width, height) {
  if (width < 3 || height < 3) return gray;
  const out = new Uint8Array(gray);
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const index = y * width + x;
      const lap =
        gray[index] * 4 -
        gray[index - 1] -
        gray[index + 1] -
        gray[index - width] -
        gray[index + width];
      let value = gray[index] + lap * 0.22;
      if (value < 0) value = 0;
      if (value > 255) value = 255;
      out[index] = value;
    }
  }
  return out;
}

function adaptiveThreshold(gray, width, height) {
  const radius = Math.max(2, Math.min(16, Math.round(Math.min(width, height) / 8)));
  const bias = 8;
  const stride = width + 1;
  const integral = new Float64Array(stride * (height + 1));
  for (let y = 1; y <= height; y += 1) {
    let row = 0;
    for (let x = 1; x <= width; x += 1) {
      row += gray[(y - 1) * width + (x - 1)];
      integral[y * stride + x] = integral[(y - 1) * stride + x] + row;
    }
  }
  const out = new Uint8Array(gray.length);
  for (let y = 0; y < height; y += 1) {
    const y1 = Math.max(0, y - radius);
    const y2 = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x += 1) {
      const x1 = Math.max(0, x - radius);
      const x2 = Math.min(width - 1, x + radius);
      const count = (x2 - x1 + 1) * (y2 - y1 + 1);
      const sum =
        integral[(y2 + 1) * stride + (x2 + 1)] -
        integral[y1 * stride + (x2 + 1)] -
        integral[(y2 + 1) * stride + x1] +
        integral[y1 * stride + x1];
      const pixel = gray[y * width + x];
      out[y * width + x] = pixel * count <= sum - bias * count ? 0 : 255;
    }
  }
  return out;
}

function toDarkOnLight(gray) {
  return average(gray) < 127 ? invertGray(gray) : gray;
}

export function ocrScale(width, height) {
  const short = Math.min(width, height);
  const long = Math.max(width, height);
  if (!(short > 0) || !(long > 0)) return 1;
  let scale = 1;
  if (short < 96) scale = Math.min(5, 96 / short);
  else if (short > 150) scale = 120 / short;
  if (long * scale > 1600) scale = 1600 / long;
  if (scale < 0.2) scale = 0.2;
  return scale;
}

// Daytime clusters are dark digits on a pale LCD. Night clusters are the
// opposite. Glare makes one global threshold drop digits, so the binary
// pass uses a local threshold. Callers OCR each variant and keep the reading
// they agree on instead of discarding a clear photo.
export function grayVariantsForOcr(gray, width, height) {
  const sharp = mildSharpen(gray, width, height);
  const mean = average(sharp);
  const variants = [];
  if (mean >= 110) variants.push(contrastStretch(sharp));
  if (mean <= 150) variants.push(contrastStretch(invertGray(sharp)));
  const base = mean >= 127 ? sharp : invertGray(sharp);
  variants.push(toDarkOnLight(adaptiveThreshold(contrastStretch(base), width, height)));
  return variants;
}

function readScale(width, height) {
  const short = Math.min(width, height);
  const long = Math.max(width, height);
  if (!(short > 0) || !(long > 0)) return 1;
  // Thin 1s disappear unless the line is enlarged before it is read.
  let scale = short < 500 ? 3 : 1;
  if (long * scale > 3000) scale = 3000 / long;
  return scale < 1 ? 1 : scale;
}

function paintPaddedColor(gray, width, height, pad, color) {
  const canvas = document.createElement("canvas");
  canvas.width = width + pad * 2;
  canvas.height = height + pad * 2;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = color >= 128 ? "#ffffff" : "#000000";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const image = ctx.createImageData(width, height);
  for (let i = 0, p = 0; i < gray.length; i += 1, p += 4) {
    const value = gray[i] ?? 0;
    image.data[p] = value;
    image.data[p + 1] = value;
    image.data[p + 2] = value;
    image.data[p + 3] = 255;
  }
  ctx.putImageData(image, pad, pad);
  return canvas;
}

// A light LCD needs a white margin so a thin 1 at the edge is not clipped.
// A dark cluster needs a dark margin. The inverted copy covers the other case.
export function prepareOcrVariants(source) {
  if (!source || !(source.width > 0) || !(source.height > 0) || typeof document === "undefined") {
    return source ? [source] : [];
  }
  const scale = readScale(source.width, source.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [source];
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  let image;
  try {
    image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  } catch {
    return [source];
  }
  const gray = new Uint8Array(canvas.width * canvas.height);
  const data = image.data;
  for (let i = 0, p = 0; i < gray.length; i += 1, p += 4) {
    gray[i] = Math.round(data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114);
  }
  const light = average(gray) >= 128;
  const pad = 40;
  const painted = [
    paintPaddedColor(gray, canvas.width, canvas.height, pad, light ? 255 : 0),
    paintPaddedColor(invertGray(gray), canvas.width, canvas.height, pad, light ? 0 : 255),
  ].filter(Boolean);
  return painted.length ? painted : [source];
}

function readingKey(value) {
  return Math.round(value * 10);
}

// Prefer a shared reading. A tenth of a mile is kept when it is the same
// whole number as another pass and the confidences are close, because the
// decimal on a cluster is easy to drop.
export function selectReading(hits) {
  const usable = [];
  for (const hit of hits || []) {
    if (!hit || !Number.isFinite(hit.value) || hit.value < 0 || hit.value > 9999999.9) continue;
    const confidence = Number.isFinite(hit.confidence) ? hit.confidence : 0;
    usable.push({ value: hit.value, confidence });
  }
  if (!usable.length) return null;
  const groups = new Map();
  for (const hit of usable) {
    const key = readingKey(hit.value);
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { value: hit.value, confidence: hit.confidence, votes: 1 });
    } else {
      group.votes += 1;
      if (hit.confidence >= group.confidence) {
        group.confidence = hit.confidence;
        group.value = hit.value;
      }
    }
  }
  const digits = (value) => String(Math.abs(Math.trunc(value))).length;
  const ranked = [...groups.values()].sort((a, b) => {
    if (a.votes !== b.votes) return b.votes - a.votes;
    const lengthGap = digits(b.value) - digits(a.value);
    // A thin 1 often survives in only one pass, at nearly the same confidence.
    if (lengthGap !== 0 && Math.abs(a.confidence - b.confidence) <= 20) return lengthGap;
    if (a.confidence !== b.confidence) return b.confidence - a.confidence;
    return lengthGap;
  });
  const top = ranked[0];
  if (Number.isInteger(top.value)) {
    for (const other of ranked) {
      if (other === top) continue;
      const whole = Math.floor(other.value + 1e-6);
      const fraction = other.value - whole;
      if (
        whole === top.value &&
        fraction > 0.04 &&
        fraction < 0.96 &&
        other.confidence + 18 >= top.confidence
      ) {
        return other.value;
      }
    }
  }
  return top.value;
}

// Other readings from the same photo, so a doubtful result can be tapped instead of retyped.
export function rankReadings(hits, limit = 3) {
  const usable = [];
  for (const hit of hits || []) {
    if (!hit || !Number.isFinite(hit.value) || hit.value < 0 || hit.value > 9999999.9) continue;
    usable.push({ value: hit.value, confidence: Number.isFinite(hit.confidence) ? hit.confidence : 0 });
  }
  if (!usable.length) return [];
  const groups = new Map();
  for (const hit of usable) {
    const key = readingKey(hit.value);
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { value: hit.value, confidence: hit.confidence, votes: 1 });
    } else {
      group.votes += 1;
      if (hit.confidence >= group.confidence) {
        group.confidence = hit.confidence;
        group.value = hit.value;
      }
    }
  }
  const digits = (value) => String(Math.abs(Math.trunc(value))).length;
  return [...groups.values()]
    .sort((a, b) => {
      if (a.votes !== b.votes) return b.votes - a.votes;
      const lengthGap = digits(b.value) - digits(a.value);
      if (lengthGap !== 0 && Math.abs(a.confidence - b.confidence) <= 20) return lengthGap;
      if (a.confidence !== b.confidence) return b.confidence - a.confidence;
      return lengthGap;
    })
    .slice(0, limit)
    .map((group) => group.value);
}

export const PURPOSE_NAME_MAX = 40;

export const LEGACY_PURPOSE_LABELS = {
  amazon: "Business – Amazon delivery",
  business: "Business – other",
  personal: "Personal",
  commute: "Commute",
};

const LEGACY_PURPOSE_BUSINESS = {
  amazon: true,
  business: true,
  personal: false,
  commute: false,
};

export function freshPurposes(now = 1) {
  return [
    { id: "business", name: "Business", business: true, hidden: false, createdAt: now },
    { id: "personal", name: "Personal", business: false, hidden: false, createdAt: now + 1 },
    { id: "commute", name: "Commute", business: false, hidden: false, createdAt: now + 2 },
  ];
}

export function legacyPurposes(now = 1) {
  return [
    { id: "amazon", name: "Business – Amazon delivery", business: true, hidden: false, createdAt: now },
    { id: "business", name: "Business – other", business: true, hidden: false, createdAt: now + 1 },
    { id: "personal", name: "Personal", business: false, hidden: false, createdAt: now + 2 },
    { id: "commute", name: "Commute", business: false, hidden: false, createdAt: now + 3 },
  ];
}

export function cleanPurposeName(name) {
  return String(name ?? "").replace(/\s+/g, " ").trim();
}

export function purposeHint(business) {
  return business
    ? "Counted in the deduction estimate"
    : "Kept in the log, left out of the estimate";
}

export function purposeNameError(name, purposes, exceptId) {
  const clean = cleanPurposeName(name);
  if (!clean) return "Enter a purpose name.";
  if (clean.length > PURPOSE_NAME_MAX) return `Use a purpose name up to ${PURPOSE_NAME_MAX} characters.`;
  const key = clean.toLocaleLowerCase();
  const taken = (purposes || []).some((purpose) => {
    if (!purpose || purpose.hidden || purpose.id === exceptId) return false;
    return cleanPurposeName(purpose.name).toLocaleLowerCase() === key;
  });
  if (taken) return "You already have a purpose with that name.";
  return "";
}

export function purposeSlug(name) {
  return cleanPurposeName(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "purpose";
}

export function entryPurposeLabel(entry, purposes = []) {
  if (entry && typeof entry.purposeLabel === "string" && cleanPurposeName(entry.purposeLabel)) {
    return cleanPurposeName(entry.purposeLabel);
  }
  const id = entry && typeof entry.purpose === "string" ? entry.purpose : "";
  if (Object.prototype.hasOwnProperty.call(LEGACY_PURPOSE_LABELS, id)) return LEGACY_PURPOSE_LABELS[id];
  const found = (purposes || []).find((purpose) => purpose && purpose.id === id);
  if (found && found.name) return found.name;
  return id;
}

export function entryCountsAsBusiness(entry, purposes = []) {
  if (entry && typeof entry.purposeBusiness === "boolean") return entry.purposeBusiness;
  const id = entry && typeof entry.purpose === "string" ? entry.purpose : "";
  if (Object.prototype.hasOwnProperty.call(LEGACY_PURPOSE_BUSINESS, id)) return LEGACY_PURPOSE_BUSINESS[id];
  const found = (purposes || []).find((purpose) => purpose && purpose.id === id);
  return found ? !!found.business : false;
}

export function visiblePurposes(purposes) {
  return [...(purposes || [])].filter((purpose) => purpose && !purpose.hidden).sort((a, b) => a.createdAt - b.createdAt);
}

export const BACKUP_TRIP_GAP = 20;
export const BACKUP_MAX_AGE_MS = 14 * 86400000;
export const BACKUP_PREFIX = "triplog-backup";

// The first backup of a day is the date. Another one the same day adds the time
// so Android does not have to overwrite the earlier download.
export function backupFilename(now, lastBackupAt) {
  const date = new Date(now);
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  let sameDay = false;
  if (typeof lastBackupAt === "number" && Number.isFinite(lastBackupAt)) {
    const prev = new Date(lastBackupAt);
    sameDay = prev.getFullYear() === date.getFullYear() && prev.getMonth() === date.getMonth() && prev.getDate() === date.getDate();
  }
  if (!sameDay) return `${BACKUP_PREFIX}-${day}.json`;
  const clock = `${String(date.getHours()).padStart(2, "0")}${String(date.getMinutes()).padStart(2, "0")}`;
  return `${BACKUP_PREFIX}-${day}-${clock}.json`;
}

export function looksLikeTrip(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (typeof value.id !== "string" || value.id.length === 0) return false;
  if (typeof value.startOdometer !== "number" || !Number.isFinite(value.startOdometer)) return false;
  return typeof value.vehicleId === "string" || typeof value.vehicleName === "string" || typeof value.purpose === "string" || typeof value.startTime === "number";
}

export function backupReminderDue({ tripCount, oldestTripAt, now, lastBackupAt, lastBackupTripCount }) {
  if (!tripCount) return false;
  const backedUp = typeof lastBackupAt === "number" && Number.isFinite(lastBackupAt);
  const counted = typeof lastBackupTripCount === "number" && Number.isFinite(lastBackupTripCount) ? lastBackupTripCount : 0;
  if (!backedUp) {
    const oldEnough = typeof oldestTripAt === "number" && Number.isFinite(oldestTripAt) && now - oldestTripAt >= BACKUP_MAX_AGE_MS;
    return tripCount >= BACKUP_TRIP_GAP || oldEnough;
  }
  return tripCount - counted >= BACKUP_TRIP_GAP || now - lastBackupAt >= BACKUP_MAX_AGE_MS;
}

export function mergeBackup(current, incoming) {
  const source = incoming && incoming.kind === "routebook-backup" ? incoming : null;
  if (!source || !Array.isArray(source.entries)) {
    return { ok: false, error: "That file is not a TripLog Beta backup." };
  }
  const entries = [...(current.entries || [])];
  const vehicles = [...(current.vehicles || [])];
  const purposes = [...(current.purposes || [])];
  const entryIds = new Set(entries.map((row) => row && row.id));
  const vehicleIds = new Set(vehicles.map((row) => row && row.id));
  const purposeIds = new Set(purposes.map((row) => row && row.id));
  let restored = 0;
  for (const row of source.entries) {
    if (!looksLikeTrip(row) || entryIds.has(row.id)) continue;
    entries.push(row);
    entryIds.add(row.id);
    restored += 1;
  }
  let room = Math.max(0, 6 - vehicles.filter(Boolean).length);
  for (const row of source.vehicles || []) {
    if (!row || typeof row.id !== "string" || vehicleIds.has(row.id) || room <= 0) continue;
    vehicles.push(row);
    vehicleIds.add(row.id);
    room -= 1;
  }
  for (const row of source.purposes || []) {
    if (!row || typeof row.id !== "string" || purposeIds.has(row.id)) continue;
    purposes.push(row);
    purposeIds.add(row.id);
  }
  return { ok: true, restored, entries, vehicles, purposes };
}

export function purposesForChips(purposes, entries) {
  const list = [...(purposes || [])];
  const byId = new Map(list.map((purpose) => [purpose.id, purpose]));
  const used = new Set();
  for (const entry of entries || []) {
    if (entry && typeof entry.purpose === "string" && entry.purpose) used.add(entry.purpose);
  }
  const chips = list.filter((purpose) => !purpose.hidden || used.has(purpose.id));
  for (const id of used) {
    if (byId.has(id)) continue;
    chips.push({
      id,
      name: entryPurposeLabel({ purpose: id }, list),
      business: entryCountsAsBusiness({ purpose: id }, list),
      hidden: true,
      createdAt: 0,
    });
  }
  return chips.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || a.name.localeCompare(b.name));
}

export function looksLikeVehicle(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (typeof value.id !== "string" || value.id.length === 0) return false;
  if (typeof value.name !== "string") return false;
  const name = value.name.trim();
  if (!name || name.length > 32) return false;
  if (typeof value.business === "boolean") return false;
  if (typeof value.startOdometer === "number") return false;
  return typeof value.createdAt === "number";
}

export function looksLikePurpose(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (typeof value.id !== "string" || value.id.length === 0) return false;
  if (typeof value.name !== "string" || value.name.trim().length === 0) return false;
  return typeof value.business === "boolean";
}

export function isOpenTrip(entry) {
  if (!looksLikeTrip(entry)) return false;
  if (entry.origin === "added-later" || entry.origin === "imported") return false;
  if (entry.startSource === "added-later" || entry.startSource === "imported") return false;
  if (typeof entry.miles === "number" && Number.isFinite(entry.miles)) return false;
  return entry.endOdometer == null && entry.endTime == null;
}

// Defaults are for a phone that has never stored a log. Any saved row, including
// the on-phone journal, means this is not a first install.
export function shouldSeedDefaults(state) {
  const vehicles = (state && state.vehicles) || [];
  const entries = (state && state.entries) || [];
  const purposes = (state && state.purposes) || [];
  const prefs = (state && state.prefs) || [];
  const journal = state && state.journal;
  const journalRows = journal
    ? (journal.vehicles || []).length +
      (journal.purposes || []).length +
      (journal.prefs || []).length +
      (Array.isArray(journal.entries) ? journal.entries.length : 0) +
      (journal.activeTrip ? 1 : 0)
    : 0;
  return (
    vehicles.length === 0 &&
    entries.length === 0 &&
    purposes.length === 0 &&
    prefs.length === 0 &&
    journalRows === 0
  );
}

export function missingRows(existing, incoming, accept) {
  const have = new Set(
    (existing || []).map((row) => row && row.id).filter((id) => typeof id === "string" && id),
  );
  const add = [];
  for (const row of incoming || []) {
    if (!accept(row) || have.has(row.id)) continue;
    add.push(row);
    have.add(row.id);
  }
  return add;
}

// IRS business standard mileage rate, oldest first. A trip before the first date uses that rate.
export const MILEAGE_RATES = [
  { from: "2026-01-01", rate: 0.725 },
  { from: "2026-07-01", rate: 0.76 },
];

export const MILE_DEDUCTION = MILEAGE_RATES[0].rate;

function localYmd(ms) {
  const date = new Date(ms);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function mileageRate(ms) {
  const earliest = MILEAGE_RATES[0].rate;
  if (typeof ms !== "number" || !Number.isFinite(ms)) return earliest;
  const ymd = localYmd(ms);
  let rate = earliest;
  for (const row of MILEAGE_RATES) {
    if (ymd >= row.from) rate = row.rate;
    else break;
  }
  return rate;
}

export function mileageWriteOff(miles, ms) {
  if (typeof miles !== "number" || !Number.isFinite(miles)) return 0;
  return Math.round(miles * mileageRate(ms) * 100) / 100;
}

function cents(dollars) {
  return Math.round(dollars * 100) / 100;
}

export function rateBlurb(now = Date.now()) {
  const ymd = typeof now === "number" ? localYmd(now) : localYmd(Date.now());
  let index = 0;
  for (let i = 0; i < MILEAGE_RATES.length; i += 1) {
    if (ymd >= MILEAGE_RATES[i].from) index = i;
  }
  const current = MILEAGE_RATES[index];
  const mills = Math.round(current.rate * 1000);
  const price = mills % 10 ? (mills / 1000).toFixed(3) : (mills / 1000).toFixed(2);
  const prior = index > 0 ? MILEAGE_RATES[index - 1] : null;
  let earlier = "";
  if (prior) {
    const priorCents = prior.rate * 100;
    const label = Number.isInteger(priorCents) ? `${priorCents}¢` : `${priorCents.toFixed(1)}¢`;
    const [year, month, day] = current.from.split("-").map(Number);
    const when = new Date(year, month - 1, day).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    earlier = `${label} before ${when}`;
  }
  return { rate: current.rate, price, earlier };
}

export function tripMiles(entry) {
  if (!entry || typeof entry !== "object") return null;
  const start = entry.startOdometer;
  const end = entry.endOdometer;
  if (typeof start === "number" && typeof end === "number" && Number.isFinite(start) && Number.isFinite(end)) {
    const miles = Math.round((end - start) * 10) / 10;
    return miles < 0 ? null : miles;
  }
  if (start == null && end == null && typeof entry.miles === "number" && Number.isFinite(entry.miles) && entry.miles >= 0) {
    return Math.round(entry.miles * 10) / 10;
  }
  return null;
}

export function cleanVehicleName(name) {
  const trimmed = String(name ?? "").trim().replace(/\s+/g, " ");
  if (trimmed.length < 1 || trimmed.length > 32) return "";
  return trimmed;
}

export function purposeLooksBusiness(name) {
  const clean = cleanPurposeName(name).toLocaleLowerCase();
  if (!clean || clean === "personal" || clean === "commute") return false;
  return clean.startsWith("business") || clean.includes("amazon delivery");
}

export function tripMatchKey({ date, vehicleName, purposeName, startOdometer, endOdometer, miles }) {
  const vehicle = cleanVehicleName(vehicleName).toLocaleLowerCase();
  const purpose = cleanPurposeName(purposeName).toLocaleLowerCase();
  const both = startOdometer != null && endOdometer != null;
  const mileage = both ? `${startOdometer}|${endOdometer}|` : `||${miles == null ? "" : miles}`;
  return `${date || ""}|${vehicle}|${mileage}|${purpose}`;
}

export function entryMatchKey(entry, purposes = []) {
  const date = formatYmd(entry && entry.startTime);
  const start = typeof entry?.startOdometer === "number" ? roundTenth(entry.startOdometer) : null;
  const end = typeof entry?.endOdometer === "number" ? roundTenth(entry.endOdometer) : null;
  const miles = start == null && end == null ? tripMiles(entry) : null;
  return tripMatchKey({
    date,
    vehicleName: entry && entry.vehicleName,
    purposeName: entryPurposeLabel(entry, purposes),
    startOdometer: start,
    endOdometer: end,
    miles,
  });
}

function roundTenth(value) {
  return Math.round(value * 10) / 10;
}

function formatYmd(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "";
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function checkDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1990 || year > 2100) return null;
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return { y: year, mo: month, d: day };
}

function parseYmd(value) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (match) return checkDate(+match[1], +match[2], +match[3]);
  match = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(text);
  if (match) {
    let year = +match[3];
    if (year < 100) year += 2000;
    return checkDate(year, +match[1], +match[2]);
  }
  if (!text.includes(":")) {
    const parsed = Date.parse(text);
    if (!Number.isNaN(parsed)) {
      const date = new Date(parsed);
      return checkDate(date.getFullYear(), date.getMonth() + 1, date.getDate());
    }
  }
  return null;
}

function parseClock(value) {
  const text = String(value ?? "").trim();
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]m)?$/i.exec(text);
  if (!match) return null;
  let hour = +match[1];
  const minute = +match[2];
  const suffix = (match[3] || "").toLowerCase();
  if (minute > 59) return null;
  if (suffix) {
    if (hour < 1 || hour > 12) return null;
    if (suffix === "pm" && hour < 12) hour += 12;
    if (suffix === "am" && hour === 12) hour = 0;
  } else if (hour > 23) return null;
  return { h: hour, min: minute };
}

function parseStamp(value) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})/.exec(text);
  if (iso) {
    const date = checkDate(+iso[1], +iso[2], +iso[3]);
    const clock = parseClock(`${iso[4]}:${iso[5]}`);
    if (!date || !clock) return null;
    return { ...date, ...clock };
  }
  if (!text.includes(":")) return null;
  const parsed = Date.parse(text);
  if (Number.isNaN(parsed)) return null;
  const date = new Date(parsed);
  if (Number.isNaN(date.getTime())) return null;
  return { y: date.getFullYear(), mo: date.getMonth() + 1, d: date.getDate(), h: date.getHours(), min: date.getMinutes() };
}

function localMs(date, clock) {
  return new Date(date.y, date.mo - 1, date.d, clock ? clock.h : 0, clock ? clock.min : 0, 0, 0).getTime();
}

function ymdString(date) {
  return `${date.y}-${String(date.mo).padStart(2, "0")}-${String(date.d).padStart(2, "0")}`;
}

function parseMileageNumber(value) {
  const text = String(value ?? "").trim().replace(/[$,]/g, "");
  if (!text) return { blank: true };
  if (!/^\d+(\.\d+)?$/.test(text)) return { error: "Use a number for the odometer or miles." };
  const number = roundTenth(Number(text));
  if (!Number.isFinite(number) || number < 0 || number > 9999999) return { error: "That reading is out of range." };
  return { value: number };
}

function parseCsvTable(text) {
  const source = String(text ?? "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  const pushRow = () => {
    row.push(cell);
    if (row.some((part) => String(part).trim() !== "")) rows.push({ line, cells: row });
    row = [];
    cell = "";
    line += 1;
  };
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") pushRow();
    else if (ch !== "\r") cell += ch;
  }
  if (cell.length || row.length) pushRow();
  if (!rows.length) return { headers: [], records: [] };
  return {
    headers: rows[0].cells.map((header) => String(header).trim()),
    records: rows.slice(1),
  };
}

function headerSlots(headers) {
  const slots = {};
  headers.forEach((header, index) => {
    const key = header.trim().toLowerCase().replace(/\s+/g, " ");
    if (!slots[key]) slots[key] = [];
    slots[key].push(index);
  });
  return slots;
}

function cellAt(cells, index) {
  if (index == null || index < 0 || index >= cells.length) return "";
  return String(cells[index] ?? "").trim();
}

export function buildPastTrip(input) {
  const now = input && typeof input.now === "number" ? input.now : Date.now();
  const date = parseYmd(input && input.date);
  if (!date) return { ok: false, error: "Enter the date of the trip." };
  const today = parseYmd(formatYmd(now));
  if (today && ymdString(date) > ymdString(today)) return { ok: false, error: "The date can’t be in the future." };
  const startClock = String(input.startClock ?? "").trim();
  const endClock = String(input.endClock ?? "").trim();
  const startParsed = startClock ? parseClock(startClock) : null;
  const endParsed = endClock ? parseClock(endClock) : null;
  if (startClock && !startParsed) return { ok: false, error: "Enter the start time as hours and minutes." };
  if (endClock && !endParsed) return { ok: false, error: "Enter the end time as hours and minutes." };
  const startOdo = parseMileageNumber(input.startOdometer);
  const endOdo = parseMileageNumber(input.endOdometer);
  const miles = parseMileageNumber(input.miles);
  if (startOdo.error || endOdo.error || miles.error) return { ok: false, error: "Use a number for the odometer or miles." };
  const hasStart = !startOdo.blank;
  const hasEnd = !endOdo.blank;
  const hasMiles = !miles.blank;
  if (hasStart !== hasEnd) return { ok: false, error: "Enter both odometer readings, or leave them blank and enter the miles." };
  if (!hasStart && !hasMiles) return { ok: false, error: "Enter a start and end odometer, or the total miles." };
  if (hasStart && hasEnd && endOdo.value < startOdo.value) return { ok: false, error: "The end reading is lower than the start." };
  if (hasMiles && miles.value < 0) return { ok: false, error: "Miles can’t be negative." };
  const startTime = localMs(date, startParsed);
  const endTime = endParsed ? localMs(date, endParsed) : null;
  if (startParsed && endParsed && endTime <= startTime) return { ok: false, error: "The end time has to be after the start time." };
  const dateOnly = !startParsed && !endParsed;
  const storedMiles = hasStart ? null : miles.value;
  const shownMiles = hasStart ? roundTenth(endOdo.value - startOdo.value) : storedMiles;
  const times = startParsed && endParsed
    ? `${String(startParsed.h).padStart(2, "0")}:${String(startParsed.min).padStart(2, "0")}–${String(endParsed.h).padStart(2, "0")}:${String(endParsed.min).padStart(2, "0")}`
    : startParsed
      ? `${String(startParsed.h).padStart(2, "0")}:${String(startParsed.min).padStart(2, "0")}`
      : "";
  return {
    ok: true,
    entry: {
      startOdometer: hasStart ? startOdo.value : null,
      endOdometer: hasEnd ? endOdo.value : null,
      miles: storedMiles,
      startTime,
      endTime,
      dateOnly,
      note: cleanPurposeName(input.note || "").slice(0, 400),
    },
    summary: {
      date: ymdString(date),
      times,
      miles: `${shownMiles} mi`,
    },
  };
}

// Sample file offered from Import CSV. Dates stay in the past relative to this build.
export const CSV_IMPORT_TEMPLATE = [
  "date,start time,end time,vehicle,start odometer,end odometer,miles,purpose,note",
  "2026-12-01,08:30,12:55,My car,48431,48484.6,,Amazon,Route 4",
  "2026-12-03,5:20 PM,8:05 PM,My car,48484.6,48512.3,,DoorDash,",
  "2026-12-04,,,My car,,,13.7,Personal,Errands",
].join("\n") + "\n";

export function planCsvImport({ text, entries, vehicles, purposes, now }) {
  const table = parseCsvTable(text);
  const slots = headerSlots(table.headers);
  if (!slots.date || !slots.vehicle || !slots.purpose || (!slots.miles && !slots["start odometer"])) {
    return { ok: false, error: "That file is not a TripLog Beta mileage CSV." };
  }
  const clockStart = slots["start time"] ? slots["start time"][0] : null;
  const stampStart = slots["start time"] && slots["start time"].length > 1 ? slots["start time"][1] : null;
  const clockEnd = slots["end time"] ? slots["end time"][0] : null;
  const stampEnd = slots["end time"] && slots["end time"].length > 1 ? slots["end time"][1] : null;
  const taken = new Set((entries || []).map((entry) => entryMatchKey(entry, purposes)));
  const knownVehicles = new Map();
  for (const vehicle of vehicles || []) {
    const name = cleanVehicleName(vehicle && vehicle.name);
    if (name) knownVehicles.set(name.toLocaleLowerCase(), vehicle);
  }
  const knownPurposes = new Map();
  for (const purpose of purposes || []) {
    const name = cleanPurposeName(purpose && purpose.name);
    if (name) knownPurposes.set(name.toLocaleLowerCase(), purpose);
  }
  let room = Math.max(0, 6 - (vehicles || []).filter((vehicle) => vehicle && cleanVehicleName(vehicle.name)).length);
  const newVehicles = [];
  const newPurposes = [];
  const rows = [];
  const errors = [];
  let duplicates = 0;
  let found = 0;
  const today = formatYmd(typeof now === "number" ? now : Date.now());
  for (const record of table.records) {
    const cells = record.cells;
    // A spreadsheet's trailing ",,,,,,," rows are not trips and are not errors.
    if (cells.every((part) => String(part ?? "").trim() === "")) continue;
    found += 1;
    const dateText = cellAt(cells, slots.date[0]);
    const vehicleText = cellAt(cells, slots.vehicle[0]);
    const purposeText = cellAt(cells, slots.purpose[0]);
    const note = cellAt(cells, slots.note ? slots.note[0] : -1);
    let date = parseYmd(dateText);
    let startClock = null;
    let endClock = null;
    const startRaw = clockStart == null ? "" : cellAt(cells, clockStart);
    const endRaw = clockEnd == null ? "" : cellAt(cells, clockEnd);
    const startKind = startRaw ? (parseClock(startRaw) && !startRaw.includes(",") && !/[a-z]{3,}/i.test(startRaw) ? "clock" : "other") : "blank";
    if (startKind === "clock") startClock = parseClock(startRaw);
    else if (startRaw) {
      const stamp = parseStamp(startRaw);
      if (!stamp) {
        errors.push({ line: record.line, reason: "The start time could not be read." });
        continue;
      }
      if (!date) date = { y: stamp.y, mo: stamp.mo, d: stamp.d };
      startClock = { h: stamp.h, min: stamp.min };
    } else if (stampStart != null && cellAt(cells, stampStart)) {
      const stamp = parseStamp(cellAt(cells, stampStart));
      if (stamp) startClock = { h: stamp.h, min: stamp.min };
    }
    if (endRaw && parseClock(endRaw) && !endRaw.includes(",")) endClock = parseClock(endRaw);
    else if (endRaw) {
      const stamp = parseStamp(endRaw);
      if (!stamp) {
        errors.push({ line: record.line, reason: "The end time could not be read." });
        continue;
      }
      endClock = { h: stamp.h, min: stamp.min };
    } else if (stampEnd != null && cellAt(cells, stampEnd)) {
      const stamp = parseStamp(cellAt(cells, stampEnd));
      if (stamp) endClock = { h: stamp.h, min: stamp.min };
    }
    if (!date) {
      errors.push({ line: record.line, reason: "The date could not be read." });
      continue;
    }
    if (today && ymdString(date) > today) {
      errors.push({ line: record.line, reason: "The date is in the future." });
      continue;
    }
    const vehicleName = cleanVehicleName(vehicleText);
    if (!vehicleName) {
      errors.push({ line: record.line, reason: "Enter a vehicle name up to 32 characters." });
      continue;
    }
    const purposeName = cleanPurposeName(purposeText);
    if (!purposeName) {
      errors.push({ line: record.line, reason: "The purpose is missing." });
      continue;
    }
    if (purposeName.length > PURPOSE_NAME_MAX) {
      errors.push({ line: record.line, reason: `Use a purpose name up to ${PURPOSE_NAME_MAX} characters.` });
      continue;
    }
    const startOdo = parseMileageNumber(cellAt(cells, slots["start odometer"] ? slots["start odometer"][0] : -1));
    const endOdo = parseMileageNumber(cellAt(cells, slots["end odometer"] ? slots["end odometer"][0] : -1));
    const miles = parseMileageNumber(cellAt(cells, slots.miles ? slots.miles[0] : -1));
    if (startOdo.error || endOdo.error || miles.error) {
      errors.push({ line: record.line, reason: "A mileage number could not be read." });
      continue;
    }
    const hasStart = !startOdo.blank;
    const hasEnd = !endOdo.blank;
    const hasMiles = !miles.blank;
    if (hasStart !== hasEnd) {
      errors.push({ line: record.line, reason: "Enter both odometer readings, or just the miles." });
      continue;
    }
    if (!hasStart && !hasMiles) {
      errors.push({ line: record.line, reason: "The miles are missing." });
      continue;
    }
    if (hasStart && endOdo.value < startOdo.value) {
      errors.push({ line: record.line, reason: "The end reading is lower than the start." });
      continue;
    }
    if (startClock && endClock) {
      const startTime = localMs(date, startClock);
      const endTime = localMs(date, endClock);
      if (endTime <= startTime) {
        errors.push({ line: record.line, reason: "The end time has to be after the start time." });
        continue;
      }
    }
    const vehicleKey = vehicleName.toLocaleLowerCase();
    if (!knownVehicles.has(vehicleKey)) {
      if (room <= 0) {
        errors.push({ line: record.line, reason: "TripLog Beta keeps up to 6 vehicles." });
        continue;
      }
      room -= 1;
      knownVehicles.set(vehicleKey, { name: vehicleName });
      newVehicles.push({ name: vehicleName });
    }
    const purposeKey = purposeName.toLocaleLowerCase();
    if (!knownPurposes.has(purposeKey)) {
      const business = purposeLooksBusiness(purposeName);
      knownPurposes.set(purposeKey, { name: purposeName, business });
      newPurposes.push({ name: purposeName, business });
    }
    const startTime = localMs(date, startClock);
    const endTime = endClock ? localMs(date, endClock) : null;
    const identity = tripMatchKey({
      date: ymdString(date),
      vehicleName,
      purposeName,
      startOdometer: hasStart ? startOdo.value : null,
      endOdometer: hasEnd ? endOdo.value : null,
      miles: hasStart ? null : miles.value,
    });
    if (taken.has(identity)) {
      duplicates += 1;
      continue;
    }
    taken.add(identity);
    rows.push({
      identity,
      vehicleName,
      purposeName,
      note: note.slice(0, 400),
      startOdometer: hasStart ? startOdo.value : null,
      endOdometer: hasEnd ? endOdo.value : null,
      miles: hasStart ? null : miles.value,
      startTime,
      endTime,
      dateOnly: !startClock && !endClock,
    });
  }
  return { ok: true, found, rows, duplicates, errors, newVehicles, newPurposes };
}

export function trackingSavings(entries, purposes, now = Date.now()) {
  const year = new Date(now).getFullYear();
  let miles = 0;
  let business = 0;
  let yearMiles = 0;
  let yearBusiness = 0;
  let deduction = 0;
  let yearDeduction = 0;
  for (const entry of entries || []) {
    const amount = tripMiles(entry);
    if (amount == null) continue;
    miles += amount;
    const counts = entryCountsAsBusiness(entry, purposes);
    const dollars = counts ? amount * mileageRate(entry.startTime) : 0;
    if (counts) business += amount;
    deduction += dollars;
    if (typeof entry.startTime === "number" && new Date(entry.startTime).getFullYear() === year) {
      yearMiles += amount;
      if (counts) yearBusiness += amount;
      yearDeduction += dollars;
    }
  }
  return {
    miles: roundTenth(miles),
    deduction: cents(deduction),
    yearMiles: roundTenth(yearMiles),
    yearDeduction: cents(yearDeduction),
    year,
  };
}

// Home "This year" card. Local Jan 1 through the next Jan 1.
// Same miles rule as the month card: no end reading and no miles means the trip is still open and is left out.
// miles is every completed trip. The write-off uses business miles only.
export function yearToDate(entries, purposes, now = Date.now()) {
  const date = new Date(now);
  const start = new Date(date.getFullYear(), 0, 1).getTime();
  const end = new Date(date.getFullYear() + 1, 0, 1).getTime();
  let miles = 0;
  let businessMiles = 0;
  let trips = 0;
  let deduction = 0;
  for (const entry of entries || []) {
    if (!entry || typeof entry.startTime !== "number" || !Number.isFinite(entry.startTime)) continue;
    if (entry.startTime < start || entry.startTime >= end) continue;
    const amount = tripMiles(entry);
    if (amount == null) continue;
    trips += 1;
    miles += amount;
    if (entryCountsAsBusiness(entry, purposes)) {
      businessMiles += amount;
      deduction += amount * mileageRate(entry.startTime);
    }
  }
  return {
    year: date.getFullYear(),
    miles: roundTenth(miles),
    businessMiles: roundTenth(businessMiles),
    trips,
    deduction: cents(deduction),
  };
}

function startOfLocalDay(ms) {
  const date = new Date(ms);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

// Sunday 00:00 local through the following Sunday 00:00.
export function startOfWeek(ms) {
  const day = new Date(startOfLocalDay(ms));
  day.setDate(day.getDate() - day.getDay());
  return day.getTime();
}

export function weekId(ms) {
  const start = new Date(startOfWeek(ms));
  return `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`;
}

function addLocalDays(ms, days) {
  const date = new Date(ms);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

export function formatMiles(value) {
  const rounded = roundTenth(value);
  if (Math.abs(rounded - Math.round(rounded)) < 0.001) return String(Math.round(rounded));
  return rounded.toFixed(1);
}

export function formatUsd(value) {
  return Number(value || 0).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

// Same month: "Nov 22 – 28". Across months: "Nov 29 – Dec 5".
// Across years the later year is on the end date: "Dec 27 – Jan 2, 2027".
export function formatWeekRange(startMs, endMs) {
  const start = new Date(startMs);
  const end = new Date(endMs);
  const startMonth = start.toLocaleDateString("en-US", { month: "short" });
  const endMonth = end.toLocaleDateString("en-US", { month: "short" });
  if (start.getFullYear() !== end.getFullYear()) {
    return `${startMonth} ${start.getDate()} – ${endMonth} ${end.getDate()}, ${end.getFullYear()}`;
  }
  if (start.getMonth() !== end.getMonth()) return `${startMonth} ${start.getDate()} – ${endMonth} ${end.getDate()}`;
  return `${startMonth} ${start.getDate()} – ${end.getDate()}`;
}

export function weekHeading(startMs, now = Date.now()) {
  const range = formatWeekRange(startMs, addLocalDays(startMs, 6));
  const current = startOfWeek(now);
  if (startMs === current) return `This week · ${range}`;
  if (startMs === addLocalDays(current, -7)) return `Last week · ${range}`;
  return range;
}

function summarizeRows(rows, purposes) {
  const categories = new Map();
  let miles = 0;
  let businessMiles = 0;
  let deduction = 0;
  for (const entry of rows) {
    const amount = tripMiles(entry);
    const label = entryPurposeLabel(entry, purposes) || "Purpose";
    const business = entryCountsAsBusiness(entry, purposes);
    const category = categories.get(label) || { name: label, miles: 0, businessMiles: 0, dollars: 0 };
    if (amount != null) {
      category.miles += amount;
      miles += amount;
      if (business) {
        const dollars = amount * mileageRate(entry.startTime);
        category.businessMiles += amount;
        category.dollars += dollars;
        businessMiles += amount;
        deduction += dollars;
      }
    }
    categories.set(label, category);
  }
  const order = [];
  for (const purpose of purposes || []) {
    const name = purpose && purpose.name;
    if (name && categories.has(name) && !order.includes(name)) order.push(name);
  }
  for (const name of categories.keys()) if (!order.includes(name)) order.push(name);
  const listed = order.map((name) => {
    const category = categories.get(name);
    return {
      name,
      miles: roundTenth(category.miles),
      businessMiles: roundTenth(category.businessMiles),
      deduction: cents(category.dollars),
    };
  }).filter((category) => category.miles > 0);
  return {
    shifts: rows.length,
    miles: roundTenth(miles),
    businessMiles: roundTenth(businessMiles),
    deduction: cents(deduction),
    categories: listed,
  };
}

export function categoryLine(categories) {
  return (categories || []).map((category) => {
    const miles = `${formatMiles(category.miles)} mi`;
    if (category.businessMiles > 0) return `${category.name} ${miles} · ${formatUsd(category.deduction)}`;
    return `${category.name} ${miles}`;
  }).join(" · ");
}

function roundGap(value) {
  return Math.round(value * 10) / 10;
}

// Completed trips with both readings, oldest first, per vehicle.
export function odometerGaps(entries) {
  const byVehicle = new Map();
  for (const entry of entries || []) {
    if (!entry || !entry.vehicleId) continue;
    if (typeof entry.startOdometer !== "number" || typeof entry.endOdometer !== "number") continue;
    const list = byVehicle.get(entry.vehicleId) || [];
    list.push(entry);
    byVehicle.set(entry.vehicleId, list);
  }
  const gaps = [];
  for (const [vehicleId, list] of byVehicle) {
    list.sort((a, b) => (a.startTime || 0) - (b.startTime || 0) || String(a.id).localeCompare(String(b.id)));
    for (let i = 1; i < list.length; i += 1) {
      const prev = list[i - 1];
      const next = list[i];
      const miles = roundGap(next.startOdometer - prev.endOdometer);
      if (Math.abs(miles) < 0.05) continue;
      const unverified = prev.startVerified === false || prev.endVerified === false || next.startVerified === false;
      gaps.push({
        id: `${prev.id}>${next.id}`,
        vehicleId,
        vehicleName: next.vehicleName || prev.vehicleName || "Vehicle",
        prevId: prev.id,
        nextId: next.id,
        from: prev.endOdometer,
        to: next.startOdometer,
        miles,
        since: prev.endTime || prev.startTime || next.startTime,
        unverified,
        typo: miles < 0,
      });
    }
  }
  return gaps;
}

export function yearTripMiles(entries, purposes, vehicleId, year) {
  let business = 0;
  let all = 0;
  const rows = [];
  for (const entry of entries || []) {
    if (!entry || entry.vehicleId !== vehicleId) continue;
    if (typeof entry.startTime !== "number" || new Date(entry.startTime).getFullYear() !== year) continue;
    const amount = tripMiles(entry);
    if (amount == null) continue;
    all += amount;
    const businessTrip = entryCountsAsBusiness(entry, purposes);
    if (businessTrip) business += amount;
    rows.push(entry);
  }
  return { business: roundTenth(business), all: roundTenth(all), rows };
}

// Optional start and end readings. Missing ones stay blank instead of inventing miles.
export function yearOdometerSummary({ start, end, businessMiles }) {
  const business = roundTenth(businessMiles || 0);
  if (typeof start !== "number" || typeof end !== "number") {
    return { total: null, business, personal: null, percent: null, missing: typeof start !== "number" ? "start" : "end" };
  }
  const total = roundGap(end - start);
  if (total < 0) return { total, business, personal: null, percent: null, typo: true, missing: "" };
  const personal = roundGap(total - business);
  const percent = total > 0 ? Math.round((business / total) * 1000) / 10 : 0;
  return { total, business, personal, percent, missing: "", typo: false };
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
}

export function buildYearReportHtml({ year, entries, vehicles, purposes, readings, rate, vehicleId, purposeId }) {
  const vehicleName = (id) => {
    const found = (vehicles || []).find((item) => item.id === id);
    return found ? found.name : "Vehicle";
  };
  const rows = (entries || []).filter((entry) => {
    if (!entry || typeof entry.startTime !== "number" || new Date(entry.startTime).getFullYear() !== year) return false;
    if (tripMiles(entry) == null) return false;
    if (vehicleId && entry.vehicleId !== vehicleId) return false;
    if (purposeId && entry.purpose !== purposeId) return false;
    return true;
  }).sort((a, b) => a.startTime - b.startTime);
  const rateNumber = typeof rate === "number" && rate >= 0 ? rate : null;
  const byCat = new Map();
  const byVeh = new Map();
  let business = 0;
  for (const entry of rows) {
    const miles = tripMiles(entry);
    const label = entryPurposeLabel(entry, purposes) || "Purpose";
    const counts = entryCountsAsBusiness(entry, purposes);
    const cat = byCat.get(label) || { miles: 0, business: 0 };
    cat.miles += miles;
    if (counts) { cat.business += miles; business += miles; }
    byCat.set(label, cat);
    const veh = byVeh.get(entry.vehicleId) || { miles: 0, business: 0 };
    veh.miles += miles;
    if (counts) veh.business += miles;
    byVeh.set(entry.vehicleId, veh);
  }
  const money = rateNumber == null ? "" : formatUsd(Math.round(business * rateNumber * 100) / 100);
  const tripRows = rows.map((entry) => {
    const miles = tripMiles(entry);
    const when = new Date(entry.startTime);
    const date = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, "0")}-${String(when.getDate()).padStart(2, "0")}`;
    const verified = entry.startVerified === false || entry.endVerified === false ? "Unverified" : "Verified";
    return `<tr><td>${esc(date)}</td><td>${esc(entryPurposeLabel(entry, purposes))}</td><td>${esc(entry.vehicleName || vehicleName(entry.vehicleId))}</td><td>${entry.startOdometer ?? ""}</td><td>${entry.endOdometer ?? ""}</td><td>${formatMiles(miles)}</td><td>${esc(verified)}</td></tr>`;
  }).join("");
  const catRows = [...byCat.entries()].map(([name, item]) => `<tr><td>${esc(name)}</td><td>${formatMiles(item.miles)}</td><td>${formatMiles(item.business)}</td></tr>`).join("");
  const vehRows = [...byVeh.entries()].map(([id, item]) => `<tr><td>${esc(vehicleName(id))}</td><td>${formatMiles(item.miles)}</td><td>${formatMiles(item.business)}</td></tr>`).join("");
  const readingRows = (vehicles || []).filter((vehicle) => !vehicleId || vehicle.id === vehicleId).map((vehicle) => {
    const reading = (readings || []).find((item) => item.vehicleId === vehicle.id && item.year === year) || {};
    const summary = yearOdometerSummary({
      start: typeof reading.start === "number" ? reading.start : null,
      end: typeof reading.end === "number" ? reading.end : null,
      businessMiles: yearTripMiles(entries, purposes, vehicle.id, year).business,
    });
    const span = summary.missing === "start" ? "Add a start-of-year reading" : summary.missing === "end" ? "Add an end-of-year reading" : summary.typo ? "End is lower than start" : `${formatMiles(summary.total)} mi total · ${formatMiles(summary.personal)} personal · ${summary.percent}% business`;
    return `<tr><td>${esc(vehicle.name)}</td><td>${reading.start ?? ""}</td><td>${reading.end ?? ""}</td><td>${esc(span)}</td></tr>`;
  }).join("");
  return `<article id="year-report"><h1>TripLog Beta · ${year}</h1><p>Estimate only, not tax advice.</p><p>IRS rate: ${rateNumber == null ? "enter current IRS rate" : `$${rateNumber} per business mile`} · Estimated deduction: ${money || "—"}</p><h2>Trips</h2><table><thead><tr><th>Date</th><th>Purpose</th><th>Vehicle</th><th>Start</th><th>End</th><th>Miles</th><th>Status</th></tr></thead><tbody>${tripRows || `<tr><td colspan="7">No trips for this choice.</td></tr>`}</tbody></table><h2>By purpose</h2><table><thead><tr><th>Purpose</th><th>Miles</th><th>Business</th></tr></thead><tbody>${catRows || `<tr><td colspan="3">None</td></tr>`}</tbody></table><h2>By vehicle</h2><table><thead><tr><th>Vehicle</th><th>Miles</th><th>Business</th></tr></thead><tbody>${vehRows || `<tr><td colspan="3">None</td></tr>`}</tbody></table><h2>Year odometer</h2><table><thead><tr><th>Vehicle</th><th>Start</th><th>End</th><th>Summary</th></tr></thead><tbody>${readingRows}</tbody></table></article>`;
}

export function weekHeaderLine(summary) {
  const count = summary.shifts;
  return `${count} ${count === 1 ? "shift" : "shifts"} · ${formatMiles(summary.miles)} mi · ${formatUsd(summary.deduction)}`;
}

// Newest Sunday–Saturday week first. Weeks with no rows are omitted.
export function groupEntriesByWeek(entries, purposes, now = Date.now()) {
  const buckets = new Map();
  const undated = [];
  for (const entry of entries || []) {
    if (!entry || typeof entry.startTime !== "number" || !Number.isFinite(entry.startTime)) {
      if (entry) undated.push(entry);
      continue;
    }
    const start = startOfWeek(entry.startTime);
    const rows = buckets.get(start) || [];
    rows.push(entry);
    buckets.set(start, rows);
  }
  const groups = [...buckets.entries()].sort((a, b) => b[0] - a[0]).map(([start, rows]) => {
    rows.sort((a, b) => b.startTime - a.startTime);
    return {
      key: weekId(start),
      start,
      title: weekHeading(start, now),
      entries: rows,
      ...summarizeRows(rows, purposes),
    };
  });
  if (undated.length) {
    groups.push({
      key: "undated",
      start: 0,
      title: "No date",
      entries: undated,
      ...summarizeRows(undated, purposes),
    });
  }
  return groups;
}

export const APP_BUILD = "triplog-beta";
export const TALLY_FORM_ID = "gbM7oO";
export const TALLY_EMBED_SRC = "https://tally.so/widgets/embed.js";

// A coarse label only. No model number, no location.
export function coarseDevice(ua) {
  const s = String(ua || "");
  let phone = "Desktop";
  if (/iPhone|iPad|iPod/.test(s)) phone = "iPhone";
  else if (/Android/.test(s)) phone = "Android";
  let browser = "Browser";
  if (/Edg\/|EdgiOS/.test(s)) browser = "Edge";
  else if (/CriOS/.test(s) || (/Chrome\//.test(s) && !/Edg\//.test(s))) browser = "Chrome";
  else if (/FxiOS/.test(s) || /Firefox\//.test(s)) browser = "Firefox";
  else if (/Safari\//.test(s)) browser = "Safari";
  return `${phone} ${browser}`;
}

// Tally can preselect a multiple-choice question only when that question's
// default answer is a hidden field. This form does not have that default
// today, so how_did_it_go is sent for the day it does. The value is the
// option text, exactly.
export function feedbackHiddenFields(input) {
  const source = input || {};
  const fields = {};
  for (const key of ["result", "version", "device", "ocr_value", "final_value", "seconds"]) {
    if (source[key] == null || source[key] === "") continue;
    fields[key] = String(source[key]);
  }
  if (source.choice) fields.how_did_it_go = String(source.choice);
  return fields;
}

export function feedbackFormUrl(input) {
  const params = new URLSearchParams(feedbackHiddenFields(input));
  const query = params.toString();
  return query ? `https://tally.so/r/${TALLY_FORM_ID}?${query}` : `https://tally.so/r/${TALLY_FORM_ID}`;
}

export function activeTripPlan(entries, stored) {
  const list = entries || [];
  const open = list.find((row) => isOpenTrip(row)) || null;
  if (open) return { active: open, insert: null, clear: false };
  if (!stored || !isOpenTrip(stored)) return { active: null, insert: null, clear: stored != null };
  const existing = list.find((row) => row && row.id === stored.id);
  if (existing) return { active: null, insert: null, clear: true };
  return { active: stored, insert: stored, clear: false };
}
