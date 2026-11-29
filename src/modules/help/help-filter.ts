import type { Role } from "@/server/db/schema";
import { canSee } from "@/lib/menus";
import type { Guide } from "./guides";

/** Guides this user may read: owner-only ones need DUENO, and the guide's screen must be visible to them. */
export const visibleGuides = (guides: Guide[], role: Role, hidden: readonly string[]) =>
  guides.filter((g) => (g.who === "T" || role === "DUENO") && (!g.href || canSee(g.href, role, hidden)));

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// ponytail: crude Spanish stem (drops a final -ar/-er/-ir/-os/-as/-es or vowel) so "cobro" finds "Cobrar"; a real stemmer if it ever misses.
const stem = (w: string) => (w.length > 4 ? w.replace(/(ar|er|ir|os|as|es|[aeios])$/, "") : w);

/** Every word of `q` (accents and case ignored) appears in the title, purpose, steps or tips. Empty query = match. */
export function matchGuide(guide: Guide, q: string): boolean {
  const text = fold([guide.title, guide.purpose, ...guide.steps.map((s) => s.text), ...guide.tips].join(" "));
  return fold(q)
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => text.includes(stem(w)));
}
