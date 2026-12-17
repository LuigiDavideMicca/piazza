// what an instance decides and what an account can do about itself, checked
// against a running piazza:
//   bun probes/instance.ts http://localhost:3000
// the app is started with the limits and the mail relay this probe expects -
// it runs the relay itself, on 127.0.0.1:2525:
//   RATE_LIMITS=0 PUBLIC_URL=http://localhost:3000 SMTP_HOST=127.0.0.1 SMTP_PORT=2525
//   MAIL_FROM=piazza@example.test INSTANCE_ADMINS=probeadmin
//   MAX_STORAGE_MB=1 MAX_MEMBERS=3 MAX_WORKSPACES_PER_USER=2
const base = process.argv[2] ?? "http://localhost:3000";
const origin = new URL(base).origin;
const run = Date.now().toString(36);

type Client = { cookies: Map<string, string>; id: number; username: string; email: string };
const cookieHeader = (c: Client) => [...c.cookies].map(([k, v]) => `${k}=${v}`).join("; ");

async function call(c: Client, method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { origin, cookie: cookieHeader(c) };
  const csrf = c.cookies.get("borgo_csrf");
  if (csrf) headers["x-csrf-token"] = csrf;
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(base + path, { method, headers, body: payload, redirect: "manual" });
  for (const line of res.headers.getSetCookie()) {
    const [pair] = line.split(";");
    const at = pair.indexOf("=");
    const value = pair.slice(at + 1);
    if (value) c.cookies.set(pair.slice(0, at), value);
    else c.cookies.delete(pair.slice(0, at));
  }
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {}
  return { status: res.status, headers: res.headers, text, body: parsed };
}

const failures: string[] = [];
const expect = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
};

// --- a mail relay that keeps what it is handed --------------------------------
type Letter = { to: string; subject: string; body: string };
const letters: Letter[] = [];
const unquote = (raw: string) =>
  raw.replace(/=\r?\n/g, "").replace(/((?:=[0-9A-F]{2})+)/g, (run) => new TextDecoder().decode(Uint8Array.from(run.split("=").slice(1), (h) => parseInt(h, 16))));

const relay = Bun.listen<{ buffer: string; data: boolean }>({
  hostname: "127.0.0.1",
  port: Number(process.env.SMTP_PORT ?? 2525),
  socket: {
    open(socket) {
      socket.data = { buffer: "", data: false };
      socket.write("220 probe ready\r\n");
    },
    data(socket, chunk) {
      const state = socket.data;
      state.buffer += chunk.toString();
      for (;;) {
        if (state.data) {
          const end = state.buffer.indexOf("\r\n.\r\n");
          if (end < 0) return;
          const raw = state.buffer.slice(0, end);
          state.buffer = state.buffer.slice(end + 5);
          state.data = false;
          const split = raw.indexOf("\r\n\r\n");
          const head = raw.slice(0, split);
          letters.push({
            to: /^To: .*?<?([^<>\s]+@[^<>\s]+)>?\s*$/m.exec(head)?.[1] ?? "",
            subject: /^Subject: (.*)$/m.exec(head)?.[1] ?? "",
            body: unquote(raw.slice(split + 4)),
          });
          socket.write("250 kept\r\n");
          continue;
        }
        const line = state.buffer.indexOf("\r\n");
        if (line < 0) return;
        const command = state.buffer.slice(0, line).toUpperCase();
        state.buffer = state.buffer.slice(line + 2);
        if (command.startsWith("EHLO")) socket.write("250 probe\r\n");
        else if (command.startsWith("DATA")) {
          state.data = true;
          socket.write("354 go on\r\n");
        } else if (command.startsWith("QUIT")) {
          socket.write("221 bye\r\n");
          socket.end();
        } else socket.write("250 ok\r\n");
      }
    },
  },
});

async function letterTo(address: string, after = 0) {
  for (let i = 0; i < 60; i++) {
    const found = letters.slice(after).find((l) => l.to === address);
    if (found) return found;
    await Bun.sleep(100);
  }
  return null;
}
const linkIn = (letter: Letter | null, kind: string) => new RegExp(`/${kind}/([a-f0-9]{48,})`).exec(letter?.body ?? "")?.[1] ?? "";

// --- people -----------------------------------------------------------------------
const password = "correct horse battery staple";
const fresh = (name: string): Client => ({ cookies: new Map(), id: 0, username: `${name}${run}`, email: `${name}${run}@example.test` });

