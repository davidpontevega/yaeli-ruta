"use client";

import { useState } from "react";
import { PAYMENT_METHODS } from "@/lib/payment";
import { formatSoles, parseSoles } from "@/lib/money";
import { validatePaymentOp, type PaymentOp } from "../offline-queue";
import type { SnapshotDebtor } from "../route-snapshot";

type Saved = Pick<PaymentOp, "amount" | "method">;

/** Payment of old debt on the phone, with or without signal: pick who owes (route → name) unless given, then amount and method. */
export function OfflineCollectForm({
  debtors,
  initial,
  onSave,
  onClose,
}: {
  debtors: SnapshotDebtor[];
  initial?: SnapshotDebtor;
  onSave: (debtor: SnapshotDebtor, op: Saved) => Promise<void>;
  onClose: () => void;
}) {
  const routes = [...new Map(debtors.map((d) => [d.routeId, d.routeName])).entries()];
  const [routeId, setRouteId] = useState(routes[0]?.[0] ?? "");
  const [q, setQ] = useState("");
  const [debtor, setDebtor] = useState<SnapshotDebtor | null>(initial ?? null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<Saved["method"]>("EFECTIVO");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!debtor) {
    const term = q.trim().toLowerCase();
    const list = debtors.filter((d) => (routes.length < 2 || d.routeId === routeId) && (!term || d.name.toLowerCase().includes(term)));
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <p className="flex-1 font-bold">Cobrar deuda · ¿a quién?</p>
          <button type="button" onClick={onClose} className="btn-secundario h-10 text-sm">
            Cerrar
          </button>
        </div>
        {routes.length > 1 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Ruta">
            {routes.map(([id, name]) => (
              <button
                key={id}
                type="button"
                onClick={() => setRouteId(id)}
                aria-pressed={routeId === id}
                className={`h-11 rounded-xl border px-4 font-semibold ${routeId === id ? "border-teal-600 bg-teal-50 text-teal-800" : "border-border bg-surface"}`}
              >
                {name}
              </button>
            ))}
          </div>
        )}
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Busca el cliente"
          aria-label="Buscar cliente"
          className="h-12 rounded-xl border border-border bg-surface px-3"
        />
        {!list.length ? (
          <p className="text-sm text-muted">No hay clientes con deuda{term ? " con ese nombre" : ""}.</p>
        ) : (
          <ul className="lista">
            {list.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  onClick={() => (setDebtor(d), setError(null))}
                  className="fila flex w-full items-center gap-2 text-left active:bg-slate-100"
                >
                  <span className="min-w-0 flex-1 font-semibold leading-tight">{d.name}</span>
                  <span className="chip bg-red-100 text-red-800">Debe {formatSoles(d.debt)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  const cents = parseSoles(amount) ?? 0;
  const left = debtor.debt - cents;

  const save = async () => {
    const invalid = validatePaymentOp(debtor.debt, amount);
    if (invalid) return setError(invalid);
    setSaving(true);
    try {
      await onSave(debtor, { amount: cents, method });
    } catch (e) {
      console.error(e);
      setError("No se pudo guardar en este celular; inténtalo otra vez.");
      setSaving(false);
    }
  };

  return (
    <div className="tarjeta flex flex-col gap-3">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 text-base font-bold leading-tight">{debtor.name}</p>
        {!initial && (
          <button type="button" onClick={() => setDebtor(null)} disabled={saving} className="text-sm font-semibold text-primary">
            Cambiar
          </button>
        )}
      </div>
      <p className="flex items-baseline justify-between rounded-xl bg-red-50 px-3 py-2 text-red-800">
        <span className="text-sm font-medium">Debe</span>
        <span className="cifra text-lg">{formatSoles(debtor.debt)}</span>
      </p>
      <input
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        placeholder="Monto S/"
        aria-label="Monto S/"
        className="h-12 rounded-xl border border-border bg-surface px-3"
      />
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Medio de pago">
        {PAYMENT_METHODS.map(([v, label]) => (
          <button
            key={v}
            type="button"
            onClick={() => setMethod(v)}
            aria-pressed={method === v}
            className={`h-12 rounded-xl border font-semibold ${method === v ? "border-teal-600 bg-teal-50 text-teal-800" : "border-border bg-surface"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <p
        className={`flex items-baseline justify-between rounded-xl px-3 py-2 ${left > 0 ? "bg-amber-50 text-amber-900" : "bg-emerald-50 text-emerald-900"}`}
      >
        <span className="text-sm font-medium">{left > 0 ? "Queda debiendo" : "Queda al día"}</span>
        <span className="cifra text-lg">{formatSoles(Math.max(0, left))}</span>
      </p>
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <button type="button" onClick={save} disabled={saving} className="btn-primario h-[52px] w-full text-base">
        {saving ? "Guardando…" : "Guardar cobro"}
      </button>
      <button type="button" onClick={onClose} disabled={saving} className="btn-secundario h-12 w-full">
        Cancelar
      </button>
    </div>
  );
}
