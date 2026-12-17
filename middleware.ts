import { go } from "@/.borgo/go";
import { next, redirect, type PageMiddleware } from "borgo-framework";

// the pages that need someone signed in, and for a workspace, a member of it.
// /admin asks for more than a session, and the api is who answers that: the
// page's loader turns a 404 into the way back
export const matcher = ["/app", "/share", "/import", "/settings", "/admin", "/two-step", "/w/:slug/:path*"];

export const middleware: PageMiddleware = async (_request, { session, params, url }) => {
  const me = session as { userId: number; sso?: boolean; demo?: boolean } | null;
  if (!me) return redirect(`/login?next=${encodeURIComponent(url.pathname)}`);
  // a visitor of the demo has the demo and nothing else: no list of
  // workspaces, no account to keep, no admin page (api/demo.go)
  if (me.demo && (params.slug !== "demo" || /^\/w\/demo\/(settings|tokens|statistics|reports|security|directory)(\/|$)/.test(url.pathname))) return redirect("/w/demo");
  // REQUIRE_TWO_STEP: an account that owes this server a second step is
  // taken to set it up, whatever page it asked for. The api refuses it the
  // rest anyway; this is so that it lands on the page that says why
  if (url.pathname !== "/two-step" && (await go.secondStepPending(me.userId, me.sso === true))) {
    return redirect(`/two-step?next=${encodeURIComponent(url.pathname)}`);
  }
  if (params.slug && !(await go.workspaceRole(me.userId, params.slug))) return redirect("/app");
  return next();
};
