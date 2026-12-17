import type { LoaderContext } from "borgo-framework";
import type { Instance } from "@/.borgo/api-types";
import { Plaza } from "@/components/Site";
import { titled } from "@/lib/head";
import { SPOKEN, parts, useLocale, useT } from "@/lib/i18n";
import { REPO } from "@/lib/links";
import { instanceOf } from "@/lib/server";

// The accessibility statement of an instance. What it says of this server is
// the operator's to say - ACCESSIBILITY_STATUS and ACCESSIBILITY_NOTES, in
// .env or on the admin page - and until they have said it, the page says
// that nobody has: piazza claims nothing for a server it has not seen.
// docs/legal/accessibility-statement-template.md is the longer form.
// What piazza itself, as made, was last checked for: by its own tests in
// every release (e2e/a11y.e2e.ts, e2e/phone-a11y.e2e.ts, lib/look.test.ts),
// and written out in docs/accessibility.md. Moved when that is assessed again
const ASSESSED = "2026-12-17";

// what piazza, on any server, is known not to do yet - each with the
// criterion of WCAG 2.1 it misses. docs/accessibility.md says the same
const NOT_YET: Array<[string, string]> = [
  ["1.2.4", "Calls have no captions: what is said aloud reaches only whoever hears it."],
  ["1.2.1", "A voice message has no written version, unless whoever sent it writes one beside it."],
  ["1.1.1", "A picture sent in a room is described by its file name alone: there is no way yet to write a description for it."],
  ["3.1.2", "What people write is marked as being in the language of the page, whatever language it is really in: a screen reader may read it with the wrong voice."],
];

export const revalidate = 3600;
export const languages = SPOKEN;
export const tags = ["instance"];
export const head = titled(({ t }) => t("Accessibility"));

export async function loader(context: LoaderContext) {
  return { instance: await instanceOf(context) };
}

export default function Accessibility({ instance }: { instance: Instance }) {
  const t = useT();
  const operator = instance.operatorName || t("whoever runs this server");
  const email = instance.operatorEmail && <a href={`mailto:${instance.operatorEmail}`}>{instance.operatorEmail}</a>;
  const status = instance.accessibilityStatus;
  const locale = useLocale();
  // a fixed day, written the same by the server and the browser
  const assessed = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${ASSESSED}T12:00:00Z`));
  return (
    <Plaza wide>
      <article className="prose">
        <h1>{t("Accessibility")}</h1>
        <p className="lead">{t("What this server aims for, where it stands, and whom to tell when something is in your way.")}</p>

        <h2>{t("What it aims for")}</h2>
        <p>
          {t(
            "This server runs piazza {version}. piazza is built to be used with a keyboard alone, with a screen reader, at any zoom and with motion reduced, and aims at the Web Content Accessibility Guidelines (WCAG) 2.1, level AA, which is what the European standard EN 301 549 asks of a web application.",
            { version: instance.version },
          )}
        </p>

        <h2>{t("How piazza is checked")}</h2>
        <p>
          {t(
            "Before every release, piazza is checked in a real browser, on a desk and on a phone, in light and in dark: every page, and every layer that opens over one, is read by axe-core against WCAG 2.1 levels A and AA; its colours are measured against the contrast the guidelines ask for, at every hour of the square and with more contrast; and its keys, its focus and the names a screen reader is told are tested step by step.",
          )}
        </p>
        <p>
          {t(
            "Automated checks find only part of what can stand in somebody's way, and nobody has yet used every part of this release with a screen reader. So piazza, as it is made, partly conforms to WCAG 2.1, level AA: most of it meets the guidelines, and what follows does not yet.",
          )}
        </p>
        <ul>
          {NOT_YET.map(([criterion, what]) => (
            <li key={criterion}>
              {t(what)} <span className="quiet">({t("WCAG {criterion}", { criterion })})</span>
            </li>
          ))}
        </ul>
        <p className="quiet">{t("Last assessed on {date}, for piazza {version}.", { date: assessed, version: instance.version })}</p>

        <h2>{t("Where it stands")}</h2>
        <p>
          {status === "full"
            ? t("{operator} states that this server fully conforms to WCAG 2.1, level AA.", { operator })
            : status === "partial"
              ? t("{operator} states that this server partly conforms to WCAG 2.1, level AA: most of it meets the guidelines, and what is listed below does not yet.", { operator })
              : t("{operator} has not yet published an assessment of this server against WCAG 2.1. Until there is one, this page claims no level of conformance.", { operator })}
        </p>
        {instance.accessibilityNotes && (
          <>
            <h2>{t("What is known not to work yet")}</h2>
            <p className="pre-line">{instance.accessibilityNotes}</p>
          </>
        )}

        <h2>{t("Tell us")}</h2>
        <p>
          {email
            ? parts(t("If something here cannot be reached, read or done with the tools you use, write to {operator} at {email}: say which page and what you use to browse. You will be answered by a person."), {
                operator,
                email,
              })
            : t("If something here cannot be reached, read or done with the tools you use, tell whoever runs this server: say which page and what you use to browse.")}
        </p>
        <p>
          {parts(t("A fault in piazza itself, on any server, can also be reported where its {source} is kept."), { source: <a href={`${REPO}/issues`}>{t("source")}</a> })}
        </p>

        <h2>{t("If you are not answered")}</h2>
        <p>
          {instance.operatorCountry
            ? t("If the answer does not settle it, you may turn to the body that enforces accessibility law in {country}.", { country: instance.operatorCountry })
            : t("If the answer does not settle it, you may turn to the body that enforces accessibility law where this server is run.")}
        </p>
      </article>
    </Plaza>
  );
}
