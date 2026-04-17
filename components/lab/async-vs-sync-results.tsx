"use client";

import { Clock, MemoryStick, Upload, Zap } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { ExperimentChart } from "@/components/lab/experiment-chart";
import { ExperimentSection } from "@/components/lab/experiment-section";
import { MetricCard } from "@/components/lab/metric-card";
import { validateJsonUpload } from "@/components/lab/upload-guards";
import { cn } from "@/lib/utils";

/** Cached same-path scenario: blocking readFileSync vs Promise.all(readFile). */
export interface AsyncVsSyncCachedRun {
  fileCount: number;
  syncMs: number;
  asyncMs: number;
}

/**
 * Unique-regions HTTP scenario: both legs use async `fetch`, compared by
 * scheduling — sequential await-in-order vs bounded concurrent in-flight work.
 */
export interface AsyncVsSyncUniqueRun {
  fileCount: number;
  sequentialMs: number;
  concurrentMs: number;
}

export interface AsyncVsSyncCachedBlock {
  runs: AsyncVsSyncCachedRun[];
}

export interface AsyncVsSyncUniqueBlock {
  runs: AsyncVsSyncUniqueRun[];
}

export interface AsyncVsSyncResult {
  name: "async-vs-sync";
  cachedSameFile: AsyncVsSyncCachedBlock;
  uniqueFiles: AsyncVsSyncUniqueBlock;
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

function isCachedRunRow(item: unknown): item is AsyncVsSyncCachedRun {
  if (item === null || typeof item !== "object") return false;
  const r = item as Record<string, unknown>;
  if (typeof r.fileCount !== "number" || !Number.isFinite(r.fileCount) || r.fileCount < 1) return false;
  if (typeof r.syncMs !== "number" || !Number.isFinite(r.syncMs)) return false;
  if (typeof r.asyncMs !== "number" || !Number.isFinite(r.asyncMs)) return false;
  return true;
}

function isUniqueRunRowRaw(item: unknown): boolean {
  if (item === null || typeof item !== "object") return false;
  const r = item as Record<string, unknown>;
  if (typeof r.fileCount !== "number" || !Number.isFinite(r.fileCount) || r.fileCount < 1) return false;
  return (
    typeof r.sequentialMs === "number" &&
    Number.isFinite(r.sequentialMs) &&
    typeof r.concurrentMs === "number" &&
    Number.isFinite(r.concurrentMs)
  );
}

function normalizeUniqueRun(item: unknown): AsyncVsSyncUniqueRun | null {
  if (item === null || typeof item !== "object") return null;
  const r = item as Record<string, unknown>;
  if (typeof r.fileCount !== "number" || !Number.isFinite(r.fileCount) || r.fileCount < 1) return null;
  if (
    typeof r.sequentialMs === "number" &&
    Number.isFinite(r.sequentialMs) &&
    typeof r.concurrentMs === "number" &&
    Number.isFinite(r.concurrentMs)
  ) {
    return {
      fileCount: r.fileCount,
      sequentialMs: r.sequentialMs,
      concurrentMs: r.concurrentMs,
    };
  }
  return null;
}

function isCachedScenarioBlock(o: unknown): o is AsyncVsSyncCachedBlock {
  if (o === null || typeof o !== "object") return false;
  const b = o as Record<string, unknown>;
  if (!Array.isArray(b.runs) || b.runs.length === 0) return false;
  return b.runs.every(isCachedRunRow);
}

function isUniqueScenarioBlockRaw(o: unknown): boolean {
  if (o === null || typeof o !== "object") return false;
  const b = o as Record<string, unknown>;
  if (!Array.isArray(b.runs) || b.runs.length === 0) return false;
  return b.runs.every(isUniqueRunRowRaw);
}

function isAsyncVsSyncResultRaw(data: unknown): data is {
  name: "async-vs-sync";
  cachedSameFile: AsyncVsSyncCachedBlock;
  uniqueFiles: { runs: unknown[] };
  meta?: AsyncVsSyncResult["meta"];
} {
  if (data === null || typeof data !== "object") return false;
  const o = data as Record<string, unknown>;
  if (o.name !== "async-vs-sync") return false;
  if (!isCachedScenarioBlock(o.cachedSameFile)) return false;
  if (!isUniqueScenarioBlockRaw(o.uniqueFiles)) return false;
  return true;
}

function normalizeAsyncVsSyncResult(data: unknown): AsyncVsSyncResult | null {
  if (!isAsyncVsSyncResultRaw(data)) return null;
  const o = data as Record<string, unknown>;
  const uniqueBlock = o.uniqueFiles as { runs: unknown[] };
  const runs: AsyncVsSyncUniqueRun[] = [];
  for (const row of uniqueBlock.runs) {
    const n = normalizeUniqueRun(row);
    if (n === null) return null;
    runs.push(n);
  }
  return {
    name: "async-vs-sync",
    cachedSameFile: o.cachedSameFile as AsyncVsSyncCachedBlock,
    uniqueFiles: { runs },
    meta: (o.meta ?? undefined) as AsyncVsSyncResult["meta"],
  };
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

function formatSpeedup(numeratorMs: number, denominatorMs: number): string {
  if (denominatorMs <= 0) return "—";
  return `${(numeratorMs / denominatorMs).toFixed(2)}×`;
}

/** For cached: async vs sync wall time. For unique: concurrent vs sequential wall time. */
function formatSecondLegAverage(firstMs: number, secondMs: number): string {
  if (firstMs <= 0 || secondMs <= 0) return "—";
  const ratio = secondMs / firstMs;
  if (!Number.isFinite(ratio)) return "—";
  if (ratio >= 1) return `${ratio.toFixed(1)}× slower`;
  return `${(1 / ratio).toFixed(1)}× faster`;
}

function maxCachedRun(runs: AsyncVsSyncCachedRun[]): AsyncVsSyncCachedRun | null {
  if (!runs.length) return null;
  return runs.reduce((a, b) => (a.fileCount >= b.fileCount ? a : b));
}

function maxUniqueRun(runs: AsyncVsSyncUniqueRun[]): AsyncVsSyncUniqueRun | null {
  if (!runs.length) return null;
  return runs.reduce((a, b) => (a.fileCount >= b.fileCount ? a : b));
}

interface CachedScenarioSectionProps {
  title: string;
  runs: AsyncVsSyncCachedRun[];
}

function CachedScenarioSection({ title, runs }: CachedScenarioSectionProps) {
  const maxRow = useMemo(() => maxCachedRun(runs), [runs]);
  const sortedRuns = useMemo(() => [...runs].sort((a, b) => a.fileCount - b.fileCount), [runs]);
  const chartData = sortedRuns.map((r) => ({
    fileCount: r.fileCount,
    sync: r.syncMs,
    async: r.asyncMs,
  }));
  const xTicks = useMemo(() => sortedRuns.map((r) => r.fileCount), [sortedRuns]);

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
            label="Async vs sync wall time"
            value={formatSecondLegAverage(maxRow.syncMs, maxRow.asyncMs)}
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
          xKey="fileCount"
          xType="number"
          xDomain={["dataMin", "dataMax"]}
          xTicks={xTicks}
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

interface UniqueScenarioSectionProps {
  title: string;
  runs: AsyncVsSyncUniqueRun[];
}

function UniqueScenarioSection({ title, runs }: UniqueScenarioSectionProps) {
  const maxRow = useMemo(() => maxUniqueRun(runs), [runs]);
  const sortedRuns = useMemo(() => [...runs].sort((a, b) => a.fileCount - b.fileCount), [runs]);
  const chartData = sortedRuns.map((r) => ({
    fileCount: r.fileCount,
    sequential: r.sequentialMs,
    concurrent: r.concurrentMs,
  }));
  const xTicks = useMemo(() => sortedRuns.map((r) => r.fileCount), [sortedRuns]);

  if (!maxRow) return null;

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-sm font-semibold text-foreground mb-1">{title}</h3>
        <p className="text-xs text-muted-foreground leading-relaxed mb-3">
          Both legs use async <code className="font-mono text-primary">fetch</code> over a local HTTP range server. The
          comparison is sequential await-in-order versus bounded concurrency — latency-bearing transport, not blocking
          vs non-blocking I/O.
        </p>
        <h4 className="text-xs font-semibold text-foreground mb-3 uppercase tracking-wider">
          Metrics (highest file count: {maxRow.fileCount})
        </h4>
        <div className="grid gap-4 sm:grid-cols-3">
          <MetricCard
            label={`Sequential (${maxRow.fileCount} fetches)`}
            value={maxRow.sequentialMs}
            unit="ms"
            icon={<Clock className="w-4 h-4" />}
          />
          <MetricCard
            label={`Concurrent (${maxRow.fileCount} fetches)`}
            value={maxRow.concurrentMs}
            unit="ms"
            icon={<Zap className="w-4 h-4" />}
          />
          <MetricCard
            label="Concurrent vs sequential wall time"
            value={formatSecondLegAverage(maxRow.sequentialMs, maxRow.concurrentMs)}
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
          xKey="fileCount"
          xType="number"
          xDomain={["dataMin", "dataMax"]}
          xTicks={xTicks}
          dataKeys={[
            { key: "sequential", color: "teal", label: "Sequential (ms)" },
            { key: "concurrent", color: "purple", label: "Concurrent (ms)" },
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
                  Sequential (ms)
                </th>
                <th className="text-left font-mono text-xs uppercase tracking-wider text-muted-foreground px-4 py-3">
                  Concurrent (ms)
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
                  <td className="px-4 py-3 font-mono text-foreground">{run.sequentialMs}</td>
                  <td className="px-4 py-3 font-mono text-foreground">{run.concurrentMs}</td>
                  <td className="px-4 py-3 font-mono text-foreground">
                    {formatSpeedup(run.sequentialMs, run.concurrentMs)}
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
    const normalized = normalizeAsyncVsSyncResult(parsed);
    if (normalized === null) {
      setError(INVALID_MSG);
      setResult(null);
      return;
    }
    setError(null);
    setResult(normalized);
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
            Run the experiment locally and upload the JSON results to visualize both scenarios: cached same-file reads
            (sync vs async APIs), and unique HTTP range fetches (sequential vs concurrent scheduling over a
            latency-bearing transport).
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

          <CachedScenarioSection title="Same file, cached (N reads of one path)" runs={result.cachedSameFile.runs} />

          <UniqueScenarioSection
            title="Unique regions over HTTP (sequential vs concurrent fetch)"
            runs={result.uniqueFiles.runs}
          />

          {metaLine && <div className="pt-2 border-t border-border/60">{metaLine}</div>}
        </div>
      )}
    </ExperimentSection>
  );
}
