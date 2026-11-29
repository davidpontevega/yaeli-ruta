import Link from "next/link";

/** "?" next to a screen title: opens its guide in Ayuda. */
export function HelpLink({ id }: { id: string }) {
  return (
    <Link
      href={`/ayuda#${id}`}
      aria-label="Ayuda"
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-base font-bold text-primary print:hidden"
    >
      ?
    </Link>
  );
}
