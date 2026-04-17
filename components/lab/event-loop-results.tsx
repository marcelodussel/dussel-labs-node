"use client";

import { BarChart3, Upload } from "lucide-react";
import { useCallback, useState } from "react";
import { ExperimentChart } from "@/components/lab/experiment-chart";
import { ExperimentSection } from "@/components/lab/experiment-section";
import { MetricCard } from "@/components/lab/metric-card";
import { validateJsonUpload } from "@/components/lab/upload-guards";
import { cn } from "@/lib/utils";

export interface EventLoopRun {
  label: string;
  delayMs: number;
}

export interface EventLoopResult {
  name: "event-loop";
  runs: EventLoopRun[];
  series: {
    iterationCount: number;
    warmupCount: number;
    labels: readonly string[];
    points: Array<{
      iteration: number;
      phase: "warmup" | "timed";
      nextTick: number;
      promise: number;
      setImmediate: number;
      setTimeout: number;
    }>;
  };
  meta?: {
    nodeVersion?: string;
    iterations?: number;
    warmupIterations?: number;
    blockMs?: number;
  };
}

const INVALID_MSG = "Invalid file format. Please upload a valid event-loop result JSON.";

function isEventLoopResult(data: unknown): data is EventLoopResult {
  if (data === null || typeof data !== "object") return false;
  const o = data as Record<string, unknown>;
  if (o.name !== "event-loop") return false;
  if (!Array.isArray(o.runs)) return false;
  for (const item of o.runs) {
    if (item === null || typeof item !== "object") return false;
    const r = item as Record<string, unknown>;
    if (typeof r.label !== "string") return false;
    if (typeof r.delayMs !== "number" || !Number.isFinite(r.delayMs)) return false;
  }

  if (o.series === null || typeof o.series !== "object") return false;
  const s = o.series as Record<string, unknown>;
  if (typeof s.iterationCount !== "number" || !Number.isFinite(s.iterationCount) || s.iterationCount <= 0) return false;
  if (typeof s.warmupCount !== "number" || !Number.isFinite(s.warmupCount) || s.warmupCount < 0) return false;
  if (!Array.isArray(s.labels) || s.labels.some((x) => typeof x !== "string")) return false;
  if (!Array.isArray(s.points)) return false;
  if (s.points.length !== s.iterationCount + s.warmupCount) return false;
  for (const item of s.points) {
    if (item === null || typeof item !== "object") return false;
    const p = item as Record<string, unknown>;
    if (typeof p.iteration !== "number" || !Number.isFinite(p.iteration) || p.iteration <= 0) return false;
    if (p.phase !== "warmup" && p.phase !== "timed") return false;
    for (const key of ["nextTick", "promise", "setImmediate", "setTimeout"] as const) {
      if (typeof p[key] !== "number" || !Number.isFinite(p[key] as number)) return false;
    }
  }
  return true;
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

export function EventLoopResults() {
  const [result, setResult] = useState<EventLoopResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const processText = useCallback((text: string) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      setError(INVALID_MSG);
      setResult(null);
      return;
    }
    if (!isEventLoopResult(parsed)) {
      setError(INVALID_MSG);
      setResult(null);
      return;
    }
    setError(null);
    setResult(parsed);
  }, []);

  const processFile = useCallback(
    async (file: File) => {
      const guardError = validateJsonUpload(file);
      if (guardError) {
        setError(guardError);
        setResult(null);
        return;
      }
      try {
        const text = await readFileAsText(file);
        processText(text);
      } catch {
        setError(INVALID_MSG);
        setResult(null);
      }
    },
    [processText]
  );

  const onInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) void processFile(file);
  };

  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(true);
  };

  const onDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void processFile(file);
  };

  const clear = () => {
    setResult(null);
    setError(null);
  };

  const chartData = result?.runs.map((r) => ({ name: r.label, delayMs: r.delayMs })) ?? [];
  const warmupIterations = result?.series.warmupCount ?? 0;
  const warmupData =
    result?.series.points
      .filter((p) => p.phase === "warmup")
      .map((p) => ({
        name: String(p.iteration),
        nextTick: p.nextTick,
        promise: p.promise,
        setImmediate: p.setImmediate,
        setTimeout: p.setTimeout,
      })) ?? [];

  const timedData =
    result?.series.points
      .filter((p) => p.phase === "timed")
      .map((p) => ({
        name: String(p.iteration - warmupIterations),
        nextTick: p.nextTick,
        promise: p.promise,
        setImmediate: p.setImmediate,
        setTimeout: p.setTimeout,
      })) ?? [];

  const inputId = "event-loop-json-upload";

  return (
    <ExperimentSection title="Results">
      {!result && (
        <div className="space-y-4">
          <p className="text-muted-foreground">
            Run the experiment locally and upload the JSON results to visualize performance.
          </p>
          <label
            htmlFor={inputId}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={onDrop}
            className={cn(
              "block rounded-lg border-2 border-dashed p-10 text-center cursor-pointer transition-colors",
              dragActive ? "border-primary bg-primary/5" : "border-muted-foreground/25 hover:border-primary/50"
            )}
          >
            <input
              id={inputId}
              type="file"
              accept=".json,application/json"
              className="sr-only"
              onChange={onInputChange}
            />
            <Upload className="w-10 h-10 mx-auto mb-3 text-muted-foreground" aria-hidden />
            <p className="text-sm text-foreground font-medium mb-1">Drop a JSON file here or click to choose</p>
            <p className="text-xs text-muted-foreground mb-4">Accepts .json only</p>
            <span className="inline-flex items-center gap-2 rounded-md border bg-background px-4 py-2 text-sm font-mono">
              Choose file
            </span>
          </label>
        </div>
      )}

      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}

      {result && (
          <div className="space-y-6">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={clear}
                className="text-sm font-mono text-muted-foreground hover:text-foreground underline underline-offset-4"
              >
                Clear upload
              </button>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-foreground mb-3">Metrics</h3>
              <p className="text-xs text-muted-foreground mb-3">Execution delay per task (ms)</p>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {result.runs.map((run) => (
                  <MetricCard
                    key={run.label}
                    label={run.label}
                    value={run.delayMs}
                    unit="ms"
                    icon={<BarChart3 className="w-4 h-4" />}
                  />
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-foreground mb-3">Visualization</h3>
              <ExperimentChart
                type="bar"
                data={chartData}
                dataKeys={[{ key: "delayMs", color: "purple", label: "Delay (ms)" }]}
                xLabel="Task type"
                yLabel="Delay (ms)"
              />
              {result.meta &&
                (result.meta.nodeVersion != null ||
                  result.meta.iterations != null ||
                  result.meta.warmupIterations != null ||
                  result.meta.blockMs != null) && (
                <p className="mt-3 text-xs text-muted-foreground font-mono">
                  {result.meta.nodeVersion != null && <span>Node {result.meta.nodeVersion}</span>}
                  {result.meta.nodeVersion != null &&
                    (result.meta.iterations != null ||
                      result.meta.warmupIterations != null ||
                      result.meta.blockMs != null) && <span> · </span>}
                  {result.meta.iterations != null && <span>{result.meta.iterations} iterations</span>}
                  {result.meta.iterations != null && result.meta.warmupIterations != null && <span> (</span>}
                  {result.meta.warmupIterations != null && <span>{result.meta.warmupIterations} warmup</span>}
                  {result.meta.iterations != null && result.meta.warmupIterations != null && <span>)</span>}
                  {(result.meta.iterations != null || result.meta.warmupIterations != null) &&
                    result.meta.blockMs != null && <span> · </span>}
                  {result.meta.blockMs != null && <span>{result.meta.blockMs}ms block</span>}
                </p>
              )}
            </div>

            <div>
              <h3 className="text-sm font-semibold text-foreground mb-3">Raw data</h3>
              <div className="rounded-lg border overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-muted/40">
                      <th className="text-left font-mono text-xs uppercase tracking-wider text-muted-foreground px-4 py-3">
                        Task
                      </th>
                      <th className="text-left font-mono text-xs uppercase tracking-wider text-muted-foreground px-4 py-3">
                        Delay (ms)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.runs.map((run) => (
                      <tr key={run.label} className="border-b border-border/60 last:border-0">
                        <td className="px-4 py-3 font-mono text-foreground">{run.label}</td>
                        <td className="px-4 py-3 font-mono text-foreground">{run.delayMs}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-foreground mb-3">Warmup iterations</h3>
              <p className="text-xs text-muted-foreground mb-3">
                Per-iteration execution delay (ms) during warmup. These runs are discarded from the averages above.
              </p>
              <ExperimentChart
                type="line"
                data={warmupData}
                dataKeys={[
                  { key: "nextTick", color: "purple", label: "nextTick" },
                  { key: "promise", color: "purple-light", label: "promise" },
                  { key: "setImmediate", color: "teal", label: "setImmediate" },
                  { key: "setTimeout", color: "orange", label: "setTimeout" },
                ]}
                xLabel="Iteration"
                yLabel="Delay (ms)"
              />
            </div>

            <div>
              <h3 className="text-sm font-semibold text-foreground mb-3">Timed iterations</h3>
              <p className="text-xs text-muted-foreground mb-3">Per-iteration execution delay (ms) for the timed runs.</p>
              <ExperimentChart
                type="line"
                data={timedData}
                dataKeys={[
                  { key: "nextTick", color: "purple", label: "nextTick" },
                  { key: "promise", color: "purple-light", label: "promise" },
                  { key: "setImmediate", color: "teal", label: "setImmediate" },
                  { key: "setTimeout", color: "orange", label: "setTimeout" },
                ]}
                xLabel="Iteration"
                yLabel="Delay (ms)"
              />
            </div>
          </div>
      )}
    </ExperimentSection>
  );
}
