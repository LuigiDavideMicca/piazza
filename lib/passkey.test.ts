import { describe, expect, test } from "bun:test";
import { creationOptions, fromBase64url, passkeyRefusal, requestOptions, toBase64url } from "./passkey";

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
