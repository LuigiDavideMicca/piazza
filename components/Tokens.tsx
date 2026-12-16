import { apiFetch, revalidate } from "borgo-framework";
import { useState } from "react";
import type { PersonalToken, PersonalTokenMade, PersonalTokens as List } from "@/.borgo/api-types";
import { ConfirmButton, CopyField } from "@/components/bits";
import { useFrame } from "@/components/Shell";
import { dateTime, useHydrated } from "@/lib/format";
import { parts, refused, useT } from "@/lib/i18n";
import { REPO } from "@/lib/links";

// what else a token does, beside calling: listening, and where every route is written down
export function ApiWays({ slug }: { slug: string }) {
  const t = useT();
  return (
    <p className="quiet api-ways">
      {parts(
        t("A token can also listen: {stream} sends what happens in the rooms it reads, as it happens. Every route, and which of them a token reaches, is in {reference}; this server gives the same as {spec}."),
        {
          stream: <code>GET /api/w/{slug}/events</code>,
          reference: <a href={`${REPO}/blob/main/docs/api-reference.md`}>{t("the api's reference")}</a>,
          spec: <a href="/api/openapi.json">OpenAPI</a>,
        },
      )}
    </p>
  );
}

// what a token may do, in words
const MAY: Record<string, string> = { read: "reads", write: "writes" };

// A person's own tokens in this workspace, and - for an owner - everybody's.
export function PersonalTokens({ mine, everybody }: { mine: List; everybody: PersonalToken[] | null }) {
  const t = useT();
  const { view, me } = useFrame();
  const local = useHydrated();
  const base = `/api/w/${view.workspace.slug}/tokens`;
  const [made, setMade] = useState<PersonalTokenMade | null>(null);
  const [said, setSaid] = useState("");

  const call = async (path: string, method: string, body?: unknown) => {
    try {
      const res = await apiFetch(path, {
        method,
        headers: body === undefined ? undefined : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      setSaid(res.ok ? "" : (data?.error ?? "that did not work"));
      if (res.ok) revalidate();
      return res.ok ? data : null;
    } catch {
      setSaid("the connection dropped");
      return null;
    }
  };
  const make = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const f = new FormData(form);
    const scopes = ["read", "write"].filter((s) => f.get(s) === "on");
    const token = (await call(base, "POST", { name: String(f.get("name") ?? ""), scopes, days: Number(f.get("days")) || 0 })) as PersonalTokenMade | null;
    if (token) {
      setMade(token);
      form.reset();
    }
  };
  const row = (token: PersonalToken, whose: boolean) => (
    <li key={token.id}>
      <div>
        <strong>{token.name}</strong> {whose && <span className="quiet">@{token.username}</span>}
        <p className="quiet">
          {(token.scopes ?? []).map((s) => t(MAY[s] ?? s)).join(", ")} ·{" "}
          {token.expired ? t("ran out on {when}", { when: dateTime(token.expiresAt, local) }) : t("runs out on {when}", { when: dateTime(token.expiresAt, local) })} ·{" "}
          {token.lastUsed ? t("last used {when}", { when: dateTime(token.lastUsed, local) }) : t("never used")}
        </p>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          call(`${base}/${token.id}`, "DELETE");
        }}
      >
        <ConfirmButton sure={t("yes: it opens nothing from now")}>{t("Withdraw")}</ConfirmButton>
      </form>
    </li>
  );
  const others = (everybody ?? []).filter((token) => token.userId !== me.userId);

  return (
    <>
      <section className="panel tokens" id="tokens">
        <h2>{t("Your tokens")}</h2>
        <p className="quiet">
          {parts(
            t("A token lets a script of yours read and write in this workspace as you, by sending {header} to the same api this page uses. It opens the rooms you can read and nothing else: no settings, no people, no other workspace. Give it the least it needs and the shortest life that will do."),
            { header: <code>Authorization: Bearer</code> },
          )}
        </p>
        <ApiWays slug={view.workspace.slug} />
        {!mine.on && <p className="error">{t("Personal tokens are switched off on this server: the ones listed open nothing.")}</p>}
        {made && (
          <div className="notice" role="status">
            <p>{parts(t("{name} is made. It is shown now and never again: only a fingerprint of it is kept."), { name: <strong>{made.token.name}</strong> })}</p>
            <CopyField value={made.secret} label={t("Its token")} />
            <button type="button" className="ghost" onClick={() => setMade(null)}>
              {t("I have kept it")}
            </button>
          </div>
        )}
        {(mine.tokens ?? []).length === 0 ? <p>{t("You have no token here.")}</p> : <ul className="later-list">{(mine.tokens ?? []).map((token) => row(token, false))}</ul>}
        {mine.on && (
          <form className="stack inline token-form" onSubmit={make}>
            <label className="field">
              <span>{t("What it is for")}</span>
              <input name="name" maxLength={60} required />
            </label>
            <fieldset className="field checks">
              <legend>{t("It may")}</legend>
              <label>
                <input type="checkbox" name="read" defaultChecked /> {t("read")}
              </label>
              <label>
                <input type="checkbox" name="write" /> {t("write")}
              </label>
            </fieldset>
            <label className="field">
              <span>{t("It lasts")}</span>
              <select name="days" defaultValue={30}>
                {[7, 30, 90, 180, 365].map((d) => (
                  <option key={d} value={d}>
                    {d === 365 ? t("a year") : t("{n} days", { n: d })}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="button small">
              {t("Make a token")}
            </button>
          </form>
        )}
        {said && (
          <p className="error" role="alert">
            {refused(t, said)}
          </p>
        )}
      </section>
      {everybody && (
        <section className="panel tokens">
          <h2>{t("Everybody's tokens")}</h2>
          <p className="quiet">{t("As an owner you see the tokens people made here, never the tokens themselves, and can withdraw any of them. Making, withdrawing and each day's first use are in the security log.")}</p>
          {others.length === 0 ? <p>{t("Nobody else has a token here.")}</p> : <ul className="later-list">{others.map((token) => row(token, true))}</ul>}
        </section>
      )}
    </>
  );
}
