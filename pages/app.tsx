import { CsrfField, redirect, type ActionContext, type LoaderContext, type Session } from "borgo-framework";
import type { Instance, Profile, Workspace } from "@/.borgo/api-types";
import { Icon } from "@/components/bits";
import { logout } from "@/components/Shell";
import { Plaza } from "@/components/Site";
import { fields, instanceOf, refusal } from "@/lib/server";

export const head = { title: "Your workspaces · piazza" };

export async function loader(context: LoaderContext) {
  const { api, session, request } = context;
  const [list, profile, instance] = await Promise.all([api("GET /api/workspaces"), api("GET /api/profile"), instanceOf(context)]);
  return {
    workspaces: list.workspaces ?? [],
    canCreate: list.canCreate,
    why: list.why,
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
  const name = field("name");
  const slug = field("slug").toLowerCase();
  try {
    await api("POST /api/workspaces", { body: { slug, name: name || slug } });
  } catch (error) {
    return { ...refusal(error, "could not create the workspace"), values: { name, slug } };
  }
  return redirect(`/w/${slug}`);
}

type Data = { error?: string; field?: string; resent?: boolean; values?: { name: string; slug: string } };

export default function AppHome({
  workspaces,
  canCreate,
  why,
  profile,
  instance,
  me,
  verified,
  actionData,
}: {
  workspaces: Workspace[];
  canCreate: boolean;
  why: string;
  profile: Profile;
  instance: Instance;
  me: Session;
  verified: boolean;
  actionData?: Data;
}) {
  const unconfirmed = instance.mail && !profile.emailVerified;
  return (
    <Plaza
      wide
      nav={
        <>
          {profile.instanceAdmin && <a href="/admin">Admin</a>}
          <a href="/settings">You</a>
          <button type="button" className="ghost" onClick={logout}>
            log out
          </button>
        </>
      }
    >
      <h1>Buongiorno, {me.displayName}</h1>

      {verified && (
        <p className="notice" role="status">
          <Icon name="check" size={16} /> Address confirmed.
        </p>
      )}
      {unconfirmed && (
        <div className="notice warn" role="status">
          <div>
            <strong>Confirm your address.</strong> A letter went to {profile.email} with a link: it is how you get back in if the
            password is lost{instance.workspaceCreation === "anyone" ? ", and it is asked before you open a workspace" : ""}.
            {actionData?.resent && <span className="saved"> Sent again: look in the spam folder too.</span>}
          </div>
          <form method="post">
            <CsrfField />
            <input type="hidden" name="intent" value="resend" />
            <button type="submit" className="button small quiet-button">
              Send it again
            </button>
          </form>
          <a href="/settings#address" className="ghost">
            wrong address?
          </a>
        </div>
      )}

      {workspaces.length > 0 ? (
        <ul className="squares">
          {workspaces.map((w) => (
            <li key={w.id}>
              <a href={`/w/${w.slug}`}>
                <strong>{w.name}</strong>
                <span className="address">/w/{w.slug}</span>
                <span className={`role role-${w.role}`}>{w.role}</span>
                <Icon name="arrow" />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="lead">
          You are not in a workspace yet. {canCreate ? "Open one below, or follow" : "Follow"} an invite link somebody sent you.
        </p>
      )}

      {canCreate ? (
        <>
          <h2>Open a new one</h2>
          <p className="quiet">A workspace is a square of your own: you own it, you invite who walks in, and you can take it with you or close it.</p>
          <form method="post" className="stack inline">
            <CsrfField />
            <label className="field">
              <span>Name</span>
              <input name="name" placeholder="Acme" defaultValue={actionData?.values?.name} maxLength={80} required />
            </label>
            <label className={actionData?.field === "slug" ? "field bad" : "field"}>
              <span>Address</span>
              <input
                name="slug"
                placeholder="acme"
                defaultValue={actionData?.values?.slug}
                pattern="[a-zA-Z0-9][a-zA-Z0-9\-]{1,38}"
                title="2 to 39 characters: letters, digits and dashes"
                autoCapitalize="none"
                required
              />
            </label>
            <button type="submit" className="button">
              Open
            </button>
          </form>
        </>
      ) : (
        why && (
          <p className="quiet">
            <Icon name="lock" size={15} /> Opening a workspace: {why}.
          </p>
        )
      )}
      {actionData?.error && (
        <p className="error" role="alert">
          {actionData.error}
        </p>
      )}
    </Plaza>
  );
}
