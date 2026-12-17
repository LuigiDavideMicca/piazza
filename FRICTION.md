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

---

## Day 1, afternoon — attachments, and a dev server that will not start

### F10 — WITHDRAWN (see the correction at the end of this file) · ~~borgo dev cannot boot an app with a dynamic route from a clean checkout~~

**Doing:** wiping `public/assets` and starting the dev server — which is what
a colleague's first `git clone && bun install && bun run dev` does.

**What happens:** every request answers 500, and the console says:

    x ENOENT: no such file or directory, open
      'piazza\public\assets\[slug]-y97sat4g.js'
      at buildAssets (borgo-framework/src/build.ts:1428)
      at serve (borgo-framework/src/server.ts:361)

The file on disk is `slug-y97sat4g.js`. **Without the brackets.** Bun writes
the sanitised name and reports the bracketed one in `result.outputs[].path`;
borgo's dev-only `fixRefreshRedeclare` loop opens `output.path` directly, at
build.ts:1426-1431 — and `renameUnsafeChunks`, which exists precisely because
borgo knows chunk names can be unsafe, runs seven lines *later*.

**Reproduced deterministically, three times**, from a wiped `public/assets`
with a page at `pages/w/[slug].tsx`. It persists across restarts once it
starts: the server is 500 until the assets directory is populated by some
other means.

**`borgo build` is unaffected** — the loop is `if (dev)`, production emits
`slug-grdweg6r.js` and serves happily. Which is the worst possible shape for
this bug: CI is green, production is green, and the person who just cloned
the repository cannot start the app. It is the 0.20.1 lesson exactly — the
people who already have state never meet the wall that the new arrival hits
first.

**Shape of a fix:** the dev loop must read the file through the same name
reconciliation `renameUnsafeChunks` performs — either run the rename before
the loop, or resolve `output.path` against what is actually on disk. A
regression test needs one page with a bracketed filename and an empty outdir,
which is a combination the framework's own example apps do not have: the
tasks example has `pages/tasks/[id].tsx`, so what it lacks is the empty
outdir — every CI run builds into a tree that a previous step populated.

### F11 — FRICTION · Two dev sessions in one project corrupt each other's build
**Doing:** running a second `borgo dev` on different ports to A/B a setting.
**Found:** both write `public/assets`, and one renames chunks while the other
reads them. The failure is the same raw ENOENT stack as F10. The same-port
case is caught cleanly ("port 3020 already answers http — another dev session
is the front server there", which is exactly the guard 0.22 added), and the
same-directory-different-port case has nothing.
**Cost:** an hour of measurements that had to be thrown away, because the two
sessions were interfering and the symptom looked like a concurrency limit.
**Shape of a fix:** a lockfile in `.borgo/` naming the pid and the ports, and
a refusal with that name in it.

### F12 — BUG · An app that writes files inside its own directory storms the watcher
**Doing:** twenty concurrent uploads landing in `uploads/`, inside the project.
**Found:** `~ (events lost) changed, rebuilding app` — three times. The
watcher's queue overflows, borgo cannot know what changed, so it rebuilds
everything and restarts the front server. Requests in flight at that moment
die with ECONNRESET; requests arriving during the restart get connection
refused.
**Cost:** measurements again, and in a real dev session it means every burst
of user-generated files restarts your server. The uploads have no extension
borgo watches — the overflow happens before the extension filter.
**Shape of a fix:** exclude the app's own write targets. `.gitignore` is
already the list of "things that are not source"; honouring it in the watcher
would cost nothing and fix this class outright.

### F13 — MISSING · The typed client cannot express an upload
**Doing:** `POST .../attachments` with a file.
**Found:** the generated route map has `{ response: Attachment }` and **no
request type**, because the body is multipart rather than `borgo.Bind`. The
typed client's `body` is serialised as JSON, so the one call in the app that
carries user data of any size must bypass it entirely and use `apiFetch` with
a `FormData`.
**Cost:** the upload path is the least type-checked code in the app, which is
backwards.

### P2 — CONFIRMED · attachments are ~200 lines of app code borgo watches from a distance
Everything the prediction said, and it is worth listing what had to be
written by hand for one screenshot to reach a channel: multipart decoding
with its own byte cap (borgo's `BORGO_MAX_BODY` guards the proxy, not the
handler), content-type sniffing because the client's claim is not evidence, a
random storage key because the user's filename is a path traversal waiting to
happen, a storage directory that must live *outside* the project (see F12), a
download route that re-derives the whole authorization chain — workspace
membership, then channel readability — before opening the file, an
`inline` vs `attachment` decision with `nosniff` beside it, and
`Cache-Control: private` so a shared cache never holds a file whose
authorization was decided per request.

None of that is exotic; all of it is the same in every app that accepts a
file; and getting any one of it wrong is a vulnerability. This is the single
largest "MISSING" of the day.

**What did work:** the authorization I wrote held under attack — an anonymous
client gets 401 on an attachment URL, and a workspace member who is not in the
private channel gets 404 for a file posted there, while the owner downloads it
with the right content type and length. The contrast with P1 is the whole
point: where borgo let the app enforce the rule, the rule held; where borgo
owns the path (the websocket relay), nothing was enforced at all.

### What the upload flood actually measured, honestly
Twenty concurrent 8 MB uploads: **20/20 in 228 ms straight to the Go API**,
and through the Bun front server the same twenty succeed once the server is
not restarting under the watcher storm of F12. The earlier readings that
looked like a proxy concurrency ceiling were F10/F11/F12 interfering, and are
withdrawn. What remains true and unmeasured: the proxy buffers every body up
to 10 MB in memory to keep it retriable (`PROXY_RETRY_MAX_BODY`), so upload
concurrency is bounded by the front server's heap in a way nothing in the
docs mentions.

---

## Day 1, evening — the three rendering modes, and the deploy

### The three modes, verified in one app

Not asserted — measured, against a production build:

- **Static.** `/` exports to `dist/site/index.html` with **zero `<script>` tags**.
  The app pages are skipped by name with the reason printed
  (`/w/:slug skipped - has a loader without export const prerender = true`).
- **ISR.** `/about` answers `X-Borgo-Cache: miss` then `hit`, and the render
  stamp is byte-identical across replays. **The nonce is not**: three replays
  gave three different nonces, and in every one the CSP header and the
  `<script nonce>` in the body agreed. That is the feature that makes a
  shared page compatible with a strict CSP, and it works.
- **Invalidation from Go.** Posting a message calls
  `borgo.RevalidateTag("stats")`; the very next request for `/about` is a
  `miss`, and the one after it a `hit` again. One line on each side.
- **SSR.** Everything behind the session guard, per request, as it should be.

### F14 — FRICTION · "copies survive a restart" is true for a process, not a container
**Doing:** `docker compose restart app`.
**Found:** messages (postgres volume) and attachments (uploads volume)
survive; the ISR cache does not — `X-Borgo-Cache: miss` on the first request
after the restart. `.borgo/cache/html` lives in the container's ephemeral
layer, so every deploy and every restart throws the shared renders away.
**Cost:** small, and self-healing. But the deploy guide's line about copies
surviving a restart is read by someone deploying in a container, where it is
false unless they mount `.borgo/cache` — and nothing says so.
**Shape of a fix:** one sentence in the deploy page, and a commented volume
in the scaffolded compose beside the one for the database.

### F15 — FRICTION · The template's own permission trap, one level deeper
**Doing:** `volumes: [uploads:/data/uploads]` for user uploads.
**Found:** 500 on every upload. `/data` is `bun:bun` because the scaffolded
Dockerfile creates and chowns it — the template *anticipates* this exact
trap, and says so in its compose comments. But a named volume mounted at
`/data/uploads`, a path the image does not contain, is created `root:root`,
and the app runs as `bun`. The protection covers a volume mounted **at**
`/data` and nothing below it.
**Cost:** twenty minutes, and the only clue was my own handler's "could not
store the upload". Fixed by mounting at `/data` and letting the app create
the subdirectory.
**Shape of a fix:** the Dockerfile could `mkdir -p /data/uploads` beside the
chown, or the compose comment could say "mount at /data, not below it".

### The deploy, end to end — what worked

`docker compose up -d --build` from a clean machine: postgres comes up
healthy, the app waits for it, **runs its own migrations inside the
container** (`migrated 0001_init.sql`, `migrated 0002_attachments.sql`), and
reports `ready in 15ms`. `/healthz` answers `{"status":"ok","api":"reachable"}`.
Signup, workspace, private channel, upload to the volume, message, ISR — all
through the container. A restart keeps the data and the files.

The one thing that failed on the way was the app's own compose (a stale
postgres volume keeping its first password), and the error named the user,
the database, the host and the SQLSTATE. That is what a good failure looks
like.

