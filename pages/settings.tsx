import { useEffect, useRef, useState } from "react";
import { apiFetch, CsrfField, type ActionContext, type LoaderContext } from "borgo-framework";
import type { Profile } from "@/.borgo/api-types";
import { Icon, Tile } from "@/components/bits";
import { EmojiPicker } from "@/components/EmojiPicker";
import { PhaseSwitch, logout, setNotifications, wantsNotifications } from "@/components/Shell";
import { Plaza } from "@/components/Site";
import { fields, refusal } from "@/lib/server";

export const head = { title: "You · piazza" };

export async function loader({ api }: LoaderContext) {
  return { profile: await api("GET /api/profile") };
}

export async function action(context: ActionContext) {
  const { api } = context;
  const field = await fields(context);
  const intent = field("intent");
  try {
    switch (intent) {
      case "profile":
        await api("PATCH /api/profile", {
          body: { displayName: field("displayName"), statusEmoji: field("statusEmoji"), statusText: field("statusText"), bio: field("bio") },
        });
        return { done: "profile" };
      case "password":
        if (field("next") !== field("again")) return { intent, field: "again", error: "the two new passwords are not the same" };
        await api("POST /api/profile/password", { body: { current: field("current"), next: field("next") } });
        return { done: "password" };
      case "revoke":
        await api("POST /api/profile/sessions/revoke");
        return { done: "revoke" };
    }
  } catch (error) {
    return { intent, ...refusal(error, "that did not work") };
  }
  return { error: "unknown action" };
}

type Data = { done?: string; intent?: string; error?: string; field?: string };

function Saved({ when, children }: { when: boolean; children: string }) {
  return when ? (
    <p className="saved" role="status">
      <Icon name="check" size={16} /> {children}
    </p>
  ) : null;
}

