"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

function CopyIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

async function copyTextToClipboard(text: string) {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  // Fallback for older browsers / non-secure contexts.
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.left = "-9999px";
  textarea.style.top = "0";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  document.body.removeChild(textarea);
}

export function CodeBlockCopyButton({ code, className }: { code: string; className?: string }) {
  const [status, setStatus] = React.useState<"idle" | "copied" | "error">("idle");

  React.useEffect(() => {
    if (status !== "copied") return;
    const t = window.setTimeout(() => setStatus("idle"), 1400);
    return () => window.clearTimeout(t);
  }, [status]);

  return (
    <button
      type="button"
      className={cn(
        "inline-flex items-center justify-center rounded-md p-1.5",
        "text-muted-foreground hover:text-foreground",
        "hover:bg-muted-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        className
      )}
      aria-label={status === "error" ? "Copy failed" : "Copy code to clipboard"}
      onClick={async () => {
        try {
          await copyTextToClipboard(code);
          setStatus("copied");
        } catch {
          setStatus("error");
        }
      }}
    >
      {status === "copied" ? <CheckIcon className="h-4 w-4" /> : <CopyIcon className="h-4 w-4" />}
      <span className="sr-only">{status === "copied" ? "Copied" : "Copy"}</span>
    </button>
  );
}

