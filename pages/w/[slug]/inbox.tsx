import { CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import type { Found } from "@/.borgo/api-types";
import { FoundList } from "@/components/FoundList";
import { titled } from "@/lib/head";
import { refused, useT } from "@/lib/i18n";
import { fields, refusal } from "@/lib/server";

export const head = titled(({ t }) => t("Waiting for you"), { in: "workspace" });

// where this person was named, or called with a room or by one of their
// words, and has not read yet: one list for all rooms and their threads. An
// answer that names nobody, in a conversation they follow, waits under
// Threads and not here
export async function loader({ api, params }: LoaderContext) {
  const where = { params: { workspace: params.slug } };
  const [{ items }, { words }] = await Promise.all([api("GET /api/w/{workspace}/inbox", where), api("GET /api/w/{workspace}/keywords", where)]);
  return { items: items ?? [], words: words ?? [] };
}

export async function action(context: ActionContext) {
  const field = await fields(context);
  try {
    await context.api("PUT /api/w/{workspace}/keywords", {
      params: { workspace: context.params.slug },
      // one to a line, or with commas between
      body: { words: field("words").split(/[\n,]/) },
    });
  } catch (error) {
    return refusal(error, "could not save your words");
  }
  return redirect(`/w/${context.params.slug}/inbox`);
}

export default function Inbox({ items, words, actionData }: { items: Found[]; words: string[]; actionData?: { error?: string } }) {
  const t = useT();
  return (
    <main className="page">
      <h1>{t("Waiting for you")}</h1>
      <p className="quiet">
        {items.length === 0
          ? t("Nothing is waiting. Where you are named shows here until you have read it; the answers in conversations you follow are under Threads.")
          : t("Where you were named and have not read yet: in a room since you last read it, in a thread until you open it. The answers in conversations you follow are under Threads.")}
      </p>
      <FoundList items={items} />
      <details className="together" open={words.length > 0 || Boolean(actionData?.error)}>
        <summary>{t("Words that call you")}</summary>
        <form method="post" className="stack">
          <CsrfField />
          <label className="field">
            <span>{t("A message that says one of these waits for you as if it named you. Up to twenty, each on a line or with commas between.")}</span>
            <textarea name="words" rows={3} defaultValue={words.join(", ")} placeholder={t("invoice, purchase order, your project's name")} />
          </label>
          {actionData?.error && (
            <p className="error" role="alert">
              {refused(t, actionData.error)}
            </p>
          )}
          <button type="submit" className="button small">
            {t("Save")}
          </button>
        </form>
      </details>
    </main>
  );
}
