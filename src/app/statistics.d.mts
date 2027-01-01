import type { Row, entries } from './roster';
export function ageLabel(d: string | undefined, date: string): string;
export function rsvpLabel(value?: boolean): string;
export function attendance(d: Row, config: any): string;
export function summarize(
  rows: Row[],
  config: any,
  fields: typeof entries,
): { label: string; items: { name: string; count: number; percent: string }[] }[];
