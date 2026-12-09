import type { LoaderContext } from "borgo-framework";
import type { Instance } from "@/.borgo/api-types";
import { Plaza } from "@/components/Site";
import { titled } from "@/lib/head";
import { SPOKEN, parts, useT } from "@/lib/i18n";
import { REPO } from "@/lib/links";
import { instanceOf } from "@/lib/server";

// The house rules of an instance, short enough to be read. They are the
// default an operator starts from: docs/hosting-for-others.md says what to
// check before opening a server to strangers.
export const revalidate = 3600;
// a cached page: one copy for each language piazza speaks, so the header,
// the footer, the document's language and the text of the page itself are
// the reader's. A sentence a language has not translated yet is in English
export const languages = SPOKEN;
export const tags = ["instance"];
export const head = titled(({ t }) => t("Terms"));

export async function loader(context: LoaderContext) {
  return { instance: await instanceOf(context) };
}

export default function Terms({ instance }: { instance: Instance }) {
  const t = useT();
  const operator = instance.operatorName || t("whoever runs this server");
  const limits = [
    instance.maxWorkspaces > 0 && (instance.maxWorkspaces === 1 ? t("1 workspace per account") : t("{n} workspaces per account", { n: instance.maxWorkspaces })),
    instance.maxMembers > 0 && t("{n} people per workspace", { n: instance.maxMembers }),
    instance.maxStorageMb > 0 && t("{n} MB of files per workspace", { n: instance.maxStorageMb }),
    t("{n} MB per file", { n: instance.maxUploadMb }),
  ].filter(Boolean);
  return (
    <Plaza wide>
      <article className="prose">
        <h1>{t("Terms")}</h1>
        <p className="lead">{t("The rules of this square, in the time it takes to drink a coffee.")}</p>

        <h2>{t("What this is")}</h2>
        <p>
          {parts(t("A piazza server run by {operator}. Creating an account means you accept these terms; if you do not, do not create one."), {
            operator: (
              <>
                <strong>{operator}</strong>
                {instance.operatorCountry && <> ({instance.operatorCountry})</>}
              </>
            ),
          })}
        </p>

        <h2>{t("Your account")}</h2>
        <ul>
          <li>{t("One person, one account. Give an email address that is yours: it is how you get back in.")}</li>
          <li>{t("Keep your password to yourself. What is done from your account is yours to answer for.")}</li>
          <li>{t("You can delete your account at any time from Settings, and take a copy of what you wrote first.")}</li>
        </ul>

        <h2>{t("What you write")}</h2>
        <p>
          {t(
            "It stays yours. You let this server store it and show it to the people in the rooms you put it in, which is the whole service. Whoever opens a workspace answers for it: for whom they invite, and for what is kept there.",
          )}
        </p>

        <h2>{t("What is not welcome")}</h2>
        <ul>
          <li>{t("Anything illegal where you are or where this server is, and anything that harms a child.")}</li>
          <li>{t("Harassment, threats, or publishing somebody's private information.")}</li>
          <li>{t("Spam, malware, phishing, or using the server to attack this one or another.")}</li>
          <li>{t("Getting around its limits, breaking into rooms or accounts that are not yours, or scraping it.")}</li>
        </ul>
        <p>
          {instance.operatorEmail
            ? parts(
                t(
                  "An account or a workspace that does any of this can be suspended or removed, with notice where that is possible and without it where it is not. To report something, write to {email}.",
                ),
                { email: <a href={`mailto:${instance.operatorEmail}`}>{instance.operatorEmail}</a> },
              )
            : t("An account or a workspace that does any of this can be suspended or removed, with notice where that is possible and without it where it is not.")}
        </p>

        <h2>{t("Reporting something")}</h2>
        <p>
          {instance.reports
            ? t("A message that breaks these rules can be reported to the admins of its workspace from the three dots beside it: they look at it, decide, and you are told what they decided.")
            : t("A message that breaks these rules is reported to the admins of its workspace, by writing to them.")}
        </p>
        {instance.reportContact && (
          <p>
            {parts(
              t(
                "For something on this server that is against the law, anybody - with an account here or without - can write to {contact}. Say where it is (the workspace and the room, or an address), why you believe it is illegal, and how to reach you. A notice is read by a person, answered, and acted on without undue delay; whoever posted what is removed is told why, where that is possible.",
              ),
              { contact: <a href={instance.reportContact.startsWith("https://") ? instance.reportContact : `mailto:${instance.reportContact}`}>{instance.reportContact}</a> },
            )}
          </p>
        )}

        <h2>{t("What you get")}</h2>
        <p>{t("This server currently allows: {limits}. These can change; you will not lose what you already keep because a limit moved.", { limits: limits.join(t(", ")) })}</p>
        <p>
          {t(
            "The service is provided as it is. It is looked after with care, and it can still be slow, wrong or down; it may also stop, and if it does you will be given time to export what is yours where that is possible. To the extent the law allows, {operator} is not liable for losses that follow from using it. Nothing here takes away rights the law gives you as a consumer.",
            { operator },
          )}
        </p>

        <h2>{t("The software")}</h2>
        <p>{parts(t("piazza is free software under the AGPL-3.0. Its {source} is public, and you are free to run your own instead of using this one."), { source: <a href={REPO}>{t("source")}</a> })}</p>

        <h2>{t("Changes")}</h2>
        <p>{t("If these terms change in a way that matters, the people with an account are told before it takes effect.")}</p>
      </article>
    </Plaza>
  );
}
