import { describe, expect, test } from "bun:test";
import { autofillHere, creationOptions, fromBase64url, passkeyFromAutofill, passkeyRefusal, requestOptions, stopAutofill, toBase64url } from "./passkey";

describe("a passkey's bytes, as text and back", () => {
  test("base64url without padding, every length, every byte", () => {
    for (let n = 0; n < 70; n++) {
      const bytes = new Uint8Array(n).map((_, i) => (i * 37 + n) & 0xff);
      const text = toBase64url(bytes);
      expect(text).not.toMatch(/[+/=]/);
      expect(Array.from(fromBase64url(text))).toEqual(Array.from(bytes));
    }
    expect(toBase64url(new Uint8Array([0xfb, 0xff, 0xfe]))).toBe("-__-");
    // the Go side writes it the same way: RawURLEncoding
    expect(Array.from(fromBase64url("-__-"))).toEqual([0xfb, 0xff, 0xfe]);
  });
});

describe("what the api says, as navigator.credentials takes it", () => {
  const options = {
    challenge: toBase64url(new Uint8Array(32).fill(7)),
    rpId: "chat.example.test",
    userId: toBase64url(new Uint8Array(32).fill(9)),
    userName: "ada",
    userDisplayName: "Ada",
    credentials: [{ id: toBase64url(new Uint8Array([1, 2, 3])), transports: ["internal"] }],
    userVerification: "required",
    algorithms: [-7, -8, -257],
    timeoutMs: 300000,
  };

  test("making one: the account by its handle, no attestation, the passkeys it has left out", () => {
    const made = creationOptions(options);
    expect(made.rp).toEqual({ id: "chat.example.test", name: "piazza" });
    expect(Array.from(made.user.id as Uint8Array)).toEqual(new Array(32).fill(9));
    expect(made.attestation).toBe("none");
    expect(made.pubKeyCredParams.map((p) => p.alg)).toEqual([-7, -8, -257]);
    expect(made.excludeCredentials?.map((c) => Array.from(c.id as Uint8Array))).toEqual([[1, 2, 3]]);
    expect(made.authenticatorSelection?.residentKey).toBe("preferred");
  });

  test("signing in: the passkeys that may answer, and a PIN where it is asked", () => {
    const asked = requestOptions({ ...options, credentials: [] });
    expect(asked.rpId).toBe("chat.example.test");
    expect(asked.allowCredentials).toEqual([]);
    expect(asked.userVerification).toBe("required");
    expect(Array.from(asked.challenge as Uint8Array)).toEqual(new Array(32).fill(7));
  });

  test("a sheet closed is said as what it is", () => {
    expect(passkeyRefusal(new DOMException("x", "NotAllowedError"))).toContain("was not used");
    expect(passkeyRefusal(new DOMException("x", "InvalidStateError"))).toContain("already");
    expect(passkeyRefusal(new Error("x"))).toContain("did not work");
  });
});

// The passkey in the name's suggestions, with a browser made of stubs: the
// test runs where there is no window, so one is lent for each case.
describe("the passkey among the name's suggestions", () => {
  const lend = (fake: { conditional?: boolean | "throws"; get?: (o: CredentialRequestOptions) => Promise<unknown> }) => {
    const g = globalThis as Record<string, unknown>;
    const was = { window: g.window, navigator: g.navigator };
    const PublicKeyCredential = function () {} as unknown as Record<string, unknown>;
    if (fake.conditional !== undefined)
      PublicKeyCredential.isConditionalMediationAvailable = async () => {
        if (fake.conditional === "throws") throw new Error("no");
        return fake.conditional;
      };
    const navigator = { credentials: { get: fake.get ?? (() => new Promise(() => {})) } };
    g.window = { isSecureContext: true, PublicKeyCredential };
    Object.defineProperty(globalThis, "navigator", { value: navigator, configurable: true });
    return () => {
      g.window = was.window;
      Object.defineProperty(globalThis, "navigator", { value: was.navigator, configurable: true });
    };
  };
  const options = { challenge: toBase64url(new Uint8Array(32).fill(1)), rpId: "chat.example.test", credentials: [], userVerification: "required", timeoutMs: 300000 };

  test("offered only where the browser says it lists passkeys there", async () => {
    let give = lend({});
    expect(await autofillHere()).toBe(false);
    give();
    give = lend({ conditional: false });
    expect(await autofillHere()).toBe(false);
    give();
    give = lend({ conditional: "throws" });
    expect(await autofillHere()).toBe(false);
    give();
    give = lend({ conditional: true });
    expect(await autofillHere()).toBe(true);
    give();
  });

  test("the request waits in the field, conditionally, and the button lets it go", async () => {
    let asked: CredentialRequestOptions | undefined;
    const give = lend({
      conditional: true,
      get: (o) => {
        asked = o;
        return new Promise((_, reject) => o.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
      },
    });
    const waiting = passkeyFromAutofill(options);
    expect(asked?.mediation).toBe("conditional");
    expect(asked?.publicKey?.allowCredentials).toEqual([]);
    stopAutofill("button");
    expect(await waiting).toEqual({ credential: null, why: "button" });
    give();
  });

  test("a fresh request lets the one before it go, as renewed", async () => {
    const give = lend({
      conditional: true,
      get: (o) => new Promise((_, reject) => o.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))),
    });
    const first = passkeyFromAutofill(options);
    const second = passkeyFromAutofill(options);
    expect((await first).why).toBe("renew");
    stopAutofill("renew");
    expect((await second).why).toBe("renew");
    give();
  });

  test("a refusal that is not ours is the browser's, and is thrown", async () => {
    const give = lend({ conditional: true, get: () => Promise.reject(new DOMException("no", "NotAllowedError")) });
    await expect(passkeyFromAutofill(options)).rejects.toThrow();
    give();
  });
});
