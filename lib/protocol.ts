// Where a link from outside the browser opens piazza (docs/desktop.md).
//
// The installed app on a desk registers web+piazza links (the manifest's
// protocol_handlers): the browser hands /open?link=<the whole link> to it,
// in the window already open (launch_handler). And its shortcuts - the
// menu on the app's icon - ask /open?go=search and the like. Either way
// /open (pages/open.tsx) asks here where to go, and goes there on this
// server only.
//
// A link is written two ways:
//   web+piazza:/w/acme/c/12#m-345            a place on whichever server opens it
//   web+piazza://chat.example.com/w/acme     a place on that server
// The place is a path piazza has: a workspace, a room, a message, the list
// of workspaces, the settings, an invitation. Anything else opens the list
// of workspaces; a link to another server is said to be one, never followed
// by itself.

export type Opening = { to: string } | { elsewhere: string };

const SCHEME = "web+piazza:";

// the places a link may name, and the message a room's address may carry
const PLACES = [/^\/app$/, /^\/settings$/, /^\/w\/[a-z0-9-]{1,64}(\/[a-z]+)?$/, /^\/w\/[a-z0-9-]{1,64}\/c\/[0-9]{1,18}$/, /^\/invite\/[A-Za-z0-9_-]{8,128}$/];
const MESSAGE = /^#m-[0-9]{1,18}$/;
const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:[0-9]{1,5})?$/;

// a path of piazza's, as a link names it, or "" for one it does not have
export function place(path: string, hash = ""): string {
  const bare = path.length > 1 ? path.replace(/\/+$/, "") : path;
  if (!PLACES.some((p) => p.test(bare))) return "";
  return MESSAGE.test(hash) && bare.includes("/c/") ? bare + hash : bare;
}

// where /open?link= goes. here is this server's host, as its own address
// says it (PUBLIC_URL, or the request's): a link naming it is a place here
export function opening(link: string | null | undefined, here: string[]): Opening {
  const fallback = { to: "/app" };
  if (!link) return fallback;
  let raw = link.trim();
  // a browser hands the link whole; one typed by hand may have lost the scheme
  if (raw.toLowerCase().startsWith(SCHEME)) raw = raw.slice(SCHEME.length);
  if (raw.length > 2048) return fallback;
  const hashAt = raw.indexOf("#");
  const hash = hashAt >= 0 ? raw.slice(hashAt) : "";
  let rest = hashAt >= 0 ? raw.slice(0, hashAt) : raw;
  // a query names nothing piazza reads from a link
  rest = rest.split("?")[0];
  if (rest.startsWith("//")) {
    const slash = rest.indexOf("/", 2);
    const host = (slash < 0 ? rest.slice(2) : rest.slice(2, slash)).toLowerCase();
    const path = slash < 0 ? "/app" : rest.slice(slash);
    if (!HOST.test(host)) return fallback;
    const there = place(path, hash) || "/app";
    if (here.map((h) => h.toLowerCase()).includes(host)) return { to: there };
    return { elsewhere: `https://${host}${there}` };
  }
  if (!rest.startsWith("/")) rest = `/${rest}`;
  if (rest.startsWith("//") || rest.includes("\\")) return fallback;
  return { to: place(rest, hash) || "/app" };
}

// the shortcuts on the app's icon: where each goes in a workspace
export const GOES: Record<string, string> = {
  search: "search",
  mentions: "inbox",
  threads: "threads",
};

// the workspace the shortcuts open: the one last opened on this browser,
// while it is still one of theirs, or the only one they have. Otherwise
// none, and the list of workspaces opens instead
export function lastWorkspace(remembered: string | null, mine: string[]): string {
  if (remembered && mine.includes(remembered)) return remembered;
  return mine.length === 1 ? mine[0] : "";
}
