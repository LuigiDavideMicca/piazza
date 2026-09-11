# Friction log

piazza is a stress test: a real workspace chat app (Teams-shaped, Slack
features) built on published borgo 0.22.0, from npm, by someone who reads the
docs instead of the framework source. This file is the deliverable that the
app itself is not.

Three kinds of entry, and the boring ones matter most:

- **BUG** — it broke, or it is unsafe, or it lies.
- **MISSING** — a thing every comparable framework gives you and borgo does
  not, where the absence costs real work.
- **FRICTION** — it works, but I had to re-read, guess, or discover it the
  hard way. Nobody files these, and they are why people leave.

Each entry says what I was doing, what happened, what it cost, and — where I
can see one — the shape of a fix. Predictions made *before* building are
marked; a prediction that turns out wrong is worth as much as one that lands.

---

## Before writing a line: two predictions from reading what the app needs

### P1 — BUG (predicted) · WebSocket topics have no authorization
**Doing:** planning private channels and DMs.
**Found:** the `/ws` handshake checks the browser's Origin, validates topic
*syntax*, and upgrades. Nowhere does the app get to say "this session may
join `channel:42`". The relay is documented as deliberately dumb, and for the
tasks demo that is right — one public topic, no secrets.
**Cost:** for this app it is not a nuance. Any authenticated user (any
visitor at all, in fact) can `subscribe("dm:luigi:anna")` and receive every
message pushed there. Private channels and DMs cannot be built safely on the
relay as it stands. The workaround is to stop using borgo's realtime for
anything private and fan out over SSE per user, which throws away the typed
WebSocket bridge that is one of the framework's headline features.
**Shape of a fix:** an `onSubscribe(session, topic) bool` hook on the Go side
(the front server already proxies to Go; the handshake could ask), or topics
signed at render time and verified at upgrade.

### P2 — MISSING (predicted) · No story for file uploads
**Doing:** planning attachments — a screenshot pasted into a message.
**Found:** `borgo.Bind` is JSON-only and answers 415 to anything else, so an
upload route is hand-written `ParseMultipartForm`. Worse is the other half:
there is no place to *put* the file. `public/` is build-time, and the asset
index is built at boot — a file written there after boot is not served until
a restart.
**Cost:** every real app has user-uploaded content. Today that means writing
the storage layer, the serving route, the content-type guard and the size
limit by hand, and reasoning about how it interacts with `BORGO_MAX_BODY`
and the proxy.
**Shape of a fix:** at minimum a documented recipe. Better: a
`borgo.Upload`/`borgo.ServeUploads(dir)` pair with the guards already right.

---

## Day 1 — foundations

### F1 — FRICTION · The scaffolder stages but does not commit, and says why
**Doing:** `bunx create-borgo@latest piazza --template full`.
**What happened:** git was initialised, files staged, and the summary read
`set user.name/user.email, then commit`. There was no global identity on this
machine, and instead of committing as nobody it stopped and told me.
**Cost:** none — this is the good kind of friction, recorded because a log
that only holds complaints is not evidence of anything. Worth keeping.

### F2 — MISSING · Nothing about database migrations, anywhere
**Doing:** the first real decision of any app with users.
**Found:** the docs say "the API is plain Go, so every Go driver works",
which is true and is not an answer. Rails, Django, Laravel and Prisma all
hand you migrations on day one; borgo hands you `database/sql` and silence.
The `full` template's in-memory maps are honest about being a placeholder,
but the placeholder has no next step.
**Cost:** I wrote a migration runner before I could write a login. Sixty
lines, embedded `.sql` files, a `schema_migrations` table — the same sixty
lines every borgo app will now write slightly differently.
**Shape of a fix:** borgo should not grow an ORM. It should have a docs page
called "the database" with a runner this small in it, and the `full` template
should scaffold it instead of a `map[string]User`.

