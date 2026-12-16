import type { LoaderContext } from "borgo-framework";
import type { Instance } from "@/.borgo/api-types";
import { Plaza } from "@/components/Site";
import { titled } from "@/lib/head";
import { SPOKEN, parts, useT } from "@/lib/i18n";
import { REPO } from "@/lib/links";
import { instanceOf } from "@/lib/server";

// The accessibility statement of an instance. What it says of this server is
// the operator's to say - ACCESSIBILITY_STATUS and ACCESSIBILITY_NOTES, in
// .env or on the admin page - and until they have said it, the page says
// that nobody has: piazza claims nothing for a server it has not seen.
// docs/legal/accessibility-statement-template.md is the longer form.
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
