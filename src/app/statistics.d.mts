import type { Row, entries } from './roster';
export function attendance(d: Row, config: any): string;
export function summarize(
  rows: Row[],
  config: any,
  fields: typeof entries,
): { label: string; items: { name: string; count: number; percent: string }[] }[];
