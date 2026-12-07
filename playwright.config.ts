import { defineConfig } from "@playwright/test";

// The interface, driven in a real browser against a real build and the
// database in .env:  bunx playwright test
// The app is built and started here, on this machine only.
// E2E_PORT moves it, and the api's port with it: a second checkout can run
// the suite beside this one, on a database of its own (DATABASE_URL)
const port = Number(process.env.E2E_PORT ?? 5100);

export default defineConfig({
  testDir: "e2e",
  // SHOTS=1 takes the README's pictures instead of running the suite
  testMatch: process.env.SHOTS ? "*.shots.ts" : "*.e2e.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  reporter: "list",
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  webServer: {
    command: "bun run build && bun run start",
    url: `http://localhost:${port}/login`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      ...process.env,
      PORT: String(port),
      API_PORT: String(port + 1),
      BORGO_HOST: "127.0.0.1",
      // a suite signs up and writes faster than a person does
      RATE_LIMITS: "0",
      // the instance admin the admin page's tests sign in as (e2e/kit.ts's
      // instanceAdmin), whoever was the first account of this database
      INSTANCE_ADMINS: [process.env.INSTANCE_ADMINS, "e2eadmin"].filter(Boolean).join(","),
    },
  },
});
