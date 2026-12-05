// Every language piazza is written in, for the server: it renders a page
// in any of them. A browser is sent only its own - scripts/locales.ts
// writes each as a file of its own under public/locales/.
import { it } from "./it";

export const tables: Record<string, Record<string, string>> = { it };
