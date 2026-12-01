"use client";

import { useState, type PointerEvent } from "react";
import styles from "./performance.module.css";

export type Series = { name: string; values: (number | null)[] };
type Props = { title: string; unit: string; labels: string[]; series: Series[]; target?: { value: number; label: string } };

const WIDTH = 800, HEIGHT = 220, LEFT = 52, RIGHT = 56, TOP = 14, BOTTOM = 24;
const COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)"];
const format = (value: number) => (value >= 100 ? Math.round(value).toLocaleString("en-US") : String(Math.round(value * 10) / 10));

// A round number at or above the largest value.
export function niceMax(value: number) {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 2.5, 5, 10].map(step => step * power).find(step => step >= value) ?? 10 * power;
}

// A gap in the data is a gap in the line; a lone point between gaps is drawn as a dot by a zero-length segment.
export function linePath(values: (number | null)[], x: (index: number) => number, y: (value: number) => number) {
  return values.map((value, index) => value === null ? "" : `${index > 0 && values[index - 1] !== null ? "L" : "M"}${x(index).toFixed(1)} ${y(value).toFixed(1)}${values[index - 1] == null && values[index + 1] == null ? "h0" : ""}`).join("");
}

export function PerformanceChart({ title, unit, labels, series, target }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(target?.value ?? 0, ...series.flatMap(item => item.values.map(value => value ?? 0))));
  const x = (index: number) => LEFT + (labels.length < 2 ? 0 : (index / (labels.length - 1)) * (WIDTH - LEFT - RIGHT));
  const y = (value: number) => TOP + (1 - value / max) * (HEIGHT - TOP - BOTTOM);
  const move = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = ((event.clientX - box.left) / box.width) * WIDTH;
    const index = Math.round(((at - LEFT) / (WIDTH - LEFT - RIGHT)) * (labels.length - 1));
    setHover(Math.min(labels.length - 1, Math.max(0, index)));
  };
  const empty = series.every(item => item.values.every(value => value === null));

  return <figure className={styles.chart}>
    <figcaption>{title}</figcaption>
    {series.length > 1 && <ul className={styles.legend}>{series.map((item, index) => <li key={item.name}><span className={styles.swatch} style={{ background: COLORS[index] }} />{item.name}</li>)}</ul>}
    {empty ? <p className="muted">No data in this range yet.</p> : <>
      <svg className={styles.plot} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`${title}, in ${unit}`} onPointerMove={move} onPointerLeave={() => setHover(null)}>
        {[0, 0.5, 1].map(part => <g key={part}>
          <line className={styles.grid} x1={LEFT} x2={WIDTH - RIGHT} y1={y(part * max)} y2={y(part * max)} />
          <text className={styles.axis} x={LEFT - 6} y={y(part * max) + 4} textAnchor="end">{format(part * max)}</text>
        </g>)}
        {target && <><line className={styles.target} x1={LEFT} x2={WIDTH - RIGHT} y1={y(target.value)} y2={y(target.value)} /><text className={styles.axis} x={LEFT + 4} y={y(target.value) - 4}>{target.label}</text></>}
        <text className={styles.axis} x={LEFT} y={HEIGHT - 6}>{labels[0]}</text>
        <text className={styles.axis} x={WIDTH - RIGHT} y={HEIGHT - 6} textAnchor="end">{labels.at(-1)}</text>
        {series.map((item, index) => <path key={item.name} d={linePath(item.values, x, y)} fill="none" stroke={COLORS[index]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)}
        {hover !== null && <line className={styles.cursor} x1={x(hover)} x2={x(hover)} y1={TOP} y2={HEIGHT - BOTTOM} />}
      </svg>
      {hover !== null && <div className={styles.tooltip} style={hover > labels.length / 2 ? { left: "5rem" } : { right: "5rem" }}>
        <strong>{labels[hover]}</strong>
        {series.map(item => <div key={item.name}>{item.name}: {item.values[hover] === null ? "no requests" : `${format(item.values[hover]!)} ${unit}`}</div>)}
      </div>}
    </>}
  </figure>;
}
