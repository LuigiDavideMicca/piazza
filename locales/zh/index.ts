// Simplified Chinese, by area of the interface. A sentence missing here is shown in English.
import { chat } from "./chat";
import { workspace } from "./workspace";
import { account } from "./account";
import { site } from "./site";

export const zh: Record<string, string> = { ...site, ...account, ...workspace, ...chat };
