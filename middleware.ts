import { go } from "@/.borgo/go";
import { next, redirect, type PageMiddleware } from "borgo-framework";

// the pages that need someone signed in, and for a workspace, a member of it.
// /admin asks for more than a session, and the api is who answers that: the
// page's loader turns a 404 into the way back
export const matcher = ["/app", "/settings", "/admin", "/w/:slug/:path*"];

export const middleware: PageMiddleware = async (_request, { session, params, url }) => {
  const me = session as { userId: number } | null;
  if (!me) return redirect(`/login?next=${encodeURIComponent(url.pathname)}`);
  if (params.slug && !(await go.workspaceRole(me.userId, params.slug))) return redirect("/app");
  return next();
};
