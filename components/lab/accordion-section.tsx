"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

type AccordionSectionProps = {
  title: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  leading?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
};

export function AccordionSection({ title, open, onToggle, leading, children, className }: AccordionSectionProps) {
  const reactId = useId();
  const buttonId = useMemo(() => `accordion-button-${reactId}`, [reactId]);
  const panelId = useMemo(() => `accordion-panel-${reactId}`, [reactId]);

  const contentRef = useRef<HTMLDivElement | null>(null);
  const [contentHeight, setContentHeight] = useState<number>(0);

  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;

    const measure = () => setContentHeight(el.scrollHeight);
    measure();

    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, [children]);

  return (
    <section className={cn("rounded-md", className)}>
      <h3>
        <button
          id={buttonId}
          type="button"
          onClick={onToggle}
          className={cn(
            "w-full flex items-center gap-2 rounded-md pl-2 pr-10 py-2 text-sm text-sidebar-foreground hover:bg-accent transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            open && "font-medium",
          )}
          aria-expanded={open}
          aria-controls={panelId}
        >
          <ChevronRight className={cn("h-4 w-4 shrink-0 transition-transform duration-200", open && "rotate-90")} />
          {leading}
          <span className="min-w-0 truncate">{title}</span>
        </button>
      </h3>

      <div
        id={panelId}
        role="region"
        aria-labelledby={buttonId}
        className={cn("overflow-hidden transition-[max-height,opacity] duration-200 ease-out", open ? "opacity-100" : "opacity-0")}
        style={{ maxHeight: open ? contentHeight : 0 }}
      >
        <div ref={contentRef} className="pl-7 pr-2 pb-2 pt-1">
          {children}
        </div>
      </div>
    </section>
  );
}

