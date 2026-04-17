"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "@/lib/utils";

interface ChartDataPoint {
  name?: string;
  [key: string]: string | number | undefined;
}

interface ExperimentChartProps {
  data: ChartDataPoint[];
  type: "bar" | "line";
  dataKeys: { key: string; color: string; label: string }[];
  /** Defaults to categorical key `name`. */
  xKey?: string;
  /** Defaults to `category`. Use `number` for linear/log scales. */
  xType?: "category" | "number";
  /** Defaults to `linear` when `xType="number"`. */
  xScale?: "auto" | "linear" | "log";
  /** Only used when `xType="number"`. */
  xDomain?: [number | "auto" | "dataMin", number | "auto" | "dataMax"];
  /** Only used when `xType="number"`. */
  xTicks?: number[];
  xLabel?: string;
  yLabel?: string;
  /** Horizontal reference (e.g. sequential baseline); extends Y domain when outside data range. */
  referenceLine?: { y: number; label: string };
  /** Vertical reference (e.g. warmup/timed boundary). */
  verticalReferenceLine?: { x: string | number; label: string };
  className?: string;
}

const PURPLE = "#761D72";
const PURPLE_LIGHT = "#a855a8";
const TEAL = "#0d9488";
const ORANGE = "#ea580c";

export function ExperimentChart({
  data,
  type,
  dataKeys,
  xKey = "name",
  xType = "category",
  xScale,
  xDomain,
  xTicks,
  xLabel,
  yLabel,
  referenceLine,
  verticalReferenceLine,
  className,
}: ExperimentChartProps) {
  const colorMap: Record<string, string> = {
    purple: PURPLE,
    "purple-light": PURPLE_LIGHT,
    teal: TEAL,
    orange: ORANGE,
  };

  const gridStroke = "hsl(var(--chart-grid) / 1)";
  const tooltipBorder = "hsl(var(--border) / 1)";
  const showDots = data.length <= 120;

  const xAxisCommon = {
    tick: { fontSize: 12, fontFamily: "var(--font-jetbrains-mono)" },
    label: xLabel ? ({ value: xLabel, position: "insideBottom", offset: -2 } as const) : undefined,
  };

  return (
    <div className={cn("rounded-lg border bg-card p-5 animate-fade-in", className)}>
      <ResponsiveContainer width="100%" height={300}>
        {type === "bar" ? (
          <BarChart data={data} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
            <XAxis
              {...xAxisCommon}
              dataKey={xKey}
              type={xType === "number" ? "number" : "category"}
              scale={xType === "number" ? (xScale ?? "linear") : undefined}
              domain={xType === "number" ? (xDomain ?? ["auto", "auto"]) : undefined}
              ticks={xType === "number" ? xTicks : undefined}
            />
            <YAxis
              tick={{ fontSize: 12, fontFamily: "var(--font-jetbrains-mono)" }}
              label={yLabel ? { value: yLabel, angle: -90, position: "insideLeft" } : undefined}
            />
            <Tooltip
              contentStyle={{
                fontFamily: "var(--font-jetbrains-mono)",
                fontSize: 12,
                borderRadius: 8,
                border: `1px solid ${tooltipBorder}`,
              }}
            />
            <Legend wrapperStyle={{ fontFamily: "var(--font-sans)", fontSize: 12 }} />
            {dataKeys.map((dk) => (
              <Bar
                key={dk.key}
                dataKey={dk.key}
                name={dk.label}
                fill={colorMap[dk.color] || dk.color}
                radius={[4, 4, 0, 0]}
              />
            ))}
            {referenceLine ? (
              <ReferenceLine
                y={referenceLine.y}
                ifOverflow="extendDomain"
                stroke="hsl(var(--muted-foreground))"
                strokeDasharray="5 5"
                strokeWidth={1.5}
                label={{
                  value: referenceLine.label,
                  position: "insideTopRight",
                  fill: "hsl(var(--muted-foreground))",
                  fontSize: 11,
                  fontFamily: "var(--font-sans)",
                }}
              />
            ) : null}
            {verticalReferenceLine ? (
              <ReferenceLine
                x={verticalReferenceLine.x}
                stroke="hsl(var(--muted-foreground))"
                strokeDasharray="5 5"
                strokeWidth={1.5}
                label={{
                  value: verticalReferenceLine.label,
                  position: "insideTopLeft",
                  fill: "hsl(var(--muted-foreground))",
                  fontSize: 11,
                  fontFamily: "var(--font-sans)",
                }}
              />
            ) : null}
          </BarChart>
        ) : (
          <LineChart data={data} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
            <XAxis
              {...xAxisCommon}
              dataKey={xKey}
              type={xType === "number" ? "number" : "category"}
              scale={xType === "number" ? (xScale ?? "linear") : undefined}
              domain={xType === "number" ? (xDomain ?? ["auto", "auto"]) : undefined}
              ticks={xType === "number" ? xTicks : undefined}
            />
            <YAxis
              tick={{ fontSize: 12, fontFamily: "var(--font-jetbrains-mono)" }}
              label={yLabel ? { value: yLabel, angle: -90, position: "insideLeft" } : undefined}
            />
            <Tooltip
              contentStyle={{
                fontFamily: "var(--font-jetbrains-mono)",
                fontSize: 12,
                borderRadius: 8,
                border: `1px solid ${tooltipBorder}`,
              }}
            />
            <Legend wrapperStyle={{ fontFamily: "var(--font-sans)", fontSize: 12 }} />
            {dataKeys.map((dk) => (
              <Line
                key={dk.key}
                type="monotone"
                dataKey={dk.key}
                name={dk.label}
                stroke={colorMap[dk.color] || dk.color}
                strokeWidth={2}
                dot={showDots ? { r: 3 } : false}
              />
            ))}
            {referenceLine ? (
              <ReferenceLine
                y={referenceLine.y}
                ifOverflow="extendDomain"
                stroke="hsl(var(--muted-foreground))"
                strokeDasharray="5 5"
                strokeWidth={1.5}
                label={{
                  value: referenceLine.label,
                  position: "insideTopRight",
                  fill: "hsl(var(--muted-foreground))",
                  fontSize: 11,
                  fontFamily: "var(--font-sans)",
                }}
              />
            ) : null}
            {verticalReferenceLine ? (
              <ReferenceLine
                x={verticalReferenceLine.x}
                stroke="hsl(var(--muted-foreground))"
                strokeDasharray="5 5"
                strokeWidth={1.5}
                label={{
                  value: verticalReferenceLine.label,
                  position: "insideTopLeft",
                  fill: "hsl(var(--muted-foreground))",
                  fontSize: 11,
                  fontFamily: "var(--font-sans)",
                }}
              />
            ) : null}
          </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
