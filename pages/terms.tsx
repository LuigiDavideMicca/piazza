import type { LoaderContext } from "borgo-framework";
import type { Instance } from "@/.borgo/api-types";
import { Plaza } from "@/components/Site";
import { titled } from "@/lib/head";
import { SPOKEN } from "@/lib/i18n";
import { REPO } from "@/lib/links";
import { instanceOf } from "@/lib/server";

// The house rules of an instance, short enough to be read. They are the
// default an operator starts from: docs/hosting-for-others.md says what to
// check before opening a server to strangers.
export const revalidate = 3600;
// a cached page: one copy for each language piazza speaks, so the header,
// the footer and the document's language are the reader's. The text of the
// page itself is written in English only, and says so where it starts
export const languages = SPOKEN;
export const head = titled(() => "Terms");

export async function loader(context: LoaderContext) {
  return { instance: await instanceOf(context) };
}

export default function Terms({ instance }: { instance: Instance }) {
  const operator = instance.operatorName || "whoever runs this server";
  const limits = [
    instance.maxWorkspaces > 0 && `${instance.maxWorkspaces} workspace${instance.maxWorkspaces === 1 ? "" : "s"} per account`,
    instance.maxMembers > 0 && `${instance.maxMembers} people per workspace`,
    instance.maxStorageMb > 0 && `${instance.maxStorageMb} MB of files per workspace`,
    `${instance.maxUploadMb} MB per file`,
  ].filter(Boolean);
  return (
    <Plaza wide lang="en">
      <article className="prose">
        <h1>Terms</h1>
        <p className="lead">The rules of this square, in the time it takes to drink a coffee.</p>

        <h2>What this is</h2>
        <p>
          A piazza server run by <strong>{operator}</strong>
          {instance.operatorCountry && <> ({instance.operatorCountry})</>}. Creating an account means you accept these terms; if you
          do not, do not create one.
        </p>

        <h2>Your account</h2>
        <ul>
          <li>One person, one account. Give an email address that is yours: it is how you get back in.</li>
          <li>Keep your password to yourself. What is done from your account is yours to answer for.</li>
          <li>You can delete your account at any time from Settings, and take a copy of what you wrote first.</li>
        </ul>

        <h2>What you write</h2>
        <p>
          It stays yours. You let this server store it and show it to the people in the rooms you put it in, which is the whole
          service. Whoever opens a workspace answers for it: for whom they invite, and for what is kept there.
        </p>

        <h2>What is not welcome</h2>
        <ul>
          <li>Anything illegal where you are or where this server is, and anything that harms a child.</li>
          <li>Harassment, threats, or publishing somebody's private information.</li>
          <li>Spam, malware, phishing, or using the server to attack this one or another.</li>
          <li>Getting around its limits, breaking into rooms or accounts that are not yours, or scraping it.</li>
        </ul>
        <p>
          An account or a workspace that does any of this can be suspended or removed, with notice where that is possible and
          without it where it is not.
          {instance.operatorEmail && (
            <>
              {" "}
              To report something, write to <a href={`mailto:${instance.operatorEmail}`}>{instance.operatorEmail}</a>.
            </>
          )}
        </p>

        <h2>What you get</h2>
        <p>This server currently allows: {limits.join(", ")}. These can change; you will not lose what you already keep because a limit moved.</p>
        <p>
          The service is provided as it is. It is looked after with care, and it can still be slow, wrong or down; it may also stop,
          and if it does you will be given time to export what is yours where that is possible. To the extent the law allows,{" "}
          {operator} is not liable for losses that follow from using it. Nothing here takes away rights the law gives you as a
          consumer.
        </p>

        <h2>The software</h2>
        <p>
          piazza is free software under the AGPL-3.0. Its <a href={REPO}>source</a> is public, and you are free to run your own
          instead of using this one.
        </p>

        <h2>Changes</h2>
        <p>If these terms change in a way that matters, the people with an account are told before it takes effect.</p>
      </article>
    </Plaza>
  );
}
