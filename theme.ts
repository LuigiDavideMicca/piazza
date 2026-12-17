import { defineTheme } from "borgo-framework";

// The theme of every page: light, dark, or what the visitor's system says,
// painted by borgo from the first byte - the cookie borgo_theme is read on
// the server, and <html> already says data-theme before anything is drawn.
// style.scss keeps the colours of each; the hour of the day still paints
// the sky (public/phase.js), whatever the theme of the paper.
//
// For somebody signed in it is a setting of their account (users.theme),
// the same on every device: api/look.go hands the front their choice on
// every page they open, in this cookie, so that a browser they never chose
// on is painted right the first time; choosing in the settings sets the
// cookie here at once, and tells their other tabs and devices.
//
// The default is the hour's, which is none of borgo's three: dark at night
// and light by day. A visitor with no cookie - everybody who has not chosen,
// and every account that follows the hour (api/look.go takes the cookie
// away) - is painted "system" here, and public/phase.js writes the paper of
// the hour over it before the first paint. borgo has no fourth word for it,
// nor a resolver piazza could hand one to (FRICTION F43).
//
// sync: a choice made in one tab repaints the others of this browser.
export const theme = defineTheme({ default: "system", sync: true });
