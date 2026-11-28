"use client";

import { useMemo, useState } from "react";
import { ProductPicker } from "@/components/ui/product-picker";
import { formatSoles } from "@/lib/money";
import { MAX_QTY, defaultPackaging, mergeLine, orderTotal, priceFor, type Line } from "@/lib/order-math";
import { validateOrderOp, type OrderOp } from "../offline-queue";
import type { OrderCatalog } from "../order-catalog";

type Saved = Pick<OrderOp, "customerId" | "customerName" | "deliveryOn" | "lines" | "total">;
type Customer = OrderCatalog["customers"][number];

const step = "h-11 w-11 bg-slate-50 text-lg active:bg-slate-100";

/** New order on the phone from the downloaded catalog, with or without signal: route → customer → products. The server re-prices it on upload. */
export function OfflineOrderForm({
  catalog,
  today,
  onSave,
  onClose,
}: {
  catalog: OrderCatalog;
  today: string;
  onSave: (op: Saved) => Promise<void>;
  onClose: () => void;
}) {
  const [routeId, setRouteId] = useState(catalog.routes[0]?.id ?? "");
  const [q, setQ] = useState("");
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [deliveryOn, setDeliveryOn] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // order-math works on `salePrice`.
  const products = useMemo(
    () =>
      catalog.products.map((p) => ({
        ...p,
        packagings: p.packagings.map((k) => ({ id: k.id, name: k.name, factor: k.factor, salePrice: k.price })),
      })),
    [catalog],
  );
  const byPackaging = useMemo(
    () => new Map(products.flatMap((p) => p.packagings.map((k) => [k.id, { product: p, packaging: k }] as const))),
    [products],
  );

  if (!customer) {
    const term = q.trim().toLowerCase();
    const list = catalog.customers.filter((c) => c.routeId === routeId && (!term || c.name.toLowerCase().includes(term)));
    const pick = (c: Customer) => {
      const next = catalog.routes.find((r) => r.id === c.routeId)?.nextVisit ?? today;
      setCustomer(c);
      setDeliveryOn(next < today ? today : next); // a catalog downloaded days ago
      setLines([]);
      setError(null);
    };
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <p className="flex-1 font-bold">Nuevo pedido · ¿para quién?</p>
          <button type="button" onClick={onClose} className="btn-secundario h-10 text-sm">
            Cerrar
          </button>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Ruta">
          {catalog.routes.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setRouteId(r.id)}
              aria-pressed={routeId === r.id}
              className={`h-11 rounded-xl border px-4 font-semibold ${routeId === r.id ? "border-teal-600 bg-teal-50 text-teal-800" : "border-border bg-surface"}`}
            >
              {r.name}
            </button>
          ))}
        </div>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Busca el cliente"
          aria-label="Buscar cliente"
          className="h-12 rounded-xl border border-border bg-surface px-3"
        />
        {!list.length ? (
          <p className="text-sm text-muted">No hay clientes{term ? " con ese nombre" : ""} en esta ruta.</p>
        ) : (
          <ol className="lista">
            {list.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => pick(c)} className="fila flex w-full items-start gap-2 text-left active:bg-slate-100">
                  <span className="chip bg-teal-100 text-teal-800">{c.routeOrder}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold leading-tight">{c.name}</span>
                    {c.address && <span className="block text-sm text-muted">{c.address}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>
    );
  }

  const special = catalog.special[customer.id] ?? {};
  // A re-download (back online) may drop a product that is already in the form.
  const shown = lines.filter((l) => byPackaging.has(l.packagingId));
  const priced = shown.map((l) => ({ ...l, price: priceFor(byPackaging.get(l.packagingId)!.packaging, special).price }));
  const total = orderTotal(priced);

  const add = (p: (typeof products)[number]) => {
    const k = defaultPackaging(p.packagings);
    if (k) setLines((ls) => mergeLine(ls, { packagingId: k.id, quantity: 1 }));
  };
  const setLine = (packagingId: string, patch: Partial<Line>) =>
    setLines((ls) => {
      const next = { ...ls.find((l) => l.packagingId === packagingId)!, ...patch };
      const rest = ls.filter((l) => l.packagingId !== packagingId);
      // Switching to a packaging already in the order merges both lines.
      return rest.some((l) => l.packagingId === next.packagingId) ? mergeLine(rest, next) : ls.map((l) => (l.packagingId === packagingId ? next : l));
    });

  const save = async () => {
    const op = { customerId: customer.id, customerName: customer.name, deliveryOn, lines, total };
    const invalid = validateOrderOp(op, today);
    if (invalid) return setError(invalid);
    setSaving(true);
    try {
      await onSave(op);
    } catch (e) {
      console.error(e);
      setError("No se pudo guardar en este celular; inténtalo otra vez.");
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="tarjeta flex flex-col gap-2">
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1 text-base font-bold leading-tight">{customer.name}</p>
          <button type="button" onClick={() => setCustomer(null)} disabled={saving} className="text-sm font-semibold text-primary">
            Cambiar
          </button>
        </div>
        <label className="flex items-center gap-2 rounded-xl bg-teal-50 px-3 py-2">
          <span className="text-sm font-semibold text-teal-800">Entrega</span>
          <input
            type="date"
            required
            min={today}
            value={deliveryOn}
            onChange={(e) => setDeliveryOn(e.target.value)}
            className="h-9 min-w-0 flex-1 border-0 bg-transparent p-0 font-semibold"
          />
        </label>
      </div>
      <div className="tarjeta p-3">
        <ProductPicker products={products} onPick={add} placeholder={lines.length ? "+ Agregar otro producto" : "Busca el producto"} />
      </div>
      {/* Newest first, right under the search. */}
      {[...shown].reverse().map((l) => {
        const { product, packaging } = byPackaging.get(l.packagingId)!;
        const unit = priceFor(packaging, special);
        return (
          <div key={l.packagingId} className="tarjeta flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 font-semibold leading-tight">{product.name}</p>
              <button
                type="button"
                onClick={() => setLines((ls) => ls.filter((x) => x.packagingId !== l.packagingId))}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted active:bg-red-50"
                aria-label={`Quitar ${product.name}`}
              >
                ✕
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center overflow-hidden rounded-xl border border-border">
                <button
                  type="button"
                  aria-label="Menos"
                  onClick={() => setLine(l.packagingId, { quantity: Math.max(1, l.quantity - 1) })}
                  className={step}
                >
                  −
                </button>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MAX_QTY}
                  value={l.quantity || ""}
                  onChange={(e) => setLine(l.packagingId, { quantity: Math.min(MAX_QTY, Math.max(0, Math.trunc(Number(e.target.value)))) })}
                  aria-label="Cantidad"
                  className="h-11 w-12 border-0 bg-surface text-center font-bold outline-none"
                />
                <button
                  type="button"
                  aria-label="Más"
                  onClick={() => setLine(l.packagingId, { quantity: Math.min(MAX_QTY, l.quantity + 1) })}
                  className={step}
                >
                  +
                </button>
              </div>
              <select
                value={l.packagingId}
                onChange={(e) => setLine(l.packagingId, { packagingId: e.target.value })}
                aria-label="Presentación"
                className="h-11 rounded-xl border border-border bg-surface px-2"
              >
                {product.packagings.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name} · {formatSoles(priceFor(k, special).price)}
                  </option>
                ))}
              </select>
              <p className="cifra ml-auto text-lg">{formatSoles(l.quantity * unit.price)}</p>
            </div>
            <div className="flex flex-wrap gap-1">
              <span className="chip bg-slate-100 text-slate-600">
                {formatSoles(unit.price)} c/{packaging.name}
              </span>
              {unit.special && <span className="chip bg-violet-50 text-violet-800">Especial</span>}
            </div>
          </div>
        );
      })}
      <div className="tarjeta flex flex-col gap-2.5">
        <div className="flex items-baseline justify-between">
          <span className="text-sm text-muted">
            {lines.length} producto{lines.length === 1 ? "" : "s"}
          </span>
          <span className="cifra text-2xl">{formatSoles(total)}</span>
        </div>
        <p className="text-sm text-muted">Precio de referencia; al subir se usa el precio vigente.</p>
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button type="button" onClick={save} disabled={saving || !lines.length} className="btn-primario btn-pedido h-[52px] text-base">
          {saving ? "Guardando…" : "Guardar pedido"}
        </button>
        <button type="button" onClick={onClose} disabled={saving} className="btn-secundario h-12">
          Cancelar
        </button>
      </div>
    </div>
  );
}
