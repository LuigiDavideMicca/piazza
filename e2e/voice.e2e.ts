// Talking aloud, between real browsers: Chromium with a microphone and a
// camera that are not there (it plays a tone and a moving pattern in their
// place) and nobody to ask for permission. Everything else is as a person
// has it: the pages, the api, the sockets, and the connections the browsers
// make to each other on this machine.
import { chromium, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { BASE, api, run, test, type Person } from "./kit";

// VOICE_E2E_RELAY=1 runs the same calls through a relay and nothing else:
// every connection is told to use only what the relay hands out. The app
// must then be started with VOICE_TURN_URLS and VOICE_TURN_SECRET naming a
// coturn that shares the secret, e.g.
//   docker run --rm -p 127.0.0.1:3479:3478/udp -p 127.0.0.1:3479:3478 coturn/coturn:4.6 //     -n --no-cli --use-auth-secret --static-auth-secret=<secret> --realm=piazza --no-tls --no-dtls
const RELAY = process.env.VOICE_E2E_RELAY === "1";

let browser: Browser;
test.beforeAll(async () => {
  browser = await chromium.launch({
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      // getDisplayMedia's chooser has nobody to press it: the whole screen is chosen
      "--auto-select-desktop-capture-source=Entire screen",
    ],
  });
});
test.afterAll(async () => {
  await browser?.close();
});

let made = 0;
async function someone(name: string, more: Parameters<Browser["newContext"]>[0] = {}): Promise<Person> {
  const context: BrowserContext = await browser.newContext({ baseURL: BASE, locale: "en-GB", ...more });
  // what the browser hands out and where it is sent is written down, to be
  // asked about later: every track given by a device, and the servers each
  // connection was told to use
  await context.addInitScript((relayOnly) => {
    const w = window as any;
    w.__given = [] as MediaStreamTrack[];
    w.__ice = [] as unknown[];
    const media = navigator.mediaDevices;
    const user = media.getUserMedia.bind(media);
    media.getUserMedia = async (constraints) => {
      const stream = await user(constraints);
      w.__given.push(...stream.getTracks());
      return stream;
    };
    const display = media.getDisplayMedia?.bind(media);
    if (display) {
      media.getDisplayMedia = async (constraints) => {
        const stream = await display(constraints);
        w.__given.push(...stream.getTracks());
        return stream;
      };
    }
    const Real = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends Real {
      constructor(config?: RTCConfiguration) {
        super(relayOnly ? { ...config, iceTransportPolicy: "relay" } : config);
        w.__ice.push(config?.iceServers ?? null);
        (w.__pcs ??= []).push(this);
      }
    } as typeof RTCPeerConnection;
  }, RELAY);
  const page = await context.newPage();
  await page.goto("/login");
  const username = `${name.toLowerCase()}${run.slice(-5)}v${(made += 1)}`;
  const signed = await api({ context }, "POST", "/api/signup", { email: `${username}@example.test`, username, displayName: name, password: "correct horse battery staple" });
  return { context, page, id: signed.userId, username, name };
}

async function square(prefix: string, owner: Person, others: Person[]) {
  const slug = `${prefix}-${run}`;
  const W = `/api/w/${slug}`;
  await api(owner, "POST", "/api/workspaces", { slug, name: "Voices" });
  for (const who of others) {
    const { token } = await api(owner, "POST", `${W}/invites`, { role: "member" });
    await api(who, "POST", `/api/invites/${token}/accept`);
  }
  const view = await api(owner, "GET", W);
  const general = (view.channels as Array<{ id: number; slug: string }>).find((c) => c.slug === "general")!;
  return { slug, W, general };
}

const tile = (page: Page, of: Person | string) => page.locator(`[data-voice-tile="${typeof of === "string" ? of : of.id}"]`);
// their browser and this one found each other
const connected = (page: Page, to: Person) => expect(tile(page, to), `connected to ${to.name}`).toHaveAttribute("data-conn", "connected", { timeout: 30_000 });
// a voice is arriving from them: a live track that has started to carry sound
const hears = (page: Page, from: Person) =>
  expect
    .poll(
      () =>
        page.evaluate((id) => {
          const el = document.querySelector<HTMLAudioElement>(`audio[data-voice-user="${id}"]`);
          const track = (el?.srcObject as MediaStream | null)?.getAudioTracks()[0];
          return Boolean(track && track.readyState === "live" && !track.muted && track.enabled);
        }, from.id),
      { message: `hears ${from.name}`, timeout: 20_000 },
    )
    .toBe(true);
