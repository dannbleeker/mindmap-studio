import type { CSSProperties } from "react";

// Start-screen design tokens. The emerald brand accent is fixed across themes; chrome surfaces + text
// branch on the app's `dark` appearance (Phase 8 — independent of the canvas theme) so the Start
// screen honours System / Light / Dark. Emitted as `--st-*` CSS custom properties on the .start root;
// start.css consumes them.

export const ACCENT = "#1b8a5e";
export const ACCENT_HOVER = "#15714d";

/** Build the `--st-*` custom properties for the .start root from the resolved app appearance. High contrast
 *  pushes borders and secondary text to the same extremes as the editor's (design/tokens.ts). */
export function startThemeVars(dark: boolean, highContrast = false): CSSProperties {
  const page = dark ? "#1d1c22" : "#faf9f5";
  const card = dark ? "#2a2930" : "#ffffff";
  const ink = dark ? "#e8e6df" : "#23211c";
  return {
    "--st-page": page,
    "--st-card": card,
    "--st-sidebar": dark ? "#16151d" : "#f4f2ec",
    "--st-border": dark ? "rgba(255,255,255,0.11)" : "#e7e4dc",
    "--st-divider": dark ? "rgba(255,255,255,0.06)" : "#efece4",
    "--st-ink": ink,
    "--st-ink2": dark ? "#bdb8ad" : "#5c574e",
    // As in the editor (design/tokens.ts): 4.5:1 on the card.
    "--st-muted": dark ? "#a39e93" : "#706a5f",
    "--st-danger": dark ? "#ec8583" : "#b23b3a",
    "--st-accent": ACCENT,
    // The accent as text: the emerald itself is too dark to read on the dark card, and a little pale on white.
    "--st-accent-ink": dark ? "#4fbf8b" : "#187750",
    "--st-accent-hover": ACCENT_HOVER,
    "--st-accent-tint": dark ? "rgba(27,138,94,0.18)" : "rgba(27,138,94,0.10)",
    "--st-accent-ring": "rgba(27,138,94,0.30)",
    "--st-shadow": dark ? "0 6px 22px rgba(0,0,0,0.38)" : "0 6px 22px rgba(40,30,16,0.08)",
    ...(highContrast
      ? {
          "--st-border": dark ? "#ffffff" : "#000000",
          // As the editor's: the edge of a dialog or menu.
          "--st-shadow": dark ? "0 0 0 2px #ffffff" : "0 0 0 2px #000000",
          "--st-divider": dark ? "#e6e6e6" : "#111111",
          "--st-ink": dark ? "#ffffff" : "#000000",
          "--st-ink2": dark ? "#ececec" : "#161616",
          "--st-muted": dark ? "#dcdcdc" : "#232323",
          "--st-danger": dark ? "#ff8a88" : "#8f1210",
          "--st-accent": "#0a6b40", // under white text, also on the dark card
          "--st-accent-ink": dark ? "#5fd39a" : "#0a6b40",
          "--st-accent-hover": "#085432",
          "--st-accent-tint": dark ? "rgba(95,211,154,0.26)" : "rgba(10,107,64,0.16)",
          "--st-accent-ring": dark ? "rgba(120,224,175,0.85)" : "rgba(10,107,64,0.85)",
        }
      : null),
  } as CSSProperties;
}
