import { ApiError, CsrfField, notFound, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import type { Instance } from "@/.borgo/api-types";
import { Icon } from "@/components/bits";
import { Plaza } from "@/components/Site";
import { titled } from "@/lib/head";
import { pickLocale, refused, useT } from "@/lib/i18n";
import { instanceOf, said } from "@/lib/server";

export const head = titled(({ t }) => t("Try the demo"));

// The door of the demo, where DEMO=on (api/demo.go, docs/demo.md): what it
// is and what it is not, said before anybody walks in, and one button. No
// address, no password: the account is made by the button and goes with
// the demo at night.
export async function loader(context: LoaderContext) {
  const instance: Instance = await instanceOf(context);
  if (!instance.demo) return notFound();
  // a visitor already inside goes back in
  if (context.session?.demo) return redirect("/w/demo");
  return { instance, signedIn: context.session ? context.session.displayName : "" };
}

export async function action({ request, api }: ActionContext) {
  const body = {
    language: pickLocale(null, request.headers.get("accept-language")),
    chosen: /(?:^|;\s*)piazza_lang=([a-z]{2})(?:;|$)/.exec(request.headers.get("cookie") ?? "")?.[1] ?? "",
  };
  try {
    const entered = await api("POST /api/demo", { body });
    return redirect(`/w/${entered.workspace}`);
  } catch (error) {
    if (error instanceof ApiError && (error.status < 500 || error.status === 503)) {
      return { error: said(error).error ?? "could not open the demo" };
    }
    throw error;
  }
}

export default function Demo({ signedIn, actionData }: { instance: Instance; signedIn: string; actionData?: { error?: string } }) {
  const t = useT();
  return (
    <Plaza>
      <p className="eyebrow">{t("A demo in one click")}</p>
      <h1>{t("Try piazza, as it is")}</h1>
      <p className="lead">{t("Walk into the workspace of Cobble Lane, a small made-up company: rooms, threads, a question to vote on, files and pictures. No address, no password.")}</p>
      <ul className="demo-rules">
        <li>
          <Icon name="clock" size={16} /> {t("It is wiped and made again every night: whatever you write is gone by the morning.")}
        </li>
        <li>
          <Icon name="people" size={16} /> {t("Everyone who tries the demo reads the same rooms: do not write anything private.")}
        </li>
        <li>
          <Icon name="lock" size={16} /> {t("Invites, bots, webhooks, tokens, calls, gifs and exports are left out, and nothing leaves this server: no letter, no notification, no preview of a link.")}
        </li>
      </ul>
      {signedIn ? (
        <p className="notice" role="status">
          {t("You are signed in as {name}. The demo is for trying piazza without an account: sign out first to walk in.", { name: signedIn })}
        </p>
      ) : (
        <form method="post" className="stack">
          <CsrfField />
          {actionData?.error && (
            <p className="notice bad" role="alert">
              {refused(t, actionData.error)}
            </p>
          )}
          <button type="submit" className="button">
            {t("Enter the demo")}
            <Icon name="arrow" size={17} />
          </button>
        </form>
      )}
      <p className="fine-print">{t("A demo visitor's account is kept until the demo is wiped at night, or until two hours after it was last used, whichever comes first, with the address its browser came from, as for any sign-in. Nothing of it is counted in this server's statistics.")}</p>
    </Plaza>
  );
}