// and bytes of it, by the connection's own count
const receivesAudio = (page: Page) =>
  expect
    .poll(
      () =>
        page.evaluate(async () => {
          let bytes = 0;
          for (const pc of (window as any).__pcs as RTCPeerConnection[]) {
            if (pc.connectionState !== "connected") continue;
            (await pc.getStats()).forEach((s: any) => {
              if (s.type === "inbound-rtp" && s.kind === "audio") bytes += s.bytesReceived ?? 0;
            });
          }
          return bytes;
        }),
      { message: "audio arrives", timeout: 20_000 },
    )
    .toBeGreaterThan(0);
// a picture with frames in it
const sees = (page: Page, what: Person | string, name: string) =>
  expect
    .poll(() => tile(page, what).locator("video").evaluate((v: HTMLVideoElement) => v.videoWidth).catch(() => 0), { message: `sees ${name}`, timeout: 30_000 })
    .toBeGreaterThan(0);
const framesDecoded = (page: Page) =>
  page.evaluate(async () => {
    let frames = 0;
    for (const pc of (window as any).__pcs as RTCPeerConnection[]) {
      (await pc.getStats()).forEach((s: any) => {
        if (s.type === "inbound-rtp" && s.kind === "video") frames += s.framesDecoded ?? 0;
      });
    }
    return frames;
  });
const given = (page: Page) => page.evaluate(() => ((window as any).__given as MediaStreamTrack[]).map((t) => `${t.kind}:${t.readyState}`));
const press = (page: Page, name: string) => page.locator(".voice-stage").getByRole("button", { name, exact: true }).click();

