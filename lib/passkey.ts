// A passkey, from this side: what the api says to ask the device, turned
// into what navigator.credentials takes, and what the device answers,
// turned into text for the api. No library: the browser does the work, and
// what is left is base64url both ways.
import type { PasskeyCredential$Request as PasskeyCredential, PasskeyOptions } from "@/.borgo/api-types";

export function toBase64url(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let text = "";
  for (const b of view) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  const plain = text.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(plain + "=".repeat((4 - (plain.length % 4)) % 4));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

// whether this browser makes and uses passkeys at all: a page over https
// (or on this computer's own name), and the api for them
export function passkeysHere(): boolean {
  return typeof window !== "undefined" && window.isSecureContext && typeof window.PublicKeyCredential === "function" && !!navigator.credentials;
}

const refs = (options: PasskeyOptions) =>
  (options.credentials ?? []).map((c) => ({ type: "public-key" as const, id: fromBase64url(c.id), transports: (c.transports ?? []) as AuthenticatorTransport[] }));

export function creationOptions(options: PasskeyOptions): PublicKeyCredentialCreationOptions {
  return {
    challenge: fromBase64url(options.challenge),
    rp: { id: options.rpId, name: "piazza" },
    user: { id: fromBase64url(options.userId ?? ""), name: options.userName ?? "", displayName: options.userDisplayName ?? "" },
    pubKeyCredParams: (options.algorithms ?? [-7, -8, -257]).map((alg) => ({ type: "public-key" as const, alg })),
    excludeCredentials: refs(options),
    // a passkey that can sign in by itself where the device can keep one;
    // an older security key is still taken, as a second step
    authenticatorSelection: { residentKey: "preferred", requireResidentKey: false, userVerification: options.userVerification as UserVerificationRequirement },
    attestation: "none",
    timeout: options.timeoutMs,
  };
}

export function requestOptions(options: PasskeyOptions): PublicKeyCredentialRequestOptions {
  return {
    challenge: fromBase64url(options.challenge),
    rpId: options.rpId,
    allowCredentials: refs(options),
    userVerification: options.userVerification as UserVerificationRequirement,
    timeout: options.timeoutMs,
  };
}

// a new passkey, made on this device, as the api reads it
export async function makePasskey(options: PasskeyOptions): Promise<PasskeyCredential> {
  const made = (await navigator.credentials.create({ publicKey: creationOptions(options) })) as PublicKeyCredential | null;
  if (!made) throw new Error("no passkey was made");
  const response = made.response as AuthenticatorAttestationResponse;
  const key = response.getPublicKey?.();
  if (!key || !response.getAuthenticatorData) throw new Error("this browser cannot hand over a passkey's key");
  return {
    id: toBase64url(made.rawId),
    clientDataJSON: toBase64url(response.clientDataJSON),
    authenticatorData: toBase64url(response.getAuthenticatorData()),
    publicKey: toBase64url(key),
    algorithm: response.getPublicKeyAlgorithm(),
    transports: response.getTransports?.() ?? [],
  };
}

// a passkey's answer to a challenge, as the api reads it
export async function signWithPasskey(options: PasskeyOptions): Promise<PasskeyCredential> {
  const got = (await navigator.credentials.get({ publicKey: requestOptions(options) })) as PublicKeyCredential | null;
  if (!got) throw new Error("no passkey answered");
  const response = got.response as AuthenticatorAssertionResponse;
  return {
    id: toBase64url(got.rawId),
    clientDataJSON: toBase64url(response.clientDataJSON),
    authenticatorData: toBase64url(response.authenticatorData),
    signature: toBase64url(response.signature),
    userHandle: response.userHandle ? toBase64url(response.userHandle) : "",
  };
}

// what to tell somebody whose device said no: closing the sheet is not a
// fault, and is said as what it is
export function passkeyRefusal(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "AbortError") return "the passkey was not used: try again when you are ready";
  if (name === "InvalidStateError") return "this device keeps a passkey for your account already";
  if (name === "SecurityError") return "this page is not at the address passkeys here are made for";
  return "the passkey did not work on this device";
}
