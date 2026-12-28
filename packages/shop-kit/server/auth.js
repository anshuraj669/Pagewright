// Passwords and sessions for shop owners. Web Crypto only, so the same code runs in
// Cloudflare Workers and in Node's tests. Passwords are stored as PBKDF2-SHA-256 hashes
// with a random salt per account; a session is a random token kept in an HttpOnly cookie.

const ITERATIONS = 100_000; // The most Cloudflare Workers allow for PBKDF2.
export const SESSION_COOKIE = "__Host-shopkit_session";
export const SESSION_SECONDS = 14 * 24 * 60 * 60;

const encoder = new TextEncoder();
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const unhex = (text) => new Uint8Array(text.match(/../g).map((h) => parseInt(h, 16)));

/** A random hex string of the given number of bytes. */
export function randomHex(bytes = 32) {
  return hex(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256));
}

/**
 * Hash a new password.
 *
 * :param password: The owner's password.
 * :return: {salt, hash, iterations}, all safe to store.
 */
export async function hashPassword(password) {
  const salt = randomHex(16);
  return { salt, iterations: ITERATIONS, hash: await derive(password, unhex(salt), ITERATIONS) };
}

/** Compare two equal-length strings without stopping at the first difference. */
function sameText(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Check a password against a stored hash.
 *
 * :param password: What the owner typed.
 * :param stored: {salt, hash, iterations} from hashPassword().
 * :return: True when it matches.
 */
export async function verifyPassword(password, stored) {
  if (!stored?.salt || !stored?.hash) return false;
  return sameText(await derive(password, unhex(stored.salt), stored.iterations ?? ITERATIONS), stored.hash);
}

/** The Set-Cookie value that starts a session. */
export function sessionCookie(token) {
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Lax`;
}

/** The Set-Cookie value that ends a session. */
export function clearedCookie() {
  return `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

/** The session token in a request's cookies, or "". */
export function sessionToken(request) {
  const cookies = request.headers.get("Cookie") ?? "";
  for (const part of cookies.split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === SESSION_COOKIE) {
      const token = value.join("=");
      return /^[0-9a-f]{64}$/.test(token) ? token : "";
    }
  }
  return "";
}

/** A plausible email address, lower-cased, or "" when it is not one. */
export function cleanEmail(value) {
  const email = String(value ?? "").trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

/** Why a new password is not good enough, or "" when it is fine. */
export function passwordProblem(password) {
  if (typeof password !== "string" || password.length < 10) return "Use a password of at least 10 characters.";
  if (password.length > 200) return "Use a password of at most 200 characters.";
  return "";
}