### P1, once more, in production

The websocket leak is not a development artifact. Against the container, an
anonymous client with no cookie subscribed to `channel:2` and received:

    LEAKED {"topic":"channel:2","event":"message","data":{...,"body":"board-only: we are acquiring them on friday"}}

Same finding, production build, real container, no session. It stands as the
first thing 0.23 must close.

---

## CORRECTION — F10 is withdrawn, and what it actually was

**F10 claimed:** `borgo dev` cannot boot an app with two dynamic routes from a
clean checkout. **That claim is wrong and is withdrawn.**

It does not reproduce. A single dev session, `public/assets` wiped, two
bracketed pages including one inside a bracketed directory: **HTTP 200**, all
chunks renamed correctly. The same test on a stock `base` scaffold with a
second bracketed page added: 200. Bun reports the bracketed name *and* writes
it; `Bun.file()` reads brackets without complaint; `renameUnsafeChunks` does
its job. Every link in the chain I accused is innocent.

What was actually happening: **five `borgo dev` orchestrators were alive at
once**, accumulated over the afternoon, all watching the same directory and
all rebuilding into the same `public/assets`. One process renamed a chunk
while another was reading it, and the loser reported `ENOENT` on a name that
had existed a millisecond earlier. Every "clean checkout" run I did was a
clean checkout with four zombies attached.

They accumulated because **killing a dev session by its ports does not kill
it.** `taskkill` on whatever holds 3020 and 4020 takes down the front server
and the Go API; the orchestrator above them — the process that watches files
and restarts both — survives, keeps watching, and rebuilds on the next
change. I did that a dozen times.

The lesson is the one this project already knows and I walked into anyway:
**a measurement taken on a machine you have not verified is a measurement of
the machine.** I wrote 1,200 words diagnosing a framework bug that was my own
process hygiene, and the only reason it did not reach a release is that the
fix began with a reproduction instead of a patch.

### F16 — BUG (real, and the one F10 was standing in front of) · nothing stops a second dev session from corrupting the first

The findings that survive the correction, both about the same hole:

