// What axe-core finds against WCAG 2.1, levels A and AA, on the pages and
// the layers piazza has, for e2e/a11y.e2e.ts (a desk) and
// e2e/phone-a11y.e2e.ts (the phone a release is checked on). Both tests
// carry the tag @axe: CI runs them in a step of their own
// (bunx playwright test --grep @axe), and the suite's own step leaves them out.
//
// Zero violations is the bar. A rule is switched off only here, with the
// reason written beside it, and only for the part of a page it is wrong about.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { BASE, api, png, uploadFile, workspace, type Person } from "./kit";

export const WCAG_21_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

// Parts of a page axe is told to leave alone, each with why:
const EXCLUDED: string[] = [];

export type Theme = "light" | "dark";

// the theme a test is seen in: borgo's cookie for whoever is signed out, and
// the account's own look for whoever is signed in (lib/look.ts)
export async function paint(person: Pick<Person, "context">, theme: Theme, signedIn: boolean) {
  await person.context.addCookies([{ name: "borgo_theme", value: theme, url: BASE }]);
  if (signedIn) await api(person, "PUT", "/api/profile/look", { theme, density: "comfortable", contrast: "system" });
}

export type Found = { state: string; count: number; lines: string[] };

// axe over the page as it is now; what it finds is kept, and reported softly
// so that one run lists every state that fails, not only the first
export async function audit(page: Page, state: string, found: Found[]) {
  // what is still being drawn - a font, a transition - is not what a person reads
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(150);
  let builder = new AxeBuilder({ page }).withTags(WCAG_21_AA);
  for (const selector of EXCLUDED) builder = builder.exclude(selector);
  const result = await builder.analyze();
  const lines = result.violations.flatMap((v) =>
    v.nodes.slice(0, 4).map((n) => `${v.id} (${v.impact}): ${v.help} - ${n.target.join(" ")} - ${(n.failureSummary ?? "").replace(/\s+/g, " ").slice(0, 220)}`),
  );
  found.push({ state, count: result.violations.reduce((sum, v) => sum + v.nodes.length, 0), lines });
  expect.soft(lines, `axe, WCAG 2.1 AA: ${state}`).toEqual([]);
}

export function summary(found: Found[]) {
  const bad = found.filter((f) => f.count > 0);
  return `axe: ${found.length} states, ${bad.length} with violations${bad.length ? "\n" + bad.map((f) => `  ${f.state}: ${f.count}\n    ${f.lines.join("\n    ")}`).join("\n") : ""}`;
}

// A workspace with what a room holds: a mention, a list, code, a link, an
// answer in a thread, reactions, a poll, a picture and a file
export async function furnish(owner: Person, others: Array<[Person, "admin" | "member" | "guest"]>, prefix: string) {
  const space = await workspace(prefix, "Accessible", owner, others);
  const G = `${space.W}/channels/${space.general.id}`;
  const other = others[0]?.[0] ?? owner;
  const asked = await api(other, "POST", `${G}/messages`, {
    body: `@${owner.username} the plan for monday:\n- read the minutes\n- **decide** the venue\n\n\`\`\`\nnpm run build\n\`\`\`\nhttps://example.test/plan`,
  });
  await api(owner, "POST", `${G}/messages`, { body: "here, and agreed", replyTo: asked.id });
  await api(owner, "POST", `${G}/messages/${asked.id}/reactions`, { emoji: "👍" });
  await api(other, "POST", `${G}/messages/${asked.id}/reactions`, { emoji: "🎉" });
  await api(owner, "POST", `${G}/polls`, { question: "Which evening?", options: ["tuesday", "thursday"], multiple: false });
  const picture = await uploadFile(owner, `${G}/attachments`, "quay.png", "image/png", png(320, 200));
  const file = await uploadFile(owner, `${G}/attachments`, "minutes.txt", "text/plain", Buffer.from("the minutes of monday\n"));
  await api(owner, "POST", `${G}/messages`, { body: "the quay, and the minutes", attachments: [picture.id, file.id] });
  return { ...space, asked };
}

// the public pages, to whoever is not signed in
export const PUBLIC_PAGES = ["/", "/login", "/signup", "/forgot", "/reset/not-a-real-token", "/login/code", "/about", "/privacy", "/terms", "/accessibility", "/no-such-page"];

// the pages of a workspace, to its owner
export const workspacePages = (slug: string) => [
  `/w/${slug}/rooms`,
  `/w/${slug}/inbox`,
  `/w/${slug}/threads`,
  `/w/${slug}/saved`,
  `/w/${slug}/later`,
  `/w/${slug}/files`,
  `/w/${slug}/search?q=plan`,
  `/w/${slug}/people`,
  `/w/${slug}/directory`,
  `/w/${slug}/reports`,
  `/w/${slug}/statistics`,
  `/w/${slug}/security`,
  `/w/${slug}/tokens`,
  `/w/${slug}/settings`,
];

export const ADMIN_TABS = ["/admin", "/admin?tab=workspaces", "/admin?tab=log", "/admin?tab=work", "/admin?tab=security", "/admin?tab=statistics", "/admin?tab=settings"];
