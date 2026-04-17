"use client";

import { Clock, Cpu, MemoryStick, Upload, Zap } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { ExperimentChart } from "@/components/lab/experiment-chart";
import { ExperimentSection } from "@/components/lab/experiment-section";
import { MetricCard } from "@/components/lab/metric-card";
import { validateJsonUpload } from "@/components/lab/upload-guards";
import { cn } from "@/lib/utils";

export interface CpuBoundByInputRow {
  limit: number;
  mainMs: number;
  workerMs: number;
  warmWorkerMs: number;
}

export interface CpuBoundScalingPoint {
  workerCount: number;
  wallMs: number;
}

export interface CpuBoundResult {
  name: "cpu-bound";
  byInputSize: { runs: CpuBoundByInputRow[] };
  scaling: {
    sieveLimit: number;
    iterations: number;
    sequentialMainMs: number;
    points: CpuBoundScalingPoint[];
  };
  meta?: {
    nodeVersion?: string;
    repeatsPerPoint?: number;
    coldWorkerPattern?: string;
    scalingPoolPattern?: string;
    cpuCores?: number;
  };
}

const INVALID_MSG = "Invalid file format. Please upload a valid cpu-bound result JSON.";

function isByInputRow(item: unknown): boolean {
  if (item === null || typeof item !== "object") return false;
  const r = item as Record<string, unknown>;
  if (typeof r.limit !== "number" || !Number.isFinite(r.limit) || r.limit < 2) return false;
  if (typeof r.mainMs !== "number" || !Number.isFinite(r.mainMs)) return false;
  if (typeof r.workerMs !== "number" || !Number.isFinite(r.workerMs)) return false;
  if (typeof r.warmWorkerMs !== "number" || !Number.isFinite(r.warmWorkerMs)) return false;
  return true;
}

function isByInputBlock(o: unknown): o is { runs: CpuBoundByInputRow[] } {
  if (o === null || typeof o !== "object") return false;
  const b = o as Record<string, unknown>;
  if (!Array.isArray(b.runs) || b.runs.length === 0) return false;
  return b.runs.every(isByInputRow);
}

function isScalingPoint(item: unknown): boolean {
  if (item === null || typeof item !== "object") return false;
  const p = item as Record<string, unknown>;
  if (typeof p.workerCount !== "number" || !Number.isFinite(p.workerCount) || p.workerCount < 1) return false;
  if (typeof p.wallMs !== "number" || !Number.isFinite(p.wallMs)) return false;
  return true;
}

function isScalingBlock(o: unknown): o is CpuBoundResult["scaling"] {
  if (o === null || typeof o !== "object") return false;
  const s = o as Record<string, unknown>;
  if (typeof s.sieveLimit !== "number" || !Number.isFinite(s.sieveLimit) || s.sieveLimit < 2) return false;
  if (typeof s.iterations !== "number" || !Number.isFinite(s.iterations) || s.iterations < 1) return false;
  if (typeof s.sequentialMainMs !== "number" || !Number.isFinite(s.sequentialMainMs)) return false;
  if (!Array.isArray(s.points) || s.points.length === 0) return false;
  return s.points.every(isScalingPoint);
}

