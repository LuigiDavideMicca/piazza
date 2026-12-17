import { CsrfField } from "borgo-framework";
import type { CustomRole } from "@/.borgo/api-types";
import { ConfirmButton } from "@/components/bits";
import { refused, useT } from "@/lib/i18n";

// Roles a workspace names for itself: each a name and a set of things an
// admin does, from the one list every workspace has (access/roles.go). An
// owner defines them here and gives them from People; admins read them.
// The api decides what each may do, whatever this page shows.

// every capability a role may hold, in the api's order, as the page says it
export const CAPABILITY: Record<string, string> = {
  "open-public-room": "Open a public room",
  "open-private-room": "Open a private room",
  invite: "Invite people",
  pin: "Pin messages",
  "add-emoji": "Add emoji",
  "manage-integrations": "Keep the integrations: bots and webhooks, in rooms they read",
  "manage-groups": "Keep the groups called by one @name",
  "handle-reports": "Handle the reports, taking messages away only from rooms they read",
  "moderate-rooms": "Moderate every room they read",
  "see-statistics": "See the statistics",
  "read-record": "Read what was done here, without the names of private rooms they are not in",
};

type Data = { intent?: string; done?: string; error?: string; field?: string };

function Capabilities({ id, held }: { id: string; held: string[] }) {
  const t = useT();
  return (
    <fieldset className="capabilities">
      <legend className="quiet">{t("What it may do, besides what the person's role in the workspace gives")}</legend>
      {Object.keys(CAPABILITY).map((c) => (
        <label key={c} className="tick">
          <input type="checkbox" name="capabilities" value={c} defaultChecked={held.includes(c)} id={`${id}-${c}`} /> {t(CAPABILITY[c])}
        </label>
      ))}
    </fieldset>
  );
}

export function RolesPanel({ roles, owner, names, actionData }: { roles: CustomRole[]; owner: boolean; names: Map<number, string>; actionData?: Data }) {
  const t = useT();
  const wrong = (intent: string) => actionData?.intent === intent && actionData.error;
  const said = (intent: string) =>
    wrong(intent) ? (
      <p className="error" role="alert">
        {refused(t, actionData?.error ?? "")}
      </p>
    ) : null;
  return (
    <section className="panel" id="roles">
      <h2>{t("Roles of your own")}</h2>
      <p className="quiet">
        {t("A role is a name and some of the things an admin does: HR, Support lead. A member or an admin holds any number of them, given by an owner from People or by an owner's rule of the identity provider. A role only adds: it never does an owner's work, never names an admin, never opens a private room its holder is not in. A guest holds none.")}{" "}
        {!owner && t("The owner of the workspace decides these.")}
      </p>
      {roles.length === 0 && <p className="quiet">{t("No role of the workspace's own yet.")}</p>}
      <ul className="roles-list">
        {roles.map((r) => (
          <li key={r.id}>
            <details>
              <summary>
                <span className="role role-custom">{r.name}</span>{" "}
                <span className="quiet">
                  {(r.holders ?? []).length === 1 ? t("held by 1 person") : t("held by {n} people", { n: (r.holders ?? []).length })}
                </span>
              </summary>
              <p className="quiet">
                {(r.capabilities ?? []).length > 0 ? (r.capabilities ?? []).map((c) => t(CAPABILITY[c] ?? c)).join(" · ") : t("Nothing yet: only a name.")}
              </p>
              {(r.holders ?? []).length > 0 && (
                <p>
                  {(r.holders ?? [])
                    .map((id) => names.get(id) ?? "")
                    .filter(Boolean)
                    .join(", ")}
                </p>
              )}
              {owner && (
                <>
                  <form method="post" className="stack">
                    <CsrfField />
                    <input type="hidden" name="intent" value="role-edit" />
                    <input type="hidden" name="id" value={r.id} />
                    <label className="field">
                      <span>{t("Name")}</span>
                      <input name="name" defaultValue={r.name} maxLength={40} required />
                    </label>
                    <Capabilities id={`role-${r.id}`} held={r.capabilities ?? []} />
                    <button type="submit" className="button small">
                      {t("Save")}
                    </button>
                  </form>
                  <form method="post">
                    <CsrfField />
                    <input type="hidden" name="intent" value="role-remove" />
                    <input type="hidden" name="id" value={r.id} />
                    <ConfirmButton sure={t("yes, remove {name} from everybody who holds it", { name: r.name })}>{t("remove this role")}</ConfirmButton>
                  </form>
                </>
              )}
            </details>
          </li>
        ))}
      </ul>
      {said("role-edit")}
      {said("role-remove")}
      {owner && (
        <details className="together" open={Boolean(wrong("role-new")) || undefined}>
          <summary>{t("Name a role")}</summary>
          <form method="post" className="stack">
            <CsrfField />
            <input type="hidden" name="intent" value="role-new" />
            <label className={actionData?.intent === "role-new" && actionData.field === "name" ? "field bad" : "field"}>
              <span>{t("Name")}</span>
              <input name="name" placeholder={t("Support lead")} maxLength={40} required />
            </label>
            <Capabilities id="role-new" held={[]} />
            <button type="submit" className="button small">
              {t("Name the role")}
            </button>
          </form>
          {said("role-new")}
        </details>
      )}
      {actionData?.done === "roles" && <p role="status">{t("Saved.")}</p>}
    </section>
  );
}
