"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowRightLeft, Cpu, FlaskConical, Home, RotateCw, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { AccordionSection } from "@/components/lab/accordion-section";
import { useScrollSpySectionId } from "@/components/lab/use-scroll-spy";

type Topic = { title: string; hash?: string };
type Experiment = {
  title: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  topics: Topic[];
};

function slugifyHash(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function useLocationHash(pathname: string) {
  const [hash, setHash] = useState<string>("");

  useEffect(() => {
    const read = () => setHash(window.location.hash.replace(/^#/, ""));
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [pathname]);

  return hash;
}

const EXPERIMENTS: Experiment[] = [
  {
    title: "Event Loop",
    href: "/event-loop",
    icon: RotateCw,
    topics: [
      { title: "Concept" },
      { title: "Hypothesis" },
      { title: "Measuring ordering" },
      { title: "Running the experiment" },
      { title: "Analysis" },
      { title: "Explore the Code" },
      { title: "Final takeaway" },
    ],
  },
  {
    title: "Async vs Sync I/O",
    href: "/async-vs-sync",
    icon: ArrowRightLeft,
    topics: [
      { title: "Concept" },
      { title: "Hypothesis" },
      { title: "Methodology" },
      { title: "Running the experiment" },
      { title: "Explore the Code" },
      { title: "Final takeaway" },
    ],
  },
  {
    title: "CPU-bound Tasks",
    href: "/cpu-bound",
    icon: Cpu,
    topics: [
      { title: "Concept" },
      { title: "Hypothesis" },
      { title: "Methodology" },
      { title: "Running the experiment" },
      { title: "Explore the Code" },
      { title: "Final takeaways" },
    ],
  },
];

function isExperimentActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

type SidebarProps = {
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
};

export function Sidebar({ mobileOpen, onMobileOpenChange }: SidebarProps) {
  const pathname = usePathname();
  const hash = useLocationHash(pathname);

  const activeExperimentHref = useMemo(() => {
    const active = EXPERIMENTS.find((e) => isExperimentActive(pathname, e.href));
    return active?.href ?? null;
  }, [pathname]);

  const activeExperiment = useMemo(() => {
    if (!activeExperimentHref) return null;
    return EXPERIMENTS.find((e) => e.href === activeExperimentHref) ?? null;
  }, [activeExperimentHref]);

  const activeExperimentTopicIds = useMemo(() => {
    if (!activeExperiment) return [];
    return activeExperiment.topics.map((t) => t.hash ?? slugifyHash(t.title));
  }, [activeExperiment]);

  const scrollSpyActiveId = useScrollSpySectionId(activeExperimentTopicIds);

  const [openHref, setOpenHref] = useState<string | null>(() => activeExperimentHref);

  useEffect(() => {
    // When navigation changes the pathname to a different experiment,
    // auto-expand that experiment. (Hash changes don't affect pathname.)
    if (!activeExperimentHref) return;
    queueMicrotask(() => setOpenHref(activeExperimentHref));
  }, [activeExperimentHref]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onMobileOpenChange(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen, onMobileOpenChange]);

  const content = (
    <div className="flex flex-col h-full px-1">
      <div className="px-4 pt-5 pb-4">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-md bg-primary flex items-center justify-center shrink-0">
            <FlaskConical className="w-4 h-4 text-primary-foreground" aria-hidden />
          </div>
          <span className="font-semibold text-md text-foreground tracking-tight">Performance Lab</span>
        </div>
      </div>
      <hr className="border-border mb-4 mx-2" />

      <nav className="px-2 pb-4 flex-1 overflow-y-auto" aria-label="Lab navigation">

        <ul className="space-y-1">
          <li>
            <Link
              href="/"
              className={cn(
                "flex items-center gap-2 rounded-md px-2 py-2 text-sm text-sidebar-foreground hover:bg-accent transition-colors",
                pathname === "/" && "bg-accent text-accent-foreground font-medium",
              )}
              onClick={() => onMobileOpenChange(false)}
            >
              <Home className="h-4 w-4 shrink-0" aria-hidden />
              <span className="truncate">Overview</span>
            </Link>
          </li>

          {EXPERIMENTS.map((exp) => {
            const isActive = isExperimentActive(pathname, exp.href);
            const isOpen = openHref === exp.href;
            return (
              <li key={exp.href}>
                <AccordionSection
                  title={exp.title}
                  leading={<exp.icon className="h-4 w-4 shrink-0" aria-hidden />}
                  open={isOpen}
                  onToggle={() => setOpenHref((prev) => (prev === exp.href ? null : exp.href))}
                  className={cn(isActive && "ring-1 ring-sidebar-ring/30")}
                >
                  <ul className="space-y-0.5">
                    {exp.topics.map((t) => {
                      const topicId = (t.hash ?? slugifyHash(t.title)).replace(/^#/, "");
                      const activeTopic = isActive && (scrollSpyActiveId ?? hash) === topicId;
                      return (
                        <li key={topicId}>
                          <Link
                            href={{ pathname: exp.href, hash: topicId }}
                            className={cn(
                              "block rounded-md px-2 py-1.5 text-[13px] text-sidebar-foreground hover:bg-accent transition-colors",
                              activeTopic && "bg-accent text-accent-foreground font-medium",
                            )}
                            onClick={() => onMobileOpenChange(false)}
                          >
                            <span className="truncate">{t.title}</span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </AccordionSection>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );

  return (
    <>
      <aside className="hidden md:flex shrink-0 border-r border-sidebar-border bg-sidebar w-auto sticky top-0 h-screen self-start">
        {content}
      </aside>

      <div className={cn("md:hidden", mobileOpen ? "pointer-events-auto" : "pointer-events-none")} aria-hidden={!mobileOpen}>
        <div
          className={cn(
            "fixed inset-0 z-40 bg-black/40 transition-opacity duration-200",
            mobileOpen ? "opacity-100" : "opacity-0",
          )}
          onClick={() => onMobileOpenChange(false)}
        />
        <aside
          className={cn(
            "fixed inset-y-0 left-0 z-50 w-[280px] bg-sidebar border-r border-sidebar-border shadow-lg",
            "transform transition-transform duration-200 ease-out",
            mobileOpen ? "translate-x-0" : "-translate-x-full",
          )}
          aria-label="Lab navigation"
        >
          <div className="h-14 px-3 flex items-center justify-end border-b border-sidebar-border">
            <button
              type="button"
              className="inline-flex h-9 w-9 items-center justify-center rounded-md text-foreground hover:bg-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => onMobileOpenChange(false)}
              aria-label="Close navigation"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
          {content}
        </aside>
      </div>
    </>
  );
}

