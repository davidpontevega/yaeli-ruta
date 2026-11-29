"use client";

import { useEffect, useState } from "react";
import { EmptyState } from "@/components/ui/empty-state";
import { cacheShell, HELP_SHELL, shellUrls } from "@/lib/offline-store";
import type { Guide } from "../guides";
import { matchGuide } from "../help-filter";

const src = (file: string) => `/manual/${file}`;
const VERSION_KEY = "yr-help-version";

/** "Ayuda": search, index and every guide this user may read (already filtered on the server). Saved for use without signal. */
export function HelpPage({ guides }: { guides: Guide[] }) {
  const [q, setQ] = useState("");
  const shown = guides.filter((g) => matchGuide(g, q));

  // With signal: keep this page, its assets and its screenshots for opening without signal (separate from "Mi ruta de hoy").
  useEffect(() => {
    if (!navigator.onLine || !("caches" in window)) return;
    const images = guides.flatMap((g) => g.steps.flatMap((s) => (s.shot ? [src(s.shot.file)] : [])));
    const urls = [...shellUrls("/ayuda"), ...images];
    // Same build (asset urls) and same screenshots as the saved copy: skip re-downloading ~1 MB on every visit.
    const version = `${HELP_SHELL}|${urls.join(",")}`;
    const stored = () => {
      try {
        return localStorage.getItem(VERSION_KEY);
      } catch {
        return null;
      }
    };
    (async () => {
      // "Salir" deletes the cache but not this key: check both.
      if (stored() === version && (await caches.has(HELP_SHELL))) return;
      await cacheShell(urls, HELP_SHELL);
      try {
        localStorage.setItem(VERSION_KEY, version);
      } catch {}
    })().catch(console.error);
  }, [guides]);

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-[22px] font-bold tracking-tight md:text-[26px]">Ayuda</h1>
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="¿Qué quieres hacer? Ej. cobrar"
        aria-label="Buscar en la ayuda"
        className="h-12 rounded-xl border border-border bg-surface px-3 print:hidden"
      />
      {!shown.length ? (
        <div className="print:hidden">
          <EmptyState text="No hay guías con esa palabra. Prueba con otra." />
        </div>
      ) : (
        <nav aria-label="Guías" className="tarjeta print:hidden">
          <ol className="flex flex-col gap-1">
            {shown.map((g) => (
              <li key={g.id}>
                <a href={`#${g.id}`} className="flex min-h-10 items-center font-semibold text-primary">
                  {g.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      )}
      {/* Printing shows every guide of this user, whatever the search. */}
      {guides.map((g) => (
        <article key={g.id} id={g.id} className={`tarjeta flex scroll-mt-20 flex-col gap-3 ${shown.includes(g) ? "" : "hidden print:flex"}`}>
          <h2 className="text-lg font-bold leading-tight print:break-after-avoid">{g.title}</h2>
          <p className="text-muted">{g.purpose}</p>
          <ol className="flex flex-col gap-3">
            {g.steps.map((s, i) => (
              <li key={i} className="flex break-inside-avoid flex-col gap-2">
                <p className="flex gap-2">
                  <span className="chip h-6 shrink-0 bg-teal-100 text-teal-800">{i + 1}</span>
                  <span>{s.text}</span>
                </p>
                {s.shot && (
                  // eslint-disable-next-line @next/next/no-img-element -- static screenshot that must also load from the offline cache
                  <img
                    src={src(s.shot.file)}
                    width={390}
                    height={844}
                    loading="lazy"
                    alt={`Pantalla: ${s.text}`}
                    className="h-auto w-full max-w-[260px] self-center rounded-xl border border-border print:max-h-[45vh] print:w-auto"
                  />
                )}
              </li>
            ))}
          </ol>
          {g.tips.length > 0 && (
            <div className="flex break-inside-avoid flex-col gap-1 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <p className="font-bold">Si algo sale mal</p>
              <ul className="list-disc pl-5">
                {g.tips.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </div>
          )}
        </article>
      ))}
    </section>
  );
}
