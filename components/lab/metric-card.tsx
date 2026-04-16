import { cn } from "@/lib/utils";

interface MetricCardProps {
  label: string;
  value: string | number;
  unit: string;
  icon?: React.ReactNode;
  className?: string;
}

export function MetricCard({ label, value, unit, icon, className }: MetricCardProps) {
  return (
    <div className={cn("rounded-lg border bg-card p-5 animate-fade-in", className)}>
      <div className="flex items-center gap-2 text-muted-foreground text-sm mb-2">
        {icon}
        <span className="font-mono text-xs uppercase tracking-wider">{label}</span>
      </div>
      <div className="flex items-baseline gap-1.5">
        <span className="text-3xl font-semibold font-mono text-foreground">{value}</span>
        <span className="text-sm text-muted-foreground">{unit}</span>
      </div>
    </div>
  );
}
