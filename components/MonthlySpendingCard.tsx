"use client";

import { Eye, EyeOff, TrendingDown, TrendingUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatAmount } from "@/lib/amountFormat";

const bills = [
  { x: -69, y: -87, turn: -32, delay: 0, face: "#a2edca", ink: "#2f9677" },
  { x: 81, y: -75, turn: 28, delay: 120, face: "#ffd1a3", ink: "#c07449" },
  { x: 20, y: -108, turn: 11, delay: 240, face: "#aee9d3", ink: "#2c936f" }
];

function WalletArt() {
  return (
    <svg className="wallet-scene" viewBox="0 0 260 216" aria-hidden="true">
      <circle cx="149" cy="116" r="81" fill="#f8f1ff" opacity=".77" />
      <circle cx="149" cy="116" r="98" fill="none" stroke="#c5a8ef" strokeDasharray="3 6" opacity=".65" />
      <circle cx="149" cy="116" r="68" fill="none" stroke="#dbc7f6" />
      <path d="M63 77v14m-7-7h14M223 125v18m-9-9h18" stroke="#ab84dc" strokeWidth="2.3" />
      <circle cx="210" cy="63" r="4" fill="#b695e5" /><circle cx="68" cy="164" r="4" fill="#b695e5" />
      <ellipse className="wallet-shadow" cx="148" cy="177" rx="65" ry="10" fill="#5a35a8" opacity=".16" />
      <g className="wallet-body">
        <path d="M94 120v-10a10 10 0 0 1 8-10l68-13a10 10 0 0 1 12 10v28Z" fill="#5b40a7" />
        <path d="m114 109 53-11a6 6 0 0 1 7 5l4 15-61 10Z" fill="#81dbbc" />
        <rect x="91" y="104" width="104" height="72" rx="13" fill="#6c48bf" />
        <rect x="89" y="106" width="106" height="63" rx="13" fill="#986be3" />
        <path d="M98 147v-27a6 6 0 0 1 6-6h74" fill="none" stroke="#c49ff2" strokeWidth="2.5" />
        <path d="M171 127h28v22h-28a11 11 0 1 1 0-22Z" fill="#c4a1f3" />
        <circle cx="171" cy="138" r="4" fill="#6c48bf" />
      </g>
      {bills.map(({ x, y, turn, delay, face, ink }) => (
        <g key={x} transform="translate(115 111)">
          <g className="wallet-bill" style={{ "--cash-x": `${x}px`, "--cash-y": `${y}px`, "--cash-turn": `${turn}deg`, animationDelay: `${delay}ms` } as React.CSSProperties}>
            <rect x="1" y="1" width="54" height="29" rx="6" fill={ink} />
            <rect x="1" y="1" width="54" height="26" rx="6" fill={face} />
            <rect x="5" y="5" width="46" height="18" rx="4" fill="none" stroke={ink} opacity=".62" />
            <circle cx="28" cy="14" r="6.1" fill={ink} />
            <path d="M28 10v8m2-6h-3a1 1 0 1 0 0 2h2a1 1 0 1 1 0 2h-3" stroke="white" fill="none" strokeWidth="1.2" />
          </g>
        </g>
      ))}
    </svg>
  );
}

export function MonthlySpendingCard({ month, amount, previous, remaining, visible, onToggle, onBudget, onGraphs }: {
  month: string;
  amount: number;
  previous?: { amount: number; label: string };
  remaining?: number;
  visible: boolean;
  onToggle: () => void;
  onBudget: () => void;
  onGraphs: () => void;
}) {
  const card = useRef<HTMLElement>(null);
  const [played, setPlayed] = useState(false);
  useEffect(() => {
    setPlayed(false);
    const node = card.current;
    if (!node || !amount || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setPlayed(true);
        observer.disconnect();
      }
    }, { threshold: .36, rootMargin: "0px 0px -44px 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [amount, month]);

  const change = previous?.amount ? (amount - previous.amount) / previous.amount : undefined;
  const Direction = change !== undefined && change > 0 ? TrendingUp : TrendingDown;
  return (
    <section ref={card} className="spending-hero" data-playing={played && visible || undefined} aria-labelledby="monthly-spending-title">
      <div className="section-line">
        <div><p className="eyebrow">Ordinary spending</p><h2 id="monthly-spending-title">Spent this month</h2></div>
        <Button className="hero-visibility" variant="icon" onClick={onToggle} aria-label={visible ? "Hide spending total" : "Show spending total"}>
          {visible ? <Eye size={16} /> : <EyeOff size={16} />}
        </Button>
      </div>
      <WalletArt />
      <div className="monthly-spending-data" aria-live="polite">
        <strong className="monthly-spending-total">{visible ? `S$${formatAmount(amount)}` : "••••••"}</strong>
        {visible && previous && change !== undefined ? (
          <p className="spending-comparison" data-more={change > 0 || undefined}>
            {change !== 0 ? <Direction size={13} aria-hidden="true" /> : null}
            {change === 0 ? `Same as ${previous.label}` : `${Math.abs(change * 100).toFixed(1)}% ${change > 0 ? "more" : "less"} than ${previous.label}`}
          </p>
        ) : null}
        {visible ? <p className="spending-budget-note">{remaining === undefined ? "No budget targets set this month" : `S$${formatAmount(Math.abs(remaining))} ${remaining < 0 ? "over the budget" : "left in the plan"}`}</p> : null}
      </div>
      <div className="spending-links">
        <Button className="link-button" variant="ghost" onClick={onBudget}>View budget</Button>
        <Button className="link-button" variant="ghost" onClick={onGraphs}>View graphs</Button>
      </div>
    </section>
  );
}