test("two people face to face: one calls, the other is rung and answers, they hear and see each other, and leaving gives everything back", async () => {
  test.setTimeout(150_000);
  const olga = await someone("Olga");
  const marco = await someone("Marco");
  const { slug, W, general } = await square("vd", olga, [marco]);
  const dm = await api(olga, "POST", `${W}/dms`, { userId: marco.id });

  await olga.page.goto(`/w/${slug}/c/${dm.id}`);
  // marco is somewhere else in the workspace, reading a room
  await marco.page.goto(`/w/${slug}/c/${general.id}`);
  await expect(marco.page.locator(".composer textarea")).toBeVisible();
  expect(await given(olga.page), "nothing is asked of the microphone before a call").toEqual([]);

  // --- start, ring, answer ---------------------------------------------------------
  await olga.page.getByRole("button", { name: "Start a call" }).click();
  const stage = olga.page.locator(".voice-stage");
  await expect(stage).toBeVisible();
  await expect(stage).toContainText("Waiting for an answer…");
  await expect(stage.locator(".voice-live")).toContainText("Your microphone is on");

  const ring = marco.page.locator(".voice-ring");
  await expect(ring).toContainText("Olga is calling you");
  expect(await given(marco.page), "being rung opens no microphone").toEqual([]);
  await ring.getByRole("button", { name: "Take the call" }).click();
  await expect(ring).toBeHidden();
  await expect(marco.page.locator(".voice-stage")).toBeVisible();

  await connected(olga.page, marco);
  await connected(marco.page, olga);
  await hears(olga.page, marco);
  await hears(marco.page, olga);
  await receivesAudio(olga.page);
  await receivesAudio(marco.page);
  await expect(stage).toContainText("2 in the call");
  for (const who of [olga, marco]) {
    const servers = await who.page.evaluate(() => (window as any).__ice as Array<Array<{ username?: string; credential?: string }>>);
    expect(servers.length, `${who.name} made a connection`).toBeGreaterThan(0);
    if (!RELAY) {
      // with nothing configured no browser was sent to a STUN or TURN server
      expect(servers.every((list) => Array.isArray(list) && list.length === 0), `${who.name}'s browser was given no server outside the call`).toBe(true);
      continue;
    }
    // through the relay: let on by a credential that names this person and runs out
    expect(servers.every((list) => list.some((s) => new RegExp(`^[0-9]{10}:${who.id}$`).test(s.username ?? "") && Boolean(s.credential))), `${who.name} was handed a credential of their own`).toBe(true);
    const kinds = await who.page.evaluate(async () => {
      const out: string[] = [];
      for (const pc of (window as any).__pcs as RTCPeerConnection[]) {
        const stats = await pc.getStats();
        stats.forEach((s: any) => {
          if (s.type === "candidate-pair" && s.nominated && s.state === "succeeded") out.push(stats.get(s.localCandidateId)?.candidateType);
        });
      }
      return out;
    });
    expect(kinds.length > 0 && kinds.every((kind) => kind === "relay"), `${who.name}'s call goes through the relay (${kinds.join(" ")})`).toBe(true);
  }
  // the conversation has one line about it
  await expect(olga.page.locator(".voice-line")).toHaveCount(1);

  // --- the camera, turned on in the middle of the call: the connection is renegotiated ---
  expect((await given(olga.page)).filter((t) => t.startsWith("video")), "no camera until it is asked for").toEqual([]);
  await press(olga.page, "Turn your camera on");
  await expect(stage.locator(".voice-live")).toContainText("Your camera is on");
  await sees(olga.page, olga, "her own picture");
  await sees(marco.page, olga, "Olga");
  await expect.poll(() => framesDecoded(marco.page), { message: "frames of Olga are decoded", timeout: 20_000 }).toBeGreaterThan(0);
  // and the other way while the first is on: both offer, neither is lost
  await press(marco.page, "Turn your camera on");
  await sees(olga.page, marco, "Marco");
  await connected(olga.page, marco);
  await hears(olga.page, marco);

  // --- mute is seen on the other side -------------------------------------------------
  await press(marco.page, "Mute your microphone");
  await expect(marco.page.locator(".voice-stage .voice-live")).toContainText("You are muted");
  await expect(tile(olga.page, marco).locator(".voice-muted")).toBeVisible();
  await press(marco.page, "Unmute your microphone");
  await expect(tile(olga.page, marco).locator(".voice-muted")).toHaveCount(0);

  // --- camera off: the picture goes, the device is released, the voice stays -------------
  await press(olga.page, "Turn your camera off");
  await expect(tile(marco.page, olga).locator("video")).toHaveCount(0);
  expect((await given(olga.page)).filter((t) => t.startsWith("video")), "the camera is given back when it is turned off").toEqual(["video:ended"]);
  await hears(marco.page, olga);

  // --- folded away while reading: the room is usable, the call goes on --------------------
  await press(olga.page, "Make the call small");
  await expect(stage).toBeHidden();
  const bar = olga.page.locator(".voice-bar");
  await expect(bar).toContainText("2 in the call");
  await olga.page.locator(".composer textarea").fill("can you hear me?");
  await olga.page.keyboard.press("Enter");
  await expect(marco.page.locator(".voice-bar, .voice-stage").first()).toBeVisible();
  // to another room and back, as a click on the sidebar does: the call is still on
  await olga.page.locator(`.portico a[href="/w/${slug}/c/${general.id}"]`).click();
  await expect(olga.page).toHaveURL(new RegExp(`/c/${general.id}$`));
  await expect(bar).toContainText("2 in the call");
  await hears(marco.page, olga);
  await bar.getByRole("button", { name: "Mute your microphone" }).click();
  await expect(tile(marco.page, olga).locator(".voice-muted")).toBeVisible();
  await bar.getByRole("button", { name: "Open the call", exact: true }).last().click();
  await expect(stage).toBeVisible();

  // --- leaving -----------------------------------------------------------------------
  await press(marco.page, "Leave the call");
  await expect(marco.page.locator(".voice-stage")).toBeHidden();
  const marcoTracks = await given(marco.page);
  expect(marcoTracks.length, "marco was given a microphone and a camera").toBe(2);
  expect(marcoTracks.every((t) => t.endsWith(":ended")), `every device marco was given is released on leaving (${marcoTracks.join(" ")})`).toBe(true);
  await expect(stage).toContainText("1 in the call");
  await expect(tile(olga.page, marco)).toHaveCount(0);
  await press(olga.page, "Leave the call");
  await expect(stage).toBeHidden();
  const olgaTracks = await given(olga.page);
  expect(olgaTracks.every((t) => t.endsWith(":ended")), `and olga's (${olgaTracks.join(" ")})`).toBe(true);
  expect(await olga.page.evaluate(() => ((window as any).__pcs as RTCPeerConnection[]).every((pc) => pc.connectionState === "closed")), "every connection is closed").toBe(true);

  // the call is over for the server too, and its line says how long it lasted
  const state = await api(olga, "GET", `${W}/channels/${dm.id}/voice`);
  expect(state.on).toBe(false);
  await olga.page.goto(`/w/${slug}/c/${dm.id}`);
  await expect(olga.page.locator(".voice-line")).toContainText("It lasted");
  await expect(olga.page.locator(".voice-line")).toContainText("with up to 2 people");

  await olga.context.close();
  await marco.context.close();
});