function isCpuBoundResult(data: unknown): data is CpuBoundResult {
  if (data === null || typeof data !== "object") return false;
  const o = data as Record<string, unknown>;
  if (o.name !== "cpu-bound") return false;
  if (!isByInputBlock(o.byInputSize)) return false;
  if (!isScalingBlock(o.scaling)) return false;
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

function formatWarmWorkerVsMain(mainMs: number, warmWorkerMs: number): string {
  if (mainMs <= 0 || warmWorkerMs <= 0) return "—";
  const ratio = warmWorkerMs / mainMs;
  if (!Number.isFinite(ratio)) return "—";
  if (ratio >= 1) return `${ratio.toFixed(2)}× slower`;
  return `${(1 / ratio).toFixed(2)}× faster`;
}

function maxByInputRow(runs: CpuBoundByInputRow[]): CpuBoundByInputRow | null {
  if (!runs.length) return null;
  return runs.reduce((a, b) => (a.limit >= b.limit ? a : b));
}

function minByInputRow(runs: CpuBoundByInputRow[]): CpuBoundByInputRow | null {
  if (!runs.length) return null;
  return runs.reduce((a, b) => (a.limit <= b.limit ? a : b));
}

function formatColdVsMainRatio(mainMs: number, workerMs: number): string {
  if (mainMs <= 0 || workerMs <= 0) return "—";
  const ratio = workerMs / mainMs;
  if (!Number.isFinite(ratio)) return "—";
  return `${ratio.toFixed(1)}×`;
}

function bestScalingWall(points: CpuBoundScalingPoint[]): CpuBoundScalingPoint | null {
  if (!points.length) return null;
  return points.reduce((a, b) => (a.wallMs <= b.wallMs ? a : b));
}

interface ByInputSectionProps {
  runs: CpuBoundByInputRow[];
}

function ByInputSection({ runs }: ByInputSectionProps) {
  const maxRow = useMemo(() => maxByInputRow(runs), [runs]);
  const minRow = useMemo(() => minByInputRow(runs), [runs]);
  const sortedRuns = useMemo(() => [...runs].sort((a, b) => a.limit - b.limit), [runs]);
  const chartData = sortedRuns.map((r) => ({
    limit: r.limit,
    main: r.mainMs,
    worker: r.workerMs,
    warmWorker: r.warmWorkerMs,
  }));
  const xTicks = useMemo(() => sortedRuns.map((r) => r.limit), [sortedRuns]);

  if (!maxRow || !minRow) return null;

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-sm font-semibold text-foreground mb-1">By input size (prime sieve)</h3>
        <h4 className="text-xs font-semibold text-foreground mb-3 uppercase tracking-wider">Key metrics</h4>
        <div className="grid gap-4 sm:grid-cols-3">
          <MetricCard
            label="Cold spawn floor (overhead)"
            value={minRow.workerMs}
            unit="ms"
            icon={<Zap className="w-4 h-4" />}
          />
          <MetricCard
            label="Spawn vs compute ratio at smallest limit"
            value={formatColdVsMainRatio(minRow.mainMs, minRow.workerMs)}
            unit=""
            icon={<Cpu className="w-6 h-6" />}
          />
          <MetricCard
            label="Warm worker vs main at heaviest limit"
            value={formatWarmWorkerVsMain(maxRow.mainMs, maxRow.warmWorkerMs)}
            unit=""
            icon={<MemoryStick className="w-6 h-6" />}
          />
        </div>
      </div>

      <div>
        <h4 className="text-sm font-semibold text-foreground mb-3">Execution time by input size</h4>
        <ExperimentChart
          type="line"
          data={chartData}
          xKey="limit"
          xType="number"
          xDomain={["dataMin", "dataMax"]}
          xTicks={xTicks}
          dataKeys={[
            { key: "main", color: "teal", label: "Main thread (ms)" },
            { key: "worker", color: "purple", label: "Cold worker (ms)" },
            { key: "warmWorker", color: "white", label: "Warm worker (ms)" },
          ]}
          xLabel="Sieve limit"
          yLabel="Time (ms)"
        />
      </div>

      <div>
        <h4 className="text-sm font-semibold text-foreground mb-3">Raw data</h4>
        <div className="rounded-lg border overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/40">
                <th className="text-left font-mono text-xs uppercase tracking-wider text-muted-foreground px-4 py-3">
                  limit
                </th>
                <th className="text-left font-mono text-xs uppercase tracking-wider text-muted-foreground px-4 py-3">
                  Main (ms)
                </th>
                <th className="text-left font-mono text-xs uppercase tracking-wider text-muted-foreground px-4 py-3">
                  Cold worker (ms)
                </th>
                <th className="text-left font-mono text-xs uppercase tracking-wider text-muted-foreground px-4 py-3">
                  Warm worker (ms)
                </th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => (
                <tr key={run.limit} className="border-b border-border/60 last:border-0">
                  <td className="px-4 py-3 font-mono text-foreground">{run.limit}</td>
                  <td className="px-4 py-3 font-mono text-foreground">{run.mainMs}</td>
                  <td className="px-4 py-3 font-mono text-foreground">{run.workerMs}</td>
                  <td className="px-4 py-3 font-mono text-foreground">{run.warmWorkerMs}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

interface ScalingSectionProps {
  scaling: CpuBoundResult["scaling"];
}

function ScalingSection({ scaling }: ScalingSectionProps) {
  const best = useMemo(() => bestScalingWall(scaling.points), [scaling.points]);
  const chartData = scaling.points.map((p) => ({
    name: String(p.workerCount),
    wall: p.wallMs,
  }));

  const speedupVsSequential =
    best && scaling.sequentialMainMs > 0
      ? `${(scaling.sequentialMainMs / best.wallMs).toFixed(2)}×`
      : "—";

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-sm font-semibold text-foreground mb-1">Worker pool scaling</h3>
        <p className="text-sm text-muted-foreground mb-3">
          {scaling.iterations} independent <code className="font-mono text-primary text-xs">primeSieve(limit)</code> jobs on
          a persistent pool (see benchmark script), where <code className="font-mono text-primary text-xs">limit</code> is{" "}
          {scaling.sieveLimit}. Compare wall time to the same work run sequentially on the main thread.
        </p>
        <h4 className="text-xs font-semibold text-foreground mb-3 uppercase tracking-wider">Metrics</h4>
        <div className="grid gap-4 sm:grid-cols-3">
          <MetricCard
            label="Sequential on main (baseline)"
            value={scaling.sequentialMainMs.toFixed(2)}
            unit="ms"
            icon={<Clock className="w-4 h-4" />}
          />
          <MetricCard
            label={best ? `Best efficiency point (workers: ${best.workerCount})` : "Best efficiency point"}
            value={best?.wallMs.toFixed(2) ?? "—"}
            unit="ms"
            icon={<Cpu className="w-4 h-4" />}
          />
          <MetricCard label="Speedup vs sequential at best parallel" value={speedupVsSequential} unit="" icon={<Zap className="w-4 h-4" />} />
        </div>
      </div>

      <div>
        <h4
          className={cn(
            "text-sm font-semibold text-foreground",
            scaling.sequentialMainMs > 0 ? "mb-1" : "mb-3"
          )}
        >
          Wall time by worker count
        </h4>
        {scaling.sequentialMainMs > 0 ? (
          <p className="text-xs text-muted-foreground mb-3">
            Dashed line: same total work run sequentially on the main thread ({scaling.sequentialMainMs} ms).
          </p>
        ) : null}
        <ExperimentChart
          type="line"
          data={chartData}
          dataKeys={[{ key: "wall", color: "teal", label: "Wall time (ms)" }]}
          xLabel="Workers"
          yLabel="Time (ms)"
          referenceLine={
            scaling.sequentialMainMs > 0
              ? { y: scaling.sequentialMainMs, label: "Sequential on main" }
              : undefined
          }
        />
      </div>

      <div>
        <h4 className="text-sm font-semibold text-foreground mb-3">Raw data</h4>
        <div className="rounded-lg border overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/40">
                <th className="text-left font-mono text-xs uppercase tracking-wider text-muted-foreground px-4 py-3">
                  Workers
                </th>
                <th className="text-left font-mono text-xs uppercase tracking-wider text-muted-foreground px-4 py-3">
                  Wall (ms)
                </th>
                <th className="text-left font-mono text-xs uppercase tracking-wider text-muted-foreground px-4 py-3">
                  vs sequential
                </th>
              </tr>
            </thead>
            <tbody>
              {scaling.points.map((p) => (
                <tr key={p.workerCount} className="border-b border-border/60 last:border-0">
                  <td className="px-4 py-3 font-mono text-foreground">{p.workerCount}</td>
                  <td className="px-4 py-3 font-mono text-foreground">{p.wallMs}</td>
                  <td className="px-4 py-3 font-mono text-foreground">
                    {scaling.sequentialMainMs > 0 && p.wallMs > 0
                      ? `${(scaling.sequentialMainMs / p.wallMs).toFixed(2)}×`
                      : "—"}
                  </td>
              </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function CpuBoundResults() {
  const [result, setResult] = useState<CpuBoundResult | null>(null);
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
    if (!isCpuBoundResult(parsed)) {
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

  const inputId = "cpu-bound-json-upload";

  const metaLine =
    result?.meta &&
    (result.meta.nodeVersion != null ||
      result.meta.repeatsPerPoint != null ||
      result.meta.coldWorkerPattern != null ||
      result.meta.scalingPoolPattern != null ||
      result.meta.cpuCores != null) ? (
      <p className="text-xs text-muted-foreground font-mono">
        {result.meta.nodeVersion != null && <span>Node {result.meta.nodeVersion}</span>}
        {result.meta.nodeVersion != null && result.meta.repeatsPerPoint != null && <span> · </span>}
        {result.meta.repeatsPerPoint != null && <span>{result.meta.repeatsPerPoint} repeats/point</span>}
        {(result.meta.nodeVersion != null || result.meta.repeatsPerPoint != null) && result.meta.cpuCores != null && (
          <span> · </span>
        )}
        {result.meta.cpuCores != null && <span>{result.meta.cpuCores} cores</span>}
        {(result.meta.nodeVersion != null || result.meta.repeatsPerPoint != null) &&
          result.meta.coldWorkerPattern != null && <span> · </span>}
        {result.meta.coldWorkerPattern != null && <span>{result.meta.coldWorkerPattern}</span>}
        {(result.meta.nodeVersion != null ||
          result.meta.repeatsPerPoint != null ||
          result.meta.cpuCores != null ||
          result.meta.coldWorkerPattern != null) &&
          result.meta.scalingPoolPattern != null && <span> · </span>}
        {result.meta.scalingPoolPattern != null && <span>{result.meta.scalingPoolPattern}</span>}
      </p>
    ) : null;

  return (
    <ExperimentSection title="Results">
      {!result && (
        <div className="space-y-4">
          <p className="text-muted-foreground">
            Run the benchmark locally and upload <code className="font-mono text-primary text-xs">results/cpu-bound.json</code>{" "}
            to plot main vs cold worker timings by <code className="font-mono text-primary text-xs">limit</code>, and
            worker-pool scaling for a fixed batch of identical jobs.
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
        <div className="space-y-10">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={clear}
              className="text-sm font-mono text-muted-foreground hover:text-foreground underline underline-offset-4"
            >
              Clear upload
            </button>
          </div>

          <ByInputSection runs={result.byInputSize.runs} />

          <hr className="border-border" />

          <ScalingSection scaling={result.scaling} />

          {metaLine && <div className="pt-2 border-t border-border/60">{metaLine}</div>}
        </div>
      )}
    </ExperimentSection>
  );
}