### F3 — BUG · Roles in the session cannot be revoked; roles out of the
session have nowhere to live
**Doing:** four permission levels (owner, admin, member, guest).
**Found:** `borgo.Auth[U].Principal` decides what the signed cookie carries,
and the session is the only thing a guarded handler gets for free. Put the
role in it and demoting an admin does nothing until their cookie expires —
borgo documents that it has no session revocation. Keep the role in the
database instead and every handler needs a lookup *before* its own logic,
which is what middleware is for, and borgo has no middleware.
**Cost:** authorization is hand-wired into every single handler, and the
correct version (DB lookup per request) is the one the framework helps with
least. This is the same hole as P1 seen from another side: borgo has
authentication and no authorization.
**Shape of a fix:** the 0.23 middleware work should take this as its first
requirement — a per-request hook that can load and cache a principal, refuse
with the app's own error shape, and that `borgo.Authed` composes with.

---

## P1 — CONFIRMED, and worse than predicted · anyone on the internet can read a private channel

**Doing:** a private channel `#hr-salaries`, an owner posting into it, and a
workspace member who was never added to it.

**What the HTTP API does — correctly.** Mallory is a `member` of the
workspace and not a member of the channel:

    GET  /api/w/acme/channels            -> #general, #design   (no #hr-salaries)
    GET  /api/w/acme/channels/3/messages -> 404 {"error":"no such channel"}

**What the WebSocket does.** A raw client, **no session cookie, no account,
no membership** — an anonymous stranger who guessed a small integer:

    ws://host/ws?topics=channel%3A3

    [mallory] socket open on channel:3
    [mallory] RECEIVED {"topic":"channel:3","event":"__count","data":1}
    [mallory] RECEIVED {"topic":"channel:3","event":"message","data":{
        "id":1,"channelId":3,"userId":1,"username":"luigi","displayName":"Luigi",
        "body":"CONFIDENTIAL: the salary bands for next year are attached",
        "createdAt":"2026-09-11T12:37:41+02:00"}}

The message body, the author's identity and id, the timestamp. Plus
`__count`, which hands out the number of live subscribers to a private room
as a bonus.

**Severity: P0 for any borgo app that pushes anything not public.** Not a
misuse: this is the documented way to use `borgo.Push` and `subscribe`, and
the app's own authorization is airtight in the layer that has one. The
Origin check is not a defence — it only binds browsers, and a browser is not
required to hold a WebSocket.

**Cost to this app:** realtime for private channels cannot be built on the
relay. The options are all bad: fan out over per-user SSE (loses the typed
bridge and doubles the connection count), or put an unguessable secret in
every topic name (security by obscurity, and the name still travels in a URL
that proxies and logs record).

**Shape of a fix.** The handshake already reaches the front server with the
session cookie on it. It needs one hook: an app-supplied
`canSubscribe(session, topic) -> bool`, asked once per topic per upgrade,
answered in Go where the app's authorization already lives — and refused
with the 4403 the client already understands. Anything less (signed topic
names, a topic allowlist per session) is a workaround for the missing hook.
Until it exists, the honest documentation line is: **borgo's WebSocket
topics are public broadcast channels, and nothing private may ride them.**

---

## Day 1 — the rest of what the app found

### F4 — MISSING · The typed environment covers half the app
**Doing:** declaring `DATABASE_URL`.
**Found:** `env.ts` is TypeScript, validated by the Bun front server at boot.
The Go binary — the only half that opens a database connection — reads
`os.Getenv` and knows nothing about the schema. A malformed `DATABASE_URL`
is a named refusal in the process that does not use it, and a raw driver
error in the process that does.
**Cost:** the app's environment contract has to be written twice, or accept
that half of it is unchecked. I wrote the Go side by hand in `db.Open`.
**Shape of a fix:** generate a Go counterpart from the same schema
(borgogen already reads the app), or at least let the Go side fail with the
same named message.

### F5 — MISSING · `borgo.Auth` cannot register a user with an email
**Doing:** a signup form with name, email, username, password.
**Found:** `borgo.Credentials` is fixed at `{username, password}` and
`Auth.Register` is `func(ctx, username, hash)`. There is nowhere to put the
other two fields. The ready-made `RegisterHandler` — the advertised path —
fits no signup form anybody actually ships.
**Cost:** wrote the whole registration route by hand. The pieces are public
(`DefaultHasher()`, `SetSession`), so it is ~40 lines, and that is the good
news; the bad news is that the paved path stops exactly where every real app
begins.
**Shape of a fix:** let Register receive the decoded body beside the hash,
or ship a documented "roll your own" recipe with the next entry in it.

