import type { ReactNode } from "react";
import { Sky, Skyline, type Villager } from "@/components/Skyline";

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
        <a href="/about">About</a>
        {children ?? (
          <>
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

// the frame of every page outside a workspace: a card on the square
export function Plaza({ children, nav, wide = false }: { children: ReactNode; nav?: ReactNode; wide?: boolean }) {
  return (
    <div className="plaza">
      <div className="plaza-sky">
        <Sky />
        <Skyline people={TOWNSFOLK} />
      </div>
      <SiteHeader>{nav}</SiteHeader>
      <main className={wide ? "card wide" : "card"}>{children}</main>
      <footer className="site-foot">
        built on <a href="https://github.com/LuigiDavideMicca/borgo">borgo</a>, and used to find out where borgo hurts
      </footer>
    </div>
  );
}