export default function Settings({ profile, actionData }: { profile: Profile; actionData?: Data }) {
  const [avatar, setAvatar] = useState(profile.avatar);
  const [emoji, setEmoji] = useState(profile.statusEmoji);
  const [picking, setPicking] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notify, setNotify] = useState(false);
  const [notifyNote, setNotifyNote] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => setNotify(wantsNotifications()), []);
  const wrong = (intent: string, name?: string) => actionData?.intent === intent && actionData.error && (!name || actionData.field === name);

  async function photo(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setPhotoError("");
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await apiFetch("/api/profile/avatar", { method: "POST", body: form });
      if (res.ok) setAvatar(((await res.json()) as Profile).avatar);
      else if (res.status === 413) setPhotoError("a picture may weigh up to 4 MB");
      else setPhotoError((await res.json().catch(() => null))?.error ?? "that picture could not be saved");
    } catch {
      setPhotoError("the connection dropped");
    } finally {
      setBusy(false);
    }
  }
  async function noPhoto() {
    const res = await apiFetch("/api/profile/avatar", { method: "DELETE" });
    if (res.ok) setAvatar("");
  }
  async function toggleNotify() {
    if (notify) {
      setNotifications(false);
      return setNotify(false);
    }
    if (typeof Notification === "undefined") return setNotifyNote("this browser has no notifications");
    const answer = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (answer !== "granted") return setNotifyNote("the browser said no: allow notifications for this site to switch them on");
    setNotifications(true);
    setNotify(true);
    setNotifyNote("");
  }

  return (
    <Plaza
      wide
      nav={
        <>
          <a href="/app">Workspaces</a>
          <button type="button" className="ghost" onClick={logout}>
            log out
          </button>
        </>
      }
    >
      <h1>You</h1>

      <section className="settings-block">
        <h2>Your face</h2>
        <div className="face-row">
          <Tile id={profile.userId} name={profile.displayName} src={avatar} size="xl" />
          <div>
            <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => (photo(e.target.files?.[0]), (e.target.value = ""))} />
            <div className="cta">
              <button type="button" className="button small" onClick={() => input.current?.click()} disabled={busy}>
                <Icon name="camera" size={16} /> {busy ? "uploading…" : avatar ? "Change the picture" : "Upload a picture"}
              </button>
              {avatar && (
                <button type="button" className="ghost danger" onClick={noPhoto}>
                  remove it
                </button>
              )}
            </div>
            <p className="quiet">A png, jpeg, webp or gif up to 4 MB. Without one you keep your maiolica tile.</p>
            {photoError && (
              <p className="error" role="alert">
                {photoError}
              </p>
            )}
          </div>
        </div>
      </section>

      <section className="settings-block">
        <h2>How people see you</h2>
        <form method="post" className="stack">
          <CsrfField />
          <input type="hidden" name="intent" value="profile" />
          <label className={wrong("profile", "displayName") ? "field bad" : "field"}>
            <span>Name</span>
            <input name="displayName" defaultValue={profile.displayName} maxLength={60} required />
          </label>
          <div className="field">
            <span>Status</span>
            <div className="status-row">
              <input type="hidden" name="statusEmoji" value={emoji} />
              <button type="button" className="status-emoji" onClick={() => setPicking(!picking)} aria-label="Pick a status emoji">
                {emoji || <Icon name="smile" />}
              </button>
              <input name="statusText" defaultValue={profile.statusText} maxLength={80} placeholder="At lunch, back at three" aria-label="Status text" />
              {emoji && (
                <button type="button" className="ghost" onClick={() => setEmoji("")}>
                  clear
                </button>
              )}
              {picking && <EmojiPicker onPick={(glyph) => (setEmoji(glyph), setPicking(false))} onClose={() => setPicking(false)} />}
            </div>
          </div>
          <label className={wrong("profile", "bio") ? "field bad" : "field"}>
            <span>About you</span>
            <textarea name="bio" defaultValue={profile.bio} maxLength={300} rows={3} placeholder="What you do, where you are, what to ask you about" />
          </label>
          <p className="quiet">
            @{profile.username} · {profile.email}
          </p>
          {wrong("profile") && (
            <p className="error" role="alert">
              {actionData?.error}
            </p>
          )}
          <Saved when={actionData?.done === "profile"}>Saved. Everyone sees it now.</Saved>
          <button type="submit" className="button">
            Save
          </button>
        </form>
      </section>

      <section className="settings-block">
        <h2>Password</h2>
        <form method="post" className="stack">
          <CsrfField />
          <input type="hidden" name="intent" value="password" />
          <label className={wrong("password", "current") ? "field bad" : "field"}>
            <span>Current password</span>
            <input name="current" type="password" autoComplete="current-password" required />
          </label>
          <label className={wrong("password", "next") ? "field bad" : "field"}>
            <span>New password</span>
            <input name="next" type="password" autoComplete="new-password" minLength={10} required />
            <small>at least 10 characters</small>
          </label>
          <label className={wrong("password", "again") ? "field bad" : "field"}>
            <span>New password, again</span>
            <input name="again" type="password" autoComplete="new-password" minLength={10} required />
          </label>
          {wrong("password") && (
            <p className="error" role="alert">
              {actionData?.error}
            </p>
          )}
          <Saved when={actionData?.done === "password"}>Changed. Every other browser was signed out.</Saved>
          <button type="submit" className="button">
            Change the password
          </button>
        </form>
      </section>

      <section className="settings-block">
        <h2>This browser, and the others</h2>
        <div className="switch-row">
          <div>
            <strong>Notifications</strong>
            <p className="quiet">When somebody mentions you or writes to you face to face while this tab is in the background.</p>
            {notifyNote && <p className="error">{notifyNote}</p>}
          </div>
          <button type="button" className={notify ? "switch on" : "switch"} role="switch" aria-checked={notify} onClick={toggleNotify} aria-label="Notifications" />
        </div>
        <div className="switch-row">
          <div>
            <strong>The hour of the square</strong>
            <p className="quiet">It follows the clock on your wall, unless you would rather it always be one hour.</p>
          </div>
          <PhaseSwitch />
        </div>
        <div className="switch-row">
          <div>
            <strong>Signed in somewhere you should not be?</strong>
            <p className="quiet">Sign every other browser out. This one stays.</p>
            <Saved when={actionData?.done === "revoke"}>Done. Only this browser is signed in.</Saved>
          </div>
          <form method="post">
            <CsrfField />
            <input type="hidden" name="intent" value="revoke" />
            <button type="submit" className="button small quiet-button">
              Sign the others out
            </button>
          </form>
        </div>
      </section>
    </Plaza>
  );
}
