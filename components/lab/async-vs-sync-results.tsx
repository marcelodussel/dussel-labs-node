"use client";

import { Clock, MemoryStick, Upload, Zap } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { ExperimentChart } from "@/components/lab/experiment-chart";
import { ExperimentSection } from "@/components/lab/experiment-section";
import { MetricCard } from "@/components/lab/metric-card";
import { cn } from "@/lib/utils";

export interface AsyncVsSyncRun {
  fileCount: number;
  syncMs: number;
  asyncMs: number;
}

export interface AsyncVsSyncScenarioBlock {
  runs: AsyncVsSyncRun[];
}

export interface AsyncVsSyncResult {
  name: "async-vs-sync";
  cachedSameFile: AsyncVsSyncScenarioBlock;
  uniqueFiles: AsyncVsSyncScenarioBlock;
  meta?: {
    nodeVersion?: string;
    repeatsPerPointCached?: number;
    repeatsPerPointUnique?: number;
    fileSizeBytes?: number;
    uniqueScenarioTransport?: "http-local";
    uniqueServerListen?: string;
    uniqueClientMode?: string;
  };
}

const INVALID_MSG = "Invalid file format. Please upload a valid async-vs-sync result JSON.";

function isRunRow(item: unknown): boolean {
  if (item === null || typeof item !== "object") return false;
  const r = item as Record<string, unknown>;
  if (typeof r.fileCount !== "number" || !Number.isFinite(r.fileCount) || r.fileCount < 1) return false;
  if (typeof r.syncMs !== "number" || !Number.isFinite(r.syncMs)) return false;
  if (typeof r.asyncMs !== "number" || !Number.isFinite(r.asyncMs)) return false;
  return true;
}

function isScenarioBlock(o: unknown): o is AsyncVsSyncScenarioBlock {
  if (o === null || typeof o !== "object") return false;
  const b = o as Record<string, unknown>;
  if (!Array.isArray(b.runs) || b.runs.length === 0) return false;
  return b.runs.every(isRunRow);
}

