import { redirect, type LoaderContext } from "borgo-framework";
import type { Instance, PasskeyList, Profile } from "@/.borgo/api-types";
import { logout } from "@/components/Shell";
import { Plaza } from "@/components/Site";
import { Passkeys } from "@/components/Passkeys";
import { TwoStep } from "@/components/TwoStep";
import { safeNext } from "@/lib/format";
import { titled } from "@/lib/head";
import { useT } from "@/lib/i18n";
import { instanceOf } from "@/lib/server";

export const head = titled(({ t }) => t("Set up your second step"));

// Where an account is held when this server asks it for a second step at
// sign-in (REQUIRE_TWO_STEP) and it has none: middleware.ts sends every
// other page here, and the api answers this page's three questions and
// little else until the step is on. Whoever owes nothing has no business
// here, and is sent on to where the second step is kept by choice.
export async function loader(context: LoaderContext) {
  const next = safeNext(new URL(context.request.url).searchParams.get("next"));
  const [profile, instance, passkeys] = await Promise.all([context.api("GET /api/profile"), instanceOf(context), context.api("GET /api/profile/passkeys")]);
  if (!profile.mustTwoStep) return redirect(profile.twoStep || profile.passkeys > 0 ? next : "/settings");
  return { profile, instance, next, passkeys };
}

export default function SecondStepOwed({ profile, instance, next, passkeys }: { profile: Profile; instance: Instance; next: string; passkeys: PasskeyList }) {
  const t = useT();
  return (
    <Plaza
      nav={
        <button type="button" className="ghost" onClick={logout}>
          {t("log out")}
        </button>
      }
    >
      <p className="eyebrow">@{profile.username}</p>
      <h1>{t("Set up your second step")}</h1>
      <p className="lead">
        {instance.requireTwoStep === "admins"
          ? t("This server asks its admins for a second step at sign-in. Set yours up to go on: until then, nothing else here opens.")
          : t("This server asks every account for a second step at sign-in. Set yours up to go on: until then, nothing else here opens.")}
      </p>
      <TwoStep on={false} kept={next} password={passkeys.password} />
      {/* or a passkey, which is a second step as well: either lets them on */}
      {passkeys.on && <Passkeys initial={passkeys.passkeys ?? []} password={passkeys.password} on kept={next} alone={instance.passkeySignIn} />}
    </Plaza>
  );
}
