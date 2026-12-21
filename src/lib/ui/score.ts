export type BandName = "Insufficient" | "Needs Work" | "Adequate" | "Strong" | "Excellent";

/** Number of filled ticks (0-10) on the mark scale for a /100 score. */
export function markTicksFilled(score: number | null | undefined): number {
  if (score == null || Number.isNaN(score)) return 0;
  return Math.min(10, Math.max(0, Math.round(score / 10)));
}

const BANDS: Array<{ name: BandName; floor: number }> = [
  { name: "Insufficient", floor: 0 },
  { name: "Needs Work", floor: 45 },
  { name: "Adequate", floor: 65 },
  { name: "Strong", floor: 80 },
  { name: "Excellent", floor: 90 },
];

export function scoreBand(score: number): { name: BandName; floor: number; next: number | null } {
  let index = 0;
  for (let i = 0; i < BANDS.length; i++) {
    if (score >= BANDS[i].floor) index = i;
  }
  return { name: BANDS[index].name, floor: BANDS[index].floor, next: BANDS[index + 1]?.floor ?? null };
}