test("three people in a room: every browser connected to every other, a screen shared with all, and nobody from outside", async () => {
  test.setTimeout(180_000);
  const olga = await someone("Olga");
  const marco = await someone("Marco");
  const nina = await someone("Nina");
  const sam = await someone("Sam"); // in the workspace, not in the room
  const { slug, W } = await square("vr", olga, [marco, nina, sam]);
  const cellar = await api(olga, "POST", `${W}/channels`, { slug: "cellar", name: "cellar", kind: "private", topic: "" });
  for (const who of [marco, nina]) await api(olga, "POST", `${W}/channels/${cellar.id}/members`, { userId: who.id });
  const room = `/w/${slug}/c/${cellar.id}`;
  for (const who of [olga, marco, nina]) await who.page.goto(room);

  await olga.page.getByRole("button", { name: "Start a call" }).click();
  await expect(olga.page.locator(".voice-stage")).toContainText("Nobody else is here yet");

  // a room rings nobody: it says a call is on, and whoever likes joins
  for (const who of [marco, nina]) {
    await expect(who.page.locator(".voice-banner")).toContainText("A call is on here");
    await expect(who.page.locator(".voice-ring")).toHaveCount(0);
  }
  await expect(marco.page.locator(".voice-banner")).toContainText("1 in the call");
  await marco.page.locator(".voice-banner").getByRole("button", { name: "Join" }).click();
  await expect(nina.page.locator(".voice-banner")).toContainText("2 in the call");
  await nina.page.getByRole("button", { name: "Join the call" }).click();

  // the mesh: three people, three connections, each one live both ways
  const all = [olga, marco, nina];
  for (const me of all) {
    for (const other of all) {
      if (me === other) continue;
      await connected(me.page, other);
      await hears(me.page, other);
    }
    await expect(me.page.locator(".voice-stage")).toContainText("3 in the call");
    expect(await me.page.evaluate(() => ((window as any).__pcs as RTCPeerConnection[]).filter((pc) => pc.connectionState === "connected").length), `${me.name} holds one connection to each of the other two`).toBe(2);
  }

  // --- somebody outside the room -------------------------------------------------------
  // the room is not theirs to open, its call is not theirs to see or join
  for (const path of ["voice", "voice/join"]) {
    const csrf = (await sam.context.cookies(BASE)).find((c) => c.name === "borgo_csrf")?.value ?? "";
    const res = await sam.context.request.fetch(`${BASE}${W}/channels/${cellar.id}/${path}`, { method: path === "voice" ? "GET" : "POST", headers: { origin: BASE, "x-csrf-token": csrf } });
    expect(res.status(), `sam asks for ${path}`).toBe(404);
  }
  await sam.page.goto(room);
  await expect(sam.page).toHaveURL(new RegExp(`/w/${slug}/rooms$`));
  await expect(sam.page.locator(".voice-stage, .voice-banner, .voice-ring")).toHaveCount(0);
  for (const me of all) await expect(me.page.locator(".voice-stage")).toContainText("3 in the call");

  // --- a screen, shared in the middle of the call ------------------------------------------
  await press(olga.page, "Share your screen");
  await expect(olga.page.locator(".voice-stage .voice-live")).toContainText("You are sharing your screen");
  for (const who of [marco, nina]) {
    await sees(who.page, `screen-${olga.id}`, "Olga's screen");
    // the screen is the large one, the faces are beside it
    await expect(tile(who.page, `screen-${olga.id}`)).toHaveClass(/large/);
    await expect(who.page.locator(".voice-strip .voice-tile")).toHaveCount(3);
  }
  // one at a time: the others are told to wait
  await press(marco.page, "Share your screen");
  await expect(marco.page.locator(".voice-stage .voice-trouble")).toContainText("one at a time");
  await press(olga.page, "Stop sharing your screen");
  for (const who of [marco, nina]) await expect(tile(who.page, `screen-${olga.id}`)).toHaveCount(0);
  expect((await given(olga.page)).filter((t) => t.startsWith("video")), "the screen is given back when sharing stops").toEqual(["video:ended"]);
  // and the three still hear each other after the renegotiation
  for (const me of all) for (const other of all) if (me !== other) await connected(me.page, other);
  await hears(nina.page, olga);

  // --- a tab that closes ---------------------------------------------------------------
  await nina.page.close({ runBeforeUnload: true });
  for (const who of [olga, marco]) {
    await expect(who.page.locator(".voice-stage"), "a closed tab leaves the call at once, without waiting to be missed").toContainText("2 in the call", { timeout: 12_000 });
    await expect(tile(who.page, nina)).toHaveCount(0);
  }

  // --- put out of the room in the middle of the call -----------------------------------------
  await api(olga, "DELETE", `${W}/channels/${cellar.id}/members/${marco.id}`);
  await expect(marco.page.locator(".voice-stage")).toBeHidden({ timeout: 15_000 });
  await expect(marco.page.locator(".voice-ended")).toContainText("no longer in this room");
  const marcoTracks = await given(marco.page);
  expect(marcoTracks.every((t) => t.endsWith(":ended")), `somebody put out of the room has their microphone closed (${marcoTracks.join(" ")})`).toBe(true);
  await expect(olga.page.locator(".voice-stage")).toContainText("1 in the call");
  await expect(tile(olga.page, marco)).toHaveCount(0);

  await press(olga.page, "Leave the call");
  await expect(olga.page.locator(".voice-line")).toContainText("with up to 3 people");
  for (const who of [olga, marco, nina, sam]) await who.context.close();
});

