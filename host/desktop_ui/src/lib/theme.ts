import { useState } from "react";

/* Light (Zinc + Indigo) / dark (Zinc night), docs/BRAND.md §7. "system" follows Windows. index.html applies the
   saved choice before the first paint; watchSystemTheme() keeps <html data-theme> in step when Windows changes. */
export type ThemePref = "system" | "light" | "dark";
const KEY = "pip-theme";
const media = () => window.matchMedia("(prefers-color-scheme: dark)");

export function readThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

export function applyTheme(pref: ThemePref = readThemePref()): void {
  const dark = pref === "dark" || (pref === "system" && media().matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

/** Once at start-up: follow Windows' light/dark switch while the choice is "system". */
export function watchSystemTheme(): void {
  applyTheme();
  media().addEventListener("change", () => applyTheme());
}

/** The saved appearance and a setter that stores and applies it. */
export function useTheme(): [ThemePref, (p: ThemePref) => void] {
  const [pref, setPref] = useState<ThemePref>(readThemePref);
  const set = (p: ThemePref) => {
    try {
      if (p === "system") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, p);
    } catch { /* storage blocked: still applies until the app restarts */ }
    applyTheme(p);
    setPref(p);
  };
  return [pref, set];
}
