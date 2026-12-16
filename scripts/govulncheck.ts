// The known vulnerabilities of the Go half, as a check that fails.
//
// govulncheck reads the Go vulnerability database and says which entries are in
// code this build calls. It has no list of exceptions of its own, and when it is
// asked for JSON it exits 0 whatever it found: this script runs it, keeps the
// findings that reach a function piazza calls, takes away the ones the allowlist
// names, prints what is left and exits 1 when anything is.
//
//   bun scripts/govulncheck.ts                 runs `govulncheck -format json ./...`
//   bun scripts/govulncheck.ts --from out.json reads what an earlier run wrote
//
// GOVULNCHECK names the binary when it is not on the PATH.
// The allowlist is .github/vuln-allowlist/govulncheck.txt: its header says how a
// line is written. An entry whose date has passed no longer excuses anything.

const ALLOWLIST = ".github/vuln-allowlist/govulncheck.txt";

type Frame = { module?: string; version?: string; package?: string; function?: string; receiver?: string };
type Finding = { osv: string; fixed_version?: string; trace?: Frame[] };
type Message = { finding?: Finding; osv?: { id: string; summary?: string } };

// govulncheck writes one JSON object after another, each over several lines:
// they are cut apart where the braces close, outside of any string
export function objects(stream: string): Message[] {
  const found: Message[] = [];
  let depth = 0;
  let start = -1;
  let quoted = false;
  for (let i = 0; i < stream.length; i++) {
    const c = stream[i];
    if (quoted) {
      if (c === "\\") i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (c === "}") {
      depth--;
      if (depth === 0) found.push(JSON.parse(stream.slice(start, i + 1)) as Message);
    }
  }
  if (depth !== 0 || quoted) throw new Error("govulncheck's output stops in the middle of an object");
  return found;
}

export type Allowed = { id: string; until: string; reason: string };

// one entry a line: the id, the day to look again, why. Anything else is refused,
// so that an entry without a reason or a date cannot be written
export function allowlist(text: string): Allowed[] {
  const entries: Allowed[] = [];
  text.split(/\r?\n/).forEach((raw, n) => {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) return;
    const match = /^(GO-\d{4}-\d+)\s+(\d{4}-\d{2}-\d{2})\s+(\S.*)$/.exec(line);
    if (!match || Number.isNaN(Date.parse(match[2]!))) {
      throw new Error(`${ALLOWLIST}:${n + 1}: expected "GO-YYYY-NNNN YYYY-MM-DD reason", read "${line}"`);
    }
    entries.push({ id: match[1]!, until: match[2]!, reason: match[3]! });
  });
  return entries;
}

export type Called = { id: string; summary: string; module: string; version: string; fixed: string; where: string };

// a finding reaches called code when its trace names a function: the same
// vulnerability is also reported once for the module and once for the package,
// and those two say only that the code is there
export function called(messages: Message[]): Called[] {
  const summaries = new Map<string, string>();
  const byId = new Map<string, Called>();
  for (const message of messages) {
    if (message.osv) summaries.set(message.osv.id, message.osv.summary ?? "");
    const finding = message.finding;
    const top = finding?.trace?.[0];
    if (!finding || !top?.function || byId.has(finding.osv)) continue;
    byId.set(finding.osv, {
      id: finding.osv,
      summary: "",
      module: top.module ?? "",
      version: top.version ?? "",
      fixed: finding.fixed_version ?? "",
      where: [top.package, top.receiver, top.function].filter(Boolean).join("."),
    });
  }
  for (const one of byId.values()) one.summary = summaries.get(one.id) ?? "";
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export function judge(found: Called[], allowed: Allowed[], today: string) {
  const live = new Map(allowed.filter((entry) => entry.until >= today).map((entry) => [entry.id, entry]));
  return {
    left: found.filter((one) => !live.has(one.id)),
    excused: found.filter((one) => live.has(one.id)).map((one) => ({ ...one, ...live.get(one.id)! })),
    expired: allowed.filter((entry) => entry.until < today),
    unused: allowed.filter((entry) => entry.until >= today && !found.some((one) => one.id === entry.id)),
  };
}

async function output(): Promise<string> {
  const from = process.argv.indexOf("--from");
  if (from > 0) return Bun.file(process.argv[from + 1] ?? "").text();
  const run = Bun.spawn([process.env.GOVULNCHECK || "govulncheck", "-format", "json", "./..."], { stdout: "pipe", stderr: "inherit" });
  const text = await new Response(run.stdout).text();
  const code = await run.exited;
  if (code !== 0) throw new Error(`govulncheck exited ${code}`);
  return text;
}

if (import.meta.main) {
  try {
    const list = Bun.file(ALLOWLIST);
    const allowed = (await list.exists()) ? allowlist(await list.text()) : [];
    const messages = objects(await output());
    // a run that says nothing of itself is not a clean run
    if (!messages.some((message) => "config" in message)) throw new Error("no govulncheck output to read");
    const { left, excused, expired, unused } = judge(called(messages), allowed, new Date().toISOString().slice(0, 10));
    for (const one of excused) console.log(`allowed until ${one.until}: ${one.id} in ${one.module} (${one.reason})`);
    for (const entry of expired) console.log(`the allowlist's ${entry.id} was to be looked at again on ${entry.until}: it excuses nothing now`);
    for (const entry of unused) console.log(`the allowlist's ${entry.id} matches nothing this build calls: take the line out`);
    if (left.length === 0) {
      console.log("govulncheck: no known vulnerability in code piazza calls");
    } else {
      for (const one of left) {
        console.log(`${one.id}: ${one.summary}`);
        console.log(`  in ${one.module}@${one.version}, reached through ${one.where}`);
        console.log(`  ${one.fixed ? `fixed in ${one.fixed}` : "no fixed version yet"} - https://pkg.go.dev/vuln/${one.id}`);
      }
      console.log(`govulncheck: ${left.length} known ${left.length === 1 ? "vulnerability" : "vulnerabilities"} in code piazza calls`);
      process.exit(1);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(2);
  }
}
