import { useEffect, useRef, useState } from "react";
import { apiFetch, CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import type { Instance, PasskeyList, Profile, SecurityEvent, SessionEntry } from "@/.borgo/api-types";
import { Icon, Tile } from "@/components/bits";
import { EmojiPicker } from "@/components/EmojiPicker";
import { PhaseSwitch, logout, setNotifications, wantsNotifications } from "@/components/Shell";
import { Browsers, TwoStep } from "@/components/TwoStep";
import { Passkeys } from "@/components/Passkeys";
import { RecentActivity } from "@/components/SecurityLog";
import { Plaza } from "@/components/Site";
import { titled } from "@/lib/head";
import { LOCALES, pickLocale, refused, useT } from "@/lib/i18n";
import { subscribePush, unsubscribePush } from "@/lib/push";
import { DesktopInstall, InstallSteps } from "@/components/Install";
import { iosBrowser, notifyWay, type IosBrowser } from "@/lib/device";
import { chime, setSound, wantsSound } from "@/lib/sound";
import { lookOf, showLook } from "@/lib/look";
import { fields, instanceOf, refusal } from "@/lib/server";

export const head = titled(({ t }) => t("You"));

export async function loader(context: LoaderContext) {
  const [profile, instance, signedIn, activity, passkeys] = await Promise.all([
    context.api("GET /api/profile"),
    instanceOf(context),
    context.api("GET /api/profile/sessions"),
    context.api("GET /api/profile/activity"),
    context.api("GET /api/profile/passkeys"),
  ]);
  return { profile, instance, sessions: signedIn.sessions ?? [], activity: activity.events ?? [], passkeys };
}

export async function action(context: ActionContext) {
  const { api } = context;
  const field = await fields(context);
  const intent = field("intent");
  try {
    switch (intent) {
      case "profile": {
        // how long the status stays, in minutes; nothing, and it stays until changed
        const minutes = Number(field("statusFor")) || 0;
        await api("PATCH /api/profile", {
          body: {
            displayName: field("displayName"),
            statusEmoji: field("statusEmoji"),
            statusText: field("statusText"),
            bio: field("bio"),
            statusUntil: minutes > 0 ? new Date(Date.now() + minutes * 60_000).toISOString() : null,
          },
        });
        return { done: "profile" };
      }
      case "language":
        // and what the browser asks for: what letters follow while the choice is the browser's
        await api("PUT /api/profile/language", { body: { language: field("language"), browser: pickLocale(null, context.request.headers.get("accept-language")) } });
        // a whole new page: every word on it changes
        return redirect("/settings");
      case "look": {
        const look = lookOf({ theme: field("theme"), density: field("density"), contrast: field("contrast") });
        await api("PUT /api/profile/look", { body: look });
        return { done: "look" };
      }
      case "drafts":
        await api("PUT /api/profile/drafts", { body: { local: field("local") === "on" } });
        return { done: "drafts" };
      case "digest":
        await api("PUT /api/profile/digest", { body: { on: field("digest") === "on" } });
        return { done: "digest" };
      case "quiet": {
        const minutes = Number(field("quietFor")) || 0;
        await api("PUT /api/profile/quiet", {
          body: {
            timezone: field("timezone"),
            from: field("from"),
            to: field("to"),
            until: minutes > 0 ? new Date(Date.now() + minutes * 60_000).toISOString() : null,
          },
        });
        return { done: "quiet" };
      }
      case "email":
        await api("POST /api/profile/email", { body: { email: field("email"), password: field("password") } });
        return { done: "email" };
      case "verify":
        await api("POST /api/profile/verify");
        return { done: "verify" };
      case "password":
        if (field("next") !== field("again")) return { intent, field: "again", error: "the two new passwords are not the same" };
        await api("POST /api/profile/password", { body: { current: field("current"), next: field("next") } });
        return { done: "password" };
      case "revoke":
        await api("POST /api/profile/sessions/revoke");
        return { done: "revoke" };
      case "notify-detail":
        await api("PUT /api/profile/notify-detail", { body: { detail: field("detail"), most: "" } });
        return { done: "notify-detail" };
      case "letters":
        await api("PUT /api/profile/notifications", { body: { email: field("email") === "on" } });
        return { done: "letters" };
      case "delete":
        if (field("sure") !== "delete") return { intent, field: "sure", error: 'type "delete" to confirm' };
        await api("POST /api/profile/delete", { body: { password: field("password") } });
        return redirect("/login?note=gone");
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

// the zone, by its name: what the browser says it is in when nothing was
// said yet, and every name the browser knows to choose from
function ZoneField({ value }: { value: string }) {
  const [zone, setZone] = useState(value);
  const [known, setKnown] = useState<string[]>([]);
  useEffect(() => {
    try {
      if (!value) setZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
      setKnown((Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? []);
    } catch {}
  }, [value]);
  return (
    <>
      <input name="timezone" value={zone} onChange={(e) => setZone(e.target.value)} list="zones" placeholder="Europe/Rome" maxLength={64} />
      <datalist id="zones">
        {known.map((z) => (
          <option key={z} value={z} />
        ))}
      </datalist>
    </>
  );
}

export default function Settings({
  profile,
  instance,
  sessions,
  activity,
  passkeys,
  actionData,
}: {
  profile: Profile;
  instance: Instance;
  sessions: SessionEntry[];
  activity: SecurityEvent[];
  passkeys: PasskeyList;
  actionData?: Data;
}) {
  const t = useT();
  const [avatar, setAvatar] = useState(profile.avatar);
  const [emoji, setEmoji] = useState(profile.statusEmoji);
  const [picking, setPicking] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notify, setNotify] = useState(false);
  const [notifyNote, setNotifyNote] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => setNotify(wantsNotifications()), []);
  // an iPhone or iPad in a tab: notifications come with the Home Screen,
  // and the page says how to get there instead of saying there are none
  const [install, setInstall] = useState<IosBrowser | null>(null);
  useEffect(() => setInstall(notifyWay() === "install" ? (iosBrowser() ?? "other") : null), []);
  const [sound, setSoundOn] = useState(false);
  useEffect(() => setSoundOn(wantsSound()), []);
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
      unsubscribePush();
      return setNotify(false);
    }
    if (notifyWay() === "install") return setInstall(iosBrowser() ?? "other");
    if (typeof Notification === "undefined") return setNotifyNote(t("this browser has no notifications"));
    const answer = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (answer !== "granted") return setNotifyNote(t("the browser said no: allow notifications for this site to switch them on"));
    setNotifications(true);
    setNotify(true);
    // and when no tab is open at all: best effort, said when it cannot be
    const why = await subscribePush();
    setNotifyNote(why ? t("On while a tab is open. With every tab closed: {why}.", { why: t(why) }) : "");
  }

  return (
    <Plaza
      wide
      nav={
        <>
          {profile.instanceAdmin && <a href="/admin">{t("Admin")}</a>}
          <a href="/app">{t("Workspaces")}</a>
          <button type="button" className="ghost" onClick={logout}>
            {t("log out")}
          </button>
        </>
      }
    >
      <h1>{t("You")}</h1>

      <section className="settings-block first">
        <h2>{t("Your face")}</h2>
        <div className="face-row">
          <Tile id={profile.userId} name={profile.displayName} src={avatar} size="xl" />
          <div>
            <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => (photo(e.target.files?.[0]), (e.target.value = ""))} />
            <div className="cta">
              <button type="button" className="button small" onClick={() => input.current?.click()} disabled={busy}>
                <Icon name="camera" size={16} /> {busy ? t("uploading…") : avatar ? t("Change the picture") : t("Upload a picture")}
              </button>
              {avatar && (
                <button type="button" className="ghost danger" onClick={noPhoto}>
                  {t("remove it")}
                </button>
              )}
            </div>
            <p className="quiet">{t("A png, jpeg, webp or gif up to 4 MB. Without one you keep your maiolica tile.")}</p>
            {photoError && (
              <p className="error" role="alert">
                {refused(t, photoError)}
              </p>
            )}
          </div>
        </div>
      </section>

      <section className="settings-block">
        <h2>{t("How people see you")}</h2>
        <form method="post" className="stack">
          <CsrfField />
          <input type="hidden" name="intent" value="profile" />
          <label className={wrong("profile", "displayName") ? "field bad" : "field"}>
            <span>{t("Name")}</span>
            <input name="displayName" defaultValue={profile.displayName} maxLength={60} required />
          </label>
          <div className="field">
            <span>{t("Status")}</span>
            <div className="status-row">
              <input type="hidden" name="statusEmoji" value={emoji} />
              <button type="button" className="status-emoji" onClick={() => setPicking(!picking)} aria-label={t("Pick a status emoji")}>
                {emoji || <Icon name="smile" />}
              </button>
              <input name="statusText" defaultValue={profile.statusText} maxLength={80} placeholder={t("At lunch, back at three")} aria-label={t("Status text")} />
              {emoji && (
                <button type="button" className="ghost" onClick={() => setEmoji("")}>
                  {t("clear")}
                </button>
              )}
              {picking && <EmojiPicker onPick={(glyph) => (setEmoji(glyph), setPicking(false))} onClose={() => setPicking(false)} />}
            </div>
            <label className="status-for">
              <span className="quiet">{t("It stays")}</span>
              <select name="statusFor" defaultValue="0">
                <option value="0">{t("until you change it")}</option>
                <option value="30">{t("for half an hour")}</option>
                <option value="60">{t("for an hour")}</option>
                <option value="240">{t("for four hours")}</option>
                <option value="1440">{t("for a day")}</option>
                <option value="10080">{t("for a week")}</option>
              </select>
              {profile.statusUntil && <span className="quiet"> · {t("this one ends by itself")}</span>}
            </label>
          </div>
          <label className={wrong("profile", "bio") ? "field bad" : "field"}>
            <span>{t("About you")}</span>
            <textarea name="bio" defaultValue={profile.bio} maxLength={300} rows={3} placeholder={t("What you do, where you are, what to ask you about")} />
          </label>
          <p className="quiet">{t("Your username is @{username}. It is how people mention you, and it does not change.", { username: profile.username })}</p>
          {wrong("profile") && (
            <p className="error" role="alert">
              {refused(t, actionData?.error ?? "")}
            </p>
          )}
          <Saved when={actionData?.done === "profile"}>{t("Saved. Everyone sees it now.")}</Saved>
          <button type="submit" className="button">
            {t("Save")}
          </button>
        </form>
      </section>

      <section className="settings-block" id="address">
        <h2>{t("Email address")}</h2>
        <p className="address-line">
          <Icon name="mail" size={16} /> <strong>{profile.email}</strong>
          {instance.mail && (
            <span className={profile.emailVerified ? "role role-admin" : "role role-guest"}>{profile.emailVerified ? t("confirmed") : t("not confirmed")}</span>
          )}
        </p>
        <p className="quiet">
          {t("Nobody in your workspaces sees it.")}{" "}
          {instance.mail ? t("It is where a password reset goes.") : t("This server sends no mail: it is how whoever runs it knows the account is yours.")}
        </p>
        {instance.mail && !profile.emailVerified && (
          <form method="post" className="inline-form">
            <CsrfField />
            <input type="hidden" name="intent" value="verify" />
            <button type="submit" className="button small quiet-button">
              {t("Send the confirmation again")}
            </button>
            <Saved when={actionData?.done === "verify"}>{t("Sent. Look in the spam folder too.")}</Saved>
          </form>
        )}
        {wrong("verify") && (
          <p className="error" role="alert">
            {refused(t, actionData?.error ?? "")}
          </p>
        )}
        <details className="fold" open={Boolean(wrong("email")) || undefined}>
          <summary>{t("Change it")}</summary>
          <form method="post" className="stack">
            <CsrfField />
            <input type="hidden" name="intent" value="email" />
            <label className={wrong("email", "email") ? "field bad" : "field"}>
              <span>{t("New address")}</span>
              <input name="email" type="email" autoComplete="email" maxLength={254} required />
              {wrong("email", "email") && <small role="alert">{refused(t, actionData?.error ?? "")}</small>}
            </label>
            <label className={wrong("email", "password") ? "field bad" : "field"}>
              <span>{t("Your password")}</span>
              <input name="password" type="password" autoComplete="current-password" required />
              {wrong("email", "password") && <small role="alert">{refused(t, actionData?.error ?? "")}</small>}
            </label>
            {wrong("email") && !actionData?.field && (
              <p className="error" role="alert">
                {refused(t, actionData?.error ?? "")}
              </p>
            )}
            <button type="submit" className="button small">
              {t("Change the address")}
            </button>
          </form>
        </details>
        <Saved when={actionData?.done === "email"}>{instance.mail ? t("A letter went to the new address: the account moves there when the link in it is opened.") : t("Changed.")}</Saved>
      </section>

      <section className="settings-block" id="password">
        <h2>{t("Password")}</h2>
        {instance.signin === "provider" && !profile.instanceAdmin ? (
          // SIGNIN=provider: a password opens nothing but the way in kept for the instance's admins
          <p className="quiet">{t("This server signs people in through {sso}, and only that way: there is no password here to change.", { sso: instance.sso })}</p>
        ) : (
          <form method="post" className="stack">
            <CsrfField />
            <input type="hidden" name="intent" value="password" />
            <input type="text" name="username" value={profile.username} autoComplete="username" readOnly hidden />
            <label className={wrong("password", "current") ? "field bad" : "field"}>
              <span>{t("Current password")}</span>
              <input name="current" type="password" autoComplete="current-password" required />
            </label>
            <label className={wrong("password", "next") ? "field bad" : "field"}>
              <span>{t("New password")}</span>
              <input name="next" type="password" autoComplete="new-password" minLength={instance.passwordMin} required />
              <small>{t("at least {n} characters, not one of the most common, and without your name in it", { n: instance.passwordMin })}</small>
            </label>
            <label className={wrong("password", "again") ? "field bad" : "field"}>
              <span>{t("New password, again")}</span>
              <input name="again" type="password" autoComplete="new-password" minLength={instance.passwordMin} required />
            </label>
            {wrong("password") && (
              <p className="error" role="alert">
                {refused(t, actionData?.error ?? "")}
              </p>
            )}
            <Saved when={actionData?.done === "password"}>{t("Changed. Every other browser was signed out.")}</Saved>
            <button type="submit" className="button">
              {t("Change the password")}
            </button>
          </form>
        )}
      </section>

      <section className="settings-block" id="look">
        <h2>{t("How piazza looks")}</h2>
        <p className="quiet">{t("Chosen once for your account: every device you sign in on looks the same.")}</p>
        {/* one form, sent whole whenever one of its choices changes: the
            page takes the new look at once, before the server has answered */}
        <form
          method="post"
          className="look-form"
          onChange={(e) => {
            const data = new FormData(e.currentTarget);
            showLook(lookOf({ theme: data.get("theme"), density: data.get("density"), contrast: data.get("contrast") }));
            e.currentTarget.requestSubmit();
          }}
        >
          <CsrfField />
          <input type="hidden" name="intent" value="look" />
          <div className="switch-row">
            <div>
              <strong>{t("Light or dark")}</strong>
              <p className="quiet">{t("By the hour, the paper is dark at night and light by day, on your own clock; or always dark, always light, or as your system says. The sky above keeps your hour whatever you choose.")}</p>
            </div>
            <select name="theme" defaultValue={profile.look.theme} aria-label={t("Light or dark")}>
              <option value="hour">{t("by the hour: dark at night")}</option>
              <option value="system">{t("as your system says")}</option>
              <option value="light">{t("light")}</option>
              <option value="dark">{t("dark")}</option>
            </select>
          </div>
          <div className="switch-row">
            <div>
              <strong>{t("Room between messages")}</strong>
              <p className="quiet">{t("Compact draws smaller faces and tighter lines, and more messages fit on a screen. On a phone everything you touch stays as big as a finger.")}</p>
            </div>
            <select name="density" defaultValue={profile.look.density} aria-label={t("Room between messages")}>
              <option value="comfortable">{t("comfortable")}</option>
              <option value="compact">{t("compact")}</option>
            </select>
          </div>
          <div className="switch-row">
            <div>
              <strong>{t("More contrast")}</strong>
              <p className="quiet">{t("Every word and every line stronger, in the light and in the dark.")}</p>
            </div>
            <select name="contrast" defaultValue={profile.look.contrast} aria-label={t("More contrast")}>
              <option value="system">{t("when your system asks for it")}</option>
              <option value="more">{t("always")}</option>
            </select>
          </div>
          <Saved when={actionData?.done === "look"}>{t("Saved.")}</Saved>
          {wrong("look") && <p className="error">{refused(t, actionData!.error!)}</p>}
          <noscript>
            <button type="submit" className="button small">
              {t("Save")}
            </button>
          </noscript>
        </form>
        <div className="switch-row">
          <div>
            <strong>{t("The hour of the square")}</strong>
            <p className="quiet">{t("It follows the clock on your wall, unless you would rather it always be one hour.")}</p>
          </div>
          <PhaseSwitch />
        </div>
      </section>

      <section className="settings-block">
        <h2>{t("This browser, and the others")}</h2>
        <div className="switch-row">
          <div>
            <strong>{t("Notifications")}</strong>
            <p className="quiet">
              {t(
                "When somebody mentions you or writes to you face to face and you are not looking: with a tab in the background, and with every tab closed, on this device. What is sent is sealed for this browser alone.",
              )}
            </p>
            {notifyNote && <p className="error">{notifyNote}</p>}
            {install && (
              <div className="install-here" id="install">
                <p>
                  <strong>{t("Add piazza to the Home Screen")}</strong>
                </p>
                <p className="quiet">{t("On an iPhone or an iPad, piazza can notify you and show how much waits on its icon only once it is on the Home Screen. It takes a moment:")}</p>
                <InstallSteps browser={install} />
              </div>
            )}
            <DesktopInstall />
          </div>
          {!install && <button type="button" className={notify ? "switch on" : "switch"} role="switch" aria-checked={notify} onClick={toggleNotify} aria-label={t("Notifications")} />}
        </div>
        <form method="post" className="switch-row">
          <CsrfField />
          <input type="hidden" name="intent" value="notify-detail" />
          <div>
            <strong>{t("What a notification says")}</strong>
            <p className="quiet">
              {t("A notification ends on a lock screen, and a letter crosses the mail on its way to you. Choose how much either may say: on every device of yours, and in the letters.")}
            </p>
            {profile.notifyDetailMax !== "full" && (
              <p className="quiet">
                {profile.notifyDetailMax === "sender"
                  ? t("Whoever runs this server allows no more than who wrote and where.")
                  : t("Whoever runs this server allows no more than that something waits.")}
              </p>
            )}
            <p className="quiet">{t("A workspace may allow less than you chose: the most private of the two is what is written.")}</p>
            <Saved when={actionData?.done === "notify-detail"}>{t("Saved.")}</Saved>
            {wrong("notify-detail") && <p className="error">{refused(t, actionData!.error!)}</p>}
          </div>
          <select name="detail" defaultValue={profile.notifyDetail} aria-label={t("What a notification says")} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
            <option value="full">{t("Who wrote, where, and the first words")}</option>
            <option value="sender">{t("Who wrote and where, not what")}</option>
            <option value="hidden">{t("Only that something waits")}</option>
          </select>
        </form>
        <div className="switch-row">
          <div>
            <strong>{t("A sound for a message")}</strong>
            <p className="quiet">{t("Two soft notes when something rings for you while piazza is open. On this device only; off until you turn it on.")}</p>
          </div>
          <button
            type="button"
            className={sound ? "switch on" : "switch"}
            role="switch"
            aria-checked={sound}
            aria-label={t("A sound for a message")}
            onClick={() => {
              setSound(!sound);
              setSoundOn(!sound);
              // heard once as it is turned on: what it will sound like
              if (!sound) chime(true);
            }}
          />
        </div>
        {instance.mail && (
          <div className="switch-row">
            <div>
              <strong>{t("A letter when you are away")}</strong>
              <p className="quiet">
                {profile.emailVerified
                  ? t("When somebody mentions you or writes to you and you are not here, an email goes to {email}. One per room every quarter of an hour, at most.", { email: profile.email })
                  : t("When somebody mentions you or writes to you and you are not here. It needs a confirmed address: confirm yours above.")}
              </p>
              <Saved when={actionData?.done === "letters"}>{t("Saved.")}</Saved>
            </div>
            <form method="post">
              <CsrfField />
              <input type="hidden" name="intent" value="letters" />
              <input type="hidden" name="email" value={profile.notifyEmail ? "off" : "on"} />
              <button type="submit" className={profile.notifyEmail ? "switch on" : "switch"} role="switch" aria-checked={profile.notifyEmail} aria-label={t("A letter when you are away")} />
            </form>
          </div>
        )}
        {instance.mail && (
          <div className="switch-row">
            <div>
              <strong>{t("A letter a day about what waits")}</strong>
              <p className="quiet">
                {profile.emailVerified
                  ? t("Once a day at most, and only when something is unread: how much, in which rooms, and the way there. Nothing of what was said is in the letter.")
                  : t("Once a day at most, when something is unread. It needs a confirmed address: confirm yours above.")}
              </p>
              <Saved when={actionData?.done === "digest"}>{t("Saved.")}</Saved>
            </div>
            <form method="post">
              <CsrfField />
              <input type="hidden" name="intent" value="digest" />
              <input type="hidden" name="digest" value={profile.digest ? "off" : "on"} />
              <button type="submit" className={profile.digest ? "switch on" : "switch"} role="switch" aria-checked={profile.digest} aria-label={t("A letter a day about what waits")} />
            </form>
          </div>
        )}
        <form method="post" className="stack quiet-hours">
          <CsrfField />
          <input type="hidden" name="intent" value="quiet" />
          <strong>{t("Not to be rung")}</strong>
          <p className="quiet">
            {t("Between these hours, every day, nothing rings and no letter is written: what is said is still counted and waits for you. The hours are read on the clock of the place you name.")}
          </p>
          <div className="stack inline">
            <label className="field">
              <span>{t("From")}</span>
              <input type="time" name="from" defaultValue={profile.quiet.from} />
            </label>
            <label className="field">
              <span>{t("To")}</span>
              <input type="time" name="to" defaultValue={profile.quiet.to} />
            </label>
            <label className="field grow">
              <span>{t("Where you are")}</span>
              <ZoneField value={profile.quiet.timezone} />
            </label>
            <label className="field">
              <span>{t("And right now")}</span>
              <select name="quietFor" defaultValue="0">
                <option value="0">{profile.quiet.until ? t("ring again") : t("ring as usual")}</option>
                <option value="60">{t("quiet for an hour")}</option>
                <option value="120">{t("quiet for two hours")}</option>
                <option value="480">{t("quiet for eight hours")}</option>
                <option value="1440">{t("quiet for a day")}</option>
              </select>
            </label>
            <button type="submit" className="button">
              {t("Save")}
            </button>
          </div>
          {profile.quiet.until && <p className="quiet">{t("You asked for quiet, and it is on now.")}</p>}
          <Saved when={actionData?.done === "quiet"}>{t("Saved.")}</Saved>
          {wrong("quiet") && (
            <p className="error" role="alert">
              {refused(t, actionData?.error ?? "")}
            </p>
          )}
        </form>
        <form method="post" className="switch-row">
          <CsrfField />
          <input type="hidden" name="intent" value="language" />
          <div>
            <strong>Language · Lingua</strong>
            <p className="quiet">{t("The language piazza speaks to you in. What people write is theirs, in theirs.")} {t("Its letters, and what it tells a closed browser, are written in it too.")}</p>
          </div>
          <select name="language" defaultValue={profile.language} aria-label="Language" onChange={(e) => e.currentTarget.form?.requestSubmit()}>
            <option value="">{t("as your browser asks")}</option>
            {Object.entries(LOCALES).map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </form>
        <TwoStep
          on={profile.twoStep}
          asked={profile.passkeys === 0 && (instance.requireTwoStep === "everyone" || (instance.requireTwoStep === "admins" && profile.instanceAdmin))}
          passkeys={profile.passkeys}
          password={passkeys.password}
        />
        <Passkeys initial={passkeys.passkeys ?? []} password={passkeys.password} on={passkeys.on} others={profile.twoStep} alone={instance.passkeySignIn} />
        <Browsers initial={sessions} />
        <RecentActivity events={activity} />
        <div className="switch-row" id="others">
          <div>
            <strong>{t("Signed in somewhere you should not be?")}</strong>
            <p className="quiet">{t("Sign every other browser out. This one stays.")}</p>
            <Saved when={actionData?.done === "revoke"}>{t("Done. Only this browser is signed in.")}</Saved>
          </div>
          <form method="post">
            <CsrfField />
            <input type="hidden" name="intent" value="revoke" />
            <button type="submit" className="button small quiet-button">
              {t("Sign the others out")}
            </button>
          </form>
        </div>
      </section>

      <section className="settings-block" id="data">
        <h2>{t("Your data")}</h2>
        <div className="switch-row">
          <div>
            <strong>{t("Keep drafts on this device only")}</strong>
            <p className="quiet">
              {profile.draftsLocal
                ? t("What you start writing stays in the browser you write it in, and nowhere else. Another device does not see it.")
                : t("What you start writing is kept for you on this server, so that you can finish it on another device. Only you can read it; it goes when you send it, and after {n} days untouched.", { n: instance.draftDays })}
            </p>
            <Saved when={actionData?.done === "drafts"}>{t("Saved.")}</Saved>
          </div>
          <form method="post">
            <CsrfField />
            <input type="hidden" name="intent" value="drafts" />
            <input type="hidden" name="local" value={profile.draftsLocal ? "off" : "on"} />
            <button type="submit" className={profile.draftsLocal ? "switch on" : "switch"} role="switch" aria-checked={profile.draftsLocal} aria-label={t("Keep drafts on this device only")} />
          </form>
        </div>
        <div className="switch-row">
          <div>
            <strong>{t("Take a copy")}</strong>
            <p className="quiet">{t("Your profile, the workspaces you are in, every message you wrote, the sections of your sidebar and your drafts, as one JSON file.")}</p>
          </div>
          <a className="button small quiet-button" href="/api/profile/export" download>
            <Icon name="download" size={16} /> {t("Download")}
          </a>
        </div>
        <div className="switch-row danger-row">
          <div>
            <strong>{t("Delete your account")}</strong>
            <p className="quiet">
              {t(
                'Your account, your profile and your place in every workspace go, and so do the workspaces only you are in. What you said in rooms other people still read stays, signed "deleted user". There is no undo.',
              )}
            </p>
            <details className="fold" open={Boolean(wrong("delete")) || undefined}>
              <summary>{t("I want to delete it")}</summary>
              <form method="post" className="stack">
                <CsrfField />
                <input type="hidden" name="intent" value="delete" />
                <label className={wrong("delete", "password") ? "field bad" : "field"}>
                  <span>{t("Your password")}</span>
                  <input name="password" type="password" autoComplete="current-password" required />
                  {wrong("delete", "password") && <small role="alert">{refused(t, actionData?.error ?? "")}</small>}
                </label>
                <label className={wrong("delete", "sure") ? "field bad" : "field"}>
                  <span>{t('Type "delete" to confirm')}</span>
                  <input name="sure" autoComplete="off" autoCapitalize="none" required />
                  {wrong("delete", "sure") && <small role="alert">{refused(t, actionData?.error ?? "")}</small>}
                </label>
                {wrong("delete") && !actionData?.field && (
                  <p className="error" role="alert">
                    {refused(t, actionData?.error ?? "")}
                  </p>
                )}
                <button type="submit" className="button small danger-button">
                  {t("Delete my account for good")}
                </button>
              </form>
            </details>
          </div>
        </div>
      </section>
    </Plaza>
  );
}
