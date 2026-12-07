import { apiFetch } from "borgo-framework";
import { useState } from "react";
import type { Message } from "@/.borgo/api-types";
import { refused, useT } from "@/lib/i18n";

// A question with choices under the message that asks it: each choice a
// button that says how many chose it and whether you did.
export function PollView({
  base,
  message,
  meId,
  names,
  locked,
  mayClose,
}: {
  base: string;
  message: Message;
  meId: number;
  names: Map<number, string>;
  locked: boolean;
  mayClose: boolean;
}) {
  const t = useT();
  const [said, setSaid] = useState("");
  const poll = message.poll!;
  const options = poll.options ?? [];
  const voters = new Set(options.flatMap((o) => o.userIds ?? []));
  const most = Math.max(1, ...options.map((o) => (o.userIds ?? []).length));
  const done = poll.closed || locked;
  const post = async (path: string, body: unknown) => {
    try {
      const res = await apiFetch(`${base}/messages/${message.id}/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      setSaid(res.ok ? "" : ((await res.json().catch(() => null))?.error ?? t("that did not work")));
    } catch {
      setSaid(t("the connection dropped"));
    }
  };
  return (
    <div className="poll" role="group" aria-label={t("Choices")}>
      <ul>
        {options.map((o) => {
          const by = o.userIds ?? [];
          const mine = by.includes(meId);
          return (
            <li key={o.id}>
              <button
                type="button"
                className={mine ? "choice mine" : "choice"}
                aria-pressed={mine}
                disabled={done}
                onClick={() => post("vote", { optionId: o.id, on: !mine })}
                title={by.map((id) => names.get(id) ?? t("someone")).join(", ")}
              >
                <span className="bar" style={{ width: `${Math.round((by.length / most) * 100)}%` }} aria-hidden="true" />
                <span className="label">{o.label}</span>
                <span className="count">{by.length}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="quiet">
        {voters.size === 1 ? t("1 person chose") : t("{n} people chose", { n: voters.size })}
        {poll.multiple ? ` · ${t("more than one choice allowed")}` : ""}
        {poll.closed ? ` · ${t("closed")}` : ""}
        {!done && mayClose && (
          <>
            {" · "}
            <button type="button" className="ghost" onClick={() => post("close", {})}>
              {t("close it")}
            </button>
          </>
        )}
      </p>
      {said && (
        <p className="error" role="alert">
          {refused(t, said)}
        </p>
      )}
    </div>
  );
}
