"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { FinanceIcon } from "@/components/FinanceIcon";

export type FinanceIconChoice = {
  id: string;
  label: string;
  icon?: string;
  color?: string;
  detail?: string;
};

export function FinanceIconRail({ label, choices, selected, onSelect }: {
  label: string;
  choices: FinanceIconChoice[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ back: false, forward: false });

  function updateEdges() {
    const row = track.current;
    if (!row) return;
    const back = row.scrollLeft > 2;
    const forward = row.scrollLeft < row.scrollWidth - row.clientWidth - 2;
    setEdges((current) => current.back === back && current.forward === forward ? current : { back, forward });
  }

  useEffect(() => {
    const row = track.current;
    if (!row) return;
    const active = row.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if (active) {
      const left = active.offsetLeft - 3;
      const right = left + active.offsetWidth + 6;
      if (left < row.scrollLeft) row.scrollLeft = left;
      if (right > row.scrollLeft + row.clientWidth) row.scrollLeft = right - row.clientWidth;
    }
    updateEdges();
    const observer = new ResizeObserver(updateEdges);
    observer.observe(row);
    return () => observer.disconnect();
  }, [selected, choices.length]);

  function scroll(direction: 1 | -1) {
    const row = track.current;
    if (!row) return;
    row.scrollBy({ left: direction * row.clientWidth * .8, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  if (!choices.length) return null;
  return (
    <div className="finance-picker">
      <div className="picker-heading">
        <span>{label}</span>
        <div>
          <button type="button" disabled={!edges.back} onClick={() => scroll(-1)} aria-label={`Scroll ${label.toLowerCase()} choices left`}><ChevronLeft size={15} /></button>
          <button type="button" disabled={!edges.forward} onClick={() => scroll(1)} aria-label={`Scroll ${label.toLowerCase()} choices right`}><ChevronRight size={15} /></button>
        </div>
      </div>
      <div ref={track} className="finance-picker-track" role="group" aria-label={`${label} choices`} onScroll={updateEdges}>
        {choices.map((choice) => (
          <button key={choice.id} type="button" aria-pressed={choice.id === selected} onClick={() => onSelect(choice.id)} title={choice.label}>
            <FinanceIcon name={choice.icon} color={choice.color} />
            <strong>{choice.label}</strong>
            {choice.detail ? <small>{choice.detail}</small> : null}
          </button>
        ))}
      </div>
    </div>
  );
}