- **Nothing guards the project directory.** Two or more `borgo dev` processes
  in one project share `public/assets` and race each other's chunk renames.
  The symptom is a raw `ENOENT` stack from `buildAssets` naming a file that
  exists under a different name — a message that sends you hunting in the
  bundler, which is where I spent the afternoon. The same-port case is caught
  cleanly and by name (0.22's guard); the same-directory case has nothing.
- **Sessions outlive the thing that started them** in the `(bun run dev &)`
  shape: the orchestrator's launcher is a wrapper, borgo watches it by pid,
  and when the wrapper goes the orchestrator does not always follow —
  dev-experience.md documents this gap for a force-killed terminal, and the
  practical consequence is that zombies accumulate silently until they are
  fighting each other over a build directory.

**Shape of a fix (and this is now the top item for 0.22.1):** a lockfile in
`.borgo/` carrying the pid and the two ports, written at startup and removed
at exit; a second session finds it, checks whether that pid is alive, and
either refuses by name — *"another borgo dev is running in this directory
(pid 8764, ports 3020/3501)"* — or cleans up a stale entry. It costs thirty
lines and it would have saved me four hours and one wrong bug report.

### F14 — WITHDRAWN · the ISR cache does survive a container restart

Measured properly this time, on the container: `/about` warmed to `hit`,
then `docker compose restart app`, then `hit` again on the first request.
The earlier `miss` I reported was the first request that container had ever
served for that page — an empty cache, not a lost one. `docs/deploy.md`
already documents the volume you need for the warmth to survive a container
*replacement*, which is the real distinction.

**Two of eighteen findings were my own mistakes** (F10, F14), and both were
caught by trying to reproduce them before fixing them. The log keeps them
struck through rather than deleted: a friction log that only shows the hits
is a marketing document.

---

## Rebuilt on 0.30

piazza is now the standing test bench for borgo: every finding above was
an entry in the 0.30 plan, and each step below replaces a workaround with
what 0.30 ships, then measures what the app lost. Counted as code lines -
no blanks, no comments, nothing generated - by `probes/loc.ts`, which runs the same
way at every step. Baseline on 0.22.0: **1510**.

The framework comes from a packed local checkout (`../borgo-pack`) and the
go module is replaced onto `../borgo`, because 0.30 is not published yet;
both go back to the registry once it is.

### Step 0 — the upgrade, from the migration guide alone · 1510 → 1510

Followed `docs/migration-0.30.md`'s checklist in order and read nothing
else. Bump, `borgo build`, `borgo start`: every page and route came up as
before, `/healthz` reported the render service, and the banner said the
one thing the app had to act on - no `borgo.CanSubscribe`, every
subscription refused. The build wrote `env/env.gen.go`, as the guide says.
The Dockerfile change (checklist 9) applied as written.

Two things the guide could not know: this app's dev compose and its
production compose share a project name, so they share the `pgdata`
volume, and the `.env` password matched only one of them. Mine, not
borgo's.

### Step 1 — P1, F7, F8: who may hold a topic · 1510 → 1540

- **P1 closed.** `api/realtime.go` answers `CanSubscribe` for
  `channel:{id}` with the rule the messages endpoint already used, at the
  handshake, with the session verified; `CanPublish` refuses every browser
  publish, since messages go through the api. `probes/realtime.ts` proves
  it against the running app: the owner's socket hears a private
  channel's message, a stranger's socket is closed with `4403`, a forged
  publish reaches nobody - and run against a check that admits everyone,
  it fails on the stranger.
- **F7 closed.** `//borgo:topic channel:{id}` above the `Push`, and the
  generated file carries `` `channel:${string}/message`: Message ``. The
  hand-written `ws-events.d.ts`, kept in sync by nothing, is deleted.
- **F8 stays as it was, on purpose.** `subscribe` still returns the
  channel, and the docs now say why in the place the reflex happens.
- The count goes *up* by 30: this is code that could not be written on
  0.22. The measure for this step is the hole, not the lines.

**New, for borgo:** `probes/realtime.ts` would not typecheck. TypeScript 7
defaults `types` to `[]`, so the `@types/bun` every template installs is
never loaded: any `process.env` or `Bun.*` in app code fails `tsc` with
"Cannot find name". `"types": ["bun"]` in tsconfig fixes it, DOM included.

### Step 2 — F3, F5, F6: identity · 1540 → 1501

- **F5 closed, and it took a borgo fix to close it.** `borgo.Signup` as
  shipped could not refuse a field: everything the app's register returned
  was a 500 "registration failed", an email already registered said
  "username taken", and the form was hashed before the app saw it. borgo
  now asks a form's `Validate() error` before the hash and answers a
  `borgo.Refuse(status, body)` in the app's own words. The hand-written
  route is gone; `register` is the insert and the two 409s.
- **F6 closed.** The reimplemented hash semaphore is deleted: `Signup`
  runs borgo's own.
- **F3 closed.** `middleware.ts` guards `/app` and `/w/:slug/...` on all
  three doors, and asks Go, through a `//borgo:export`, whether the
  visitor belongs to the workspace - the role still read per request,
  never from the cookie. Three loaders lost the try/catch that each
  repeated the 401 redirect.
- `probes/identity.ts` checks it live: field-named 400s and the email
  409, `/app` signed out and in, a member and a stranger at a workspace,
  and the props door guarded like the document.
- The count goes *down* by 39 while adding a middleware, an export and a
  validator.

**Two things this step found in borgo, both fixed there:**
- The fix that stopped an app type named like one of borgo's own
  declarations from hijacking the generated types *renamed* the app's
  type - piazza's `Channel` became `ApiChannel` and its first build
  failed. borgo 46ea8a5 keeps the name and reaches it through an alias.
- Re-packing borgo under the same file name left the old framework in
  place: bun reused its cached copy. Re-installing needs the cache entry
  cleared; worth knowing for anyone testing an unreleased borgo this way.

### Step 3 — P2, F4, F13: data · 1501 → 1433

- **P2 closed.** `api/attachments.go` is 159 code lines down to 95: the
  multipart decoding, the random name, the sniffing, the file on disk and
  the headers a download goes out with are `borgo.BindMultipartMax` and
  `borgo.Uploads` now. What stays is what only the app knows - who may
  upload to a channel and who may read it back - and the row that records
  it. `probes/attachments.ts`: a png claiming to be html is stored as a
  png, the client's `../../` is gone from the name, the owner downloads it
  inline with nosniff, a stranger gets a 404, an html file is always a
  download, an empty field is a 400 naming it.
- One behaviour moved with it: a pdf now downloads instead of opening in
  the tab. borgo shows inline only the images a browser decodes and never
  runs; piazza had added pdf on its own. The safer answer, and the one to
  keep.
- **F4 closed.** `db.Open` reads `env.Must().DATABASE_URL` from the
  generated `env/env.gen.go`, and `UPLOAD_DIR` is declared once in
  `env.ts` with its default: a malformed value is refused by the go half
  in the words the render service uses, where it used to be a raw driver
  error.
- **F13** is closed in the types - the route is marked multipart and its
  file field is a Blob - but piazza has no upload UI to call it from; the
  probe posts the form itself.
- Not redone yet: the container (F15) still runs the 0.22 image. Its
  turn comes with the deploy step.

### Two entries checked live, nothing to change in the app

- **F9 closed by borgo.** A session issued by `/api/signup` still carries no
  csrf cookie, but the post a cross-site form can send - form-encoded,
  riding that session - is refused with a 403 now (`probes/identity.ts`).
  JSON needs a preflight a foreign page cannot pass, so it is left alone.
- **F12 closed by borgo.** Under `borgo dev`, twenty files written into
  `uploads/` rebuilt nothing; touching a page rebuilt once. The watcher
  reads the app's `.gitignore` now, which already listed `uploads/`.

### Step 4 — F15, F2, F8: the deploy, on 0.30 · 1433 → 1433

- **F15 closed by borgo.** The template's Dockerfile now creates
  `/data/uploads` and gives `/data` to the `bun` user, so the mount that
  cost twenty minutes on 0.22 - a fresh named volume at `/data/uploads`,
  a path the old image did not contain - comes up owned by `bun`.
  piazza's compose mounts exactly that now, on a new `attachments` volume
  (the old `uploads` one is left where it was, untouched).
- The whole stack from nothing, as its own compose project with fresh
  volumes: postgres healthy, the app migrated `0001` and `0002` inside the
  container and reported ready, `/healthz` said the render service was
  reachable. `probes/identity.ts`, `probes/attachments.ts` and
  `probes/realtime.ts` all held against port 3000. A restart kept the
  files and did not migrate again.
- The image builds against the unreleased checkout through two named
  build contexts (`docker-compose.unreleased.yml` and two `COPY` lines in
  the Dockerfile, both marked for deletion at the release). Nothing else
  in the Dockerfile differs from the template's but `DB_PATH`, which a
  postgres app does not read.
- **F2: the docs answer it, piazza keeps its own runner.** borgo now has
  a database page and the `full` template ships a migration runner, as
  F2 asked. It is SQLite's - `?` placeholders, `PRAGMA foreign_keys` -
  and the page says so and names the two changes for Postgres. Porting it
  over piazza's 50 lines would measure the port, not borgo. Two things it
  does that piazza's does not, worth stealing: it refuses a migration that
  was edited after it ran (a checksum per file), and it refuses one that
  opens or ends a transaction of its own, which would commit the runner's
  half way.
- **F8 unchanged**, as decided at step 1.

### Back on the registry · 1433 → 1433

borgo 0.30.0 is published, so piazza depends on it the way any app would:
`borgo-framework` ^0.30.0 from npm, the Go module at v0.30.0 with the
local `replace` commented out again, and the two build contexts gone from
the Dockerfile with `docker-compose.unreleased.yml`. From the registry,
the banner reads `borgo v0.30.0`, the three probes hold, and a plain
`docker build .` on `golang:1.27` - Go 1.27.3, the version that broke
code generation until 0.30 required a newer `golang.org/x/tools` - builds
an image with `/data/uploads` owned by `bun`.

---

## The rest of the app, on 0.30 from the registry · 1433 → 5837

Everything above measured borgo with a third of an app. The schema had
tables for invites, direct conversations, read marks and soft deletes since
day one and no route behind them; the stylesheet was the template's. This
step built what a workspace chat actually is - invites, roles managed from a
page, dms, unread and mentions, edits, answers, pins, reactions, files in
the composer, gifs, search, presence, typing, profiles with pictures and
passwords - and a theme of its own, still from npm and the go proxy, still
reading the docs and not the source. Dependencies went to the latest of
everything on the way (react 19.3.1, pgx 5.13, postgres 18).

Five probes hold against the result, and eight mutations planted in the
authorization and validation code were each caught by the probe line written
for it. What follows is what the framework cost and gave while doing it.

### F17 — BUG · One error helper puts `ErrorBody` in the type of every route
**Doing:** replacing dozens of copies of `borgo.JSON(w, http.StatusNotFound, ErrorBody{...})`
with `fail(w, status, message)`.
**Found:** every generated route became `{ response: ErrorBody | Workspace }`,
`ErrorBody | MessageList`, twenty-eight of them. The docs state the rule
exactly - an error is left out when its status is *a constant of 300 or more
at the call* - and the same page says, two paragraphs earlier, "extracting a
helper is a refactoring, not a hole in your types". Both are true and together
they are a trap: the generator follows the helper, finds a status it cannot
read, and types the refusal as a success. `borgo.WriteJSON` is followed too.
**Cost:** the loaders still compiled - a union with an extra member is not an
error until somebody reads a field - so nothing failed; the types just got
quietly worse everywhere. Worked around by writing refusals with
`json.Marshal` and `w.Write`, past borgo entirely, which is the opposite of
what a framework's response helper is for.
**Shape of a fix:** `borgo.Error(w, status, body)`, never typed, and the
natural thing to wrap. Or: a status that reaches `JSON` through a parameter
is constant at every call site of the helper more often than not - read it
there.

### F18 — MISSING · A layout cannot be the frame of an app
**Doing:** the sidebar: rooms, people, unread counts, around every page of a
workspace.
**Found:** a `_layout.tsx` receives `children` and nothing else - no loader,
no params, no session. The docs say so and say why (no waterfall). But the
frame of this app *is* data: which workspace, which rooms, who is here. So
`pages/w/[slug]/_layout.tsx` does not exist, every page's loader fetches the
same view, and every page wraps itself in `<Shell>`.
**Cost:** the repetition is three lines a page and not the problem. The
problem is that the frame is now part of each page's tree, so going from a
room to the people page unmounts it: two websockets close and reopen, the
presence heartbeat restarts, the sidebar loses its scroll. Between two rooms
(same page component) it survives, which is why it took a while to notice.
**Shape of a fix:** give a layout `params` and `session` at least - enough to
fetch its own data client-side without guessing the url - or one loader per
layout, run in parallel with the page's, which is not a waterfall.

### F19 — MISSING · Nothing re-runs a loader, and nothing navigates from code
**Doing:** two things every realtime page does. A websocket event says the
page's data is stale; a keyboard shortcut (`Ctrl K`) picks a destination.
**Found:** the runtime navigates when an `<a>` is clicked and re-runs a loader
when a form action redirects. There is no `navigate(to)` and no
`revalidate()` to call. Checked `api-reference.md` twice: `redirect`, `next`
and `rewrite` are all server-side.
**Cost:** the frame keeps a second copy of the loader's data in state and
refetches `/api/w/{slug}` by hand when a topic says so - a parallel data path
the loader was supposed to be. Room settings went through form actions with a
hidden `intent` field precisely because a redirect is the only way to make
the page reload its props. And the switcher and the notification click use
`location.assign`, a full document load, in an app whose links are all
client-side.
**Shape of a fix:** export the two functions the runtime already has.

### F20 — MISSING · The typed client stops at the server's edge
**Doing:** the room: post, edit, delete, react, pin, upload, mark read, typing.
**Found:** `api("POST /api/...")` exists in loaders and actions. In the browser
there is `apiFetch`, which is `fetch` with the csrf header. The most
api-heavy file in the app (`components/Room.tsx`, with `Composer.tsx`) is the
one where every path is a template string and every response a cast.
**Cost:** every call the room makes is untyped. Renaming a route in Go fails
`tsc` in the loaders and nowhere in the code that calls it most.
**Shape of a fix:** the same `ApiRoutes` map behind a browser `api()` that
attaches the token. The types are already generated; only the function is
missing.

### F21 — FRICTION · "Refetch on reconnect", with nothing that says "reconnected"
**Doing:** the tab that slept catches up.
**Found:** `realtime.md` says twice that a page which must not miss an event
should refetch when the socket comes back. `subscribe` reconnects by itself
and tells nobody: the options are `{ onRefused }`. What does arrive on every
(re)join is the built-in `__count` event, so piazza treats *any event that is
not one of its own* as "the socket just joined, ask for what was missed".
It works, and it is a coincidence the docs do not promise.
**Also:** on a typed topic `__count` is not in the event union, so the
handler cannot name it - the else branch catches it by elimination.
**Shape of a fix:** `subscribe(topic, fn, { onOpen })`, called on every join
with whether it is the first.

### F22 — MISSING · Presence is a number
**Doing:** "who is here": a lit window per person.
**Found:** `__count` is "presence for free" and it counts sockets. Nothing in
Go learns that a socket joined or left a topic, or whose it was, so *who* is
not derivable: `CanSubscribe` sees the handshake and never the goodbye.
**Cost:** an http heartbeat every twenty seconds from every open page, an
in-memory book with a sweeper, and a push on arrival and on expiry - about a
hundred lines, and up to fifty seconds late on a closed laptop.
**Shape of a fix:** the relay already holds the session of every socket.
`borgo.Subscribers(topic)` returning them, or `OnJoin`/`OnLeave`, and
presence is ten lines.

### F23 — FRICTION · A browser's publish cannot be signed, so "is typing" takes the long way
**Doing:** the typing indicator, the one event a browser is the source of.
**Found:** `CanPublish` answers yes or no. It cannot add to the payload, and
`realtime.md` is honest that "a payload is not proof it came from Go": a
socket allowed to publish `typing` could publish it with anybody's name.
**Cost:** `CanPublish` stays `false` for everything and typing is a `POST`
that Go turns into a `Push` with the name from the session - a request and
three queries per keystroke-burst for an event the socket was built to carry.
The bridge's browser-to-browser direction is unused by the app it was
written for.
**Shape of a fix:** a publish hook that may rewrite the event - enough to
stamp `{userId, displayName}` from the session - and the http route goes.

### F24 — MISSING · `borgo.Uploads` only stores what a form sent
**Doing:** gifs. The server fetches a picked gif (the key stays here, the
browser never tells giphy who it is) and should store it as an attachment.
**Found:** `Uploads.Save` takes a `borgo.File`, whose bytes are behind
unexported fields: a `File` exists only as the product of `BindMultipart`.
There is no `Save(name, reader)`.
**Cost:** the long way round: the *browser* fetches the gif through the app
and uploads it back through the multipart route - the bytes cross the wire
three times - so that the sniffing, the random key and the serving headers
stay borgo's. The alternative was to reimplement `Uploads`.
**Shape of a fix:** `(*Uploads).SaveReader(name string, r io.Reader) (Stored, error)`.

### F25 — FRICTION · The ready-made auth routes are `unknown` to the bridge
`POST /api/login`, `/api/logout` and `/api/signup` generate
`{ response: unknown }`, though `Auth.Principal` decides exactly what they
answer. `Principal` returns `any`, which the api reference already calls the
one place a type is thrown away; this is where it lands. The login action
never reads the answer, so the cost here was nil - noted because a login modal
would.

### F26 — FRICTION · `WithHashSlot` is exported and written down nowhere
F6 asked for it and 0.30 has it: `go doc` shows
`func WithHashSlot(w, r, hash func()) bool`. No page of the docs mentions it
- not `auth-and-sessions.md`, not the api reference, which lists `hashSlots`
under "not exported, but worth knowing". Found only because this log
remembered asking. The password change uses it for its two hashes.

### F27 — FRICTION · Every timestamp is a hydration hazard
The render service formats a time in its own zone, the browser in the
visitor's, and the two disagree on the first paint. There is no request
time zone to read (there cannot be), and no helper for the standard dance:
render utc, switch after hydration. piazza has `useHydrated()` and passes a
flag to every formatter. A paragraph in `pages-and-routing.md` would save
whoever does not see it coming their first hydration warning.

### Small things, in one place
- `borgo export` reports `404 skipped - guarded by middleware.ts` for an app
  whose matcher is `["/app", "/settings", "/w/:slug/:path*"]`. The 404 is not
  guarded by anything.
- With the visitor's hour set from `public/phase.js` in the document's head,
  the static landing has one `<script>` tag, not zero: a same-origin file the
  default policy allows. I found no documented way to put the response's
  nonce on an inline script in `index.html`, so it is a file.

### What worked, unprompted
- **A form may post to another page's action.** The "message this person"
  button in the sidebar posts to `/w/{slug}/people` from any page, the action
  redirects to the conversation, and the runtime follows it client-side.
- **`CheckSession` with `IssuedAt`** made "change the password and sign every
  other browser out" twenty-five lines, and it reaches pages, api routes and
  socket handshakes at once because there is one place a session is read.
- **`//borgo:topic` scaled** from one event to ten across three topic shapes
  (`channel:{id}`, `user:{id}`, `workspace:{id}`) without a hand-written type.
  `subscribe` narrowed `data` in every handler on the first compile.
- **`borgo.Uploads` with `Types`** turned "a profile picture" into the route
  and nothing else; markup named `.png` is refused by `Save` itself.
- **Deleting a route left `api/borgo.gen.go` naming a function that was gone**,
  and `borgo build` regenerated it instead of failing on its own stale output.
- **A `<script>` and attributes added to `index.html`** survived the build,
  the export and the strict policy.

### Three of the app's own mistakes, found by its probes
Not borgo's, and recorded because a log that only blames the framework is a
marketing document too.
- **A channel was read with the wrong workspace's role.** The role came from
  the workspace in the url, the channel from its id: an owner here, a guest
  there, read the public rooms *there* through a url *here*. It had been in
  `readableChannel` since day one. `probes/square.ts` holds the case now.
- **A member's read mark would have become a guest's key.** A row in
  `channel_members` means "has read up to here" for a member of a public room
  and "was let in" for a guest. Demoting a member turned every room they had
  ever read into a room they had been let into.
- **"Sign the others out" missed a session issued in the same millisecond.**
  `IssuedAt` is to the millisecond - the docs say so, in a bullet I read
  afterwards - and a cutoff of "now" left the other browser signed in on one
  run of the probe and not the next. The line is the start of the next millisecond now, and
  the browser that asked is signed in again only once it has begun.

## Towards 0.3 · a second person reads the pages

Nothing below came from building a feature. It came from posting piazza's own
forms the way a browser does, from a probe, for the first time.

### F28 — FRICTION · `ApiError.body` is text, and a cast says otherwise without a sound
**Doing:** an action catches the api's refusal and shows the person what it
said: `{error, field}`, the shape every refusal in this app has.
**Found:** `error.body` is a `string` - the first 2 kB of the response, as the
api reference says in six words. Every page here read it as
`error.body as { error?: string; field?: string }`, and TypeScript let the
cast through: an object type whose properties are all optional is one a string
may be asserted to. `detail?.error` on a string is `undefined`, so each page
fell back to its own sentence.
**Cost:** since 0.1, a sign-up refused for a taken username or a short
password said "could not create the account" and pointed at no field; a
rate-limited login never said how long to wait; an invite accepted by somebody
already inside never took them to the workspace. No probe saw it, because the
probes talked to the api and the api was right. Six call sites, one helper
now (`said` in `lib/server.ts`).
**Shape of a fix:** the typed client knows the route, and the generator has
already seen what the route answers with a status of 300 or more - it leaves
those out of the response type on purpose. Hand them to the error instead:
`ApiError<"POST /api/signup">` with `json()` typed as the union of the
route's refusals, or at least a `json(): unknown` beside `body`, so the
honest thing to write is also the short one.

### One of the app's own, found the same way
- **"This invite has expired", said of a workspace that was full.** The
  invite page turned every refusal into the same closed door, the 409 that
  means "no room" included, and sent the person to ask for a new link that
  would not have worked either. `probes/instance.ts` posts the page's form
  now, and reads what it answers.

## On borgo 1.0 · The frame becomes a layout

borgo 1.0 answers four entries in this log: a layout can have a loader (F18),
the typed client works in the browser (F20), the login and signup routes are
typed (F25), and `borgo.Disconnect` exists for the socket that outlives the
right to hold it. This is what taking the first and the last of them cost.

### F18, closed · The frame is `pages/w/[slug]/_layout.tsx`

**Did:** moved `<Shell>` out of five pages and into a layout whose loader
fetches the workspace view. Each page lost its wrapper and three lines of
loader, and reads the frame with `useFrame()`.
**Result:** from a room to the people list the frame is the same DOM node.
Checked in a browser: no reload, the sidebar element survives, and the
frame's sockets are not reopened on every page.

### F29 — FRICTION · A page that needs the frame's data has to ask again

Loaders start together and cannot hand each other anything, which is the
point. But three of the five pages decide something from the workspace view -
a role, the name for the title - and the layout already fetches it. Asked
twice, it would be fetched twice.
**Worked around:** `frame()` keeps its answer in a `WeakMap` keyed by the
request, so the layout's loader and the page's share one fetch. This leans on
something borgo does but does not promise: every loader of a route is handed
the same `Request` object.
**Wish:** either say so in the docs, or give loaders a per-request cache to
put such things in.

### F30 — FRICTION · `head` cannot see the layout's data

A page's title is `People · <workspace name>`. `head` receives the page's
props and only those, so the name the layout already loaded has to be
returned by the page's loader as well, for the title alone. Correct - a
page's head is the page's - and still one prop per page that exists to be
read once.

### P1's tail, closed · The socket that outlived its right

Named in this log since P1, the day realtime went in: the topic was granted
at the handshake, and nothing asked again. `recheckSockets` calls
`borgo.Disconnect` after every change that takes access away, and the client
dials back into the same `CanSubscribe`. Six call sites, one helper, and a
probe that fails on three counts without it.

## On borgo 1.3 · piazza 0.8 on a phone

### F31 — MISSING · A cached page's language can only come from `Accept-Language`

A page with `languages` keeps one copy for each and hands a visitor the one
their browser asks for. A visitor who *chooses* a language - a cookie - is
outside that: the front negotiates from the header alone. piazza widened
its Go middleware's `Matcher` from `/api/*` to `/*` to put the cookie's
language into `Accept-Language` before the cache reads it (`api/tongue.go`),
and adds `Vary: Cookie` by hand. It works, hit and miss alike, and it is a
framework's job: "the language of this request" wants one hook, read by the
cache, the loader and `<html lang>`.

### F32 — FRICTION · Every same-origin `<a>` is a page to the client router

A link to `/api/language?to=it` - a plain GET that sets a cookie and
redirects, so that it works with no script - is intercepted by the router
and offered to the prefetcher like a page. `target="_top"` takes it out of
both (`linkTarget` gives up on any target but `_self`), which is a trick
found in the source, not in the docs. An attribute that says "the browser's
own" would be the documented way.

### F33 — FRICTION · `borgo build` rewrites `public/sw.js`, which is tracked

The stamp that makes a worker reinstall is written into the file in the
repository, so every build leaves it modified and every commit has to put
`const BUILD = "unbuilt";` back. The build output is the place for the
stamped copy.

---
## On borgo 1.4.2 · piazza moves onto what borgo now does

piazza dropped its own `oidc/`, `jobs/`, the stores of `storage/`, its
migration runner, its in-memory attempt limits and its sweeping goroutines
for borgo's packages, and its cookie-to-`Accept-Language` rewrite for
`localePrefix: "never"` - F31 is answered by 1.4. `migrate` read piazza's
`schema_migrations` as it was, lock number and all, on the first try. What
did not fit, or cost a detour:

### F34 — MISSING · `oidc.Flow` cannot hold a sign-in for a second step

**Resolved by borgo 1.5.0** (`oidc.Flow.Then`, `Finish`): piazza signs in on `Flow` - `Start`, `Callback`, the state cookie and the exchange are borgo's - and its `Then` holds the account for piazza's second step or signs it in. `Finish` is not used: piazza's second step answers a page's `fetch` with `{next}`, not a redirect, and the session of the provider's people is set by piazza with its row (and the provider's `sid`), as after SAML and LDAP; so `Then` always answers. See below.

