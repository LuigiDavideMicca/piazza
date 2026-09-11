import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { apiFetch } from "borgo-framework";
import { env } from "@/env";
import type { Me } from "@/.borgo/api-types";

export default function RootLayout({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    fetch("/api/me").then(async (res) => {
      if (res.ok) setMe(await res.json());
    });
  }, []);

  // apiFetch, not fetch: a browser call to /api/* that changes something has
  // to echo the csrf token in a header, and this is what attaches it
  const logout = async () => {
    await apiFetch("/api/logout", { method: "POST" });
    location.assign("/");
  };

  return (
    <div className="app">
      <header>
        <a href="/" className="brand">
          <img src="/logo.svg" alt="" width={28} height={28} />
          {env.BORGO_PUBLIC_APP_NAME}
        </a>
        <nav>
          <a href="/app">Workspaces</a>
          <a href="/about">About</a>
          {me ? (
            <>
              <span className="who">{me.displayName}</span>
              <button type="button" onClick={logout}>
                Log out
              </button>
            </>
          ) : (
            <a href="/login">Log in</a>
          )}
        </nav>
      </header>
      {children}
    </div>
  );
}
