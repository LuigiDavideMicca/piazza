import { ApiError, CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import type { InviteInfo } from "@/.borgo/api-types";
import { Plaza } from "@/components/Site";
import { titled } from "@/lib/head";
import { dateTime, useHydrated } from "@/lib/format";
import { parts, refused, useT } from "@/lib/i18n";
import { said } from "@/lib/server";

export const head = titled<{ invite: InviteInfo | null }>(({ t }, { invite }) => invite?.workspace ?? t("This door is closed"));

export async function loader({ params, api, session }: LoaderContext) {
  try {
    const invite = await api("GET /api/invites/{token}", { params: { token: params.token } });
    return { invite, signedIn: session?.displayName ?? null, token: params.token };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return { invite: null, signedIn: session?.displayName ?? null, token: params.token };
    throw error;
  }
}

const GONE = "this invite was used, revoked, or has expired";

export async function action({ params, api, session }: ActionContext) {
  if (!session) return redirect(`/login?next=${encodeURIComponent(`/invite/${params.token}`)}`);
  try {
    const workspace = await api("POST /api/invites/{token}/accept", { params: { token: params.token } });
    return redirect(`/w/${workspace.slug}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      // already a member: the refusal carries the workspace's address
      const detail = said(error);
      if (detail.field) return redirect(`/w/${detail.field}`);
      // a full workspace: the link is good, and saying "expired" sends the
      // person to ask for a new one that will not work either
      if (detail.error) return { full: detail.error };
    }
    // gone is gone; anything else is said as the server said it - an
    // address not confirmed yet, too many tries - because "expired" sends
    // somebody to ask for a new link that will be refused the same way
    if (error instanceof ApiError && error.status === 404) return { error: GONE };
    if (error instanceof ApiError && error.status < 500) return { error: said(error).error ?? "the invite could not be used just now" };
    throw error;
  }
}

export default function InvitePage({
  invite,
  signedIn,
  token,
  actionData,
}: {
  invite: InviteInfo | null;
  signedIn: string | null;
  token: string;
  actionData?: { error?: string; full?: string };
}) {
  const t = useT();
  const local = useHydrated();
  const next = encodeURIComponent(`/invite/${token}`);
  if (invite && actionData?.full) {
    return (
      <Plaza>
        <h1>{t("No room yet")}</h1>
        <p className="lead">{t("{workspace} is full. Your invite still stands: ask {person} to make room, then open this link again.", { workspace: invite.workspace, person: invite.invitedBy })}</p>
        <p>
          <a className="button quiet-button" href="/app">
            {t("Your workspaces")}
          </a>
        </p>
      </Plaza>
    );
  }
  if (!invite || actionData?.error) {
    return (
      <Plaza>
        <h1>{t("This door is closed")}</h1>
        <p className="lead">
          {actionData?.error && actionData.error !== GONE ? refused(t, actionData.error) : t("The invite was used, revoked, or has expired. Ask whoever sent it for a new one.")}
        </p>
        <p>
          <a className="button quiet-button" href="/app">
            {t("Your workspaces")}
          </a>
        </p>
      </Plaza>
    );
  }
  return (
    <Plaza>
      <p className="eyebrow">{t("{person} invites you to", { person: invite.invitedBy })}</p>
      <h1>{invite.workspace}</h1>
      <p className="lead">
        {parts(
          invite.role !== "guest"
            ? t("You would join as {role}.")
            : invite.until
              ? t("You would join as {role} until {date}, and see the rooms you are let into.", { date: dateTime(invite.until, local) })
              : t("You would join as {role}, and see the rooms you are let into."),
          { role: <span className={`role role-${invite.role}`}>{t(invite.role)}</span> },
        )}
      </p>
      {signedIn ? (
        <form method="post" className="stack">
          <CsrfField />
          <button type="submit" className="button">
            {t("Walk in as {name}", { name: signedIn })}
          </button>
        </form>
      ) : (
        <div className="cta">
          <a className="button" href={`/signup?next=${next}`}>
            {t("Create an account")}
          </a>
          <a className="button quiet-button" href={`/login?next=${next}`}>
            {t("I have one")}
          </a>
        </div>
      )}
    </Plaza>
  );
}
