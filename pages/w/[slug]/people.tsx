import { CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import type { FormEvent } from "react";
import type { AwayMember, Channel, CustomRole, Invite, Person } from "@/.borgo/api-types";
import { ConfirmButton, CopyField, Icon, Tile } from "@/components/bits";
import { useFrame } from "@/components/Shell";
import { ROLES, dateTime, useHydrated } from "@/lib/format";
import { titled } from "@/lib/head";
import { parts, refused, useT } from "@/lib/i18n";
import { fields, frame, instanceOf, refusal } from "@/lib/server";

export const head = titled(({ t }) => t("People"), { in: "workspace" });

const rank = (role: string) => ROLES.length - ROLES.indexOf(role as (typeof ROLES)[number]);

// what the list shows: everybody, the members, the guests, or - for the
// admins, who bring them back - whoever is away
const SHOWS = ["everyone", "members", "guests", "away"] as const;
type Show = (typeof SHOWS)[number];

export async function loader(context: LoaderContext) {
  const { view } = await frame(context);
  const workspace = { params: { workspace: context.params.slug } };
  const admin = rank(view.workspace.role) >= rank("admin");
  let invites: Invite[] = [];
  let mail = false;
  // whoever the workspace lets invite: its admins, or every member
  const [list, instance, away] = await Promise.all([
    view.can.invite ? context.api("GET /api/w/{workspace}/invites", workspace) : null,
    view.can.invite ? instanceOf(context) : null,
    admin ? context.api("GET /api/w/{workspace}/members/away", workspace) : null,
  ]);
  invites = list?.invites ?? [];
  mail = instance?.mail ?? false;
  const asked = new URL(context.request.url).searchParams.get("show") as Show;
  const show: Show = SHOWS.includes(asked) && (asked !== "away" || admin) ? asked : "everyone";
  return { invites, mail, away: away?.people ?? [], show, origin: new URL(context.request.url).origin };
}

// A last day is a day: the page sends the end of it in the browser's own
// zone. Without javascript the field arrives alone, and the day ends in UTC
function untilOf(field: (name: string) => string): string | null {
  const at = field("until") || (field("day") ? `${field("day")}T23:59:59Z` : "");
  if (!at) return null;
  const when = new Date(at);
  return Number.isNaN(when.getTime()) ? null : when.toISOString();
}

export async function action(context: ActionContext) {
  const { api, params, session } = context;
  const field = await fields(context);
  const workspace = params.slug;
  const here = `/w/${workspace}/people`;
  const rooms = () => field.all("rooms").map(Number).filter(Boolean);
  const role = () => (field("role") || "member") as "admin" | "member" | "guest";
  try {
    switch (field("intent")) {
      case "dm": {
        const channel = await api("POST /api/w/{workspace}/dms", { params: { workspace }, body: { userId: Number(field("userId")) } });
        return redirect(`/w/${workspace}/c/${channel.id}`);
      }
      case "group": {
        const userIds = field.all("userIds").map(Number).filter(Boolean);
        if (userIds.length < 2) return { error: "pick at least two people: with one, write to them from their row" };
        const channel = await api("POST /api/w/{workspace}/dms", { params: { workspace }, body: { userId: 0, userIds } });
        return redirect(`/w/${workspace}/c/${channel.id}`);
      }
      case "team":
        await api("POST /api/w/{workspace}/groups", {
          params: { workspace },
          body: { handle: field("handle"), name: field("name"), userIds: field.all("userIds").map(Number).filter(Boolean) },
        });
        return redirect(here);
      case "team-people":
        await api("PUT /api/w/{workspace}/groups/{id}", {
          params: { workspace, id: field("id") },
          body: { handle: "", name: field("name"), userIds: field.all("userIds").map(Number).filter(Boolean) },
        });
        return redirect(here);
      case "team-remove":
        await api("DELETE /api/w/{workspace}/groups/{id}", { params: { workspace, id: field("id") } });
        return redirect(here);
      case "invite": {
        const invite = await api("POST /api/w/{workspace}/invites", {
          params: { workspace },
          body: { role: role(), email: field("email"), until: untilOf(field), rooms: rooms() },
        });
        return { intent: "invite", fresh: invite.token, sentTo: invite.sent ? invite.email : "" };
      }
      case "link": {
        const invite = await api("POST /api/w/{workspace}/invites", {
          params: { workspace },
          body: { role: role(), maxUses: Number(field("maxUses")) || 0, days: Number(field("days")) || 0, until: untilOf(field), rooms: rooms() },
        });
        return { intent: "link", fresh: invite.token, uses: invite.maxUses, expiresAt: invite.expiresAt };
      }
      case "bulk": {
        const written = await api("POST /api/w/{workspace}/invites/bulk", {
          params: { workspace },
          body: { emails: [field("emails")], role: role(), until: untilOf(field), rooms: rooms() },
        });
        return { intent: "bulk", written: (written.invites ?? []).map((i) => ({ email: i.email, token: i.token, sent: i.sent })) };
      }
      case "revoke":
        await api("POST /api/w/{workspace}/invites/{id}/revoke", { params: { workspace, id: field("id") } });
        return redirect(here);
      case "role":
        await api("POST /api/w/{workspace}/members/role", {
          params: { workspace },
          body: { username: field("username"), role: field("role") as (typeof ROLES)[number] },
        });
        return redirect(here);
      case "remove": {
        const user = field("userId");
        await api("DELETE /api/w/{workspace}/members/{user}", { params: { workspace, user } });
        return redirect(Number(user) === session?.userId ? "/app" : here);
      }
      case "deactivate":
        await api("POST /api/w/{workspace}/members/{user}/deactivate", { params: { workspace, user: field("userId") } });
        return redirect(here);
      case "reactivate":
        await api("POST /api/w/{workspace}/members/{user}/reactivate", { params: { workspace, user: field("userId") }, body: { until: untilOf(field) } });
        return redirect(`${here}?show=away`);
      case "claim": {
        // an invite that hands what an import kept for somebody to whoever accepts it
        const invite = await api("POST /api/w/{workspace}/members/{user}/claim", { params: { workspace, user: field("userId") }, body: { email: field("email") } });
        return { intent: "claim", claimFor: Number(field("userId")), token: invite.sent ? "" : invite.token, sentTo: invite.sent ? invite.email : "" };
      }
      case "roles":
        // the whole set at once: what is ticked is held, what is not is taken away
        await api("PUT /api/w/{workspace}/members/{user}/roles", {
          params: { workspace, user: field("userId") },
          body: { roleIds: field.all("roleIds").map(Number).filter(Boolean) },
        });
        return redirect(here);
      case "until":
        await api("PUT /api/w/{workspace}/members/{user}/until", {
          params: { workspace, user: field("userId") },
          body: { until: field("clear") ? null : untilOf(field) },
        });
        return redirect(here);
    }
  } catch (error) {
    return { intent: field("intent"), ...refusal(error, "that did not work") };
  }
  return { error: "unknown action" };
}

type Written = { email: string; token: string; sent: boolean };
type Data = { intent?: string; error?: string; field?: string; fresh?: string; sentTo?: string; uses?: number; expiresAt?: string; written?: Written[]; claimFor?: number; token?: string };

// the end of the day the field holds, in this browser's zone, into the
// hidden field the action reads first
function endOfDay(e: FormEvent<HTMLFormElement>) {
  const day = e.currentTarget.elements.namedItem("day") as HTMLInputElement | null;
  const until = e.currentTarget.elements.namedItem("until") as HTMLInputElement | null;
  if (day && until) until.value = day.value ? new Date(`${day.value}T23:59:59`).toISOString() : "";
}

// a day as the date field writes it, a day from now
const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

function LastDay({ label }: { label: string }) {
  return (
    <label className="field narrow">
      <span>{label}</span>
      <input type="hidden" name="until" />
      <input type="date" name="day" min={tomorrow()} />
    </label>
  );
}

function RolePick({ grantable }: { grantable: readonly string[] }) {
  const t = useT();
  return (
    <label className="field narrow">
      <span>{t("They join as")}</span>
      <select name="role" defaultValue="member">
        {grantable
          .filter((r) => r !== "owner")
          .map((r) => (
            <option key={r} value={r}>
              {t(r)}
            </option>
          ))}
      </select>
    </label>
  );
}

// the rooms an invite may name: the public ones, and for an admin the
// private ones they are in. The api asks again
function RoomPick({ rooms }: { rooms: Channel[] }) {
  const t = useT();
  if (rooms.length === 0) return null;
  return (
    <details className="together room-pick">
      <summary>{t("Rooms to land in")}</summary>
      <fieldset>
        <legend className="quiet">{t("Besides the rooms every newcomer starts in. A guest lands only in these.")}</legend>
        {rooms.map((c) => (
          <label key={c.id} className="tick">
            <input type="checkbox" name="rooms" value={c.id} /> {c.kind === "private" ? <Icon name="lock" size={13} /> : "#"}
            {c.name}
          </label>
        ))}
      </fieldset>
    </details>
  );
}

export default function People({
  invites,
  mail,
  away,
  show,
  origin,
  actionData,
}: {
  invites: Invite[];
  mail: boolean;
  away: AwayMember[];
  show: Show;
  origin: string;
  actionData?: Data;
}) {
  const t = useT();
  const local = useHydrated();
  const { view, me } = useFrame();
  const mine = view.workspace.role;
  const admin = rank(mine) >= rank("admin");
  const owner = mine === "owner";
  // a role of the workspace's own may keep its groups
  const keepsGroups = admin || view.can.manageGroups;
  const roles = view.roles ?? [];
  const members = view.members ?? [];
  const online = new Set(view.online ?? []);
  // what this person may hand out: an admin stops below their own rank
  const grantable = ROLES.filter((r) => owner || rank(r) < rank("admin"));
  const link = (token: string) => `${origin}/invite/${token}`;
  const slug = view.workspace.slug;
  const nameable = (view.channels ?? []).filter((c) => !c.archived && (c.kind === "public" || (c.kind === "private" && admin)));
  const shown = members.filter((m) => (show === "members" ? m.role !== "guest" : show === "guests" ? m.role === "guest" : true));
  const counts: Record<Show, number> = {
    everyone: members.length,
    members: members.filter((m) => m.role !== "guest").length,
    guests: members.filter((m) => m.role === "guest").length,
    away: away.length,
  };
  const tabName: Record<Show, string> = { everyone: t("Everyone"), members: t("Members"), guests: t("Guests"), away: t("Deactivated") };
  const errorFor = (intent: string) =>
    actionData?.error && actionData.intent === intent ? (
      <p className="error" role="alert">
        {refused(t, actionData.error)}
      </p>
    ) : null;
  const inviteForms = ["invite", "link", "bulk"];

  return (
    <>
      <main className="page">
        <h1>{t("People")}</h1>
        {actionData?.error && !inviteForms.includes(actionData.intent ?? "") && (
          <p className="error" role="alert">
            {refused(t, actionData.error)}
          </p>
        )}
        {members.length > 2 && mine !== "guest" && (
          <details className="together">
            <summary>{t("Write to several people at once")}</summary>
            <form method="post">
              <CsrfField />
              <input type="hidden" name="intent" value="group" />
              <fieldset>
                <legend>{t("A conversation between you and up to eight others. The same people always find the same one.")}</legend>
                {members
                  .filter((m) => m.id !== me.userId)
                  .map((m) => (
                    <label key={m.id} className="tick">
                      <input type="checkbox" name="userIds" value={m.id} /> {m.displayName} <span className="quiet">@{m.username}</span>
                    </label>
                  ))}
              </fieldset>
              <button type="submit">{t("Open the conversation")}</button>
            </form>
          </details>
        )}
        {mine !== "guest" && (
          <nav className="tabs people-tabs" aria-label={t("Whom to show")}>
            {SHOWS.filter((s) => s !== "away" || admin).map((s) => (
              <a key={s} href={s === "everyone" ? `/w/${slug}/people` : `/w/${slug}/people?show=${s}`} className={show === s ? "on" : undefined} aria-current={show === s ? "page" : undefined}>
                {tabName[s]} <span className="quiet">{counts[s]}</span>
              </a>
            ))}
          </nav>
        )}
        {show === "away" ? (
          <AwayList away={away} owner={owner} local={local} actionData={actionData} origin={origin} />
        ) : (
          <ul className="roster">
            {shown.map((m) => (
              <MemberRow key={m.id} m={m} self={m.id === me.userId} admin={admin} owner={owner} grantable={grantable} roles={roles} online={m.id === me.userId || online.has(m.id)} local={local} />
            ))}
            {shown.length === 0 && <li className="quiet">{show === "guests" ? t("No guests.") : t("Nobody.")}</li>}
          </ul>
        )}
        {((view.groups ?? []).length > 0 || keepsGroups) && (
          <section className="panel teams">
            <h2>{t("Groups")}</h2>
            <p className="quiet">{parts(t("A name for several people: {handle} in a message names each of them who reads that room."), { handle: <code>@handle</code> })}</p>
            <ul className="teams-list">
              {(view.groups ?? []).map((g) => {
                const inside = new Set(g.userIds ?? []);
                return (
                  <li key={g.id}>
                    <details>
                      <summary>
                        <strong>@{g.handle}</strong> · {g.name} <span className="quiet">({inside.size})</span>
                      </summary>
                      {keepsGroups ? (
                        <form method="post" className="stack">
                          <CsrfField />
                          <input type="hidden" name="intent" value="team-people" />
                          <input type="hidden" name="id" value={g.id} />
                          <label className="field">
                            <span>{t("Name")}</span>
                            <input name="name" defaultValue={g.name} maxLength={60} required />
                          </label>
                          <fieldset>
                            <legend>{t("Who is in it")}</legend>
                            {members.map((m) => (
                              <label key={m.id} className="tick">
                                <input type="checkbox" name="userIds" value={m.id} defaultChecked={inside.has(m.id)} /> {m.displayName}
                              </label>
                            ))}
                          </fieldset>
                          <button type="submit" className="button small">
                            {t("Save")}
                          </button>
                        </form>
                      ) : (
                        <p>
                          {members
                            .filter((m) => inside.has(m.id))
                            .map((m) => m.displayName)
                            .join(", ") || t("nobody yet")}
                        </p>
                      )}
                      {keepsGroups && (
                        <form method="post">
                          <CsrfField />
                          <input type="hidden" name="intent" value="team-remove" />
                          <input type="hidden" name="id" value={g.id} />
                          <ConfirmButton sure={t("yes, remove {name}", { name: `@${g.handle}` })}>{t("remove this group")}</ConfirmButton>
                        </form>
                      )}
                    </details>
                  </li>
                );
              })}
            </ul>
            {keepsGroups && (
              <details className="together">
                <summary>{t("Make a group")}</summary>
                <form method="post" className="stack">
                  <CsrfField />
                  <input type="hidden" name="intent" value="team" />
                  <label className="field">
                    <span>{t("Handle, as it is typed after @")}</span>
                    <input name="handle" placeholder={t("strings")} maxLength={31} pattern="[a-z0-9][a-z0-9._\-]{1,30}" required />
                  </label>
                  <label className="field">
                    <span>{t("Name")}</span>
                    <input name="name" placeholder={t("The strings")} maxLength={60} required />
                  </label>
                  <fieldset>
                    <legend>{t("Who is in it")}</legend>
                    {members.map((m) => (
                      <label key={m.id} className="tick">
                        <input type="checkbox" name="userIds" value={m.id} /> {m.displayName}
                      </label>
                    ))}
                  </fieldset>
                  <button type="submit" className="button small">
                    {t("Make the group")}
                  </button>
                </form>
              </details>
            )}
          </section>
        )}
        <details className="legend">
          <summary>{t("What each role may do")}</summary>
          <dl>
            <dt>
              <span className="role role-owner">{t("owner")}</span>
            </dt>
            <dd>{t("Does everything an admin does, and also names owners and admins, changes or removes them, invites admins, renames, exports and closes the workspace.")}</dd>
            <dt>
              <span className="role role-admin">{t("admin")}</span>
            </dt>
            <dd>{t("Invites members and guests, changes their roles and removes them, opens private rooms, adds people to rooms and removes them, archives rooms, deletes any message in a room.")}</dd>
            <dt>
              <span className="role">{t("member")}</span>
            </dt>
            <dd>{t("Reads and writes in every public room, opens public rooms, pins messages, talks to anybody face to face.")}</dd>
            <dt>
              <span className="role role-guest">{t("guest")}</span>
            </dt>
            <dd>{t("Sees only the rooms they were added to, and the people in them. Does not open rooms or conversations.")}</dd>
          </dl>
          <p className="quiet">{t("An owner can move some of these between the members and the admins, from the workspace settings.")}</p>
          <p className="quiet">{t("An owner can also name roles of the workspace's own, each a set of things an admin does, and give them to members and admins. A role adds, and never reaches an owner's work or a private room its holder is not in. A room may have moderators of its own, named by an admin, who keep that room in order.")}</p>
          <p className="quiet">{t("Deactivating somebody closes the workspace to them at once and keeps everything they wrote, under their name; bringing them back gives them their rooms again. Removing them lets go of their rooms too.")}</p>
        </details>

        {view.can.invite && (
          <section className="panel invite-panel">
            <h2>{t("Invite somebody")}</h2>
            <p className="quiet">
              {t("A link opens the door once, for a week.")} {mail ? t("Write an address and it is sent there; leave it empty and send the link yourself.") : t("Send it however you like.")}
            </p>
            {errorFor("invite")}
            <form method="post" className="stack inline" onSubmit={endOfDay}>
              <CsrfField />
              <input type="hidden" name="intent" value="invite" />
              {mail && (
                <label className={actionData?.field === "email" && actionData.intent === "invite" ? "field bad grow" : "field grow"}>
                  <span>{t("Their email (optional)")}</span>
                  <input name="email" type="email" placeholder="ada@example.com" maxLength={254} />
                </label>
              )}
              <RolePick grantable={grantable} />
              <LastDay label={t("A guest's last day (optional)")} />
              <RoomPick rooms={nameable} />
              <button type="submit" className="button">
                {mail ? t("Invite") : t("Write an invite")}
              </button>
            </form>
            {actionData?.fresh && actionData.intent === "invite" && (
              <div className="fresh-invite" role="status">
                <span>
                  {actionData.sentTo ? (
                    <>
                      <Icon name="check" size={16} /> {t("Sent to {email}. The same link, if you want to pass it on yourself:", { email: actionData.sentTo })}
                    </>
                  ) : (
                    t("Copy this link and send it. It is shown this once:")
                  )}
                </span>
                <CopyField value={link(actionData.fresh)} label={t("Invite link")} />
              </div>
            )}

            <details className="together invite-more" open={actionData?.intent === "link"}>
              <summary>{t("A link for many people")}</summary>
              <p className="quiet">{t("One link that lets in up to {most} people, for up to {days} days. Anybody holding it walks in: post it where only the people you mean will read it.", { most: "500", days: "30" })}</p>
              {errorFor("link")}
              <form method="post" className="stack inline" onSubmit={endOfDay}>
                <CsrfField />
                <input type="hidden" name="intent" value="link" />
                <RolePick grantable={grantable} />
                <label className={actionData?.field === "maxUses" ? "field narrow bad" : "field narrow"}>
                  <span>{t("How many people")}</span>
                  <input name="maxUses" type="number" inputMode="numeric" min={2} max={500} defaultValue={25} required />
                </label>
                <label className={actionData?.field === "days" ? "field narrow bad" : "field narrow"}>
                  <span>{t("Open for days")}</span>
                  <input name="days" type="number" inputMode="numeric" min={1} max={30} defaultValue={7} required />
                </label>
                <LastDay label={t("A guest's last day (optional)")} />
                <RoomPick rooms={nameable} />
                <button type="submit" className="button">
                  {t("Write the link")}
                </button>
              </form>
              {actionData?.fresh && actionData.intent === "link" && (
                <div className="fresh-invite" role="status">
                  <span>{t("Copy this link and pass it on. It lets in {count} people until {date}, and is shown this once:", { count: String(actionData.uses ?? 0), date: dateTime(actionData.expiresAt ?? "", local) })}</span>
                  <CopyField value={link(actionData.fresh)} label={t("Invite link")} />
                </div>
              )}
            </details>

            <details className="together invite-more" open={actionData?.intent === "bulk"}>
              <summary>{t("Invite many people by email")}</summary>
              <p className="quiet">
                {mail
                  ? t("Up to 100 addresses, one per line or separated by commas. Each gets a link of its own, by mail, for one person and a week.")
                  : t("Up to 100 addresses, one per line or separated by commas. Each gets a link of its own, for one person and a week. This server sends no mail: the links are shown once, for you to pass on.")}
              </p>
              {errorFor("bulk")}
              <form method="post" className="stack" onSubmit={endOfDay}>
                <CsrfField />
                <input type="hidden" name="intent" value="bulk" />
                <label className={actionData?.field === "emails" ? "field bad" : "field"}>
                  <span>{t("Addresses")}</span>
                  <textarea name="emails" rows={5} required placeholder={"ada@example.com\nlinus@example.com"} />
                </label>
                <div className="stack inline">
                  <RolePick grantable={grantable} />
                  <LastDay label={t("A guest's last day (optional)")} />
                </div>
                <RoomPick rooms={nameable} />
                <button type="submit" className="button">
                  {t("Invite them")}
                </button>
              </form>
              {actionData?.written && (
                <div className="fresh-invite" role="status">
                  {actionData.written.every((w) => w.sent) ? (
                    <span>
                      <Icon name="check" size={16} /> {t("Sent to {count} addresses.", { count: String(actionData.written.length) })}
                    </span>
                  ) : (
                    <>
                      <span>{t("A link for each address. They are shown this once:")}</span>
                      <ul className="written">
                        {actionData.written.map((w) => (
                          <li key={w.email}>
                            <span className="quiet">{w.email}</span>
                            {w.token ? <CopyField value={link(w.token)} label={t("Invite link for {email}", { email: w.email })} /> : <span>{t("sent")}</span>}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}
            </details>

            {invites.length > 0 && (
              <>
                <h3>{t("Waiting to be used")}</h3>
                <ul className="invites">
                  {invites.map((i) => (
                    <li key={i.id}>
                      <span className={`role role-${i.role}`}>{t(i.role)}</span>
                      {i.token ? (
                        <CopyField value={link(i.token)} label={t("Invite link")} />
                      ) : (
                        <span className="invite-what">{i.maxUses > 1 ? t("a link for {count} people", { count: String(i.maxUses) }) : i.email || t("a link for one person")}</span>
                      )}
                      <span className="quiet">
                        {i.email && i.token
                          ? t("for {email}, by {name}, until {date}", { email: i.email, name: i.createdBy, date: dateTime(i.expiresAt, local) })
                          : t("by {name}, until {date}", { name: i.createdBy, date: dateTime(i.expiresAt, local) })}
                        {i.maxUses > 1 && <> · {t("used {uses} of {most}", { uses: String(i.uses), most: String(i.maxUses) })}</>}
                        {i.until && <> · {t("guests until {date}", { date: dateTime(i.until, local) })}</>}
                        {(i.rooms ?? []).length > 0 && <> · {t("into {rooms}", { rooms: (i.rooms ?? []).join(", ") })}</>}
                        {(i.usedBy ?? []).length > 0 && (
                          <>
                            {" · "}
                            {t("used by {names}", {
                              names: (i.usedBy ?? [])
                                .slice(0, 5)
                                .map((u) => u.name)
                                .join(", ")
                                .concat((i.usedBy ?? []).length > 5 ? "…" : ""),
                            })}
                          </>
                        )}
                      </span>
                      <form method="post">
                        <CsrfField />
                        <input type="hidden" name="intent" value="revoke" />
                        <input type="hidden" name="id" value={i.id} />
                        <button type="submit" className="ghost danger">
                          {t("revoke")}
                        </button>
                      </form>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}
      </main>
    </>
  );
}

function MemberRow({
  m,
  self,
  admin,
  owner,
  grantable,
  roles,
  online,
  local,
}: {
  m: Person;
  self: boolean;
  admin: boolean;
  owner: boolean;
  grantable: readonly string[];
  roles: CustomRole[];
  online: boolean;
  local: boolean;
}) {
  const t = useT();
  const mayChange = admin && !self && (owner || rank(m.role) < rank("admin"));
  const held = roles.filter((r) => (r.holders ?? []).includes(m.id));
  return (
    <li>
      <Tile id={m.id} name={m.displayName} src={m.avatar} online={online} />
      <div className="who">
        <strong>
          {m.displayName}
          {self && <span className="quiet"> {t("(you)")}</span>}
        </strong>
        <span className="quiet">
          @{m.username}
          {(m.statusEmoji || m.statusText) && ` · ${m.statusEmoji} ${m.statusText}`}
        </span>
        {m.role === "guest" && m.until && <span className="until">{t("guest until {date}", { date: dateTime(m.until, local) })}</span>}
        {held.length > 0 && (
          <span className="custom-roles">
            {held.map((r) => (
              <span key={r.id} className="role role-custom">
                {r.name}
              </span>
            ))}
          </span>
        )}
      </div>
      {mayChange ? (
        <form method="post" className="role-form">
          <CsrfField />
          <input type="hidden" name="intent" value="role" />
          <input type="hidden" name="username" value={m.username} />
          <select name="role" defaultValue={m.role} aria-label={t("Role of {name}", { name: m.displayName })}>
            {grantable.map((r) => (
              <option key={r} value={r}>
                {t(r)}
              </option>
            ))}
          </select>
          <button type="submit" className="ghost">
            {t("set")}
          </button>
        </form>
      ) : (
        <span className={`role role-${m.role}`}>{t(m.role)}</span>
      )}
      {(mayChange || self) && (
        <form method="post">
          <CsrfField />
          <input type="hidden" name="intent" value="remove" />
          <input type="hidden" name="userId" value={m.id} />
          <ConfirmButton sure={self ? t("yes, leave the workspace") : t("yes, remove {name}", { name: m.displayName })}>{self ? t("leave") : t("remove")}</ConfirmButton>
        </form>
      )}
      {mayChange && (
        <form method="post">
          <CsrfField />
          <input type="hidden" name="intent" value="deactivate" />
          <input type="hidden" name="userId" value={m.id} />
          <ConfirmButton sure={t("yes, deactivate {name}", { name: m.displayName })}>{t("deactivate")}</ConfirmButton>
        </form>
      )}
      {owner && m.role !== "guest" && roles.length > 0 && (
        // an owner gives the workspace's own roles; a guest holds none
        <details className="member-roles">
          <summary>{t("roles of the workspace")}</summary>
          <form method="post" className="stack">
            <CsrfField />
            <input type="hidden" name="intent" value="roles" />
            <input type="hidden" name="userId" value={m.id} />
            <fieldset>
              <legend className="quiet">{t("Roles of {name}", { name: m.displayName })}</legend>
              {roles.map((r) => (
                <label key={r.id} className="tick">
                  <input type="checkbox" name="roleIds" value={r.id} defaultChecked={(r.holders ?? []).includes(m.id)} /> {r.name}
                  {(r.byDirectory ?? []).includes(m.id) && <span className="quiet"> · {t("given by the identity provider")}</span>}
                </label>
              ))}
            </fieldset>
            <button type="submit" className="button small">
              {t("Save")}
            </button>
          </form>
        </details>
      )}
      {mayChange && m.role === "guest" && (
        <details className="last-day">
          <summary>{m.until ? t("change the last day") : t("set a last day")}</summary>
          <form method="post" className="stack inline" onSubmit={endOfDay}>
            <CsrfField />
            <input type="hidden" name="intent" value="until" />
            <input type="hidden" name="userId" value={m.id} />
            <LastDay label={t("Last day")} />
            <button type="submit" className="button small">
              {t("Save")}
            </button>
            {m.until && (
              <button type="submit" name="clear" value="1" className="ghost">
                {t("no last day")}
              </button>
            )}
          </form>
        </details>
      )}
    </li>
  );
}

function AwayList({ away, owner, local, actionData, origin }: { away: AwayMember[]; owner: boolean; local: boolean; actionData?: Data; origin: string }) {
  const t = useT();
  if (away.length === 0) return <p className="quiet away-none">{t("Nobody is deactivated. Whoever is, keeps what they wrote, and can be brought back from here.")}</p>;
  return (
    <ul className="roster away-list">
      {away.map((p) => {
        const mayBring = owner || rank(p.role) < rank("admin");
        return (
          <li key={p.id}>
            <Tile id={p.id} name={p.displayName} src={p.avatar} />
            <div className="who">
              <strong>{p.displayName}</strong>
              <span className="quiet">@{p.username}</span>
              <span className="until">
                {p.why === "unclaimed"
                  ? p.claimEmail
                    ? t("brought in by an import, not claimed yet - {email}", { email: p.claimEmail })
                    : t("brought in by an import, not claimed yet")
                  : p.why === "expired"
                  ? t("guest, last day {date}", { date: dateTime(p.until ?? p.since, local) })
                  : p.by
                    ? t("deactivated by {name}, {date}", { name: p.by, date: dateTime(p.since, local) })
                    : t("deactivated, {date}", { date: dateTime(p.since, local) })}
              </span>
            </div>
            <span className={`role role-${p.role}`}>{t(p.role)}</span>
            {mayBring && p.why === "unclaimed" && (
              <form method="post" className="stack inline">
                <CsrfField />
                <input type="hidden" name="intent" value="claim" />
                <input type="hidden" name="userId" value={p.id} />
                <input type="hidden" name="email" value={p.claimEmail} />
                <button type="submit" className="button small">
                  {t("invite to claim")}
                </button>
              </form>
            )}
            {actionData?.intent === "claim" && actionData.claimFor === p.id && (
              <div className="claim-link" role="status">
                {actionData.token ? (
                  <CopyField value={`${origin}/invite/${actionData.token}`} label={t("The link that hands it over: it works once, for a week")} />
                ) : (
                  <span className="saved" role="status">{t("Sent to {email}.", { email: actionData.sentTo ?? "" })}</span>
                )}
              </div>
            )}
            {mayBring && p.why !== "unclaimed" && (
              <form method="post" className="stack inline" onSubmit={endOfDay}>
                <CsrfField />
                <input type="hidden" name="intent" value="reactivate" />
                <input type="hidden" name="userId" value={p.id} />
                {p.role === "guest" && <LastDay label={t("New last day (optional)")} />}
                <button type="submit" className="button small">
                  {t("bring back")}
                </button>
              </form>
            )}
            {mayBring && (
              <form method="post">
                <CsrfField />
                <input type="hidden" name="intent" value="remove" />
                <input type="hidden" name="userId" value={p.id} />
                <ConfirmButton sure={t("yes, remove {name}", { name: p.displayName })}>{t("remove")}</ConfirmButton>
              </form>
            )}
          </li>
        );
      })}
    </ul>
  );
}
