import { Lightbulb } from "lucide-react";

interface KeyInsightProps {
  children: React.ReactNode;
}

export function KeyInsight({ children }: KeyInsightProps) {
  return (
    <div className="rounded-lg border border-insight-border/40 bg-insight-bg p-5 flex gap-3 items-start animate-fade-in">
      <Lightbulb className="w-5 h-5 text-primary mt-0.5 shrink-0" />
      <div className="text-insight-foreground text-sm leading-relaxed font-medium">{children}</div>
    </div>
  );
}