`SignIn` returns the session to set, and `Callback` sets it and redirects.
piazza asks its own second step after the provider (`SSO_SECOND_STEP`):
the provider's word is half a sign-in, a short cookie is set instead of the
session, and the browser goes to `/login/code` with where it was going.
`SignIn` is not told the `next` the trip carried, and cannot answer with
anything but a session or an error. piazza keeps its own `Start` and
`Callback` (with its own limit on `Start`, its log lines and a row per
browser) and uses `Provider` alone. A `SignIn` that may return "handled" -
or a `Then(w, r, who, next)` hook - would let an app with a second step use
the flow.

### F35 — MISSING · `Uploads` serves only the keys `Save` made, at the root of its store

**Resolved by borgo 1.5.0** (`Uploads.Prefix`, `SaveAs`, `SaveContext`, `SaveReaderContext`, suffixed keys in `Serve`/`Remove`): piazza's `area` and `api/transfer_store.go` are gone; each kind of file is a `borgo.Uploads` of the one store. Reading a file back is still piazza's: F46.

piazza keeps faces, emoji and the small copies of pictures in folders of
one store (`avatars/`, `emoji/`, `thumbs/`), and a copy's key is the
picture's with a suffix (`<key>.640`). `Uploads.Store` has no folder, and
`Serve` refuses any key that is not 32 hex characters, so the copies cannot
be served by it. piazza keeps its own `area` - Save, SaveReader, Serve,
ServePreview over borgo's `storage.Store` - with the same headers `Serve`
writes, copied. A `Prefix` on `Uploads`, and a `ServeKey` for a key the app
made itself, would remove the copy. (`Save` also takes no context: a client
that leaves mid-upload is not a cancelled write to a bucket.)

