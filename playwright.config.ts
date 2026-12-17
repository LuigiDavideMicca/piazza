import { defineConfig } from "@playwright/test";

// The interface, driven in a real browser against a real build and the
// database in .env:  bunx playwright test
// The app is built and started here, on this machine only.
// E2E_PORT moves it, and the api's port with it: a second checkout can run
// the suite beside this one, on a database of its own (DATABASE_URL)
const port = Number(process.env.E2E_PORT ?? 5100);

// the specs of the phone, by the name of the file alone: a checkout may
// itself live in a folder with "phone" in its name
const PHONE = /[\/]phone[^\/]*\.e2e\.ts$/;

export default defineConfig({
  testDir: "e2e",
  // SHOTS=1 takes the README's pictures instead of running the suite
  testMatch: process.env.SHOTS ? "*.shots.ts" : "*.e2e.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  reporter: "list",
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  // Two halves of one suite, on one server: the interface on a desk, and
  // piazza in a hand - the phone the release is checked on (e2e/iphone.ts),
  // in the engine an iPhone runs.  bunx playwright test --project=phone
  // runs the second alone. The pictures (SHOTS=1) are one run, as they were
  projects: process.env.SHOTS
    ? undefined
    : [
        { name: "desk", testIgnore: PHONE },
        { name: "phone", testMatch: PHONE },
      ],
  webServer: {
    command: "bun run build && bun run start",
    url: `http://localhost:${port}/login`,
    // E2E_REUSE=1: the app was built and started by hand, with the same
    // variables as below, and the suite runs against it
    reuseExistingServer: !!process.env.E2E_REUSE,
    timeout: 180_000,
    env: {
      ...process.env,
      PORT: String(port),
      API_PORT: String(port + 1),
      BORGO_HOST: "127.0.0.1",
      // a suite signs up and writes faster than a person does
      RATE_LIMITS: "0",
      // and opens pages faster, each with its sockets, from one address and
      // a few sessions: borgo's handshakes a minute (1200 an address, 120 a
      // session) are for people
      BORGO_WS_HANDSHAKES_PER_CLIENT: "0",
      BORGO_WS_HANDSHAKES_PER_SESSION: "0",
      // the instance admin the admin page's tests sign in as (e2e/kit.ts's
      // instanceAdmin), whoever was the first account of this database
      INSTANCE_ADMINS: [process.env.INSTANCE_ADMINS, "e2eadmin"].filter(Boolean).join(","),
      // the demo, as the public instance may run it: e2e/demo.e2e.ts walks in
      DEMO: process.env.DEMO ?? "on",
    },
  },
});
