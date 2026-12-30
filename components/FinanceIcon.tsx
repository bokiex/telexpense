import type { CSSProperties } from "react";

const artwork: Record<string, string> = {
  Brand: "brand", Add: "add", History: "history", Budget: "budget", Allocation: "allocation",
  Graphs: "trend", Savings: "goal", Card: "card", Repeat: "repeat", Transfer: "transfer",
  Wallet: "wallet", Home: "needs", ShoppingCart: "groceries", Car: "car", Tv: "tv",
  ShoppingBag: "wants", Shield: "shield", TrendingUp: "trend", Briefcase: "briefcase",
  Utensils: "food", Coffee: "coffee", Heart: "heart", BookOpen: "book", Music: "music",
  Plane: "plane", Banknote: "income", Transport: "travel", Leisure: "fun"
};

export function FinanceIcon({ name, color }: { name?: string; color?: string }) {
  const art = name && Object.hasOwn(artwork, name) ? artwork[name] : artwork.Wallet;
  const accent = color && /^#[0-9a-f]{6}$/i.test(color) ? color : undefined;
  return (
    <svg className="finance-icon" viewBox={art === "brand" ? "0 0 48 48" : "0 0 56 56"} aria-hidden="true" focusable="false">
      <use href={`/finance-icons-v1.svg#art-${art}`} />
      {accent ? <circle cx="47" cy="47" r="5" fill={accent} stroke="white" style={{ strokeWidth: 2 } satisfies CSSProperties} /> : null}
    </svg>
  );
}