### F36 — BUG (docs) · `cron.NewStore` in `init` captures a nil database

**Resolved by borgo 1.5.0**: `cron.NewStore(nil, …)` panics where it is called, and docs/cron.md registers the job from `main`, as piazza does. Nothing changed in piazza.

docs/cron.md registers a job in `init` with
`j.Store = cron.NewStore(reportDB, cron.Postgres)` and says "the `*sql.DB`
is read when serving starts, so a pool opened in `main` before
`borgo.Serve` is in time". It is not: `NewStore` copies the pointer, which
is nil in `init`, and `Serve` refuses to start with "a Store with no
database". piazza registers its jobs from `main`, after the database is
open. Either `NewStore` takes a `func() *sql.DB`, or the docs register the
job from `main`.

### F37 — FRICTION · 200 connections per address is small for a chat behind an office's NAT

**Resolved by borgo 1.5.0**: one address holds 1000 sockets by default. piazza's compose file passes the variable on without a value of its own, beside the new handshake limits.

1.4.1's `BORGO_MAX_CONNECTIONS_PER_CLIENT` holds one client address to 200
sockets and streams. For a chat every open tab is a socket, and a company
reaches its own server from one public address: past about 200 tabs the
next one gets a 429 and no messages. The upgrade notes name proxies that
are not trusted, not this. piazza passes the variable through and says it
in its configuration and CHANGELOG; the default is right for a site and
worth a line for an app of the realtime kind.

