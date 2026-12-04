import type { ReactNode } from "react";
import { Sky, Skyline, type Villager } from "@/components/Skyline";
import { AUTHOR, AUTHOR_URL, BORGO, REPO, SPONSOR_URL } from "@/lib/links";

// a village that is always a little awake, for the pages nobody is signed in on
export const TOWNSFOLK: Villager[] = Array.from({ length: 22 }, (_, i) => ({
  id: i + 1,
  name: "",
  online: [0, 1, 3, 4, 7, 8, 12, 15, 18].includes(i),
}));

export function SiteHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="site-head">
      <a href="/" className="brand">
        <img src="/logo.svg" alt="" width={34} height={34} />
        piazza
      </a>
      <nav>
        {children ?? (
          <>
            <a href="/about" className="wide-only">
              About
            </a>
            <a href="/login">Log in</a>
            <a href="/signup" className="button small">
              Open a workspace
            </a>
          </>
        )}
      </nav>
    </header>
  );
}

// the same on every page outside a workspace: what this is, whose it is, and
// the two pages a visitor is owed before they hand over an address
export function SiteFooter() {
  return (
    <footer className="site-foot">
      <p>
        <a href="/about">About</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href={REPO}>Source</a> · <a href={SPONSOR_URL}>Support it</a>
      </p>
      <p>
        piazza is free software, built on <a href={BORGO}>borgo</a> by <a href={AUTHOR_URL}>{AUTHOR}</a>.
      </p>
    </footer>
  );
}

// the frame of every page outside a workspace: a card on the square
export function Plaza({ children, nav, wide = false }: { children: ReactNode; nav?: ReactNode; wide?: boolean | "full" }) {
  return (
    <div className="plaza">
      <div className="plaza-sky">
        <Sky />
        <Skyline people={TOWNSFOLK} />
      </div>
      <SiteHeader>{nav}</SiteHeader>
      <main className={wide === "full" ? "card wide full" : wide ? "card wide" : "card"}>{children}</main>
      <SiteFooter />
    </div>
  );
}
