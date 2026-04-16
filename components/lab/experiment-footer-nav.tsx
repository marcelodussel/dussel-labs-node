"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, ArrowRight, ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";

const EXPERIMENTS = [
  { href: "/event-loop", label: "Event Loop" },
  { href: "/async-vs-sync", label: "Async vs Sync I/O" },
  { href: "/cpu-bound", label: "CPU-bound Tasks" },
] as const;

const linkClass =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-accent hover:border-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function ExperimentFooterNav() {
  const pathname = usePathname();
  const idx = EXPERIMENTS.findIndex((e) => e.href === pathname);

  if (idx === -1) {
    return null;
  }

  const prev =
    idx > 0
      ? { href: EXPERIMENTS[idx - 1].href, label: `Previous: ${EXPERIMENTS[idx - 1].label}` }
      : { href: "/", label: "Previous: Overview" };

  const next =
    idx < EXPERIMENTS.length - 1
      ? { href: EXPERIMENTS[idx + 1].href, label: `Next: ${EXPERIMENTS[idx + 1].label}` }
      : { href: "/", label: "Next: Overview" };

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <nav className="mt-12 pt-8 border-t border-border" aria-label="Experiment navigation">
      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-3 items-center">
        <Link href={prev.href} className={cn(linkClass, "justify-center sm:justify-self-start w-full sm:w-auto")}>
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden />
          <span className="truncate">{prev.label}</span>
        </Link>

        <button
          type="button"
          onClick={scrollToTop}
          className={cn(
            linkClass,
            "justify-center border-dashed text-muted-foreground hover:text-foreground w-full sm:w-auto sm:justify-self-center",
          )}
        >
          <ArrowUp className="h-4 w-4 shrink-0" aria-hidden />
          Return to top
        </button>

        <Link href={next.href} className={cn(linkClass, "justify-center sm:justify-self-end w-full sm:w-auto")}>
          <span className="truncate">{next.label}</span>
          <ArrowRight className="h-4 w-4 shrink-0" aria-hidden />
        </Link>
      </div>
    </nav>
  );
}
