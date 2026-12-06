// Afrikaans, by area of the interface. A sentence missing here is shown in English.
import { chat } from "./chat";
import { workspace } from "./workspace";
import { account } from "./account";
import { site } from "./site";
import { pages } from "./pages";

export const af: Record<string, string> = { ...pages, ...site, ...account, ...workspace, ...chat };
