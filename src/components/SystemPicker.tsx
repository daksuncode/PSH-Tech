import type { ReactNode } from "react";
import { SYSTEMS, type SystemType } from "../lib/psh";
import { pick } from "../lib/i18n";

const S = pick({ en: { title: "PV system type" }, id: { title: "Jenis PLTS" } });

// Line icons: structure in the muted stroke, panels in the accent (.panel).
const ICONS: Record<SystemType, ReactNode> = {
  rumah: (
    <svg viewBox="0 0 48 32" aria-hidden="true">
      <path d="M4 17 24 4l20 13M9 14v15h30V14M21 29v-8h6v8" />
      <path className="panel" d="m27 8.5 11 7" />
    </svg>
  ),
  komersial: (
    <svg viewBox="0 0 48 32" aria-hidden="true">
      <path d="M5 13h38v16H5zM10 18h6M10 23h6M21 18h6M21 23h6M32 18h6M32 23h6" />
      <path className="panel" d="m9 10 7-4M20.5 10l7-4M32 10l7-4" />
    </svg>
  ),
  "skala-besar": (
    <svg viewBox="0 0 48 32" aria-hidden="true">
      <path d="M2 29h44M9 19v10M16 15v10M30 19v10M37 15v10" />
      <path className="panel" d="m5 21 14-8M26 21l14-8" />
    </svg>
  ),
};

/** Jenis PLTS: sets the calculator's tariff, cost, default bill and panel cooling. */
export default function SystemPicker({ value, onChange }: { value: SystemType; onChange: (t: SystemType) => void }) {
  return (
    <section className="system-picker" aria-labelledby="system-picker-title">
      <h3 id="system-picker-title">{S.title}</h3>
      <div role="group" aria-labelledby="system-picker-title">
        {(Object.keys(SYSTEMS) as SystemType[]).map((t) => (
          <button key={t} type="button" aria-pressed={value === t} onClick={() => onChange(t)}>
            {ICONS[t]}
            <strong>{SYSTEMS[t].label}</strong>
            <span>{SYSTEMS[t].hint}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
