import { DesktopInstall, InstallHint } from "@/components/Install";
import { CsrfField, redirect, type ActionContext, type LoaderContext, type Session, href } from "borgo-framework";
import type { Instance, Profile, Workspace } from "@/.borgo/api-types";
import { Icon } from "@/components/bits";
import { logout } from "@/components/Shell";
import { Plaza } from "@/components/Site";
import { titled } from "@/lib/head";
import { refused, useT } from "@/lib/i18n";
import { fields, instanceOf, refusal } from "@/lib/server";

export const head = titled(({ t }) => t("Your workspaces"));

export async function loader(context: LoaderContext) {
  const { api, session, request } = context;
  const [list, profile, instance, imports] = await Promise.all([api("GET /api/workspaces"), api("GET /api/profile"), instanceOf(context), api("GET /api/imports")]);
  return {
    workspaces: list.workspaces ?? [],
    canCreate: list.canCreate,
    why: list.why,
    canImport: imports.may,
    profile,
    instance,
    me: session,
    verified: new URL(request.url).searchParams.get("note") === "verified",
  };
}

export async function action(context: ActionContext) {
  const { api } = context;
  const field = await fields(context);
  if (field("intent") === "resend") {
    try {
      await api("POST /api/profile/verify");
      return { resent: true };
    } catch (error) {
      return refusal(error, "the letter could not be sent");
    }
  }
  // back after a while: every room of every workspace read at once
  if (field("intent") === "read-all") {
    try {
      const done = await api("POST /api/read");
      return { readRooms: done.rooms };
    } catch (error) {
      return refusal(error, "could not mark the rooms read");
    }
  }
  const name = field("name");
  const slug = field("slug").toLowerCase();
  try {
    await api("POST /api/workspaces", { body: { slug, name: name || slug } });
  } catch (error) {
    return { ...refusal(error, "could not create the workspace"), values: { name, slug } };
  }
  return redirect(`/w/${slug}`);
}

type Data = { error?: string; field?: string; resent?: boolean; readRooms?: number; values?: { name: string; slug: string } };

export default function AppHome({
  workspaces,
  canCreate,
  why,
  canImport,
  profile,
  instance,
  me,
  verified,
  actionData,
}: {
  workspaces: Workspace[];
  canCreate: boolean;
  why: string;
  canImport: boolean;
  profile: Profile;
  instance: Instance;
  me: Session;
  verified: boolean;
  actionData?: Data;
}) {
  const t = useT();
  const unconfirmed = instance.mail && !profile.emailVerified;
  return (
    <Plaza
      wide
      nav={
        <>
          {profile.instanceAdmin && <a href="/admin">{t("Admin")}</a>}
          <a href="/settings">{t("You")}</a>
          <button type="button" className="ghost" onClick={logout}>
            {t("log out")}
          </button>
        </>
      }
    >
      <h1>Buongiorno, {me.displayName}</h1>

      {verified && (
        <p className="notice" role="status">
          <Icon name="check" size={16} /> {t("Address confirmed.")}
        </p>
      )}
      {unconfirmed && (
        <div className="notice warn" role="status">
          <div>
            <strong>{t("Confirm your address.")}</strong>{" "}
            {instance.workspaceCreation === "anyone"
              ? t("A letter went to {email} with a link: it is how you get back in if the password is lost, and it is asked before you open a workspace.", { email: profile.email })
              : t("A letter went to {email} with a link: it is how you get back in if the password is lost.", { email: profile.email })}
            {actionData?.resent && <span className="saved" role="status"> {t("Sent again: look in the spam folder too.")}</span>}
          </div>
          <form method="post">
            <CsrfField />
            <input type="hidden" name="intent" value="resend" />
            <button type="submit" className="button small quiet-button">
              {t("Send it again")}
            </button>
          </form>
          <a href="/settings#address" className="ghost">
            {t("wrong address?")}
          </a>
        </div>
      )}

      <InstallHint />
      <DesktopInstall hint />
      {workspaces.length > 0 && (
        <form method="post" className="read-everywhere">
          <CsrfField />
          <input type="hidden" name="intent" value="read-all" />
          <button type="submit" className="button small quiet-button">
            <Icon name="check" size={16} /> {t("Mark every room read, in every workspace")}
          </button>
          {actionData?.readRooms !== undefined && (
            <span className="saved" role="status">
              {actionData.readRooms === 0 ? t("Nothing was waiting.") : actionData.readRooms === 1 ? t("1 room read.") : t("{n} rooms read.", { n: actionData.readRooms })}
            </span>
          )}
        </form>
      )}
      {workspaces.length > 0 ? (
        <ul className="squares">
          {workspaces.map((w) => (
            <li key={w.id}>
              <a href={href("/w/[slug]", { slug: w.slug })}>
                <strong>{w.name}</strong>
                <span className="address">/w/{w.slug}</span>
                <span className={`role role-${w.role}`}>{t(w.role)}</span>
                <Icon name="arrow" />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="lead">
          {t("You are not in a workspace yet.")} {canCreate ? t("Open one below, or follow an invite link somebody sent you.") : t("Follow an invite link somebody sent you.")}
        </p>
      )}

      {canCreate ? (
        <>
          <h2>{t("Open a new one")}</h2>
          <p className="quiet">{t("A workspace is a square of your own: you own it, you invite who walks in, and you can take it with you or close it.")}</p>
          <form method="post" className="stack inline">
            <CsrfField />
            <label className="field">
              <span>{t("Name")}</span>
              <input name="name" placeholder="Acme" defaultValue={actionData?.values?.name} maxLength={80} required />
            </label>
            <label className={actionData?.field === "slug" ? "field bad" : "field"}>
              <span>{t("Address")}</span>
              <input
                name="slug"
                placeholder="acme"
                defaultValue={actionData?.values?.slug}
                pattern="[a-zA-Z0-9][a-zA-Z0-9\-]{1,38}"
                title={t("2 to 39 characters: letters, digits and dashes")}
                autoCapitalize="none"
                required
              />
            </label>
            <button type="submit" className="button">
              {t("Open")}
            </button>
          </form>
        </>
      ) : (
        why && (
          <p className="quiet">
            <Icon name="lock" size={15} /> {t("Opening a workspace: {why}.", { why: t(why) })}
          </p>
        )
      )}
      {actionData?.error && (
        <p className="error" role="alert">
          {refused(t, actionData.error)}
        </p>
      )}
      {canImport && (
        <p>
          <a className="button small quiet-button" href="/import">
            <Icon name="download" size={16} /> {t("Bring a workspace in")}
          </a>{" "}
          <span className="quiet">{t("from an export of piazza, or from Slack")}</span>
        </p>
      )}
    </Plaza>
  );
}
