// SPAKE2 (RFC 9382) on P-256, same construction as the mileage app's desktop link.
// The short pairing code never leaves the two browsers. The relay only sees
// blinded points and MACs. One wrong guess cannot be checked offline.
// The domain strings are RoutineJot's, so a mileage-app code cannot open this channel.
const P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
const ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn;
const GX = 0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296n;
const GY = 0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5n;
const G = { x: GX, y: GY };

// RFC 9382 compressed seeds for P-256.
const M_COMP = hexToBytes("02886e2f97ace46e55ba9dd7242579f2993b64e16ef3dcab95afd497333d8fa12f");
const N_COMP = hexToBytes("03d8bbd6c639c62937b04d997f38c3770719c629d7014d49a24b4f98baa1292b49");

const ID_A = new TextEncoder().encode("desktop");
const ID_B = new TextEncoder().encode("phone");

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function mod(n) {
  const r = n % P;
  return r >= 0n ? r : r + P;
}

function modPow(base, exp, modulus) {
  let result = 1n;
  let b = base % modulus;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % modulus;
    b = (b * b) % modulus;
    e >>= 1n;
  }
  return result;
}

function inv(n) {
  return modPow(mod(n), P - 2n, P);
}

function os2ip(bytes) {
  let n = 0n;
  for (const byte of bytes) n = (n << 8n) + BigInt(byte);
  return n;
}

function i2osp(n, len) {
  const out = new Uint8Array(len);
  let x = n;
  for (let i = len - 1; i >= 0; i -= 1) {
    out[i] = Number(x & 0xffn);
    x >>= 8n;
  }
  return out;
}

function onCurve(point) {
  if (!point) return false;
  const y2 = mod(point.y * point.y);
  const right = mod(point.x * point.x * point.x - 3n * point.x + B);
  return y2 === right;
}

function add(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (a.x === b.x) {
    if ((a.y + b.y) % P === 0n) return null;
    return dbl(a);
  }
  const slope = mod((b.y - a.y) * inv(b.x - a.x));
  const x = mod(slope * slope - a.x - b.x);
  const y = mod(slope * (a.x - x) - a.y);
  return { x, y };
}

function dbl(point) {
  if (!point || point.y === 0n) return null;
  const slope = mod((3n * point.x * point.x - 3n) * inv(2n * point.y));
  const x = mod(slope * slope - 2n * point.x);
  const y = mod(slope * (point.x - x) - point.y);
  return { x, y };
}

function neg(point) {
  if (!point) return null;
  return { x: point.x, y: point.y === 0n ? 0n : P - point.y };
}

function scalarMult(point, scalar) {
  let result = null;
  let addend = point;
  let k = scalar % ORDER;
  while (k > 0n) {
    if (k & 1n) result = add(result, addend);
    addend = dbl(addend);
    k >>= 1n;
  }
  return result;
}

function modSqrt(n) {
  return modPow(mod(n), (P + 1n) / 4n, P);
}

function decompress(bytes) {
  if (bytes.length !== 33 || (bytes[0] !== 2 && bytes[0] !== 3)) throw new Error("Bad SPAKE2 point.");
  const x = os2ip(bytes.subarray(1));
  const y2 = mod(x * x * x - 3n * x + B);
  let y = modSqrt(y2);
  if (mod(y * y) !== y2) throw new Error("SPAKE2 point is not on the curve.");
  const odd = (y & 1n) === 1n;
  if ((bytes[0] === 3) !== odd) y = P - y;
  return { x, y };
}

function encode(point) {
  if (!point || !onCurve(point)) throw new Error("SPAKE2 point is not on the curve.");
  const out = new Uint8Array(65);
  out[0] = 4;
  out.set(i2osp(point.x, 32), 1);
  out.set(i2osp(point.y, 32), 33);
  return out;
}

function decode(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length !== 65 || bytes[0] !== 4) throw new Error("SPAKE2 point is not on the curve.");
  const point = { x: os2ip(bytes.subarray(1, 33)), y: os2ip(bytes.subarray(33)) };
  if (!onCurve(point) || scalarMult(point, ORDER)) throw new Error("SPAKE2 point is not on the curve.");
  return point;
}

const M = decompress(M_COMP);
const Npt = decompress(N_COMP);

function concat(parts) {
  const len = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(len);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function prefixed(bytes) {
  const len = new Uint8Array(8);
  let n = bytes.length;
  for (let i = 0; i < 8; i += 1) {
    len[i] = n & 0xff;
    n = Math.floor(n / 256);
  }
  return concat([len, bytes]);
}

function b64url(bytes) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(text) {
  const padded = String(text).replace(/-/g, "+").replace(/_/g, "/");
  const mod = padded.length % 4;
  const base = padded + (mod ? "=".repeat(4 - mod) : "");
  const binary = atob(base);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function sha256(bytes) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

async function hmacSha256(keyBytes, message) {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, message));
}

