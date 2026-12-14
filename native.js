// Native extras when the app runs inside the iPhone app (Capacitor).
// In a normal browser these fall back to web behaviour, so nothing changes there.
import { PUBLIC_URL } from "./config.js";

const Cap = window.Capacitor;
export const isNative = !!Cap?.isNativePlatform?.();
const plugin = (name) => Cap?.Plugins?.[name] || Cap?.registerPlugin?.(name);

// The address to put in shared links. Inside the iPhone app the page's own
// address is an internal one, so links use PUBLIC_URL (your website) instead.
export function appUrl(hash = "") {
  const base = PUBLIC_URL ? PUBLIC_URL.replace(/\/?$/, "/") : location.origin + location.pathname;
  return base + hash;
}

// Share sheet: native on iPhone, Web Share in browsers that have it, else copy the link.
// Returns "shared", "copied", "cancelled" or "prompted".
export async function shareLink({ title, text, url }) {
  try {
    if (isNative) { await plugin("Share").share({ title, text, url, dialogTitle: title }); return "shared"; }
    if (navigator.share) { await navigator.share({ title, text, url }); return "shared"; }
  } catch (err) {
    if (err?.name === "AbortError" || /cancel/i.test(err?.message || "")) return "cancelled";
  }
  try { await navigator.clipboard.writeText(`${text} ${url}`); return "copied"; }
  catch { window.prompt("Copy this link:", url); return "prompted"; }
}

// Light taps when rating, picking a face-off winner, saving, etc. (iPhone app only)
export function haptic(kind = "light") {
  if (!isNative) return;
  const H = plugin("Haptics");
  if (!H) return;
  if (kind === "success") H.notification?.({ type: "SUCCESS" }).catch?.(() => {});
  else H.impact?.({ style: kind === "medium" ? "MEDIUM" : "LIGHT" }).catch?.(() => {});
}
