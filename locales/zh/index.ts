// Simplified Chinese, by area of the interface. A sentence missing here is shown in English.
import { governance } from "./governance";
import { refusals } from "./refusals";
import { letters } from "./letters";
import { more } from "./more";
import { phone } from "./phone";
import { directory } from "./directory";
import { chat } from "./chat";
import { workspace } from "./workspace";
import { account } from "./account";
import { site } from "./site";
import { pages } from "./pages";
import { voice } from "./voice";

export const zh: Record<string, string> = { ...governance, ...refusals, ...letters, ...pages, ...site, ...account, ...workspace, ...chat, ...voice, ...more, ...phone, ...directory };
