import { cn } from "@/lib/utils";
import { CodeBlockCopyButton } from "@/components/lab/code-block-copy-button";
import { codeToHtml } from "shiki";

interface CodeBlockProps {
  code: string;
  language?: string;
  className?: string;
}

export async function CodeBlock({ code, language = "javascript", className }: CodeBlockProps) {
  const html = await codeToHtml(code, {
    lang: language,
    theme: "github-dark-dimmed",
  });

  return (
    <div className={cn("rounded-lg overflow-hidden animate-fade-in", className)}>
      <div className="flex items-center justify-between px-4 py-2 bg-code-bg border-b border-muted-foreground/10">
        <span className="font-mono text-xs text-muted-foreground">{language}</span>
        <CodeBlockCopyButton code={code} />
      </div>
      <div
        className={cn("bg-code-bg text-code-foreground p-4 overflow-x-auto text-sm leading-relaxed", "shiki-wrapper")}
        // Shiki output is deterministic HTML derived from the provided source string.
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}
