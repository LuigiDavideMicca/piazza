import { apiFetch, revalidate, href } from "borgo-framework";
import { useState } from "react";
import type { OwnReport, Report } from "@/.borgo/api-types";
import { Icon } from "@/components/bits";
import { useFrame } from "@/components/Shell";
import { dateTime, useHydrated } from "@/lib/format";
import { parts, refused, useT, type Translate } from "@/lib/i18n";

// what is wrong with a message, as the form asks it and the list says it
export const REPORT_KINDS: Record<string, string> = {
  spam: "Spam",
  abuse: "Abuse or harassment",
  illegal: "Against the law",
  other: "Something else",
};

// where to write about what is against the law: a page, or an address
export function ContactLink({ contact }: { contact: string }) {
  return <a href={contact.startsWith("https://") ? contact : `mailto:${contact}`}>{contact}</a>;
}

// who runs the server, for what the admins of a workspace are not the ones to judge
export function IllegalNote({ contact }: { contact: string }) {
  const t = useT();
  if (!contact) return null;
  return (
    <p className="quiet">
      {parts(t("If it is against the law, you can also write to whoever runs this server: {contact}."), { contact: <ContactLink contact={contact} /> })}
    </p>
  );
}

const outcome = (t: Translate, p: { status: string; removed: boolean }) =>
  p.status === "open" ? t("waiting for an admin") : p.removed ? t("resolved: the message was removed") : p.status === "resolved" ? t("resolved") : t("dismissed: the message was left as it is");

// The reports that wait, and the ones decided: for admins and owners.
export function ReportQueue({ reports, handled, hasMore }: { reports: Report[]; handled: boolean; hasMore: boolean }) {
  const t = useT();
  const { view } = useFrame();
  const local = useHydrated();
  const slug = view.workspace.slug;
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(0);

  const decide = async (id: number, status: "resolved" | "dismissed", remove: boolean, form: HTMLFormElement) => {
    setBusy(id);
    try {
      const res = await apiFetch(`/api/w/${slug}/reports/${id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status, remove, note: String(new FormData(form).get("note") ?? "") }),
      });
      const data = await res.json().catch(() => null);
      setSaid(res.ok ? "" : (data?.error ?? "that did not work"));
      if (res.ok) revalidate();
    } catch {
      setSaid("the connection dropped");
    }
    setBusy(0);
  };
  const where = (p: Report) =>
    p.room ? `#${p.room}` : p.channelId ? t("a conversation you are in") : p.roomKind === "dm" ? t("a conversation you are not in") : t("a private room you are not in");

  return (
    <section className="panel reports" id="reports">
      <nav className="tabs" aria-label={t("Reports")}>
        <a href={href("/w/[slug]/reports", { slug })} className={handled ? undefined : "on"} aria-current={handled ? undefined : "page"}>
          {t("Waiting")}
        </a>
        <a href={`/w/${slug}/reports?status=handled`} className={handled ? "on" : undefined} aria-current={handled ? "page" : undefined}>
          {t("Decided")}
        </a>
      </nav>
      <p className="quiet">
        {t("A report shows you the message that was reported, as it was then. What was said around it is shown only where you can read the room already: a report opens no room to anybody.")}
      </p>
      {said && (
        <p className="error" role="alert">
          {refused(t, said)}
        </p>
      )}
      {reports.length === 0 && <p>{handled ? t("No report has been decided yet.") : t("No report is waiting.")}</p>}
      <ul className="report-list">
        {reports.map((p) => (
          <li key={p.id} className="report">
            <header>
              <strong>{t(REPORT_KINDS[p.category] ?? p.category)}</strong>
              <span className="quiet">
                {t("reported by {who} on {when}", { who: p.reporter, when: dateTime(p.at, local) })} · {where(p)}
              </span>
            </header>
            {p.reason && <p className="report-reason">{p.reason}</p>}
            <blockquote className="report-said">
              <small>
                {p.author} · {dateTime(p.saidAt, local)}
              </small>
              <p>{p.body || <span className="quiet">{t("(no words)")}</span>}</p>
              {p.files && (
                <p className="quiet">
                  <Icon name="file" size={14} /> {p.files}
                </p>
              )}
            </blockquote>
            {p.gone && <p className="quiet">{t("The message is no longer in its room.")}</p>}
            {(p.context ?? []).length > 1 && (
              <details className="fold">
                <summary>{t("What was said around it")}</summary>
                <ol className="report-around">
                  {(p.context ?? []).map((l) => (
                    <li key={l.id} className={l.reported ? "it" : undefined}>
                      <small>
                        {l.author} · {dateTime(l.at, local)}
                      </small>
                      <p>{l.body}</p>
                    </li>
                  ))}
                </ol>
              </details>
            )}
            {p.readable && (
              <p>
                <a href={href("/w/[slug]/c/[channel]", { slug, channel: p.channelId }, { hash: `m-${p.messageId}` })}>{t("Open it in its room")}</a>
              </p>
            )}
            {p.status === "open" ? (
              <form className="report-decide" onSubmit={(e) => e.preventDefault()}>
                <label className="field">
                  <span>{parts(t("A word for whoever reported it {aside}"), { aside: <span className="quiet">{t("(or none)")}</span> })}</span>
                  <input name="note" maxLength={500} />
                </label>
                <div className="report-buttons">
                  {!p.gone && (
                    <button type="button" className="button small danger-button" disabled={busy === p.id} onClick={(e) => decide(p.id, "resolved", true, e.currentTarget.form!)}>
                      {t("Remove the message")}
                    </button>
                  )}
                  <button type="button" className="button small" disabled={busy === p.id} onClick={(e) => decide(p.id, "resolved", false, e.currentTarget.form!)}>
                    {t("Resolved")}
                  </button>
                  <button type="button" className="button small quiet-button" disabled={busy === p.id} onClick={(e) => decide(p.id, "dismissed", false, e.currentTarget.form!)}>
                    {t("Dismiss")}
                  </button>
                </div>
              </form>
            ) : (
              <p className="quiet">
                {outcome(t, p)} · {p.handledBy}
                {p.handledAt && <> · {dateTime(p.handledAt, local)}</>}
                {p.note && <> · “{p.note}”</>}
              </p>
            )}
          </li>
        ))}
      </ul>
      {hasMore && reports.length > 0 && (
        <p>
          <a className="button quiet" href={`/w/${slug}/reports?${handled ? "status=handled&" : ""}before=${reports[reports.length - 1].id}`}>
            {handled ? t("Earlier") : t("More")}
          </a>
        </p>
      )}
    </section>
  );
}

// What this person reported, and what became of each.
export function OwnReportList({ reports }: { reports: OwnReport[] }) {
  const t = useT();
  const local = useHydrated();
  return (
    <section className="panel reports">
      <h2>{t("What you reported")}</h2>
      {reports.length === 0 ? (
        <p>{t("You have reported nothing here. To report a message, open its three dots.")}</p>
      ) : (
        <ul className="record">
          {reports.map((p) => (
            <li key={p.id}>
              <time dateTime={p.at}>{dateTime(p.at, local)}</time>
              <span>
                <strong>{t(REPORT_KINDS[p.category] ?? p.category)}</strong>
                {p.reason && <> · {p.reason}</>} · {outcome(t, p)}
                {p.note && <> · “{p.note}”</>}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="quiet">{t("A report that was decided is kept for 180 days, then deleted with the copy of the message it held.")}</p>
    </section>
  );
}
