"use client";

import { useEffect, useState, useTransition } from "react";
import type { FormState } from "@/lib/form-state";
import { deviceSubscription, pushState, type PushState } from "@/lib/push-device";
import { deletePushSubscription, savePushSubscription, sendTestPush } from "../actions";

// VAPID public key (base64url) → bytes for pushManager.subscribe.
const keyBytes = (b64: string) => Uint8Array.from(atob(b64.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

const TEXT: Record<Exclude<PushState, "on" | "off">, string> = {
  "unsupported-ios":
    "En iPhone los avisos solo funcionan con la app instalada: Compartir → Agregar a inicio, ábrela desde el ícono y vuelve aquí (iOS 16.4 o más).",
  unsupported: "Este navegador no permite avisos.",
  denied:
    "Bloqueaste los avisos. Actívalos en Ajustes del celular → Notificaciones → Yaeli Ruta (iPhone) o en el candado junto a la dirección (Android).",
};

/** "Avisos en el celular" on Inicio (spec 027): turn the daily alert on/off on this phone and send a test. */
export function PushCard({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<PushState | null>(null);
  const [msg, setMsg] = useState<FormState>();
  const [pending, start] = useTransition();

  useEffect(() => {
    let live = true;
    pushState()
      .then(async (s) => {
        if (live) setState(s);
        // Re-save on every visit: reassigns the phone to this user and repairs a row deleted on the server.
        const sub = s === "on" ? await deviceSubscription() : null;
        const r = sub ? await savePushSubscription(sub.toJSON()) : undefined;
        if (live && r?.error) setMsg(r);
      })
      .catch((e: unknown) => {
        console.error(e);
        if (live) setState((s) => s ?? "unsupported");
      });
    return () => {
      live = false;
    };
  }, []);

  const run = (fn: () => Promise<FormState>, failText: string) =>
    start(async () => {
      setMsg(undefined);
      try {
        setMsg(await fn());
      } catch (e) {
        console.error(e);
        setMsg({ error: failText });
      }
    });

  // The permission prompt must come straight from the tap (iPhone ignores it otherwise).
  const activate = () =>
    run(async () => {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return undefined;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
      const r = await savePushSubscription(sub.toJSON());
      if (r?.error) await sub.unsubscribe();
      else setState("on");
      return r;
    }, "No se pudo activar los avisos. Revisa la señal e intenta de nuevo.");

  const deactivate = () =>
    run(async () => {
      const sub = await deviceSubscription();
      const r = sub ? await deletePushSubscription(sub.endpoint) : undefined;
      if (r?.error) return r;
      await sub?.unsubscribe();
      setState("off");
      return r;
    }, "No se pudo desactivar. Revisa la señal e intenta de nuevo.");

  const test = () => run(sendTestPush, "No se pudo enviar el aviso. Revisa la señal e intenta de nuevo.");

  if (!state) return null;
  return (
    <div className="tarjeta flex flex-col gap-2.5">
      <span className="titulo-tarjeta">Avisos en el celular</span>
      {state === "off" && (
        <>
          <p className="text-sm text-muted">Cada mañana a las 7:00 te avisamos si hay lotes vencidos o por vencer, o productos por acabarse.</p>
          <button type="button" onClick={activate} disabled={pending} className="btn-primario h-12">
            Activar avisos
          </button>
        </>
      )}
      {state === "on" && (
        <>
          <p className="text-sm">Te avisamos cada mañana a las 7:00 si algo vence o falta.</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={test} disabled={pending} className="btn-secundario h-12">
              Probar aviso
            </button>
            <button type="button" onClick={deactivate} disabled={pending} className="btn-secundario h-12 text-muted">
              Desactivar
            </button>
          </div>
        </>
      )}
      {state !== "on" && state !== "off" && <p className="text-sm text-muted">{TEXT[state]}</p>}
      {(msg?.error || msg?.ok) && (
        <p role="status" className={`text-sm ${msg.error ? "text-red-600" : "text-primary"}`}>
          {msg.error ?? msg.ok}
        </p>
      )}
    </div>
  );
}
