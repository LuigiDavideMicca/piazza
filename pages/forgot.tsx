import { CsrfField, redirect, type ActionContext, type LoaderContext } from "borgo-framework";
import type { Instance } from "@/.borgo/api-types";
import { Plaza } from "@/components/Site";
import { instanceOf, refusal } from "@/lib/server";

export const head = { title: "Forgot your password · piazza" };

export async function loader(context: LoaderContext) {
  if (context.session) return redirect("/settings");
  return { instance: await instanceOf(context) };
}

export async function action({ request, api }: ActionContext) {
  const email = String((await request.formData()).get("email") ?? "").trim();
  try {
    await api("POST /api/password/forgot", { body: { email } });
  } catch (error) {
    return { ...refusal(error, "that did not work"), email };
  }
  return { sent: email };
}

type Data = { sent?: string; error?: string; email?: string };

export default function Forgot({ instance, actionData }: { instance: Instance; actionData?: Data }) {
  if (!instance.mail) {
    return (
      <Plaza>
        <h1>Forgot your password?</h1>
        <p className="lead">
          This server sends no mail, so a reset link has to be handed to you. Ask whoever runs it
          {instance.operatorEmail ? (
            <>
              {" "}
              at <a href={`mailto:${instance.operatorEmail}`}>{instance.operatorEmail}</a>
            </>
          ) : null}
          : they can write you one from the admin page.
        </p>
        <p className="quiet">
          <a href="/login">Back to log in</a>
        </p>
      </Plaza>
    );
  }
  if (actionData?.sent) {
    return (
      <Plaza>
        <p className="eyebrow">check your inbox</p>
        <h1>A letter is on its way</h1>
        <p className="lead">
          If <strong>{actionData.sent}</strong> has an account here, a link to choose a new password was just sent to it. It works
          once, for an hour.
        </p>
        <p className="quiet">
          Nothing after a few minutes? Look in the spam folder, or <a href="/forgot">try again</a>.
        </p>
      </Plaza>
    );
  }
  return (
    <Plaza>
      <h1>Forgot your password?</h1>
      <p className="lead">Write the address your account was made with, and a link to choose a new password will go to it.</p>
      <form method="post" className="stack">
        <CsrfField />
        <label className={actionData?.error ? "field bad" : "field"}>
          <span>Email</span>
          <input name="email" type="email" defaultValue={actionData?.email} autoComplete="email" autoFocus required />
          {actionData?.error && <small role="alert">{actionData.error}</small>}
        </label>
        <button type="submit" className="button">
          Send the link
        </button>
      </form>
      <p className="quiet">
        Remembered it? <a href="/login">Log in</a>.
      </p>
    </Plaza>
  );
}
