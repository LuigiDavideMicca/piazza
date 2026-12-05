// Every language piazza is written in, for the server: it renders a page
// in any of them. A browser is sent only its own - scripts/locales.ts
// writes each as a file of its own under public/locales/.
import { af } from "./af";
import { es } from "./es";
import { it } from "./it";
import { ja } from "./ja";
import { ko } from "./ko";
import { pt } from "./pt";
import { ru } from "./ru";
import { zh } from "./zh";

export const tables: Record<string, Record<string, string>> = { it, es, pt, ru, zh, ja, ko, af };
