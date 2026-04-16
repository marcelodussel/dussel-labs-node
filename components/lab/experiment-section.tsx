import { cn } from "@/lib/utils";

interface ExperimentSectionProps {
  title: string;
  children: React.ReactNode;
  className?: string;
  id?: string;
}

function slugifyId(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export function ExperimentSection({ title, children, className, id }: ExperimentSectionProps) {
  const sectionId = id ?? slugifyId(title);
  return (
    <section id={sectionId} className={cn("space-y-3 animate-fade-in scroll-mt-20", className)}>
      <h2 className="text-lg font-semibold text-foreground tracking-tight">{title}</h2>
      <div className="text-sm text-muted-foreground leading-relaxed">{children}</div>
    </section>
  );
}
