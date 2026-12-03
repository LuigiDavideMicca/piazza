import { defineEnv } from "borgo-framework";

// the app's declared environment: validated before the server binds, typed at
// the call site. server values stay on this machine; client values carry the
// BORGO_PUBLIC_ prefix and ride into the bundle through the build's define -
// explicit and allowlisted, never by osmosis.
export const env = defineEnv({
  server: {
    // mirrors the rule borgo.Serve enforces on the go half: unset boots with
    // a warning there (sessions then fail per request), set but short is
    // refused at boot. try: openssl rand -base64 32
    SESSION_SECRET: {
      optional: true,
      validate: (raw) => {
        if (raw.length < 32) throw new Error("expected at least 32 characters");
        return raw;
      },
    },
    // read by the go half too, from env/env.gen.go: one contract, refused in
    // the same words on both sides (F4, closed on 0.30)
    DATABASE_URL: { type: "url" },
    // where attachments are stored: a volume in production
    UPLOAD_DIR: { default: "uploads" },
    // gif search is off without a key: https://developers.giphy.com. Only
    // the server talks to giphy; browsers get the pictures from this app
    GIPHY_API_KEY: { optional: true },
    GIPHY_API_URL: { type: "url", default: "https://api.giphy.com" },
    GIPHY_MEDIA_URL: { type: "url", default: "https://media.giphy.com/media" },
  },
  client: {
    BORGO_PUBLIC_APP_NAME: { default: "piazza" },
  },
});
