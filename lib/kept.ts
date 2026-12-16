// What this browser keeps for a moment without a connection: the rooms as
// they last were, the messages waiting to be sent, and a few words for the
// service worker. One small database (IndexedDB), read by the pages, by
// public/offline.js and by public/sw.js - which is why its name, its
// version and its two stores are the same in all three.
//
// It holds the names of workspaces, rooms and people, and what its person
// wrote and has not sent yet. Nothing anybody else wrote. It is this
// person's on this device, and it is emptied when they sign out, when the
// session is found ended, and when somebody else signs in (lib/launch.ts).

const NAME = "piazza";
const VERSION = 1;

export type KeptRoom = { id: number; name: string; kind: string; unread: number; mentions: number };
export type KeptView = { slug: string; name: string; at: number; rooms: KeptRoom[] };
// a message waiting to be sent. key is what the server knows it by: sent
// twice, it is said once (api/outbox.go)
export type Waiting = {
  key: string;
  userId: number;
  slug: string;
  channelId: number;
  thread: number;
  alsoInRoom: boolean;
  body: string;
  at: number;
  // why the server refused it, when it did: it then waits for its writer
  refused?: string;
};

let opened: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("no database in this browser"));
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NAME, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("kept")) db.createObjectStore("kept");
      if (!db.objectStoreNames.contains("outbox")) db.createObjectStore("outbox", { keyPath: "key" });
    };
    request.onsuccess = () => {
      // another tab is emptying it: let go, and open again when next asked
      request.result.onversionchange = () => {
        request.result.close();
        opened = null;
      };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("the database is held by another tab"));
  }).catch((error) => {
    opened = null;
    throw error;
  });
  return opened;
}

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function keep(key: string, value: unknown): Promise<void> {
  const db = await open();
  await done(db.transaction("kept", "readwrite").objectStore("kept").put(value, key));
}

export async function kept<T>(key: string): Promise<T | undefined> {
  const db = await open();
  return done(db.transaction("kept").objectStore("kept").get(key)) as Promise<T | undefined>;
}

export async function waitingList(): Promise<Waiting[]> {
  const db = await open();
  const all = (await done(db.transaction("outbox").objectStore("outbox").getAll())) as Waiting[];
  return all.sort((a, b) => a.at - b.at);
}

export async function putWaiting(message: Waiting): Promise<void> {
  const db = await open();
  await done(db.transaction("outbox", "readwrite").objectStore("outbox").put(message));
}

export async function dropWaiting(key: string): Promise<void> {
  const db = await open();
  await done(db.transaction("outbox", "readwrite").objectStore("outbox").delete(key));
}

// everything this browser kept of its person: gone
export async function forgetKept(): Promise<void> {
  try {
    const db = await open();
    const tx = db.transaction(["kept", "outbox"], "readwrite");
    tx.objectStore("kept").clear();
    tx.objectStore("outbox").clear();
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch {
    // no database, nothing kept
  }
}
