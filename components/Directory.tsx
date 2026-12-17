import { apiFetch, revalidate } from "borgo-framework";
import { useState } from "react";
import type { DirectoryPreview, DirectoryRule, DirectoryView, SCIMTokenMade } from "@/.borgo/api-types";
import { ConfirmButton, CopyField, Icon } from "@/components/bits";
import { useFrame } from "@/components/Shell";
import { dateTime, useHydrated } from "@/lib/format";
import { parts, refused, useT } from "@/lib/i18n";

// what a rule makes of the people of its group, in words
const MAKES: Record<string, string> = { admin: "admins", member: "members", guest: "guests", "": "nothing: it only opens rooms" };

// The identity provider and the workspace: the rules that turn its groups
// into a role and rooms, the owner's word that it decides who is in, and
// the tokens it speaks SCIM with. The api is api/directory.go; what each
// word means, piazza/directory.
export function Directory({ dir }: { dir: DirectoryView }) {
  const t = useT();
  const { view } = useFrame();
  const local = useHydrated();
  const owner = view.workspace.role === "owner";
  const base = `/api/w/${view.workspace.slug}/directory`;
  const rooms = (view.channels ?? []).filter((c) => (c.kind === "public" || c.kind === "private") && !c.archived);
  // the workspace's own roles a rule may give: an owner's rule only
  const customRoles = view.roles ?? [];
  const roleName = (id: number) => customRoles.find((r) => r.id === id)?.name ?? "";
  const [said, setSaid] = useState("");
  const [made, setMade] = useState<SCIMTokenMade | null>(null);
  const [preview, setPreview] = useState<DirectoryPreview | null>(null);

  const call = async (path: string, method: string, body?: unknown) => {
    try {
      const res = await apiFetch(path, {
        method,
        headers: body === undefined ? undefined : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      setSaid(res.ok ? "" : (data?.error ?? "that did not work"));
      if (res.ok && method !== "GET") revalidate();
      return res.ok ? data : null;
    } catch {
      setSaid("the connection dropped");
      return null;
    }
  };

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const f = new FormData(form);
    const chosen = f.getAll("room").map(Number);
    const roles = f.getAll("customRole").map(Number);
    const done = await call(`${base}/rules`, "PUT", { group: String(f.get("group") ?? ""), role: String(f.get("role") ?? ""), rooms: chosen, roles });
    if (done) form.reset();
  };

  const rule = (r: DirectoryRule) => (
    <li key={r.id}>
      <div>
        <strong className="group-name">{r.group}</strong>
        <p className="quiet">
          {t("makes its people {what}", { what: t(MAKES[r.role] ?? r.role) })}
          {(r.rooms ?? []).some((c) => c.opens) && (
            <> · {t("lets them into {rooms}", { rooms: (r.rooms ?? []).filter((c) => c.opens).map((c) => `#${c.name}`).join(", ") })}</>
          )}
          {(r.roles ?? []).length > 0 && <> · {t("gives them {roles}", { roles: (r.roles ?? []).map(roleName).filter(Boolean).join(", ") })}</>}
        </p>
        {/* a room archived, made private or out of the writer's reach since:
            the rule skips it when applied, and says so here */}
        {(r.rooms ?? []).some((c) => !c.opens) && (
          <p className="quiet">
            {t("no longer opens {rooms}: archived, made private, or out of reach of whoever wrote the rule. Save it again with the rooms it should open.", {
              rooms: (r.rooms ?? []).filter((c) => !c.opens).map((c) => `#${c.name}`).join(", "),
            })}
          </p>
        )}
      </div>
      {(owner || (r.role !== "admin" && (r.roles ?? []).length === 0)) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            call(`${base}/rules/${r.id}`, "DELETE");
          }}
        >
          <ConfirmButton sure={t("yes: take the rule away")}>{t("Remove")}</ConfirmButton>
        </form>
      )}
    </li>
  );

  return (
    <>
      <section className="panel directory" id="rules">
        <h2>{t("Who the identity provider lets in")}</h2>
        <p className="quiet">
          {t("A rule names a group of the identity provider, as the provider writes it: its people are let into this workspace with a role, and into rooms. A rule with no role only opens rooms to whoever is already in. Somebody in several groups holds the highest role among them. An owner's role is never the provider's to change.")}
        </p>
        {!dir.provider && !dir.scim && <p className="error">{t("This server signs nobody in through an identity provider and takes no SCIM: the rules below act on nobody until it does.")}</p>}
        {dir.provider && !dir.groupsClaim && (
          <p className="quiet">{t("This server reads no groups at sign-in: the rules act on what the provider says over SCIM.")}</p>
        )}
        {dir.provider && dir.groupsClaim && (
          <p className="quiet">{parts(t("At each sign-in through {provider}, the groups are read from the claim {claim}."), { provider: <strong>{dir.providerName}</strong>, claim: <code>{dir.groupsClaim}</code> })}</p>
        )}
        {dir.recheckHours > 0 && <p className="quiet">{t("Whoever came through the provider is signed out after {n} hours without coming back through it.", { n: dir.recheckHours })}</p>}
        {(dir.rules ?? []).length === 0 ? <p>{t("No rule yet.")}</p> : <ul className="later-list">{(dir.rules ?? []).map(rule)}</ul>}
        <form className="stack rule-form" onSubmit={save}>
          <label className="field">
            <span>{t("The group, as the provider names it")}</span>
            <input name="group" maxLength={256} required autoComplete="off" />
          </label>
          <label className="field">
            <span>{t("Its people are")}</span>
            <select name="role" defaultValue="member">
              {owner && <option value="admin">{t("admins")}</option>}
              <option value="member">{t("members")}</option>
              <option value="guest">{t("guests")}</option>
              <option value="">{t("nothing: it only opens rooms")}</option>
            </select>
          </label>
          {rooms.length > 0 && (
            <fieldset className="field checks rule-rooms">
              <legend>{t("And are let into")}</legend>
              {rooms.map((c) => (
                <label key={c.id}>
                  <input type="checkbox" name="room" value={c.id} /> {c.kind === "private" ? <Icon name="lock" size={13} /> : "#"}
                  {c.name}
                </label>
              ))}
            </fieldset>
          )}
          {owner && customRoles.length > 0 && (
            <fieldset className="field checks rule-rooms">
              <legend>{t("And are given the roles of the workspace")}</legend>
              {customRoles.map((r) => (
                <label key={r.id}>
                  <input type="checkbox" name="customRole" value={r.id} /> {r.name}
                </label>
              ))}
            </fieldset>
          )}
          <button type="submit" className="button small">
            {t("Save the rule")}
          </button>
        </form>
      </section>

      {owner && (
        <section className="panel directory" id="decides">
          <h2>{t("The provider decides who is in")}</h2>
          <p className="quiet">
            {t("Switched on, whoever the provider knows - signed in through it with their groups, or held over SCIM - and no rule lets in is put away, as an admin deactivates somebody: what they wrote stays, their rooms wait for them, their tokens of their own are withdrawn. The provider brings back whom it put away; whom an admin deactivated stays so. The last owner is never put away.")}
          </p>
          <p>
            <strong>{dir.decides ? t("It decides.") : t("It does not decide: people come and go as the admins say.")}</strong>
          </p>
          {dir.decides ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                call(`${base}/decides`, "PUT", { decides: false });
              }}
            >
              <button type="submit" className="button small quiet-button">
                {t("Switch it off")}
              </button>
            </form>
          ) : (
            <>
              <button type="button" className="button small quiet-button" onClick={async () => setPreview(await call(`${base}/preview`, "GET"))}>
                {t("See whom it would put away")}
              </button>
              {preview && (
                <div className="notice" role="status">
                  {preview.count === 0 ? (
                    <p>{t("Nobody: everybody the provider knows is let in by a rule.")}</p>
                  ) : (
                    <>
                      <p>{t("Switched on now, it would put away {n} people:", { n: preview.count })}</p>
                      <ul className="leaving">
                        {(preview.leaving ?? []).map((name) => (
                          <li key={name}>{name}</li>
                        ))}
                      </ul>
                    </>
                  )}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      call(`${base}/decides`, "PUT", { decides: true }).then((ok) => ok && setPreview(null));
                    }}
                  >
                    <ConfirmButton className="button small" sure={t("yes: the provider decides")}>
                      {t("Switch it on")}
                    </ConfirmButton>
                  </form>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {owner && (
        <section className="panel directory tokens" id="scim">
          <h2>{t("SCIM")}</h2>
          <p className="quiet">
            {t("With SCIM the provider tells this workspace who is in it as it changes: it makes people, changes them, deactivates them and keeps its groups as groups of the workspace. It never changes an account's address or password, and it does not pull in somebody of this server who is not in the workspace.")}
          </p>
          {!dir.scim ? (
            <p className="error">{t("SCIM is switched off on this server.")}</p>
          ) : (
            <>
              <p>{t("The provider holds {people} people and {groups} groups here.", { people: dir.people, groups: dir.groups })}</p>
              <div className="field">
                <span>{t("The address to give the provider")}</span>
                <CopyField value={dir.scimUrl} label={t("The address to give the provider")} />
              </div>
              {made && (
                <div className="notice" role="status">
                  <p>{t("The token is made. It is shown now and never again: only a fingerprint of it is kept.")}</p>
                  <CopyField value={made.secret} label={t("Its token")} />
                  <button type="button" className="ghost" onClick={() => setMade(null)}>
                    {t("I have kept it")}
                  </button>
                </div>
              )}
              {(dir.tokens ?? []).length === 0 ? (
                <p>{t("No SCIM token yet.")}</p>
              ) : (
                <ul className="later-list">
                  {(dir.tokens ?? []).map((token) => (
                    <li key={token.id}>
                      <div>
                        <strong>{t("Made by {name}", { name: token.createdBy || "-" })}</strong>
                        <p className="quiet">
                          {dateTime(token.createdAt, local)} · {token.lastUsed ? t("last used {when}", { when: dateTime(token.lastUsed, local) }) : t("never used")}
                        </p>
                      </div>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          call(`${base}/tokens/${token.id}`, "DELETE");
                        }}
                      >
                        <ConfirmButton sure={t("yes: it opens nothing from now")}>{t("Withdraw")}</ConfirmButton>
                      </form>
                    </li>
                  ))}
                </ul>
              )}
              <button
                type="button"
                className="button small"
                onClick={async () => {
                  const token = (await call(`${base}/tokens`, "POST")) as SCIMTokenMade | null;
                  if (token) setMade(token);
                }}
              >
                {t("Make a SCIM token")}
              </button>
            </>
          )}
        </section>
      )}

      {said && (
        <p className="error" role="alert">
          {refused(t, said)}
        </p>
      )}
    </>
  );
}
