"use client";

import { useEffect, useId, useRef, useState } from "react";
import { FinanceIcon } from "@/components/FinanceIcon";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { formatAmount } from "@/lib/amountFormat";

export type IncomeAllocation = { incomeCents: number; spentCents: number; savedCents: number; unallocatedCents: number };
export type TrendPoint = { periodStart: string; spentCents: number };
export type SpendingSeries = Record<"daily" | "weekly" | "monthly", TrendPoint[]>;
type BudgetSplit = { label: string; cents: number; color: string; icon: string };

const amount = (cents: number) => `S$${formatAmount(cents)}`;
const shortDate = new Intl.DateTimeFormat("en-SG", { day: "numeric", month: "short", timeZone: "UTC" });
const shortMonth = new Intl.DateTimeFormat("en-SG", { month: "short", timeZone: "UTC" });
const axisNumber = new Intl.NumberFormat("en-SG", { maximumFractionDigits: 2 });
const baseTrack = "#ebe4f5";

export function IncomeAllocationCard({ allocation }: { allocation: IncomeAllocation }) {
  const title = useId();
  const [selection, setSelection] = useState<number | null>(null);
  const income = Math.max(0, allocation.incomeCents);
  const overallocated = allocation.unallocatedCents < 0;
  const items = [
    { label: "Spent", cents: allocation.spentCents, color: "#9368ee" },
    { label: "Saved / invested", cents: allocation.savedCents, color: "#45c49b" },
    { label: overallocated ? "Over-allocated" : "Unallocated", cents: Math.abs(allocation.unallocatedCents), color: overallocated ? "#cd5b7d" : "#f5ae7b" }
  ];
  const center = selection === null ? { label: "income", cents: income } : items[selection];
  const total = Math.max(income, allocation.spentCents + allocation.savedCents);
  let start = 0;
  return (
    <section className="graphs-card allocation-panel" aria-labelledby={title}>
      <div className="panel-title"><FinanceIcon name="Allocation" /><div><h2 id={title}>Income allocation</h2><p>Where this month’s income went</p></div></div>
      <div className="allocation-body">
        <div className="allocation-donut">
          <svg key={`${income}:${allocation.spentCents}:${allocation.savedCents}`} viewBox="0 0 160 160" aria-hidden="true">
            <circle cx="80" cy="80" r="66" fill="none" stroke={baseTrack} strokeWidth="13" />
            <g transform="rotate(-90 80 80)">
              {items.map(({ label, cents, color }, index) => {
                if (!income || cents <= 0 || index === 2 && overallocated) return null;
                const share = cents / total * 100;
                const gap = Math.min(4.4, share / 2);
                const offset = -start - gap / 2;
                start += share;
                const arc = share === 100 ? 100 : share - gap;
                return <circle key={label} className="allocation-arc" cx="80" cy="80" r="66" fill="none" stroke={color} strokeWidth="13" strokeLinecap="round" pathLength="100" strokeDashoffset={share === 100 ? 0 : offset} style={{ "--arc-length": arc, opacity: selection === null || selection === index || selection === 2 && overallocated ? 1 : .25 } as React.CSSProperties} />;
              })}
            </g>
          </svg>
          <div className="allocation-donut-total" aria-live="polite"><strong key={center.label}>{amount(center.cents)}</strong><span>{center.label}</span></div>
        </div>
        <div className="allocation-rows" role="group" aria-label="Highlight an income allocation">
          {items.map((item, index) => (
            <Button key={item.label} variant="ghost" aria-pressed={selection === index} onClick={() => setSelection(selection === index ? null : index)}>
              <i style={{ backgroundColor: item.color }} aria-hidden="true" /><span>{item.label}</span><strong>{amount(item.cents)}</strong>
            </Button>
          ))}
        </div>
      </div>
      {!income ? <p className="graphs-note">No income recorded for this month.</p> : overallocated ? <p className="graphs-note">Spending and savings exceed recorded income.</p> : null}
    </section>
  );
}

