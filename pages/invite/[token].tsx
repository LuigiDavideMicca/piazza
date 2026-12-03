import { ApiError, CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import type { InviteInfo } from "@/.borgo/api-types";
import { Plaza } from "@/components/Site";

export const head = { title: "You are invited · piazza" };

export async function loader({ params, api, session }: LoaderContext) {
  try {
    const invite = await api("GET /api/invites/{token}", { params: { token: params.token } });
    return { invite, signedIn: session?.displayName ?? null, token: params.token };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return { invite: null, signedIn: session?.displayName ?? null, token: params.token };
    throw error;
  }
}

export async function action({ params, api, session }: ActionContext) {
  if (!session) return redirect(`/login?next=${encodeURIComponent(`/invite/${params.token}`)}`);
  try {
    const workspace = await api("POST /api/invites/{token}/accept", { params: { token: params.token } });
    return redirect(`/w/${workspace.slug}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      // already a member: the refusal carries the workspace's address
      const detail = error.body as { field?: string } | undefined;
      if (detail?.field) return redirect(`/w/${detail.field}`);
    }
    if (error instanceof ApiError && error.status < 500) return { error: "this invite was used, revoked, or has expired" };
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
  actionData?: { error?: string };
}) {
  const next = encodeURIComponent(`/invite/${token}`);
  if (!invite || actionData?.error) {
    return (
      <Plaza>
        <h1>This door is closed</h1>
        <p className="lead">The invite was used, revoked, or has expired. Ask whoever sent it for a new one.</p>
        <p>
          <a className="button quiet-button" href="/app">
            Your workspaces
          </a>
        </p>
      </Plaza>
    );
  }
  return (
    <Plaza>
      <p className="eyebrow">{invite.invitedBy} invites you to</p>
      <h1>{invite.workspace}</h1>
      <p className="lead">
        You would join as <span className={`role role-${invite.role}`}>{invite.role}</span>
        {invite.role === "guest" ? ", and see the rooms you are let into." : "."}
      </p>
      {signedIn ? (
        <form method="post" className="stack">
          <CsrfField />
          <button type="submit" className="button">
            Walk in as {signedIn}
          </button>
        </form>
      ) : (
        <div className="cta">
          <a className="button" href={`/signup?next=${next}`}>
            Create an account
          </a>
          <a className="button quiet-button" href={`/login?next=${next}`}>
            I have one
          </a>
        </div>
      )}
    </Plaza>
  );
}