async function signup(name: string, exact?: string): Promise<Client> {
  const c = fresh(name);
  if (exact) c.username = exact;
  await call(c, "GET", "/login");
  const res = await call(c, "POST", "/api/signup", { email: c.email, username: c.username, displayName: name, password });
  if (res.status === 409 && exact) {
    const back = await call(c, "POST", "/api/login", { username: exact, password });
    if (back.status >= 300) throw new Error(`login ${exact}: ${back.status}`);
    c.id = back.body.userId;
    return c;
  }
  if (res.status >= 300) throw new Error(`signup ${name}: ${res.status} ${res.text}`);
  c.id = res.body.userId;
  return c;
}

async function confirm(c: Client) {
  const token = linkIn(await letterTo(c.email), "verify");
  return call(fresh("nobody"), "POST", `/api/verify/${token}`);
}

const blob = (bytes: number) => {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(bytes).fill(65)], { type: "text/plain" }), "weight.txt");
  return form;
};

try {
  // --- what the instance says about itself ----------------------------------------
  const anon = fresh("anon");
  const info = (await call(anon, "GET", "/api/instance")).body;
  expect(info?.mail === true && info?.signups === "open", "the instance says mail is on and accounts are open");
  expect(info?.maxStorageMb === 1 && info?.maxMembers === 3 && info?.maxWorkspaces === 2, "and names the limits it was started with");

  const admin = await signup("admin", "probeadmin");
  const ada = await signup("ada");
  expect((await call(admin, "GET", "/api/admin/overview")).status === 200, "INSTANCE_ADMINS reaches the admin api");
  expect((await call(ada, "GET", "/api/admin/overview")).status === 404, "anybody else gets a 404 from it");
  expect((await call(anon, "GET", "/api/admin/users")).status === 404, "and so does nobody");

  // --- the second step, on a server that asks nobody for one --------------------------
  expect(info?.requireTwoStep === "off" && info?.ssoSecondStep === "provider", `the instance says nobody must have a second step, and whose it is after a provider (${info?.requireTwoStep}, ${info?.ssoSecondStep})`);
  const overview = (await call(admin, "GET", "/api/admin/overview")).body;
  expect(overview?.requireTwoStep === "off" && overview?.ssoSecondStep === "provider" && overview?.sso === "", "the admin page is told the same, and that nobody signs in through a provider");
  expect(typeof overview?.withoutTwoStep === "number" && overview.withoutTwoStep >= 2, `and how many accounts have no second step (${overview?.withoutTwoStep})`);
  const adaProfile = (await call(ada, "GET", "/api/profile")).body;
  expect(adaProfile?.twoStep === false && adaProfile?.mustTwoStep === false, "an account with none is not told it owes one");
  expect((await call(admin, "GET", "/api/workspaces")).status === 200 && (await call(ada, "GET", "/app")).status === 200, "and neither an admin nor anybody else is held at the door");

  // --- an address is confirmed before a workspace is opened ----------------------
  const slug = `inst-${run}`;
  const early = await call(ada, "POST", "/api/workspaces", { slug, name: "Instance" });
  expect(early.status === 403 && /confirm/.test(early.body?.error ?? ""), "an unconfirmed address opens no workspace, and is told why");
  const list = (await call(ada, "GET", "/api/workspaces")).body;
  expect(list?.canCreate === false && Boolean(list?.why), "the list of workspaces says so before the form is shown");
  const verifyLetter = await letterTo(ada.email);
  const verifyToken = linkIn(verifyLetter, "verify");
  expect(Boolean(verifyToken), "a letter with a confirmation link arrives at signup");
  expect((verifyLetter?.body ?? "").includes(`${base}/verify/`), "the link is built from PUBLIC_URL");
  expect((await call(anon, "POST", "/api/verify/nope")).status === 404, "a made-up link confirms nothing");
  expect((await call(anon, "POST", `/api/verify/${verifyToken}`)).status === 200, "the link confirms the address without a session");
  expect((await call(anon, "POST", `/api/verify/${verifyToken}`)).status === 404, "and works once");
  expect((await call(ada, "GET", "/api/profile")).body?.emailVerified === true, "the profile says the address is confirmed");
  expect((await call(ada, "POST", "/api/workspaces", { slug, name: "Instance" })).status === 201, "a confirmed address opens a workspace");
  expect((await call(ada, "POST", "/api/workspaces", { slug: "admin", name: "x" })).status === 400, "a reserved address is refused");

  // --- signing in by address, and getting back in ---------------------------------
  const byMail = fresh("ada");
  await call(byMail, "GET", "/login");
  expect((await call(byMail, "POST", "/api/login", { username: ada.email.toUpperCase(), password })).status === 200, "the address signs in as well as the username");

  const before = letters.length;
  expect((await call(anon, "POST", "/api/password/forgot", { email: `nobody${run}@example.test` })).status === 200, "a reset for an address nobody has answers the same");
  expect((await call(anon, "POST", "/api/password/forgot", { email: ada.email })).status === 200, "a reset is asked for");
  const resetToken = linkIn(await letterTo(ada.email, before), "reset");
  expect(Boolean(resetToken), "and the letter arrives with a link");
  await Bun.sleep(300);
  expect(!letters.slice(before).some((l) => l.to.startsWith("nobody")), "no letter goes to the address nobody has");
  expect((await call(anon, "GET", `/api/password/reset/${resetToken}`)).body?.username === ada.username, "the link says whose password it sets");
  expect((await call(anon, "POST", `/api/password/reset/${resetToken}`, { password: "short" })).status === 400, "a short password is refused and the link survives");
  const next = "a brand new password";
  expect((await call(anon, "POST", `/api/password/reset/${resetToken}`, { password: next })).status === 200, "the password is changed through the link");
  expect((await call(anon, "POST", `/api/password/reset/${resetToken}`, { password: next })).status === 404, "the link works once");
  expect((await call(ada, "GET", "/api/profile")).status === 401, "every session of the old password is signed out");
  expect((await call(ada, "POST", "/api/login", { username: ada.username, password })).status === 401, "the old password is no good");
  expect((await call(ada, "POST", "/api/login", { username: ada.username, password: next })).status === 200, "the new one signs in");

  // --- changing the address ---------------------------------------------------------
  const moved = `moved${run}@example.test`;
  expect((await call(ada, "POST", "/api/profile/email", { email: moved, password: "wrong" })).status === 403, "the address does not change without the password");
  const was = (await call(ada, "GET", "/api/profile")).body?.email;
  const changed = await call(ada, "POST", "/api/profile/email", { email: moved, password: next });
  expect(changed.status === 200 && changed.body?.email === was, "with it, the account keeps its address until the new one has opened the link sent to it");
  expect(Boolean(linkIn(await letterTo(moved), "verify")), "a link goes to the new address");
  // the admin may be an account from an earlier run, with that run's address
  const taken = await signup("taken");
  // its own letter - the link that confirms the new account - comes first: the letter
  // looked for below is the one after it, or that one would be taken for it
  await letterTo(taken.email);
  const takenMark = letters.length;
  const tried = await call(ada, "POST", "/api/profile/email", { email: taken.email, password: next });
  expect(tried.status === 200 && tried.body?.email === was, `somebody else's address is answered as any other, and changes nothing (${tried.status})`);
  const ownerTold = await letterTo(taken.email, takenMark);
  // (the only letter to that address after the mark is the one telling its owner)
  expect(Boolean(ownerTold) && !linkIn(ownerTold, "verify"), "its owner is told, and is sent no link");
  ada.email = moved;
  expect((await confirm(ada)).status === 200, "the link opened, the account moves");
  const movedTo = (await call(ada, "GET", "/api/profile")).body;
  expect(movedTo?.email === moved && movedTo?.emailVerified === true, "to the new address, confirmed by the opening");

  // --- the caps ------------------------------------------------------------------------
  expect((await call(ada, "POST", "/api/workspaces", { slug: `inst2-${run}`, name: "Second" })).status === 201, "a second workspace is within the cap");
  const third = await call(ada, "POST", "/api/workspaces", { slug: `inst3-${run}`, name: "Third" });
  expect(third.status === 403 && /as many/.test(third.body?.error ?? ""), "a third is over MAX_WORKSPACES_PER_USER");

  const invite = async (role = "member", email = "") => (await call(ada, "POST", `/api/w/${slug}/invites`, { role, email })).body;
  const bob = await signup("bob");
  const cy = await signup("cy");
  const dan = await signup("dan");
  expect((await call(bob, "POST", `/api/invites/${(await invite()).token}/accept`)).status === 200, "a second person walks in");
  const spare = (await invite()).token;
  const sentBefore = letters.length;
  const mailed = await invite("member", cy.email);
  expect(mailed?.sent === true && mailed?.email === cy.email, "an invite written to an address says it was sent");
  const inviteLetter = await letterTo(cy.email, sentBefore);
  expect(linkIn(inviteLetter, "invite") === mailed.token, "and the letter carries the same link");
  expect((await call(cy, "POST", `/api/invites/${mailed.token}/accept`)).status === 200, "a third person walks in through it");
  const full = await call(ada, "POST", `/api/w/${slug}/invites`, { role: "member" });
  expect(full.status === 409, "a full workspace writes no more invites");
  // the page's own form, as the browser posts it
  const door = await fetch(`${base}/invite/${spare}`, {
    method: "POST",
    headers: { origin, cookie: cookieHeader(dan), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ __borgo_csrf: dan.cookies.get("borgo_csrf") ?? "" }),
    redirect: "manual",
  });
  const answer = await door.text();
  expect(door.status === 200 && answer.includes("No room yet") && !answer.includes("This door is closed"), `an invite to a full workspace says it is full, not that the invite expired (${door.status})`);
  expect((await call(dan, "GET", `/api/invites/${spare}`)).status === 200, "and the invite still stands");

  const view = (await call(ada, "GET", `/api/w/${slug}`)).body;
  const general = view.channels.find((c: any) => c.slug === "general").id;
  const room = `/api/w/${slug}/channels/${general}`;
  expect(view.maxUploadMb === 25, "the frame says how much a file may weigh");
  const first = await call(ada, "POST", `${room}/attachments`, blob(700_000));
  expect(first.status === 201, "a file within the workspace's storage is taken");
  const over = await call(ada, "POST", `${room}/attachments`, blob(700_000));
  expect(over.status === 403 && /MB of files/.test(over.body?.error ?? ""), "one that would pass MAX_STORAGE_MB is refused, and says why");
  const usage = (await call(ada, "GET", `/api/w/${slug}/usage`)).body;
  expect(usage?.storageBytes === 700_000 && usage?.members === 3 && usage?.maxMembers === 3, "usage counts the bytes and the people");
  expect((await call(bob, "GET", `/api/w/${slug}/usage`)).status === 403, "usage is for admins");
  const said = await call(ada, "POST", `${room}/messages`, { body: "a file for everybody", attachments: [first.body.id] });
  expect(said.status === 201, "the file rides a message");

  // --- a muted room ---------------------------------------------------------------------
  expect((await call(bob, "POST", `${room}/mute`, { muted: true })).body?.muted === true, "a member mutes a room");
  await call(ada, "POST", `${room}/messages`, { body: "said while bob was not listening" });
  const bobs = (await call(bob, "GET", `/api/w/${slug}`)).body.channels.find((c: any) => c.id === general);
  expect(bobs.muted === true && bobs.unread >= 1, "it still counts what was said");
  expect((await call(cy, "GET", `/api/w/${slug}`)).body.channels.find((c: any) => c.id === general).muted === false, "muting is one person's, not the room's");
  expect((await call(bob, "POST", `${room}/mute`, { muted: false })).body?.muted === false, "and is taken off again");
  expect((await call(dan, "POST", `${room}/mute`, { muted: true })).status === 404, "an outsider mutes nothing");

  // --- a letter for whoever was not there ------------------------------------------------
  // a mention or a direct message, to a confirmed address, when its owner is
  // not around: once per room for a while, and not at all if they said no
  const W = `/api/w/${slug}`;
  const lettersTo = (c: Client, after: number) => letters.slice(after).filter((l) => l.to === c.email);
  const settle = () => Bun.sleep(1200);
  const open = async (name: string) => (await call(ada, "POST", `${W}/channels`, { slug: name, name, kind: "public" })).body.id as number;
  const mention = (channel: number, who: Client, words: string) => call(ada, "POST", `${W}/channels/${channel}/messages`, { body: `@${who.username} ${words}` });
  expect((await confirm(bob)).status === 200, "bob confirms his address");

  let mark = letters.length;
  const told = await mention(general, bob, "are you there? the invoice is due");
  const letter = await letterTo(bob.email, mark);
  expect(Boolean(letter) && /mentioned[ _]you[ _]in[ _]#general/.test(letter!.subject), `a mention reaches somebody who is away as a letter (${letter?.subject})`);
  expect((letter?.body ?? "").includes("the invoice is due") && (letter?.body ?? "").includes(`${base}/w/${slug}/c/${general}#m-${told.body.id}`), "with what was said and where to answer it");
  await mention(general, bob, "hello?");
  await mention(general, bob, "hello??");
  await settle();
  expect(lettersTo(bob, mark).length === 1, `a conversation is one letter, not one for each line (${lettersTo(bob, mark).length})`);

  mark = letters.length;
  await mention(general, cy, "and you?");
  await settle();
  expect(lettersTo(cy, mark).length === 0, "an address nobody confirmed gets none");

  const side = await open(`side-${run}`);
  expect((await call(bob, "PUT", "/api/profile/notifications", { email: false })).body?.email === false, "bob says he would rather not");
  mark = letters.length;
  await mention(side, bob, "in another room");
  await settle();
  expect(lettersTo(bob, mark).length === 0, "and gets none");
  expect((await call(bob, "GET", "/api/profile")).body?.notifyEmail === false, "his profile remembers");
  await call(bob, "PUT", "/api/profile/notifications", { email: true });
  await mention(side, bob, "in another room, again");
  expect(Boolean(await letterTo(bob.email, mark)), "said yes again, the next mention writes to him");

  mark = letters.length;
  const dm = (await call(ada, "POST", `${W}/dms`, { userId: bob.id })).body.id;
  await call(ada, "POST", `${W}/channels/${dm}/messages`, { body: "between the two of us" });
  const direct = await letterTo(bob.email, mark);
  expect(Boolean(direct) && /wrote[ _]to[ _]you/.test(direct!.subject) && direct!.body.includes("between the two of us"), `a direct message does too, without a mention (${direct?.subject})`);
  expect(lettersTo(ada, mark).length === 0, "and nobody is written to about what they said themselves");

  const later = await open(`later-${run}`);
  expect((await call(bob, "POST", `${W}/presence`)).status === 200, "bob comes back");
  mark = letters.length;
  await mention(later, bob, "now that you are here");
  await settle();
  expect(lettersTo(bob, mark).length === 0, "somebody who is here is told by the page, not by mail");

  // --- taking data away -----------------------------------------------------------------
  await call(bob, "POST", `${room}/messages`, { body: "bob was here" });
  const mine = await call(bob, "GET", "/api/profile/export");
  expect(mine.status === 200 && /attachment/.test(mine.headers.get("content-disposition") ?? ""), "an account's export downloads as a file");
  expect(mine.body?.messages?.some((m: any) => m.body === "bob was here") && !mine.text.includes("a file for everybody"), "it holds that person's words and nobody else's");
  expect(!mine.text.includes("pbkdf2"), "and no password hash");
  const whole = await call(ada, "GET", `/api/w/${slug}/export`);
  expect(whole.status === 200 && /\.zip"/.test(whole.headers.get("content-disposition") ?? "") && (whole.text ?? "").startsWith("PK"), "an owner exports the workspace, as a zip (probes/data.ts reads it)");
  expect((await call(bob, "GET", `/api/w/${slug}/export`)).status === 403, "a member does not");

  // --- leaving for good ------------------------------------------------------------------
  const stuck = await call(ada, "POST", "/api/profile/delete", { password: next });
  expect(stuck.status === 409 && stuck.body?.error.includes("Instance"), "the only owner of a workspace others are in cannot leave it ownerless");
  expect((await call(bob, "POST", "/api/profile/delete", { password: "wrong" })).status === 403, "an account is not deleted without its password");
  expect((await call(bob, "POST", "/api/profile/delete", { password })).status === 200, "a member deletes their account");
  expect((await call(bob, "GET", "/api/profile")).status === 401, "the session goes with it");
  expect((await call(bob, "POST", "/api/login", { username: bob.username, password })).status === 401, "and so does the way back in");
  const after = (await call(ada, "GET", `${room}/messages`)).body.messages;
  expect(after.some((m: any) => m.body === "bob was here" && m.displayName === "deleted user"), "what they said in a shared room stays, unsigned");
  expect(!(await call(ada, "GET", `/api/w/${slug}`)).body.members.some((p: any) => p.id === bob.id), "they are in nobody's list of people");

  // --- what an admin does ----------------------------------------------------------------
  const users = (await call(admin, "GET", `/api/admin/users?q=${cy.username}`)).body;
  expect(users?.users?.length === 1 && users.users[0].email === cy.email, "the admin finds an account by its username");
  expect((await call(admin, "POST", `/api/admin/users/${admin.id}/suspend`, { suspended: true })).status === 409, "an admin does not suspend themselves");
  expect((await call(ada, "POST", `/api/admin/users/${cy.id}/suspend`, { suspended: true })).status === 404, "nobody else suspends anybody");
  expect((await call(admin, "POST", `/api/admin/users/${cy.id}/suspend`, { suspended: true })).status === 200, "the admin suspends an account");
  expect((await call(cy, "GET", "/api/profile")).status === 401, "its open session is nobody's on the next request");
  expect((await call(cy, "POST", "/api/login", { username: cy.username, password })).status === 401, "and it does not sign in");
  expect((await call(admin, "POST", `/api/admin/users/${cy.id}/suspend`, { suspended: false })).status === 200, "the admin lets it back in");
  expect((await call(cy, "POST", "/api/login", { username: cy.username, password })).status === 200, "and it signs in again");
  const handed = await call(admin, "POST", `/api/admin/users/${cy.id}/reset-link`);
  expect(handed.status === 201 && /^\/reset\/[a-f0-9]{64}$/.test(handed.body?.path ?? ""), "the admin writes a reset link to hand over");
  expect((await call(anon, "POST", `/api/password/reset/${handed.body.path.split("/")[2]}`, { password: next })).status === 200, "which sets the password");
  const places = (await call(admin, "GET", `/api/admin/workspaces?q=${slug}`)).body;
  expect(places?.workspaces?.[0]?.storageBytes === 700_000 && places.workspaces[0].owners === ada.username, "the admin sees what a workspace weighs and who owns it");
  expect(!JSON.stringify(places).includes("a file for everybody"), "and none of what is said in it");

  // --- closing a workspace ------------------------------------------------------------------
  const file = `/api/attachments/${first.body.id}`;
  expect((await call(ada, "GET", file)).status === 200, "the file is there while the workspace is");
  expect((await call(ada, "DELETE", `/api/w/${slug}`, { confirm: "something else" })).status === 400, "a workspace is not closed without its address typed out");
  expect((await call(ada, "DELETE", `/api/w/${slug}`, { confirm: slug })).status === 200, "its owner closes it");
  expect((await call(ada, "GET", `/api/w/${slug}`)).status === 404, "it is gone");
  expect((await call(ada, "GET", file)).status === 404, "and so are its files");
  expect((await call(admin, "DELETE", `/api/admin/workspaces/${(await call(ada, "GET", "/api/workspaces")).body.workspaces[0].id}`)).status === 200, "the admin closes a workspace too");
  expect((await call(ada, "POST", "/api/profile/delete", { password: next })).status === 200, "with nothing left to hold, the owner leaves");
  expect((await call(admin, "DELETE", `/api/admin/users/${dan.id}`)).status === 200, "and the admin deletes an account");

  // --- what was done from the admin page is written down -------------------------------
  expect((await call(ada, "GET", "/api/admin/actions")).status === 404, "the log is the admins' and nobody else's");
  const log = (await call(admin, "GET", "/api/admin/actions")).body;
  const lines: string[] = (log.actions ?? []).map((a: any) => `${a.admin} ${a.action} ${a.target}`);
  const by = `@${admin.username}`;
  expect(lines[0] === `${by} deleted the account of @${dan.username}`, `newest first, and a deleted account keeps its name there (${lines[0]})`);
  expect(lines.some((l) => l.startsWith(`${by} deleted the workspace /w/`)), "a deleted workspace is named by its address");
  expect(
    lines.includes(`${by} suspended @${cy.username}`) &&
      lines.includes(`${by} let back in @${cy.username}`) &&
      lines.includes(`${by} wrote a password reset link for @${cy.username}`),
    "suspending, letting back in and handing over a reset link are each a line",
  );
  expect(!JSON.stringify(log).includes("/reset/"), "the link itself is not in it");
  const older = (await call(admin, "GET", `/api/admin/actions?before=${log.actions[0].id}`)).body;
  expect(older.actions[0].id === log.actions[1].id && older.actions.every((a: any) => a.id < log.actions[0].id), "and it pages back by id");
  // the two listings page the same way
  const firstUsers = (await call(admin, "GET", "/api/admin/users")).body.users;
  const nextUsers = (await call(admin, "GET", `/api/admin/users?before=${firstUsers[0].id}`)).body.users;
  expect(nextUsers.every((u: any) => u.id < firstUsers[0].id) && nextUsers[0]?.id === firstUsers[1]?.id, "accounts page back by id too");
  expect((await call(admin, "GET", "/api/admin/workspaces?before=nope")).status === 400, "and a page that is not an id is refused");
  expect((await call(dan, "GET", "/api/profile")).status === 401, "whose session is gone");

  // --- one admin does not take the flag, or anything else, from another ----------------
  // only an admin INSTANCE_ADMINS names acts on another instance admin's
  // account (attack round A7): a stolen admin cookie is not every admin's
  const flag = (by: Client, who: Client, to: boolean) => call(by, "POST", `/api/admin/users/${who.id}/admin`, { admin: to });
  const isAdmin = async (who: Client) => (await call(who, "GET", "/api/admin/overview")).status === 200;
  const uma = await signup("uma");
  const vito = await signup("vito");
  expect((await flag(admin, uma, true)).status === 200 && (await flag(admin, vito, true)).status === 200, "the admin .env names makes two admins");
  const [a, b] = await Promise.all([flag(uma, vito, false), flag(vito, uma, false)]);
  expect(a.status === 403 && b.status === 403 && (await isAdmin(uma)) && (await isAdmin(vito)), `neither takes the flag from the other (${a.status} ${b.status})`);
  for (const [what, method, path, body] of [
    ["suspend", "POST", `/api/admin/users/${vito.id}/suspend`, { suspended: true }],
    ["write a reset link for", "POST", `/api/admin/users/${vito.id}/reset-link`, undefined],
    ["take the second step off", "POST", `/api/admin/users/${vito.id}/two-step-off`, undefined],
    ["delete", "DELETE", `/api/admin/users/${vito.id}`, undefined],
    ["suspend the admin .env names", "POST", `/api/admin/users/${admin.id}/suspend`, { suspended: true }],
  ] as const) {
    const r = await call(uma, method, path, body);
    expect(r.status === 403, `nor does one ${what} the other (${r.status})`);
  }
  expect((await flag(admin, uma, false)).status === 200 && (await flag(admin, vito, false)).status === 200, "the admin .env names takes the flag back from both");

  // --- an owner's account deleted as the other owner steps down ---------------------------
  // each alone would be allowed; together they would leave the people inside to nobody
  const yara = await signup("yara");
  const zeno = await signup("zeno");
  const pair = `pair-${run}`;
  const P = `/api/w/${pair}`;
  await confirm(yara);
  expect((await call(yara, "POST", "/api/workspaces", { slug: pair, name: "Pair" })).status === 201, "two people share a workspace");
  const into = async (who: Client, by: Client) =>
    call(who, "POST", `/api/invites/${(await call(by, "POST", `${P}/invites`, { role: "member" })).body.token}/accept`);
  const name = (by: Client, who: Client, to: string) => call(by, "POST", `${P}/members/role`, { username: who.username, role: to });
  await into(zeno, yara);
  let owned = 0;
  for (; owned < 10; owned++) {
    const second = await signup(`second${owned}x`);
    await into(second, yara);
    await name(yara, second, "owner");
    const [gone, down] = await Promise.all([call(admin, "DELETE", `/api/admin/users/${second.id}`), name(yara, yara, "member")]);
    const owning = (await call(zeno, "GET", P)).body?.members?.filter((m: any) => m.role === "owner").length;
    if (owning !== 1 || (gone.status === 200) === (down.status === 200)) break;
    if (down.status === 200) {
      // the second owner was kept: they hand the workspace back, and go
      await name(second, yara, "owner");
      await call(admin, "DELETE", `/api/admin/users/${second.id}`);
    }
  }
  expect(owned === 10, `ten times over, an owner's account is deleted as the other steps down, and one of the two is refused (${owned} held)`);
} finally {
  relay.stop(true);
}

console.log(failures.length ? `\n${failures.length} failed` : "\nall held");
process.exit(failures.length ? 1 : 0);
