import { openLocalValue, sealLocalValue } from "../../data/local/deviceVault";
import type { AuthUser } from "./auth";
import { ACCOUNT_SUSPENDED_MESSAGE, readAccountLockout, recordOfflineSuccess, recordPasswordFailure } from "./accountLockout";

const OFFLINE_UNLOCK_KEY_PREFIX = "contribution_offline_unlock_v1:";
const SIGNED_OUT_KEY = "contribution_offline_sign_in_v1";
const PBKDF2_ITERATIONS = 210_000;
const DERIVED_KEY_BYTES = 32;

type StoredOfflineCredential = {
  version: 1;
  salt: string;
  hash: string;
  iterations: number;
};

function credentialKey(userId: string): string {
  return `${OFFLINE_UNLOCK_KEY_PREFIX}${userId}`;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function derivePasswordHash(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<Uint8Array> {
  const passwordKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: new Uint8Array(salt),
      iterations
    },
    passwordKey,
    DERIVED_KEY_BYTES * 8
  );
  return new Uint8Array(bits);
}

function hashesMatch(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left[index] ^ right[index];
  }
  return difference === 0;
}

/** Saves a one-way password verifier after the server has authenticated the user. */
export async function saveOfflineUnlockCredential(
  userId: string,
  password: string
): Promise<void> {
  try {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await derivePasswordHash(password, salt, PBKDF2_ITERATIONS);
    const credential: StoredOfflineCredential = {
      version: 1,
      salt: bytesToBase64(salt),
      hash: bytesToBase64(hash),
      iterations: PBKDF2_ITERATIONS
    };
    localStorage.setItem(credentialKey(userId), JSON.stringify(credential));
  } catch (error) {
    // Authentication must remain available if storage or Web Crypto is disabled.
    clearOfflineUnlockCredential(userId);
    console.warn("Offline unlock could not be enabled:", error);
  }
}

export async function verifyOfflineUnlockCredential(
  userId: string,
  password: string
): Promise<boolean | null> {
  try {
    const raw = localStorage.getItem(credentialKey(userId));
    if (!raw) return null;
    return await verifyCredential(raw, password);
  } catch {
    return null;
  }
}

async function verifyCredential(raw: string, password: string): Promise<boolean | null> {
  try {
    const credential = JSON.parse(raw) as Partial<StoredOfflineCredential>;
    if (
      credential.version !== 1 ||
      typeof credential.salt !== "string" ||
      typeof credential.hash !== "string" ||
      typeof credential.iterations !== "number" ||
      credential.iterations < 100_000
    ) {
      return null;
    }
    const actual = await derivePasswordHash(
      password,
      base64ToBytes(credential.salt),
      credential.iterations
    );
    return hashesMatch(actual, base64ToBytes(credential.hash));
  } catch {
    return null;
  }
}

type SignedOutSession = { user: AuthUser; credential: string; project: string };

// A disconnected sign-out can park one unrevoked session. Seal its verifier
// together with the identity so they cannot be substituted independently.
export async function parkOfflineSession(user: AuthUser) {
  const credential = localStorage.getItem(credentialKey(user.id));
  if (!user.taskSessionToken || !credential || readAccountLockout(user.id).suspended) return false;
  const sealed = await sealLocalValue({
    user, credential, project: import.meta.env.VITE_SUPABASE_URL ?? ""
  } satisfies SignedOutSession);
  if (credential !== localStorage.getItem(credentialKey(user.id)) || readAccountLockout(user.id).suspended) return false;
  localStorage.setItem(SIGNED_OUT_KEY, JSON.stringify({
    iv: bytesToBase64(sealed.iv), ciphertext: bytesToBase64(new Uint8Array(sealed.ciphertext))
  }));
  return true;
}

export function forgetOfflineSession() {
  localStorage.removeItem(SIGNED_OUT_KEY);
}

async function readOfflineSession(raw: string) {
  try {
    const { iv, ciphertext } = JSON.parse(raw);
    const session = await openLocalValue<SignedOutSession>({
      encrypted: 1, iv: base64ToBytes(iv), ciphertext: new Uint8Array(base64ToBytes(ciphertext)).buffer
    });
    if (session.project === (import.meta.env.VITE_SUPABASE_URL ?? "") && session.user.taskSessionToken) return session;
  } catch {
    // A missing vault key or invalid envelope cannot authenticate a user.
  }
}

export async function resumeOfflineSession(username: string, password: string) {
  const raw = localStorage.getItem(SIGNED_OUT_KEY);
  const saved = raw && await readOfflineSession(raw);
  if (!saved) throw new Error("Une connexion Internet est requise.");
  const { user, credential } = saved;
  if (username.trim() !== user.username) return null;
  if (readAccountLockout(user.id).suspended) throw new Error(ACCOUNT_SUSPENDED_MESSAGE);
  const matches = await verifyCredential(credential, password);
  if (localStorage.getItem(SIGNED_OUT_KEY) !== raw || matches === null) return null;
  if (!matches) {
    const failure = recordPasswordFailure(user.id, user.taskSessionToken);
    if (failure.suspended) throw new Error(ACCOUNT_SUSPENDED_MESSAGE);
    return null;
  }
  if (!recordOfflineSuccess(user.id)) throw new Error(ACCOUNT_SUSPENDED_MESSAGE);
  localStorage.setItem(credentialKey(user.id), credential);
  return user;
}

export async function forgetRejectedSession(username: string) {
  const raw = localStorage.getItem(SIGNED_OUT_KEY);
  if (!raw) return;
  const saved = await readOfflineSession(raw);
  if (saved?.user.username === username.trim() && localStorage.getItem(SIGNED_OUT_KEY) === raw) forgetOfflineSession();
}

export function clearOfflineUnlockCredential(userId: string): void {
  try {
    localStorage.removeItem(credentialKey(userId));
  } catch {
    // Ignore storage errors during logout.
  }
}

export function isNetworkAuthenticationError(error: unknown): boolean {
  const details = error && typeof error === "object"
    ? error as { message?: unknown; details?: unknown }
    : null;
  const message = [details?.message, details?.details, error instanceof Error ? error.message : ""]
    .filter((value): value is string => typeof value === "string")
    .join(" ");
  return /failed to fetch|network(?:error| request)?|load failed|fetch failed|offline|internet|connection/i.test(message);
}