async function hkdfBytes(ikm, info, length) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "HKDF",
    hash: "SHA-256",
    salt: new Uint8Array(32),
    info,
  }, key, length * 8);
  return new Uint8Array(bits);
}

function passwordScalar(code) {
  // The alphabet is 30 bits. SPAKE2 still stops an offline search: the relay
  // never sees a value it can check without a fresh online guess.
  return sha256(new TextEncoder().encode(`routinejot-spake2-w-v1:${code}`)).then((digest) => {
    const w = os2ip(digest) % ORDER;
    return w === 0n ? 1n : w;
  });
}

function randomScalar() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const scalar = os2ip(bytes) % ORDER;
  return scalar === 0n ? 1n : scalar;
}

async function transcriptKeys(idA, idB, pA, pB, shared, w) {
  const tt = concat([
    prefixed(idA),
    prefixed(idB),
    prefixed(pA),
    prefixed(pB),
    prefixed(encode(shared)),
    prefixed(i2osp(w, 32)),
  ]);
  const hashed = await sha256(tt);
  const ke = hashed.slice(0, 16);
  const ka = hashed.slice(16);
  const confirm = await hkdfBytes(ka, new TextEncoder().encode("ConfirmationKeys"), 32);
  const kcA = confirm.slice(0, 16);
  const kcB = confirm.slice(16);
  const macA = await hmacSha256(kcA, tt);
  const macB = await hmacSha256(kcB, tt);
  const aes = await hkdfBytes(hashed, new TextEncoder().encode("routinejot-sync-v1"), 32);
  return { macA, macB, aes };
}

async function ecdhX(scalar, own, peer) {
  const jwk = {
    kty: "EC",
    crv: "P-256",
    d: b64url(i2osp(scalar, 32)),
    x: b64url(i2osp(own.x, 32)),
    y: b64url(i2osp(own.y, 32)),
    ext: true,
  };
  const priv = await crypto.subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  const pub = await crypto.subtle.importKey("raw", encode(peer), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: pub }, priv, 256));
  return bits;
}

// role is "desktop" (SPAKE2 party A) or "phone" (party B).
export async function beginSpake(role, code) {
  if (role !== "desktop" && role !== "phone") throw new Error("The pairing role is missing.");
  const w = await passwordScalar(code);
  const scalar = randomScalar();
  const mine = scalarMult(G, scalar);
  const blind = scalarMult(role === "desktop" ? M : Npt, w);
  const outgoing = add(mine, blind);
  const point = b64url(encode(outgoing));
  return {
    point,
    async finish(peerPoint) {
      const peer = decode(b64urlDecode(peerPoint));
      const unblind = scalarMult(role === "desktop" ? Npt : M, w);
      const their = add(peer, neg(unblind));
      if (!their) throw new Error("That code didn't match. Look at the computer for a new one.");
      const shared = scalarMult(their, scalar);
      if (!shared) throw new Error("That code didn't match. Look at the computer for a new one.");
      const viaWebCrypto = await ecdhX(scalar, mine, their);
      if (!bytesEqual(viaWebCrypto, i2osp(shared.x, 32))) {
        throw new Error("That code didn't match. Look at the computer for a new one.");
      }
      const pA = role === "desktop" ? encode(outgoing) : encode(peer);
      const pB = role === "desktop" ? encode(peer) : encode(outgoing);
      const keys = await transcriptKeys(ID_A, ID_B, pA, pB, shared, w);
      const mineMac = role === "desktop" ? keys.macA : keys.macB;
      const theirMac = role === "desktop" ? keys.macB : keys.macA;
      return {
        confirm: b64url(mineMac),
        aes: keys.aes,
        matches(peerConfirm) {
          return bytesEqual(theirMac, b64urlDecode(peerConfirm));
        },
      };
    },
  };
}

export async function spake2Fixture({ w, x, y, idA, idB }) {
  const X = scalarMult(G, x);
  const Y = scalarMult(G, y);
  const pA = add(scalarMult(M, w), X);
  const pB = add(scalarMult(Npt, w), Y);
  const shared = scalarMult(add(pB, neg(scalarMult(Npt, w))), x);
  const keys = await transcriptKeys(
    new TextEncoder().encode(idA),
    new TextEncoder().encode(idB),
    encode(pA),
    encode(pB),
    shared,
    w,
  );
  return {
    pA: encode(pA),
    pB: encode(pB),
    K: encode(shared),
    macA: keys.macA,
    macB: keys.macB,
  };
}

export function bytesToHex(bytes) {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
