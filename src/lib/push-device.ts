// Browser only: this phone's push subscription (spec 027). Used by the alerts card and "Salir".

export type PushState = "unsupported-ios" | "unsupported" | "denied" | "on" | "off";

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
// iPadOS reports itself as a Mac; only used to pick the "install the app" text.
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** This phone's current subscription, or null (not supported, no service worker yet, or never activated). */
export async function deviceSubscription(): Promise<PushSubscription | null> {
  if (!supported()) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return reg ? reg.pushManager.getSubscription() : null;
}

/** On iPhone `PushManager` exists only inside the installed app, so "unsupported-ios" means "install it first". */
export async function pushState(): Promise<PushState> {
  if (!supported()) return isIos() ? "unsupported-ios" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  return (await deviceSubscription()) ? "on" : "off";
}