export function BudgetSplitCard({ groups }: { groups: BudgetSplit[] }) {
  const title = useId();
  const total = groups.reduce((sum, group) => sum + group.cents, 0);
  return (
    <section className="graphs-card budget-split-panel" aria-labelledby={title}>
      <div className="section-line"><div className="panel-title"><FinanceIcon name="Budget" /><div><h2 id={title}>Budget split</h2><p>How your planned budget is divided</p></div></div><div className="split-total"><strong>{amount(total)}</strong><small>Total budget</small></div></div>
      {total ? <div className="budget-split-bar" aria-hidden="true">{groups.filter((group) => group.cents > 0).map((group) => <span key={group.label} style={{ flexGrow: group.cents, background: group.color }} />)}</div> : <p className="graphs-note">No budget targets set for this month.</p>}
      <ul className="budget-split-items">
        {groups.map((group) => (
          <li key={group.label}><FinanceIcon name={group.icon} /><div><span>{group.label}</span><strong>{amount(group.cents)}</strong></div><small>{total ? Math.round(group.cents / total * 100) : 0}%</small></li>
        ))}
      </ul>
    </section>
  );
}

const periods = ["daily", "weekly", "monthly"] as const;
const units = { daily: "day", weekly: "week", monthly: "month" } as const;
type Period = (typeof periods)[number];

export function SpendingTrend({ trend, onViewHistory }: { trend: SpendingSeries; onViewHistory: () => void }) {
  const [period, setPeriod] = useState<Period>("weekly");
  const title = useId();
  const points = trend[period];
  const unit = units[period];
  const sum = points.reduce((total, item) => total + item.spentCents, 0);
  const average = points.length ? Math.round(sum / points.length) : 0;
  return (
    <section className="graphs-card spending-trend-panel" aria-labelledby={title}>
      <div className="trend-heading">
        <div className="panel-title"><FinanceIcon name="Graphs" /><h2 id={title}>Spending trend</h2></div>
        <ToggleGroup className="trend-toggle" type="single" value={period} onValueChange={(value) => { if (periods.some((item) => item === value)) setPeriod(value as Period); }} aria-label="Spending trend period">
          <ToggleGroupItem value="daily">Daily</ToggleGroupItem><ToggleGroupItem value="weekly">Weekly</ToggleGroupItem><ToggleGroupItem value="monthly">Monthly</ToggleGroupItem>
        </ToggleGroup>
      </div>
      <div className="trend-average" aria-live="polite"><strong>{amount(average)}</strong><span>Average per {unit}{points.length ? ` · ${points.length} ${points.length === 1 ? unit : `${unit}s`}` : ""}</span></div>
      {points.length ? <TrendPlot key={`${period}:${points.at(-1)?.periodStart}`} series={points} period={period} /> : <p className="trend-note">No ordinary spending recorded for this period.</p>}
      <div className="trend-footer"><span>Excludes savings, investments and transfers.</span><Button className="link-button" variant="ghost" onClick={onViewHistory}>View history</Button></div>
    </section>
  );
}