### F6 — BUG · Rolling your own register silently drops the DoS guard
**Doing:** the hand-written signup from F5.
**Found:** borgo bounds the number of password hashes in flight
(`withHashSlot`) so a flood of sign-ins cannot pin every core in 600k
rounds of PBKDF2 — and that function is unexported. An app that must write
its own register (which, per F5, is every app) calls `Hasher.Hash` directly
and loses the protection without being told.
**Cost:** reimplemented the semaphore in the app, guessing at the queue
depth and the shed timeout. My version will drift from borgo's.
**Shape of a fix:** export it. `borgo.WithHashSlot(w, r, func(){...})` is
the same code with a capital letter.

### F7 — BUG · The typed realtime bridge does not apply to real topics
**Doing:** one topic per channel — `borgo.Push("channel:"+id, "message", msg)`.
**Found:** borgogen types WebSocket payloads by reading `borgo.Push` calls
with **literal** topic names. A computed name generates nothing: my
`.borgo/api-types.d.ts` contains zero `WsEvents`, and `subscribe`'s callback
hands back `data: unknown`. Every realtime app has per-entity topics; the
tasks demo's single literal `"live"` is the shape that gets the feature.
**Cost:** worse than untyped. I found the escape hatch — declaring a
template-literal key in the `WsEvents` interface inside `ws-events.d.ts` —
and it works, which means my payload type is now **hand-written and checked
by nothing**. Change the Go struct and TypeScript keeps describing the old
shape. That is precisely the silent drift the generated bridge exists to
make impossible, reintroduced in the one place it cannot be detected.
**Shape of a fix:** a directive that names the topic pattern —
`//borgo:topic channel:{id}` above the Push call — so the generator can key
the event map by prefix and keep owning the type.

### F8 — FRICTION · `subscribe` returns a handle, not a cleanup
**Doing:** `useEffect(() => subscribe(topic, fn), [topic])`.
**Found:** it returns a `Channel`, so the reflex every React developer has
is a type error. Correct — `close()` and `publish()` both belong on a
handle — but the docs' own example is a bare call, and the one-line fix is
not shown anywhere next to it.
**Cost:** two minutes and a compiler error, which is the best possible
outcome. Noted because an app that reached for a type-error suppression
here would leak a socket per navigation.

### F9 — FRICTION · A session issued by the API carries no CSRF cookie
**Doing:** signing in through my own `/api/signup`.
**Found:** the CSRF cookie is minted by a *page render*, not by
`SetSession`. A browser that obtained its session purely through the API
holds `borgo_session` and no `borgo_csrf`, and borgo's check arms on the
cookie's presence — so until that browser renders a page, its unsafe `/api`
calls are exempt.
**Cost:** none here (the signup form is a page, so the next render arms it),
but it is a sharp edge under any client-side login modal, and it is
invisible.
**Shape of a fix:** `SetSession` should mint the CSRF cookie beside the
session, or the docs should say the arming is render-bound.

---

## What worked, unprompted and worth recording

- **Nested dynamic routes** — `pages/w/[slug]/c/[channel].tsx` became
  `/w/:slug/c/:channel` with no configuration, beside `pages/w/[slug].tsx`.
- **`//borgo:type` earned its keep.** `Role` generated as `string`; one
  directive turned it into `"owner" | "admin" | "member" | "guest"`
  everywhere, nullable request variant included.
- **Path parameters in the typed client** typechecked the first time.
- **`time.Time` to `string`, `map[string]bool` to `Record<string, boolean> | null`,
  nil slices to nullable arrays.** The generated types are honest about what
  `encoding/json` actually puts on the wire, including the nulls an
  optimistic generator would hide.
- **Boot order.** Opening the database and running migrations before
  `borgo.Serve()` needed no framework support and no ceremony.
- **The scaffolder refused to commit as nobody** (F1), and `borgo dev`
  printed the route table on boot, which is how I saw the nested route
  working before writing a single test.
