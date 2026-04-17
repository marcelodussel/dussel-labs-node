import Link from "next/link";
import { ArrowRight, ArrowRightLeft, Cpu, RotateCw } from "lucide-react";
import type { ComponentType } from "react";

import { CodeBlock } from "@/components/lab/code-block";
import { KeyInsight } from "@/components/lab/key-insight";

type ExperimentHref = "/event-loop" | "/async-vs-sync" | "/cpu-bound";

type Experiment = {
  title: string;
  description: string;
  whatYoullLearn: string[];
  keyConcepts: string;
  icon: ComponentType<{ className?: string }>;
  href: ExperimentHref;
};

const experiments = [
  {
    title: "1. Event Loop & Task Scheduling",
    description:
      "The event loop is Node's heartbeat. Every callback, promise resolution, and timer flows through it. Let's explore how it works.",
    whatYoullLearn: [
      "Why process.nextTick always beats Promises, and Promises always beat macrotasks",
      'What "the call stack must be empty" actually means in practice',
      "How a single blocking loop can freeze every pending callback, regardless of priority",
    ],
    keyConcepts: "microtask queue · macrotask phases · call stack · blocking vs. yielding",
    icon: RotateCw,
    href: "/event-loop",
  },
  {
    title: "2. Async vs Sync I/O",
    description:
      "readFileSync is simple. readFile with Promise.all is concurrent. Conventional wisdom says async wins, but is this really true?",
    whatYoullLearn: [
      'Why "same file N times" benchmarks make sync look unrealistically fast',
      "At what scale async concurrency starts to pay for its own overhead",
      "How a bounded worker pool differs from firing all requests at once and why it matters",
    ],
    keyConcepts: "OS page cache · event loop throughput · concurrency vs. parallelism · back-pressure",
    icon: ArrowRightLeft,
    href: "/async-vs-sync",
  },
  {
    title: "3. CPU-Bound Tasks & Worker Threads",
    description:
      "CPU-heavy work blocks the event loop. Worker threads give each heavy job its own V8 isolate and its own thread. Let's explore how spawning costs and scaling ceiling affect performance.",
    whatYoullLearn: [
      "Why cold-spawning a worker per task is almost always the wrong pattern",
      "Why warm workers usually match (but don't beat) the main thread: IPC round-trip cost sets the floor",
      "How memory-bandwidth saturation caps scaling before CPU does, even with more cores",
    ],
    keyConcepts: "V8 isolate · IPC overhead · worker pool · memory-bound vs. CPU-bound · Amdahl's law",
    icon: Cpu,
    href: "/cpu-bound",
  },
] satisfies Experiment[];

const runCommands = `pnpm run benchmark:event-loop
pnpm run benchmark:async-vs-sync
pnpm run benchmark:cpu-bound`;

export default function OverviewPage() {
  return (
    <div className="space-y-8">
      <div className="space-y-3 animate-fade-in">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Node.js Performance Lab</h1>
        <div className="space-y-3 text-muted-foreground text-sm leading-relaxed max-w-3xl">
          <p>
            Node.js runs JavaScript on a single thread, yet it handles thousands of concurrent connections, heavy CPU
            work, and mixed I/O loads every day. How? That&apos;s what this lab is for.
          </p>
          <p>
          Each experiment isolates one runtime mechanic: scheduling, data access, and how it escapes its own 
          single-threaded limit. You run benchmarks locally, upload the results, and the lab visualizes them 
          so you can draw your own conclusions and explore Node.js behavior in practice.
          </p>
        </div>
      </div>

      <hr className="border-border" />

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight text-foreground">Experiments</h2>

        <div className="grid gap-6 grid-cols-1">
          {experiments.map((exp, i) => (
            <div
              key={exp.href}
              className="rounded-lg border bg-card p-5 hover:border-primary/40 hover:shadow-md transition-all animate-fade-in"
              style={{ animationDelay: `${i * 100}ms` }}
            >
              <div className="flex items-start gap-3 mb-4">
                <div className="w-9 h-9 shrink-0 rounded-md bg-accent flex items-center justify-center mt-0.5">
                  <exp.icon className="w-4 h-4 text-primary" />
                </div>
                <div className="space-y-1">
                  <h3 className="font-semibold text-sm text-foreground">{exp.title}</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">{exp.description}</p>
                </div>
              </div>

              <div className="space-y-4">
                <div className="space-y-3">
                  <p className="text-xs font-medium text-foreground">What you&apos;ll learn</p>
                  <ul className="list-disc pl-5 space-y-2 text-xs text-muted-foreground leading-relaxed">
                    {exp.whatYoullLearn.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>

                <p className="text-xs text-muted-foreground leading-relaxed">
                  <span className="text-foreground font-medium">Key concepts:</span> {exp.keyConcepts}
                </p>

                <Link
                  href={exp.href}
                  className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:gap-2 transition-all"
                >
                  View experiment <ArrowRight className="w-3 h-3" />
                </Link>
              </div>
            </div>
          ))}
        </div>
      </section>

      <hr className="border-border" />

      <section className="space-y-4 animate-fade-in">
        <h2 className="text-lg font-semibold tracking-tight text-foreground">How it works</h2>
        <div className="space-y-3 text-sm text-muted-foreground leading-relaxed max-w-3xl">
          <p>Each experiment ships with a benchmark script you run locally:</p>
        </div>
        <CodeBlock code={runCommands} language="bash" />
        <div className="space-y-3 text-sm text-muted-foreground leading-relaxed max-w-3xl">
          <p>
            The script writes a JSON result file. Upload it to the experiment page and the lab renders your numbers.
          </p>
          <p>
            The code is also designed to be modified. Every experiment includes a set of guided variations: change one
            constant, re-run, compare. The goal is not to read conclusions but to reach them yourself.
          </p>
        </div>
      </section>

      <KeyInsight>
        This lab does not benchmark Node.js against other runtimes. Results vary due to system load, OS scheduling, JIT
        state, and memory pressure. Run benchmarks multiple times, rely on consistent trends, and treat individual
        results as data points to draw conclusions from patterns.
      </KeyInsight>

      <hr className="border-border" />
    </div>
  );
}