function TrendPlot({ series, period }: { series: TrendPoint[]; period: Period }) {
  const plot = useRef<HTMLDivElement>(null);
  const gradient = useId();
  const help = useId();
  const [index, setIndex] = useState(Math.floor(series.length / 2));
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    const node = plot.current;
    if (!node || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) { setEntered(true); observer.disconnect(); }
    }, { threshold: .24 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const max = Math.max(100, ...series.map((point) => point.spentCents));
  const base = 10 ** Math.floor(Math.log10(max / 4));
  const step = ([1, 2, 2.5, 5, 10].find((factor) => factor * base >= max / 4) ?? 10) * base;
  const top = 5, bottom = 96, width = 1000, height = 200;
  const points = series.map((point, i) => ({ ...point, x: series.length === 1 ? 50 : 1 + i / (series.length - 1) * 98, y: bottom - point.spentCents / (step * 4) * (bottom - top) }));
  const current = points[Math.min(index, points.length - 1)];
  const date = (value: string) => new Date(`${value.length === 7 ? `${value}-01` : value}T00:00:00Z`);
  const label = (value: string) => (period === "monthly" ? shortMonth : shortDate).format(date(value));
  const describe = `${period === "weekly" ? "Week of " : ""}${label(current.periodStart)}`;
  const ticks = Array.from({ length: 5 }, (_, i) => ({ y: top + (bottom - top) / 4 * i, value: (4 - i) * step / 100 }));
  const xTicks = points.filter((_, i) => period !== "daily" || i === points.length - 1 || i % 7 === 0 && i < points.length - 4);
  const coords = points.map(({ x, y }) => ({ x: x / 100 * width, y: y / 100 * height }));
  const line = coords.map(({ x, y }, i) => {
    if (!i) return `M ${x} ${y}`;
    const last = coords[i - 1];
    const curve = (x - last.x) * .4;
    return `C ${last.x + curve} ${last.y}, ${x - curve} ${y}, ${x} ${y}`;
  }).join(" ");
  const area = `${line} L ${coords.at(-1)!.x} ${bottom / 100 * height} L ${coords[0].x} ${bottom / 100 * height} Z`;
  const setPoint = (clientX: number) => {
    const bounds = plot.current?.getBoundingClientRect();
    if (!bounds?.width) return;
    const position = ((clientX - bounds.left) / bounds.width * 100 - 1) / 98;
    setIndex(Math.max(0, Math.min(points.length - 1, Math.round(position * (points.length - 1)))));
  };

  return (
    <div className="trend-grid-layout">
      <div className="trend-axis trend-axis-y" aria-hidden="true">{ticks.map(({ y, value }) => <span key={y} style={{ top: `${y}%` }}>{value >= 1000 ? `$${axisNumber.format(value / 1000)}k` : `$${axisNumber.format(value)}`}</span>)}</div>
      <div ref={plot} className="trend-plot" data-entered={entered || undefined} tabIndex={0} role="slider" aria-label="Spending data point" aria-describedby={help} aria-valuemin={1} aria-valuemax={points.length} aria-valuenow={Math.min(index + 1, points.length)} aria-valuetext={`${describe}, ${amount(current.spentCents)} ordinary spend`}
        onPointerMove={(event) => { if (event.pointerType === "mouse") setPoint(event.clientX); }} onClick={(event) => setPoint(event.clientX)} onKeyDown={(event) => {
          const step = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : 0;
          if (!step && event.key !== "Home" && event.key !== "End") return;
          event.preventDefault();
          setIndex((value) => event.key === "Home" ? 0 : event.key === "End" ? points.length - 1 : Math.max(0, Math.min(points.length - 1, value + step)));
        }}>
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#bc8bff" stopOpacity=".47" /><stop offset="1" stopColor="#9a6bf6" stopOpacity=".025" /></linearGradient></defs>
          {ticks.map(({ y }) => <line key={y} className="trend-grid-rule" x1="0" y1={y * 2} x2={width} y2={y * 2} />)}
          <g className="trend-plot-art"><path d={area} fill={`url(#${gradient})`} /><path d={line} className="trend-curve" /></g>
        </svg>
        <div className="trend-selection" aria-hidden="true" style={{ "--point-x": `${current.x}%`, "--point-y": `${current.y}%` } as React.CSSProperties}>
          <i /><b /><div className="trend-tooltip" data-side={current.y < 28 ? current.x < 60 ? "right" : "left" : "above"}><small>{describe}</small><strong>{amount(current.spentCents)}</strong></div>
        </div>
      </div>
      <div className="trend-axis trend-axis-x" aria-hidden="true">{xTicks.map((point) => <span key={point.periodStart} style={{ left: `${point.x}%` }}>{label(point.periodStart)}</span>)}</div>
      <span id={help} className="visually-hidden">Use the arrow keys to move between points, or Home and End to jump to the first or last point.</span>
    </div>
  );
}
