import { useEffect, useState } from "react";
import { navigate } from "borgo-framework";
import { isStandalone } from "@/lib/device";
import { GOES } from "@/lib/protocol";

// piazza installed on a desk (docs/desktop.md): what the window does when
// it is opened again from outside, and the browser's offer to install it.

type LaunchParams = { targetURL?: string };
type LaunchQueue = { setConsumer: (consumer: (params: LaunchParams) => void) => void };

// The manifest asks for the window already open (launch_handler
// "focus-existing"): a web+piazza link, a shortcut on the icon or a shared
// page comes to it, here, instead of opening a second window. It is taken
// there by the page's own navigation, so that a call or a half-written
// message in the frame is not lost to a reload; a shortcut acts on the
// workspace in sight.
export function useLaunchQueue() {
  useEffect(() => {
    const queue = (window as Window & { launchQueue?: LaunchQueue }).launchQueue;
    if (!queue) return;
    queue.setConsumer((params) => {
      if (!params.targetURL) return;
      let target: URL;
      try {
        target = new URL(params.targetURL);
      } catch {
        return;
      }
      // the window's first page is a launch too: it is already here
      if (target.origin !== location.origin || target.href === location.href) return;
      const go = target.pathname === "/open" ? target.searchParams.get("go") : null;
      const inside = /^\/w\/([a-z0-9-]+)/.exec(location.pathname);
      if (go && GOES[go] && inside) return void navigate(`/w/${inside[1]}/${GOES[go]}`);
      void navigate(target.pathname + target.search + target.hash);
    });
  }, []);
}

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

// How piazza is put on this computer, as the browser it is open in does it:
//   prompt - Chrome or Edge offered to install it: one button does it
//   safari - Safari on a Mac: File, then Add to Dock
//   none   - installed already, on a phone (lib/device.ts says how there),
//            or a browser that installs nothing
export type DesktopWay = "prompt" | "safari" | "none";

export function desktopWayOf(userAgent: string, touchPoints: number, offered: boolean, standalone: boolean): DesktopWay {
  if (standalone) return "none";
  const phone = /Android|iPhone|iPad|iPod|Mobile/.test(userAgent) || touchPoints > 1;
  if (phone) return "none";
  if (offered) return "prompt";
  // Safari 17 on macOS 14 and later; every other browser on a Mac names itself
  if (/Macintosh/.test(userAgent) && /Version\/(1[7-9]|[2-9]\d)[.\d]* Safari\//.test(userAgent) && !/Chrome|Chromium|CriOS|Edg|Firefox|OPR/.test(userAgent)) return "safari";
  return "none";
}

// The offer the browser makes, kept from the moment it is made: it comes
// once per page, often before the page's own script has run, so
// public/phase.js keeps it on window.__piazzaInstall for whoever asks later
export function useDesktopInstall(): { way: DesktopWay; install: () => Promise<boolean> } {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [way, setWay] = useState<DesktopWay>("none");
  useEffect(() => {
    const held = (window as Window & { __piazzaInstall?: InstallPrompt }).__piazzaInstall ?? null;
    const decide = (offer: InstallPrompt | null) => {
      setPrompt(offer);
      setWay(desktopWayOf(navigator.userAgent, navigator.maxTouchPoints ?? 0, offer !== null, isStandalone()));
    };
    decide(held);
    const offered = (event: Event) => {
      if (/Android|Mobile/.test(navigator.userAgent)) return;
      event.preventDefault();
      decide(event as InstallPrompt);
    };
    const installed = () => decide(null);
    window.addEventListener("beforeinstallprompt", offered);
    window.addEventListener("appinstalled", installed);
    return () => {
      window.removeEventListener("beforeinstallprompt", offered);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);
  const install = async () => {
    if (!prompt) return false;
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    // an offer is good once: the browser makes another if it still can
    (window as Window & { __piazzaInstall?: InstallPrompt | null }).__piazzaInstall = null;
    setPrompt(null);
    setWay("none");
    return outcome === "accepted";
  };
  return { way, install };
}
