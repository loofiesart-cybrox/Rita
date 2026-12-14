'use client';

import React, { useMemo, useState } from 'react';
import { formatPctChange, formatUsdPrice } from '@/lib/format';
import type { MarketChartPoint } from '@/types';

interface SingleChartProps {
  mode: 'single';
  points: MarketChartPoint[];
  positive?: boolean;
  height?: number;
}

interface CompareSeries {
  label: string;
  color: string;
  points: MarketChartPoint[];
}

interface CompareChartProps {
  mode: 'compare';
  series: [CompareSeries, CompareSeries];
  height?: number;
}

type PriceChartProps = SingleChartProps | CompareChartProps;

export function PriceChart(props: PriceChartProps) {
  const height = props.height ?? 180;
  const width = 560;
  const padX = 8;
  const padY = 14;
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const singleData = useMemo(() => {
    if (props.mode !== 'single' || props.points.length < 2) return null;
    const pts = props.points;
    const prices = pts.map((p) => p.priceUsd);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const range = max - min || max * 0.01 || 1;

    const coords = pts.map((p, i) => {
      const x = padX + (i / (pts.length - 1)) * (width - padX * 2);
      const y = padY + (1 - (p.priceUsd - min) / range) * (height - padY * 2);
      return { x, y, point: p };
    });

    const linePath = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(2)} ${c.y.toFixed(2)}`)
      .join(' ');

    const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(
      2
    )} ${height} L ${coords[0].x.toFixed(2)} ${height} Z`;

    const isPositive =
      props.positive ?? pts[pts.length - 1].priceUsd >= pts[0].priceUsd;

    return { coords, linePath, areaPath, min, max, isPositive };
  }, [props, height]);

  const compareData = useMemo(() => {
    if (props.mode !== 'compare') return null;
    const [s1, s2] = props.series;
    if (s1.points.length < 2 || s2.points.length < 2) return null;

    const normalize = (pts: MarketChartPoint[]) => {
      const base = pts[0].priceUsd || 1;
      return pts.map((p) => ({
        timestamp: p.timestamp,
        pct: ((p.priceUsd - base) / base) * 100,
      }));
    };

    const n1 = normalize(s1.points);
    const n2 = normalize(s2.points);
    const allPcts = [...n1.map((p) => p.pct), ...n2.map((p) => p.pct), 0];
    const min = Math.min(...allPcts);
    const max = Math.max(...allPcts);
    const range = max - min || 1;

    const toCoords = (arr: { timestamp: number; pct: number }[]) =>
      arr.map((p, i) => ({
        x: padX + (i / (arr.length - 1)) * (width - padX * 2),
        y: padY + (1 - (p.pct - min) / range) * (height - padY * 2),
        pct: p.pct,
        timestamp: p.timestamp,
      }));

    const c1 = toCoords(n1);
    const c2 = toCoords(n2);
    const zeroY = padY + (1 - (0 - min) / range) * (height - padY * 2);

    const toPath = (coords: { x: number; y: number }[]) =>
      coords
        .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(2)} ${c.y.toFixed(2)}`)
        .join(' ');

    return {
      c1,
      c2,
      path1: toPath(c1),
      path2: toPath(c2),
      zeroY,
      s1Label: s1.label,
      s1Color: s1.color,
      s2Label: s2.label,
      s2Color: s2.color,
    };
  }, [props, height]);

  if (props.mode === 'single') {
    if (!singleData) {
      return (
        <div
          className="flex items-center justify-center rounded-xl border border-border-hairline bg-bg-muted/50 text-xs text-text-muted"
          style={{ height }}
        >
          Historical chart unavailable
        </div>
      );
    }

    const stroke = singleData.isPositive ? 'var(--accent)' : 'var(--danger)';
    const activeIdx =
      hoverIndex !== null
        ? Math.min(hoverIndex, singleData.coords.length - 1)
        : singleData.coords.length - 1;
    const active = singleData.coords[activeIdx];

    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs text-text-muted tabular-nums">
          <span>
            {hoverIndex !== null
              ? `${formatUsdPrice(active.point.priceUsd)} · ${new Date(
                  active.point.timestamp
                ).toLocaleString([], {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}`
              : `Low ${formatUsdPrice(singleData.min)}`}
          </span>
          <span>High {formatUsdPrice(singleData.max)}</span>
        </div>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full overflow-visible select-none"
          style={{ height }}
          onMouseLeave={() => setHoverIndex(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            const idx = Math.round(relX * (singleData.coords.length - 1));
            setHoverIndex(idx);
          }}
        >
          <defs>
            <linearGradient id="ritaChartFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={stroke} stopOpacity="0.16" />
              <stop offset="100%" stopColor={stroke} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={singleData.areaPath} fill="url(#ritaChartFill)" />
          <path
            d={singleData.linePath}
            fill="none"
            stroke={stroke}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {hoverIndex !== null && (
            <>
              <line
                x1={active.x}
                x2={active.x}
                y1={0}
                y2={height}
                stroke="var(--border-hairline)"
                strokeDasharray="3 3"
              />
              <circle
                cx={active.x}
                cy={active.y}
                r="4"
                fill={stroke}
                stroke="var(--bg-surface)"
                strokeWidth="2"
              />
            </>
          )}
        </svg>
      </div>
    );
  }

  if (!compareData) {
    return (
      <div
        className="flex items-center justify-center rounded-xl border border-border-hairline bg-bg-muted/50 text-xs text-text-muted"
        style={{ height }}
      >
        Comparison chart unavailable
      </div>
    );
  }

  const maxIdx = Math.min(compareData.c1.length, compareData.c2.length) - 1;
  const activeIdx = hoverIndex !== null ? Math.min(hoverIndex, maxIdx) : maxIdx;
  const p1 = compareData.c1[activeIdx];
  const p2 = compareData.c2[activeIdx];

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-medium text-text-primary">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: compareData.s1Color }}
            />
            {compareData.s1Label}: {formatPctChange(p1.pct)}
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-text-primary">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: compareData.s2Color }}
            />
            {compareData.s2Label}: {formatPctChange(p2.pct)}
          </span>
        </div>
        <span className="text-text-muted">Normalized %</span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full overflow-visible select-none"
        style={{ height }}
        onMouseLeave={() => setHoverIndex(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          setHoverIndex(Math.round(relX * maxIdx));
        }}
      >
        <line
          x1={padX}
          x2={width - padX}
          y1={compareData.zeroY}
          y2={compareData.zeroY}
          stroke="var(--border-hairline)"
          strokeDasharray="4 4"
        />
        <path
          d={compareData.path1}
          fill="none"
          stroke={compareData.s1Color}
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d={compareData.path2}
          fill="none"
          stroke={compareData.s2Color}
          strokeWidth="2"
          strokeLinecap="round"
        />
        {hoverIndex !== null && (
          <>
            <line
              x1={p1.x}
              x2={p1.x}
              y1={0}
              y2={height}
              stroke="var(--border-hairline)"
              strokeDasharray="3 3"
            />
            <circle cx={p1.x} cy={p1.y} r="3.5" fill={compareData.s1Color} />
            <circle cx={p2.x} cy={p2.y} r="3.5" fill={compareData.s2Color} />
          </>
        )}
      </svg>
    </div>
  );
}
