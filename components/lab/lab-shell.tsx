"use client";

import { useTheme } from "@ecosy/next-themes";
import { useCallback, useState, useSyncExternalStore } from "react";
import { Moon, PanelLeft, Sun } from "lucide-react";
import { ExperimentFooterNav } from "@/components/lab/experiment-footer-nav";
import { Sidebar } from "@/components/lab/sidebar";

function useIsClient() {
  // Use useSyncExternalStore for SSR-safe "is client" detection (avoids hydration mismatch vs effect-based state).
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

export function LabShell({ children }: { children: React.ReactNode }) {
  const { resolvedTheme, setTheme } = useTheme();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const isClient = useIsClient();

  const toggleTheme = useCallback(() => {
    setTheme(resolvedTheme === "dark" ? "light" : "dark");
  }, [resolvedTheme, setTheme]);

  return (
    <div className="min-h-screen flex w-full">
      <Sidebar mobileOpen={mobileNavOpen} onMobileOpenChange={setMobileNavOpen} />

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 flex items-center justify-between border-b bg-sidebar/80 backdrop-blur-sm px-4 sticky top-0 z-10">
          <div className="flex items-center min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="md:hidden inline-flex h-8 w-8 items-center justify-center rounded-md text-foreground hover:bg-accent transition-colors mr-3 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Open navigation"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
            <h1 className="font-semibold text-sm tracking-tight truncate">
              <span className="text-primary text-lg font-semibold">Node.js</span>
            </h1>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-foreground hover:bg-accent transition-colors shrink-0"
            aria-label="Toggle theme"
          >
            {!isClient ? (
              <span className="h-4 w-4 block" aria-hidden />
            ) : resolvedTheme === "dark" ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </button>
        </header>
        <main className="flex-1 w-full max-w-4xl mx-auto p-6 md:p-8">
          {children}
          <ExperimentFooterNav />
        </main>
      </div>
    </div>
  );
}