### F38 — FRICTION · The bucket's request signing has no test against AWS's own example

**Resolved by borgo 1.5.0**: the signing is tested byte for byte against AWS's SigV4 examples. piazza keeps its own test that a bucket's redirect is not followed, through its own settings.

borgo's storage tests check a presigned URL against AWS's documented
example; the `Authorization` header every Put, Get and Delete carries is
checked only by a run against a MinIO, and nothing checks that a redirect
from a bucket is not followed. piazza's copy had both; it keeps the
redirect one, through its own settings, and lost the header one with the
code it tested.

## On the way to piazza 0.9 · what 0.8 left open

### F39 — MISSING · `oidc` verifies id tokens and not logout tokens

**Resolved by borgo 1.5.0** (`Flow.BackChannel`, `Provider.VerifyLogout`, `Claims.SessionID`, `SeenLogout`): piazza takes back-channel logout at `POST /api/sso/backchannel` (api/backchannel.go, docs/directory.md). `Provider.Refresh` is there too; piazza does not use it yet: docs/directory.md#not-yet says why.

**Doing:** letting the identity provider sign somebody out of piazza the
moment it signs them out, or disables them - OpenID Connect Back-Channel
Logout 1.0, which Keycloak and Auth0 speak among others (Entra ID offers
front-channel logout only).
**Found:** the provider POSTs a `logout_token` (form-encoded) to an address
the app registered. It is a JWT signed with the same keys as the id token,
and it must be checked the way an id token is checked - but not by
`Provider.Verify`, which refuses it, and must: a logout token carries **no**
`nonce` (the spec forbids one, so that an id token can never pass for a
logout token, nor the reverse), and `Verify` believes a token only with the
nonce of a sign-in. What the spec (§2.4 and §2.6) asks of the receiver:

1. the signature, by a key of the provider's JWKS, with the algorithm the
   key allows (RS256/ES256 as for id tokens, never `none`); the header's
   `typ`, when present, is `logout+jwt`;
2. `iss` is the provider, `aud` holds the client id (`azp` as for id
   tokens), `iat` is there and not in the future, and `exp` is there and
   not past (required since the final 1.0);
3. `sub` or `sid` or both;
4. `events` is an object with the member
   `http://schemas.openid.net/event/backchannel-logout`, itself an object;
5. **no `nonce`**;
6. a `jti`, not seen before within the token's life: the replay check is
   the receiver's, and needs a store;

and the endpoint answers 200 with `Cache-Control: no-store` when it acted,
400 with `{"error": "invalid_request"}` when the token is refused.

**Cost:** piazza could verify the token itself - it has the JWKS fetching
and signature code from before 1.4.2 in its history - but that is a second
way of believing the provider's tokens, beside borgo's, in the one place a
mistake signs nobody out and says nothing. Moving to borgo's `oidc` was done
to have one. So piazza does not take back-channel logout in 0.9: `OIDC_RECHECK`
and SCIM's `active: false` stand in for it (docs/directory.md#not-yet).

**Shape of a fix:**

```go
// a logout token the provider signed for this client, checked as §2.6 asks
type Logout struct {
	Issuer    string
	Subject   string    // "" when the token names a session only
	SessionID string    // the `sid` claim, "" when it names a subject only
	ID        string    // `jti`, for the receiver's replay check
	IssuedAt  time.Time
	Expires   time.Time
}

func (p *Provider) VerifyLogout(ctx context.Context, token string, now time.Time) (Logout, error)
```

with every refusal an `ErrToken`, as `Verify`'s are; and `Claims.SessionID`,
the id token's `sid`, so that an app can tie a session to the provider's and
sign out only that one when the token names a `sid`. A `Flow.BackChannel`
handler - form body, `VerifyLogout`, a jti cache in the flow's store, the
200/400 answers, then a hook `func(ctx, Logout) error` that signs the app's
sessions out - would make it one line for an app on `Flow`; piazza, which
keeps its own `Start` and `Callback` (F34), needs `VerifyLogout` alone.
`backchannel_logout_supported` from the discovery document, exposed beside
the endpoints, would let the app say on its admin page whether the provider
can do it at all.

## On borgo 1.4.2 · closing what 0.8 left open

### F40 — MISSING · borgogen records what a route binds and answers, not its query, its status or its door

**Resolved by borgo 1.5.0** (`.borgo/api-routes.json`): lib/openapi.ts reads the record; its reader of the handlers' Go is gone. Two things borgogen does not get right are F43.

piazza's OpenAPI document is written from borgogen's output, and 0.8
shipped it with three holes: no query parameters, every success typed
`2XX`, and nothing to tell a route that needs a session from one anybody
may call. borgogen walks each handler and the helpers it calls for
`borgo.Bind` and `borgo.JSON`, and sees the rest on the way - an
`r.URL.Query().Get("before")`, the constant status of a `borgo.JSON` it
already reads (it keeps the error ones out of the union by it), a
`borgo.GetSession` refused with a 401 - and writes none of it down. For
0.9 piazza reads the same facts from its handlers' Go in
`lib/openapi.ts`, with a reader of gofmt's layout: about a hundred lines
that follow the calls borgogen already follows, more crudely. If the
route map in `api-types.d.ts` carried `query: [...]`, `status: [...]`
and whether the handler reads a session (or is wrapped in `borgo.Authed`),
the reader would go, and every borgo app would have the facts an OpenAPI
writer, or a typed client's query string, needs.

