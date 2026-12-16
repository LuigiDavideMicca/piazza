// Simplified Chinese, by area of the interface. A sentence missing here is shown in English.
import { governance } from "./governance";
import { refusals } from "./refusals";
import { letters } from "./letters";
import { more } from "./more";
import { phone } from "./phone";
import { chat } from "./chat";
import { workspace } from "./workspace";
import { account } from "./account";
import { site } from "./site";
import { pages } from "./pages";
import { voice } from "./voice";
import { atrest } from "./atrest";

export const zh: Record<string, string> = { ...atrest, ...governance, ...refusals, ...letters, ...pages, ...site, ...account, ...workspace, ...chat, ...voice, ...more, ...phone };
