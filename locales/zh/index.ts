// Simplified Chinese, by area of the interface. A sentence missing here is shown in English.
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

export const zh: Record<string, string> = { ...refusals, ...letters, ...pages, ...site, ...account, ...workspace, ...chat, ...voice, ...more, ...phone };
