# How big a server

What piazza was measured doing, on how much, and what that does and does not say about the server you need. Every figure here was measured; where none was, this page says so instead of guessing.

## In short

| Server | What is known | How sure |
| --- | --- | --- |
| **2 cores and 4 GB** | **2,200 people connected at once to one room, and about 65 messages a second written into it** (0.9; 0.8 managed about 34): nothing refused or lost. At 20 messages a second, half arrive on every screen within 0.09 s and 95 % within 0.17 s. In 0.8's run the app stayed under 200 MiB and Postgres about 175 MiB. | Measured, as a **lower bound** (below): 1.5 cores for the app and half a core for Postgres, on a desktop's cores, not a rented server's. |
| 1 core and 2 GB | Not measured. The memory measured under that load fits; the cores do not: at 20 messages a second into 2,200 sockets the app alone used 1.0 to 1.4 cores. Fewer people, or fewer messages a second, were not measured. | Not measured. |
| more than 2 cores | Not measured. The limit found was the app's processor (sending each message to every socket, and writing it), not Postgres, which stayed under half a core. | Not measured. |

**What a team writes.** 65 messages a second is 234,000 an hour. A team of a few hundred people writes far less than that, even on a busy day: the people who are connected, not the messages, are more likely to be what sizes your server. That sentence is reasoning, not a measurement: measure your own (below) if it matters.

**Memory.** The shipped compose file holds the app to 1 GB (Go is told to give memory back from 640 MiB), Postgres to 768 MB and Caddy to 256 MB, plus 512 MB for the backup while it runs and 256 MB for the call relay when it is on. Those are ceilings, not use: under the load above the app used under 200 MiB and Postgres about 175 MiB. [The containers](self-hosting.md#the-containers) lists them and the variables that move them.

**Disk.** Your files weigh what they weigh, and the database grows with what is written: 200,000 messages were a 27 MB table with a 23 MB search index ([search](search.md#what-was-measured)).

## 0.9 against 0.8, the same scenario

0.9 sends a busy room's messages in batches of at most a tenth of a second, reads who is in a room in one statement instead of two, and no longer opens a second socket per tab. The same load, on the same machine, the two builds one after the other:

| asked | 0.8: stored | 0.8: delivery p50 / p95 | 0.9: stored | 0.9: delivery p50 / p95 |
|---|---|---|---|---|
| 20 msg/s | 20.0/s | 32 / 399 ms | 20.0/s | 85 / 167 ms |
| 60 msg/s | 29.6/s | 1,601 / 3,751 ms | **45.4/s** | 1,187 / 2,051 ms |
| 110 msg/s | 33.6/s | 1,633 / 2,872 ms | **66.5/s** | 847 / 1,407 ms |

Every stored message reached every counted socket, in both. At the top steps the app and the generator were both at their caps: still a lower bound. About two thirds of the app's time now goes to writing frames to sockets, which is borgo's to make cheaper (FRICTION.md F50).

## How it was measured

In December 2026, in the attack round on piazza 0.8.0 (the image of tag `v0.8.0`), on a copy of the shipped compose file under Docker Desktop on a desktop PC:

- **The app** capped at 1.5 cores and 2 GiB, **Postgres 18** at half a core.
- **The load** from a third container capped at half a core on the same machine and network: 261 accounts in one workspace: an owner, 60 writing and 200 each holding a socket on `#general`, then 2,000 more idle sockets on the same room, so that every message went out 2,200 times. Each writer at most 2 messages a second, the app's own limit. Steps of 40 seconds.

| asked | stored | posting: p50 / p95 / p99 | on the screens: p50 / p95 | reading the room, p95 | the app |
| --- | --- | --- | --- | --- | --- |
| 20 messages/s | **20.0/s**, all accepted | 201 / 1,351 / 1,633 ms | 187 / 1,297 ms | 7 ms | 1.0-1.4 cores, 150-160 MiB |
| 60 messages/s | **37.6/s**, all accepted | 1,534 / 2,390 / 2,794 ms | 1,459 / 2,265 ms | 8 ms | 1.4-1.5 cores (its cap), ~170 MiB |
| 110 messages/s | **36.3/s**, all accepted | 1,613 / 2,503 / 3,361 ms | 1,543 / 2,373 ms | 16 ms | 1.4-1.5 cores (its cap), ~175 MiB |

Every message stored reached every counted socket (200 deliveries each: 160,000, 301,200 and 290,200). Nothing was refused and nothing failed: past about 37 a second the app queues, and the wait grows. Postgres stayed between 0.15 and 0.5 cores and at about 175 MiB.

**Why it is a lower bound.** The generator itself sat at its half-core cap in the higher steps, on the same machine: part of the latency is its own. A run with the generator on another machine would say how much.

**What else was measured.** Idle sockets cost little: 1,000 sockets each listening to 32 rooms took about 115 MiB. Search, on 200,000 messages, answers in 0.2 to 342 ms depending on how many messages a question names ([search](search.md#what-was-measured)).

## What the figures do not cover

- **A rented server's cores.** A virtual core of a rented server may be one thread of a physical core, shared with other customers; the figures come from a desktop's cores under Docker Desktop. How a VPS with the same count compares was not measured: measure yours (below) before you promise a number.
- **Many rooms and many workspaces.** The load was one room. A message goes to the sockets of the people in its room, so many quiet rooms should cost less than one loud one, but that was not measured.
- **Files.** The small copies of pictures and the words read out of files for search are made one at a time for the whole server, after the upload: a crafted document took 12.5 s to read. Many uploads at once make them wait; messages do not.
- **Calls.** Sound and picture go from browser to browser, so the server carries none of it; the relay (`turn` profile), where browsers cannot reach each other, carries it all, and is sized by bandwidth, not measured here.
- **Imports.** Bringing a large workspace in reads its archive within the limits [moving in](moving-in.md) describes, and takes memory while it does; not part of these figures.
- **More than one app process.** Presence, the realtime relay and the page cache live in the process: one app per instance.

## Measuring your own

`scripts/load.ts` is the same load, without the attack round's tricks. Run it against a **copy** of your server, never the one people use: it signs up accounts and fills a workspace.

1. Start the copy with `RATE_LIMITS=0`, `SIGNUPS=open`, and `BORGO_MAX_CONNECTIONS_PER_CLIENT` above the number of sockets you will open (every socket comes from your one machine).
2. From **another machine**, so that the figures are the server's:

   ```
   BASE=https://piazza-copy.example SENDERS=60 READERS=200 HOLD=2000 SECS=40 RATES=20,60,110 bun scripts/load.ts
   ```

   `SENDERS` write (2 messages a second each at most), `READERS` hold a socket on the room and are counted, `HOLD` adds idle sockets, `RATES` are the steps, all senders together.
3. On the server, while it runs: `docker stats` for the cores and the memory of `app` and `db`. With `BORGO_METRICS=1`, `/metrics` has every route's latencies and the schedule's runs.
4. Read each step's line: `storedPerSecond` against `asked` says when the app starts to queue; `lagMs.p95` is how late the slowest messages reach a screen; `delivered` against `deliveriesExpected` says whether any socket missed one.

Start with your own numbers: the people you expect online at once as `READERS` and `HOLD`, and a rate a few times what they write on a busy hour.
