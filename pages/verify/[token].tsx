import { ApiError, CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import { Plaza } from "@/components/Site";
import { titled } from "@/lib/head";
import { useT } from "@/lib/i18n";
import { said } from "@/lib/server";

export const head = titled(({ t }) => t("Is this address yours?"));

// Opening the link confirms nothing: a mail scanner opens links too, and it
// would confirm an address its owner never saw. The button does.
export async function loader({ session }: LoaderContext) {
  return { signedIn: Boolean(session) };
}

export async function action({ params, api, session }: ActionContext) {
  try {
    await api("POST /api/verify/{token}", { params: { token: params.token } });
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) {
      return { error: said(error).error ?? "this link was used already, or has expired" };
    }
    throw error;
  }
  return redirect(session ? "/app?note=verified" : "/login?note=verified");
}

export default function Verify({ signedIn, actionData }: { signedIn: boolean; actionData?: { error?: string } }) {
  const t = useT();
  if (actionData?.error) {
    return (
      <Plaza>
        <h1>{t("This link is spent")}</h1>
        <p className="lead">{t("It was used already, or it has expired. A new one is a click away, from your workspaces page.")}</p>
        <p>
          <a className="button quiet-button" href={signedIn ? "/app" : "/login"}>
            {signedIn ? t("Your workspaces") : t("Log in")}
          </a>
        </p>
      </Plaza>
    );
  }
  return (
    <Plaza>
      <p className="eyebrow">{t("one more step")}</p>
      <h1>{t("Is this address yours?")}</h1>
      <p className="lead">{t("Confirm it, and this server knows where to reach you if the password is ever lost.")}</p>
      <form method="post" className="stack">
        <CsrfField />
        <button type="submit" className="button" autoFocus>
          {t("Yes, confirm it")}
        </button>
      </form>
    </Plaza>
  );
}
