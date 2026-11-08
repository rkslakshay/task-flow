"use client";

import type { Alert } from "@/lib/notifications";
import { dispatch, getData } from "./store";

export const notificationsSupported = () => typeof window !== "undefined" && "Notification" in window;
export const permission = () => (notificationsSupported() ? Notification.permission : "denied");

export async function requestPermission() {
  if (!notificationsSupported()) return "denied" as const;
  return Notification.requestPermission();
}

/** Stores an in-app notification and, if allowed, raises a system notification too. */
export function deliver(alert: Alert) {
  dispatch({
    type: "notification.create",
    data: { id: crypto.randomUUID(), type: alert.type, title: alert.title, body: alert.body, href: alert.href, dedupeKey: alert.dedupeKey, createdAt: new Date().toISOString() },
  });
  if (getData()?.user.settings.notifyBrowser && permission() === "granted") void showSystem(alert);
}

async function showSystem(alert: Alert) {
  const options: NotificationOptions = { body: alert.body, icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", tag: alert.dedupeKey, data: { href: alert.href ?? "/" } };
  try {
    // Mobile browsers only allow notifications through the service worker.
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(alert.title, options);
    else new Notification(alert.title, options);
  } catch {
    /* the in-app copy still exists */
  }
}

export function playChime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [660, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const t = ctx.currentTime + i * 0.22;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.55);
    });
    setTimeout(() => void ctx.close(), 1500);
  } catch {
    /* audio blocked until the user interacts with the page */
  }
}