### F41 — FRICTION · `borgo.Log` takes a request, and most of an app's logging has none

**Resolved by borgo 1.5.0** (`borgo.LogContext`): 147 lines moved, 130 onto `LogContext(ctx)` and 17 onto `Log(r)`. The instance's own announcements (`piazza: …`) and the few helpers that hold no context stay on `log`.

0.9 moved piazza's own error lines inside handlers - ninety of them, the
plain `log.Printf("what: %v", err)` ones - to `borgo.Log(r).Error`, so
that each carries the request's id and is found from the access log's
line. The other hundred and fifty are in jobs, sweeps, the bus's listening
end and goroutines a handler started, where there is a `context.Context`
and no `*http.Request`: `Log` cannot be called there, and they stay on
`log.Printf`, without the id even where the context came from a request.
A `borgo.LogContext(ctx)`, reading the id and the trace from the context
the way `Log(r)` reads them from `r.Context()`, would let one logger serve
both. The typed `href` and the form actions needed no entry: piazza's
internal links on the workspace's pages now go through `href`, checked by
`tsc` against `.borgo/page-routes.d.ts`, and its pages already posted
their forms by actions.

### F42 — MISSING · SAML and LDAP sign-in, as packages beside `oidc`

**Doing:** piazza 0.9 signs people in through SAML 2.0 and against an LDAP
directory, beside OIDC - every organisation that runs Active Directory, or
buys Entra ID or Okta, asks for one of the two before it asks for anything
else, and other borgo apps will be asked the same.
**Found:** borgo has `oidc` and nothing for the other two, so piazza wrote
them as packages of its own, built to move: `saml/` and `ldap/` import
nothing of piazza's, and know nothing of accounts - each says who the
provider vouched for, and the app decides what that opens. The API that
emerged:

```go
// saml: an SP for one IdP. Metadata by URL (https only) or file
p, err := saml.New(saml.Config{EntityID, ACSURL, MetadataURL | MetadataFile, Key, Cert, Replay})
to, requestID, err := p.AuthURL(ctx)        // HTTP-Redirect, signed where there is a key
a, err := p.Verify(ctx, form["SAMLResponse"]) // -> Assertion{ID, InResponseTo, Issuer, NameID, NameIDFormat, Attributes, Encrypted}
p.Metadata()                                  // the SP's own, for the IdP
type Replay interface{ Seen(ctx, id string, until time.Time) (bool, error) } // the app's store; an error refuses

// ldap: one directory
d, err := ldap.New(ldap.Config{URL, StartTLS, Insecure, CAFile, BindDN, BindPassword, UserBase, UserFilter, ...attributes, Group*})
person, err := d.Authenticate(ctx, username, password) // ErrInvalid | ErrUnavailable
```

`saml` stands on gosaml2 and goxmldsig (Apache-2.0, maintained), and
checks what they leave to the caller: exactly one assertion, a signature
covering it, audience restrictions present, NotBefore/NotOnOrAfter with a
skew, the Response's InResponseTo agreeing with the assertion's, replay,
and SHA-1, RSA v1.5 and 3DES refused. `samltest` signs, encrypts and
wraps, for an app's own tests. `ldap` stands on go-ldap (MIT).

**Found, and only borgo can fix:** the IdP posts its answer from its own
page: a cross-site form POST, which borgo's `/api` CSRF check refuses -
rightly, for every other route. piazza serves `POST /api/saml/acs` from its
app middleware, which runs before the check, and that is a hole an app
should not have to know how to cut. A `borgo.HandleCrossSite("POST
/api/saml/acs", h)` - a route declared to take a post from any site, with
no session lent to it (the cookie is not read, `GetSession` answers
nothing) - would say it in the route table, where a reviewer sees it.
The other half - the answer kept a few minutes under a token, and the
browser bounced to a GET where its SameSite=Lax cookie is sent, to bind the
answer to the browser that asked - would move with the package.

### F43 — MISSING · A theme chosen on the account has no `borgo.SetTheme`, and no fourth theme

**Doing:** piazza 0.9 lets each person choose light, dark or the system's,
kept on their account so every device they sign in on is painted the same
from its first byte. `theme.ts` is exactly the mechanism for the paint:
the front reads `borgo_theme` and writes `data-theme` on `<html>` before a
byte goes out, with one cached copy per theme.
**Found:** the choice can come only from the cookie. For language there is
`borgo.SetLanguage(r, tag)`, which the app middleware calls with the
signed-in person's choice and the front honours; for the theme there is
nothing of the kind, so a browser the person never chose on is painted in
the default until something writes the cookie. piazza does it by hand in
its middleware (`api/look.go`, `inChosenTheme`): for a page request of
somebody signed in whose account says another theme, it rewrites the
request's `Cookie` header so the front and the render read the account's
theme, and sets `borgo_theme` on the answer so the browser keeps it. It
works, because the front reads the cookie off the request the middleware
hands on, and because piazza knows the cookie's name and its format - both
borgo's wire contract, written twice now.
**Also missing:** anything beyond the three words. piazza's density
(comfortable, compact) and "more contrast" are a look of the same kind -
chosen by the person, needed before the first paint - and have no place in
`theme.ts`: the root layout's loader reads them from Go (`LookOf`, an
export) and writes them on its own `<div>`, and `style.scss` reaches the
root through `:root:has(.piazza[data-contrast="more"])` to change tokens
for portals too.
**Shape of a fix:** `borgo.SetTheme(r, "dark")`, the twin of
`SetLanguage`, read by the front ahead of the cookie and written to it; and
in `theme.ts` named axes beyond light and dark - `defineTheme({ axes: {
density: ["comfortable", "compact"], contrast: ["system", "more"] } })` -
painted on `<html>` as `data-*` from cookies of their own, with
`useTheme()` and `SetTheme` taking them too.
**Then, a fourth theme:** dark at night stays piazza's default, as it was
until 0.8 - "by the hour", dark from 20:00 to 05:00 on the visitor's own
clock, light by day, switching while the page is open. `theme.ts` takes
only light, dark and system, `defineTheme` refuses any other default, and
`isTheme` drops any other cookie to the default; and the server cannot
resolve it, since it does not know the visitor's hour. piazza says it as
the absence of a choice: the account's "hour" is no `borgo_theme` cookie
(`inChosenTheme` and `setLook` expire it), borgo paints its default
"system" with `color-scheme: light dark`, and `public/phase.js` - the
head script that already keeps the hour for the sky - reads
`document.cookie`, writes `<html data-paper="night|day">` and overwrites
the inline `color-scheme` before the first paint, every 30 seconds, and
again when borgo repaints `data-theme` (a MutationObserver, since borgo
announces a theme to other tabs but tells no listener outside `useTheme`).
`style.scss` has to rank the paper above the system's media query
(`[data-theme="system"]:not([data-paper])`). Choosing "hour" in the
browser has no API either: `setTheme` takes no "none", so `lib/look.ts`
calls `setTheme("system")` - to repaint and tell the other tabs - and then
expires the cookie that wrote by hand. And `useTheme()` answers "system"
for a page that is really dark at night.
**Shape of a fix:** an app-defined theme in `theme.ts`, resolved on the
client before paint by borgo's own head script under the CSP nonce:
`defineTheme({ default: "hour", themes: { hour: { resolve: "night" } } })`
with a small set of built-in resolvers (`"night"`: dark between two local
hours, re-resolved on a timer; `"system"` as today), painted as
`data-theme="hour"` plus `data-resolved="dark|light"` and the matching
`color-scheme`, kept in the cookie like the other three, cached as the
default's copy by `isr.go` since the server cannot resolve it; and
`setTheme(null)` - or `clearTheme()` - to go back to the default without
writing a choice.

