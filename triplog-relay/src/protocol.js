// What the relay is allowed to forward. Trip data never matches these shapes.
export const ROOM_TTL_MS = 4 * 60 * 1000;
export const MAX_SIGNAL_CHARS = 12000;

export function roomFresh(born, now) {
  return typeof born === "number" && Number.isFinite(born) && now >= born && now - born < ROOM_TTL_MS;
}

export function signalAllowed(data) {
  if (typeof data !== "string" || data.length < 2 || data.length > MAX_SIGNAL_CHARS) return false;
  let message;
  try {
    message = JSON.parse(data);
  } catch {
    return false;
  }
  if (!message || typeof message !== "object" || Array.isArray(message)) return false;
  const keys = Object.keys(message);
  if (message.t === "offer" || message.t === "answer") {
    return keys.length === 2 && keys.includes("t") && typeof message.sdp === "string" && message.sdp.length > 0 && message.sdp.length < 10000;
  }
  if (message.t === "ice") {
    if (!keys.includes("t") || keys.length > 2) return false;
    if (message.candidate == null) return true;
    if (typeof message.candidate !== "object" || Array.isArray(message.candidate)) return false;
    return typeof message.candidate.candidate === "string" && message.candidate.candidate.length < 2000;
  }
  // SPAKE2 blinded point, or the HMAC that confirms it. Still not a trip.
  if (message.t === "pake") {
    return keys.length === 2 && typeof message.p === "string" && /^[A-Za-z0-9_-]{80,120}$/.test(message.p);
  }
  if (message.t === "mac") {
    return keys.length === 2 && typeof message.m === "string" && /^[A-Za-z0-9_-]{40,80}$/.test(message.m);
  }
  if (message.t === "ping") return keys.length === 1;
  return false;
}

// A first-time code room still dies at four minutes. A persistent room stays
// up while a socket is open and is forgotten once it is empty.
export function roomAlarmAction({ mode, sockets }) {
  if (mode === "persist" && sockets > 0) return "hold";
  return "expire";
}
