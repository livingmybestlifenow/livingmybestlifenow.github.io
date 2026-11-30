// On-device photo and capture policy for MilEZJot.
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

// "short" means a thin digit was probably dropped. "low" means the number
// fell more than 3% under the last reading for this vehicle.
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

export function readingDoubt(value, lastValue) {
  if (!Number.isFinite(value) || !Number.isFinite(lastValue)) return null;
  const digits = (n) => String(Math.trunc(Math.abs(n))).length;
  if (digits(value) < digits(lastValue)) return "short";
  if (value < lastValue * 0.97) return "low";
  return null;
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
    return { ok: false, error: "That file is not a MilEZJot backup." };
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
  return looksLikeTrip(entry) && entry.endOdometer == null && entry.endTime == null;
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

export function activeTripPlan(entries, stored) {
  const list = entries || [];
  const open = list.find((row) => isOpenTrip(row)) || null;
  if (open) return { active: open, insert: null, clear: false };
  if (!stored || !isOpenTrip(stored)) return { active: null, insert: null, clear: stored != null };
  const existing = list.find((row) => row && row.id === stored.id);
  if (existing) return { active: null, insert: null, clear: true };
  return { active: stored, insert: stored, clear: false };
}