## On borgo 1.5.0 · piazza moves onto what borgo now does

F34, F35, F36, F37, F38, F39, F40 and F41 are answered by 1.5.0 (each says
how, above). piazza moved onto `oidc.Flow` with `Then` and back-channel
logout, `Auth.OnLogout`, `Uploads` in folders, `api-routes.json`,
`LogContext`, `PoolConn` where a route waits on a lock or the disk, and
borgo's refusal of a NUL at binding. F42 stays open: the SAML ACS is still
served from piazza's middleware, in front of the CSRF check. What the move
found:

### F45 — BUG · borgogen records a 200 for a body written after a WriteHeader, and nothing for a borgo handler a wrapper calls

**Doing:** writing piazza's OpenAPI document from `.borgo/api-routes.json`.
**Found:** two things, both in the status list. (1) piazza's refusals go
through one helper that writes `w.WriteHeader(status)` and then
`w.Write(raw)`; the status is a constant at each call (401, 403), and
correctly left out as an error, but the `w.Write` is recorded as a 200 -
so every route that can refuse "answers 200", and a route that answers 201
reads `[200, 201]`. (2) `LogoutHandler` is recorded as 204 only when it is
mounted itself; piazza's `logout` sets a cookie and calls
`auth.LogoutHandler(w, r)`, and its record has no status at all; so do
the doors of `oidc.Flow` (`Start`, `Callback`, `BackChannel`) that piazza
calls behind its own limit.
**Cost:** piazza's `refuse` and `scimSend` write with
`bytes.NewReader(raw).WriteTo(w)`, which borgogen does not see, and
lib/openapi.ts holds the statuses and the query of logout and the provider's doors by
hand.
**Shape of a fix:** a write in a function that has already called
`WriteHeader` with a status (constant or not) adds nothing; and borgo's
own handlers - `Auth`'s, `Flow`'s - called from a handler of the app's are
followed as when mounted.

### F46 — MISSING · `Uploads` serves a file and cannot open one

**Doing:** an export, which writes every file of a workspace into an
archive, and the words read out of a file for search.
**Found:** `Uploads` saves, serves, signs and removes, all below `Prefix`,
but has no way to read a file back: the app opens it through the store
and writes the folder again itself (`openFile` in api/storage.go), the one
place the prefix is said outside the `Uploads`.
**Shape of a fix:** `Uploads.Open(ctx, key) (storage.Object, error)`, with
the same key rule as `Serve`.


## On borgo 1.4.2 · piazza 0.9 on a desk

### F47 — MISSING · `pwa init` writes a manifest for a phone, and nothing a desk reads

piazza 0.9 installs on a desk as an app of its own (docs/desktop.md). What
that takes is the manifest's and a little of the page's, and borgo has
none of it: `bunx borgo pwa init` writes `name`, colours, `display:
standalone` and icons, and docs/pwa.md stops there. piazza wrote by hand,
in `public/manifest.webmanifest`: `display_override` with
`window-controls-overlay`, `launch_handler` (`focus-existing`),
`protocol_handlers` for `web+piazza`, `shortcuts` with 96 px pictures it
draws itself (`scripts/icons.ts`), and `share_target`. Then, around them:
a route that reads a `web+piazza:` link and opens only paths of its own
(`pages/open.tsx`, `lib/protocol.ts` - the part any app gets wrong first:
`//host`, `/\host`, a scheme in the fragment); a `launchQueue` consumer
that takes the link into the open window through `navigate()`, so a call
is not cut by a reload (`lib/desktop.ts`); the `beforeinstallprompt`
offer, kept from the head script because it often fires before hydration
(`public/phase.js`); the title bar's room (`env(titlebar-area-*)`,
`app-region: drag`) in `style.scss`; and the theme colour moved with the
sky so the window's buttons stand on it. Every borgo site that installs
would write the same, and the shortcuts' and the protocol's urls are the
ones a site breaks by renaming a route.
**Shape of a fix:** `pwa` in `borgo.config`, typed - `protocols:
{ "web+app": "/open" }`, `shortcuts: [{ name, route, icon }]` checked
against the routes at build like `href()`, `launch: "focus-existing"`,
`titleBar: true` - written into the manifest by `borgo build`; a
`openLink(link, { allow: [routes] })` helper beside `href()` that reads a
protocol link to a same-origin path; `useLaunch()` in the client, the
consumer above; `useInstall()`, the offer kept by borgo's own head script
under the CSP nonce; and `--titlebar` set by borgo's base stylesheet, so a
site only places its header under it.

## On borgo 1.4.2 · piazza 0.9 with more people

### F48 — MISSING · `/metrics` has counters for an app, and no gauge or histogram

piazza 0.9 puts its own numbers on `/metrics` with `borgo.NewCounter`, the
only kind borgo offers: messages stored, the time from a message stored to
its room's delivery (a microseconds counter beside a count, to be divided
by rates), and per job kind enqueued, runs, failures and milliseconds run.
What an operator asks first cannot be said with a number that only goes
up: **jobs waiting now** per kind (`jobs.Queue.Counts` has it, with
nowhere to put it), **sockets per room**, a **delivery-lag histogram**
with p95 rather than a mean, and an import's duration as a distribution.
**Shape of a fix:** `borgo.NewGauge(name, help, func() int64)` read at
scrape time (and a labelled variant for a small, bounded set such as job
kinds), and `borgo.NewHistogram(name, help, buckets)` with `Observe`, both
written by the same exposition code the cron series use.

### F49 — MISSING · The relay says nothing of who holds a topic, and a push to a topic nobody holds still costs its encoding

Every message of a room tells each person in it, on `user:<id>`, that
something was said there ("activity": unread counts, the bell). That is
one `borgo.Push` per member - 260 per message in the load test - each
encoded, then encoded again by `Deliver` behind a `FanOut`, whether or not
anybody holds the topic: 5.6 % of the app's CPU at 24 messages a second,
with no socket on any of those topics. borgo knows each topic's
subscribers (it sends `__count`) and does not say. **Shape of a fix:**
`borgo.Held(topic) bool` (or a count) for the process's own sockets, and
`borgo.PushEach(topics []string, event string, data T)` that encodes the
data once and builds only the envelope per topic, skipping topics nobody
holds; behind a bus, `Deliver` could skip the second encoding when the
bytes came from `Push`'s own `encodeEvent`.

### F50 — FRICTION · One socket per `subscribe`, and one frame per event per socket

A page of piazza holds a socket for the room, one for the person and one
for the workspace; until 0.9 a room open beside the sidebar held a second
one on the person's own topic, and every word said to them came twice.
And on the server, a room's message is one write system call per socket:
on the replica, 2,200 sockets on one room, three quarters of the CPU was
`wsConn.write`. piazza 0.9 batches a busy room's messages itself, in its
`FanOut` door (`api/fanout.go`: the first at once, the rest within 100 ms
as one `messages` event), and shares the person's socket between its
components by a window event. **Shape of a fix:** `subscribe` that shares
one socket among the topics a page holds (the wire already takes
`?topics=a,b`), and an opt-in coalescing in the relay - `Push` with a
window per topic, delivered as one frame carrying several events - so
that no app writes its own Nagle.
