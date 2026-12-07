import { apiFetch, csrfCookieValue, CSRF_HEADER } from "borgo-framework";

// A file sent with its progress told as it goes, and a way to stop it. A
// fetch says nothing until the whole body has gone, which on a phone's
// connection can be a minute of nothing: XMLHttpRequest still is the one
// way a browser tells a page how much of an upload has left.

export type Answer = { status: number; body: any };

export type Sending = {
  // what the server answered; rejected with "network" when the connection
  // dropped, and "stopped" when stop() was called
  done: Promise<Answer>;
  stop: () => void;
};

export function sendFile(url: string, form: FormData, onProgress: (sent: number, total: number) => void): Sending {
  // the token the double-submit check asks for, as apiFetch sends it. A
  // browser that has none yet is sent the way apiFetch sends, which mints
  // one: no progress for that one file, and nothing refused
  const token = typeof document === "undefined" ? "" : csrfCookieValue(document.cookie);
  if (!token || typeof XMLHttpRequest === "undefined") {
    const stop = new AbortController();
    const done = apiFetch(url, { method: "POST", body: form, signal: stop.signal }).then(
      async (res) => ({ status: res.status, body: await res.json().catch(() => null) }),
      (error) => Promise.reject(new Error(stop.signal.aborted ? "stopped" : "network", { cause: error })),
    );
    return { done, stop: () => stop.abort() };
  }
  const xhr = new XMLHttpRequest();
  const done = new Promise<Answer>((resolve, reject) => {
    xhr.upload.onprogress = (e) => onProgress(e.loaded, e.lengthComputable ? e.total : 0);
    xhr.onload = () => {
      let body: any = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {}
      resolve({ status: xhr.status, body });
    };
    xhr.onerror = () => reject(new Error("network"));
    xhr.ontimeout = () => reject(new Error("network"));
    xhr.onabort = () => reject(new Error("stopped"));
  });
  xhr.open("POST", url);
  xhr.setRequestHeader(CSRF_HEADER, token);
  xhr.send(form);
  return { done, stop: () => xhr.abort() };
}
