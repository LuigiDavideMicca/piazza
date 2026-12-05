import { CsrfField, redirect, type ActionContext, type HeadContext, type LoaderContext } from "borgo-framework";
import type { Reminder, Scheduled } from "@/.borgo/api-types";
import { useFrame } from "@/components/Shell";
import { dateTime, useHydrated, workspaceName } from "@/lib/format";
import { fields, refusal } from "@/lib/server";

export const head = (_: unknown, context: HeadContext) => ({ title: `Later · ${workspaceName(context)}` });

// what waits for its time: messages to be said, and what this person asked
// to be told again
export async function loader({ api, params }: LoaderContext) {
  const where = { params: { workspace: params.slug } };
  const [scheduled, reminders] = await Promise.all([api("GET /api/w/{workspace}/scheduled", where), api("GET /api/w/{workspace}/reminders", where)]);
  return { scheduled: scheduled.items ?? [], reminders: reminders.items ?? [] };
}

export async function action(context: ActionContext) {
  const { api, params } = context;
  const field = await fields(context);
  const here = `/w/${params.slug}/later`;
  try {
    switch (field("intent")) {
      case "unschedule":
        await api("DELETE /api/w/{workspace}/scheduled/{id}", { params: { workspace: params.slug, id: field("id") } });
        return redirect(here);
      case "put-away":
        await api("DELETE /api/w/{workspace}/reminders/{id}", { params: { workspace: params.slug, id: field("id") } });
        return redirect(here);
      case "remind": {
        const at = new Date(field("at"));
        if (Number.isNaN(at.getTime())) return { error: "choose a time" };
        await api("POST /api/w/{workspace}/reminders", {
          params: { workspace: params.slug },
          body: { note: field("note"), remindAt: at.toISOString(), messageId: 0, channelId: 0 },
        });
        return redirect(here);
      }
    }
  } catch (error) {
    return refusal(error, "that did not work");
  }
  return redirect(here);
}

export default function Later({ scheduled, reminders, actionData }: { scheduled: Scheduled[]; reminders: Reminder[]; actionData?: { error?: string } }) {
  const { view } = useFrame();
  const local = useHydrated();
  const slug = view.workspace.slug;
  const peers = new Map((view.channels ?? []).map((c) => [c.id, c.peerName]));
  return (
    <main className="page">
      <h1>Later</h1>
      {actionData?.error && (
        <p className="error" role="alert">
          {actionData.error}
        </p>
      )}
      <section className="panel">
        <h2>Reminders</h2>
        {reminders.length === 0 ? (
          <p className="quiet">None. The three dots on a message remind you of it at a time you choose; a note of your own is set below.</p>
        ) : (
          <ul className="later-list">
            {reminders.map((r) => (
              <li key={r.id} className={r.rang ? "rang" : undefined}>
                <div>
                  <p>
                    <strong>{r.rang ? "It is time" : dateTime(r.remindAt, local)}</strong>
                    {r.note && <> · {r.note}</>}
                  </p>
                  {r.messageId > 0 &&
                    (r.excerpt ? (
                      <p className="quiet">
                        <a href={`/w/${slug}/c/${r.channelId}#m-${r.messageId}`}>{r.excerpt}</a>
                      </p>
                    ) : (
                      <p className="quiet">about a message you can no longer read</p>
                    ))}
                </div>
                <form method="post">
                  <CsrfField />
                  <input type="hidden" name="intent" value="put-away" />
                  <input type="hidden" name="id" value={r.id} />
                  <button type="submit" className="ghost">
                    {r.rang ? "done" : "forget it"}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
        <form
          method="post"
          className="stack inline"
          onSubmit={(e) => {
            // the field holds the reader's own clock; the server is sent the instant it means
            const at = e.currentTarget.elements.namedItem("at") as HTMLInputElement;
            const local = e.currentTarget.elements.namedItem("when") as HTMLInputElement;
            at.value = local.value ? new Date(local.value).toISOString() : "";
          }}
        >
          <CsrfField />
          <input type="hidden" name="intent" value="remind" />
          <input type="hidden" name="at" />
          <label className="field grow">
            <span>Remind me to</span>
            <input name="note" maxLength={500} required placeholder="call the notary" />
          </label>
          <label className="field">
            <span>At</span>
            <input name="when" type="datetime-local" required />
          </label>
          <button type="submit" className="button">
            Remind me
          </button>
        </form>
      </section>
      <section className="panel">
        <h2>Waiting to be said</h2>
        {scheduled.length === 0 ? (
          <p className="quiet">Nothing. The clock beside the composer keeps what you have written for a time you choose.</p>
        ) : (
          <ul className="later-list">
            {scheduled.map((s) => (
              <li key={s.id} className={s.failed ? "rang" : undefined}>
                <div>
                  <p>
                    <strong>{dateTime(s.sendAt, local)}</strong> · in{" "}
                    <a href={`/w/${slug}/c/${s.channelId}`}>{s.channelKind === "dm" ? `a conversation with ${peers.get(s.channelId) || "someone"}` : `#${s.channelName}`}</a>
                  </p>
                  <p>{s.body}</p>
                  {s.failed && (
                    <p className="error" role="alert">
                      It was not said: {s.failed}.
                    </p>
                  )}
                </div>
                <form method="post">
                  <CsrfField />
                  <input type="hidden" name="intent" value="unschedule" />
                  <input type="hidden" name="id" value={s.id} />
                  <button type="submit" className="ghost">
                    {s.failed ? "put it away" : "let it go"}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