function isAsyncVsSyncResult(data: unknown): data is AsyncVsSyncResult {
  if (data === null || typeof data !== "object") return false;
  const o = data as Record<string, unknown>;
  if (o.name !== "async-vs-sync") return false;
  if (!isScenarioBlock(o.cachedSameFile)) return false;
  if (!isScenarioBlock(o.uniqueFiles)) return false;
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

function formatSpeedup(syncMs: number, asyncMs: number): string {
  if (asyncMs <= 0) return "—";
  return `${(syncMs / asyncMs).toFixed(2)}×`;
}

function formatAsyncAverage(syncMs: number, asyncMs: number): string {
  if (syncMs <= 0 || asyncMs <= 0) return "—";
  const ratio = asyncMs / syncMs;
  if (!Number.isFinite(ratio)) return "—";
  if (ratio >= 1) return `${ratio.toFixed(1)}× slower`;
  return `${(1 / ratio).toFixed(1)}× faster`;
}

function maxRun(runs: AsyncVsSyncRun[]): AsyncVsSyncRun | null {
  if (!runs.length) return null;
  return runs.reduce((a, b) => (a.fileCount >= b.fileCount ? a : b));
}

interface ScenarioSectionProps {
  title: string;
  runs: AsyncVsSyncRun[];
}

function ScenarioSection({ title, runs }: ScenarioSectionProps) {
  const maxRow = useMemo(() => maxRun(runs), [runs]);
  const chartData = runs.map((r) => ({
    name: String(r.fileCount),
    sync: r.syncMs,
    async: r.asyncMs,
  }));

  if (!maxRow) return null;

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-sm font-semibold text-foreground mb-1">{title}</h3>
        <h4 className="text-xs font-semibold text-foreground mb-3 uppercase tracking-wider">
          Metrics (highest file count: {maxRow.fileCount})
        </h4>
        <div className="grid gap-4 sm:grid-cols-3">
          <MetricCard
            label={`Sync (${maxRow.fileCount} reads)`}
            value={maxRow.syncMs}
            unit="ms"
            icon={<Clock className="w-4 h-4" />}
          />
          <MetricCard
            label={`Async (${maxRow.fileCount} reads)`}
            value={maxRow.asyncMs}
            unit="ms"
            icon={<Zap className="w-4 h-4" />}
          />
          <MetricCard
            label="Async average"
            value={formatAsyncAverage(maxRow.syncMs, maxRow.asyncMs)}
            unit=""
            icon={<MemoryStick className="w-4 h-4" />}
          />
        </div>
      </div>

      <div>
        <h4 className="text-sm font-semibold text-foreground mb-3">Throughput by file count</h4>
        <ExperimentChart
          type="line"
          data={chartData}
          dataKeys={[
            { key: "sync", color: "teal", label: "Sync (ms)" },
            { key: "async", color: "purple", label: "Async (ms)" },
          ]}
          xLabel="File count"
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
                  File count
                </th>
                <th className="text-left font-mono text-xs uppercase tracking-wider text-muted-foreground px-4 py-3">
                  Sync (ms)
                </th>
                <th className="text-left font-mono text-xs uppercase tracking-wider text-muted-foreground px-4 py-3">
                  Async (ms)
                </th>
                <th className="text-left font-mono text-xs uppercase tracking-wider text-muted-foreground px-4 py-3">
                  Speedup
                </th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => (
                <tr key={run.fileCount} className="border-b border-border/60 last:border-0">
                  <td className="px-4 py-3 font-mono text-foreground">{run.fileCount}</td>
                  <td className="px-4 py-3 font-mono text-foreground">{run.syncMs}</td>
                  <td className="px-4 py-3 font-mono text-foreground">{run.asyncMs}</td>
                  <td className="px-4 py-3 font-mono text-foreground">
                    {formatSpeedup(run.syncMs, run.asyncMs)}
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

export function AsyncVsSyncResults() {
  const [result, setResult] = useState<AsyncVsSyncResult | null>(null);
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
    if (!isAsyncVsSyncResult(parsed)) {
      setError(INVALID_MSG);
      setResult(null);
      return;
    }
    setError(null);
    setResult(parsed);
  }, []);

  const processFile = useCallback(
    async (file: File) => {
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

  const inputId = "async-vs-sync-json-upload";

  const metaLine =
    result?.meta &&
    (result.meta.nodeVersion != null ||
      result.meta.repeatsPerPointCached != null ||
      result.meta.repeatsPerPointUnique != null ||
      result.meta.fileSizeBytes != null) ? (
      <p className="text-xs text-muted-foreground font-mono">
        {result.meta.nodeVersion != null && <span>Node {result.meta.nodeVersion}</span>}
        {result.meta.nodeVersion != null && result.meta.repeatsPerPointCached != null && <span> · </span>}
        {result.meta.repeatsPerPointCached != null && (
          <span>cached: {result.meta.repeatsPerPointCached} repeats/point</span>
        )}
        {(result.meta.nodeVersion != null || result.meta.repeatsPerPointCached != null) &&
          result.meta.repeatsPerPointUnique != null && <span> · </span>}
        {result.meta.repeatsPerPointUnique != null && (
          <span>unique regions: {result.meta.repeatsPerPointUnique} repeat/point</span>
        )}
        {(result.meta.nodeVersion != null ||
          result.meta.repeatsPerPointCached != null ||
          result.meta.repeatsPerPointUnique != null) &&
          result.meta.fileSizeBytes != null && <span> · </span>}
        {result.meta.fileSizeBytes != null && <span>cached file {result.meta.fileSizeBytes} B</span>}
      </p>
    ) : null;

  return (
    <ExperimentSection title="Results">
      {!result && (
        <div className="space-y-4">
          <p className="text-muted-foreground">
            Run the experiment locally and upload the JSON results to visualize both scenarios (cached same-file reads
            and strided offset reads that simulate cold regions).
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

          <ScenarioSection
            title="Same file, cached (N reads of one path)"
            runs={result.cachedSameFile.runs}
          />

          <ScenarioSection
            title="Unique regions (one backing file)"
            runs={result.uniqueFiles.runs}
          />

          {metaLine && <div className="pt-2 border-t border-border/60">{metaLine}</div>}
        </div>
      )}
    </ExperimentSection>
  );
}
