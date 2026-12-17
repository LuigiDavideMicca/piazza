import { useEffect } from "react";

// What a phone actually shows. A keyboard on iOS does not resize the page:
// it covers the bottom of it, and scrolls it up under the address bar to
// bring the field into view. The page is told here how tall the visible part
// is and where it starts, as two custom properties the stylesheet sizes the
// app by, so the field being typed in and whatever opened over the page stay
// above the keyboard instead of behind it.
//
//   --vv-height   the height of what is visible
//   --vv-top      how far the visible part has been pushed down the page
//
// and `keyboard-open` on <html> while a keyboard takes a good part of the
// screen: the place a sheet has to stand is smaller then.
export function useVisualViewport() {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const root = document.documentElement;
    let frame = 0;
    const tell = () => {
      frame = 0;
      // a keyboard is only up for a field. Some phone browsers report a
      // shorter visible part for bars of their own: without this the app
      // stood short of the bottom of the screen with no keyboard anywhere
      const field = document.activeElement;
      const typing = !!field && field instanceof HTMLElement && (field.matches("input, textarea, select") || field.isContentEditable);
      const keyboard = typing && window.innerHeight - view.height > 140;
      root.classList.toggle("keyboard-open", keyboard);
      // said only while a keyboard is up: the rest of the time the
      // stylesheet goes by the edges of the screen
      if (keyboard) {
        root.style.setProperty("--vv-height", `${Math.round(view.height)}px`);
        root.style.setProperty("--vv-top", `${Math.max(0, Math.round(view.offsetTop))}px`);
      } else {
        root.style.removeProperty("--vv-height");
        root.style.removeProperty("--vv-top");
      }
    };
    // a keyboard sliding in fires a burst: one write per frame is enough
    const soon = () => {
      if (!frame) frame = requestAnimationFrame(tell);
    };
    tell();
    view.addEventListener("resize", soon);
    view.addEventListener("scroll", soon);
    window.addEventListener("orientationchange", soon);
    // the field loses the keyboard before the browser says the screen is whole again
    document.addEventListener("focusin", soon);
    document.addEventListener("focusout", soon);
    return () => {
      document.removeEventListener("focusin", soon);
      document.removeEventListener("focusout", soon);
      if (frame) cancelAnimationFrame(frame);
      view.removeEventListener("resize", soon);
      view.removeEventListener("scroll", soon);
      window.removeEventListener("orientationchange", soon);
      root.style.removeProperty("--vv-height");
      root.style.removeProperty("--vv-top");
      root.classList.remove("keyboard-open");
    };
  }, []);
}

// a finger, not a mouse: what a hover shows is not there, and a field that
// takes the focus brings a keyboard up with it
export const byTouch = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;

// how a scroll the page makes by itself moves: gliding, unless this person
// asked their system for less motion (WCAG 2.3.3, and the sky's own rule)
export function glide(): ScrollBehavior {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}
