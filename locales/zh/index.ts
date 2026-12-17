// Simplified Chinese, by area of the interface. A sentence missing here is shown in English.
import { governance } from "./governance";
import { refusals } from "./refusals";
import { letters } from "./letters";
import { more } from "./more";
import { phone } from "./phone";
import { everyday } from "./everyday";
import { chat } from "./chat";
import { workspace } from "./workspace";
import { account } from "./account";
import { site } from "./site";
import { pages } from "./pages";
import { voice } from "./voice";
import { bots } from "./bots";
import { passkeys } from "./passkeys";
import { directory } from "./directory";
import { atrest } from "./atrest";
import { trust } from "./trust";
import { authz } from "./authz";
import { limits } from "./limits";
import { moving } from "./moving";
import { look } from "./look";
import { roles } from "./roles";
import { demo } from "./demo";
import { desktop } from "./desktop";
import { front } from "./front";
import { a11y } from "./a11y";

export const zh: Record<string, string> = { ...bots, ...governance, ...refusals, ...letters, ...pages, ...site, ...account, ...workspace, ...chat, ...voice, ...more, ...phone, ...everyday, ...passkeys, ...directory, ...atrest, ...trust, ...authz, ...limits, ...moving, ...look, ...roles, ...demo, ...desktop, ...front, ...a11y };