test("a call in a hand: the stage is the whole screen, its controls are on it, and it folds to a bar", async () => {
  test.setTimeout(120_000);
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
  const olga = await someone("Olga", phone);
  const marco = await someone("Marco", phone);
  const { slug, W } = await square("vp", olga, [marco]);
  const dm = await api(olga, "POST", `${W}/dms`, { userId: marco.id });
  await olga.page.goto(`/w/${slug}/c/${dm.id}`);
  await marco.page.goto(`/w/${slug}/c/${dm.id}`);

  await olga.page.getByRole("button", { name: "Start a call" }).tap();
  await marco.page.locator(".voice-ring").getByRole("button", { name: "Take the call" }).tap();
  await connected(olga.page, marco);
  await hears(olga.page, marco);

  const stage = olga.page.locator(".voice-stage");
  const box = (await stage.boundingBox())!;
  expect([Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)], "the stage is the whole screen").toEqual([0, 0, 390, 844]);
  for (const name of ["Mute your microphone", "Turn your camera on", "Microphone and camera", "Leave the call", "Make the call small"]) {
    const b = (await stage.getByRole("button", { name, exact: true }).boundingBox())!;
    expect(b.x >= 0 && b.x + b.width <= 390 && b.y >= 0 && b.y + b.height <= 844, `${name} is on the screen`).toBe(true);
    expect(Math.min(b.width, b.height), `${name} is large enough for a thumb`).toBeGreaterThanOrEqual(38);
  }
  expect(await olga.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "nothing scrolls sideways").toBe(0);
  await stage.getByRole("button", { name: "Turn your camera on" }).tap();
  await sees(marco.page, olga, "Olga");

  // what the gear opens is a sheet at the bottom, over the stage
  await stage.getByRole("button", { name: "Microphone and camera" }).tap();
  const sheet = olga.page.locator(".voice-devices-panel");
  await expect(sheet).toContainText("The server does not receive them");
  // once it has slid up
  await expect
    .poll(async () => {
      const s = (await sheet.boundingBox())!;
      return [Math.round(s.x), Math.round(s.width), Math.round(s.y + s.height)];
    }, "the sheet stands at the bottom of the screen, as wide as it")
    .toEqual([0, 390, 844]);
  await sheet.getByRole("button", { name: "close" }).tap();
  await olga.page.screenshot({ path: `test-results/voice-phone-stage.png` });

  // folded: a bar above the room, which is readable and writable under it
  await stage.getByRole("button", { name: "Make the call small" }).tap();
  const bar = olga.page.locator(".voice-bar");
  await expect(bar).toBeVisible();
  const b = (await bar.boundingBox())!;
  expect(b.width, "the bar is as wide as the screen").toBe(390);
  expect(b.height, "and thin").toBeLessThan(64);
  await expect(olga.page.locator(".composer textarea")).toBeVisible();
  const field = (await olga.page.locator(".composer textarea").boundingBox())!;
  expect(field.y + field.height, "the field is still on the screen").toBeLessThanOrEqual(844);
  await olga.page.screenshot({ path: `test-results/voice-phone-bar.png` });
  await bar.getByRole("button", { name: "Leave the call" }).tap();
  await expect(bar).toBeHidden();
  await expect(marco.page.locator(".voice-stage")).toContainText("1 in the call");
  await olga.context.close();
  await marco.context.close();
});
