export const RIG_GAPS_MM = [
  ...Array.from({ length: 36 }, (_, k) => 12 - 0.25 * k),
  ...Array.from({ length: 31 }, (_, k) => 3 - 0.1 * k),
  ...Array.from({ length: 8 }, (_, k) => -0.05 * (k + 1)),
];
export const RIG_COUNT = RIG_GAPS_MM.length;
export const RIG_MAX_GAP = RIG_GAPS_MM[0];
export const RIG_MIN_GAP = RIG_GAPS_MM[RIG_COUNT - 1];
export const rigUrl = (k) => `assets/img/calib/rig_${String(k).padStart(2, "0")}.webp?v=1`;

export function rigAtGap(mm) {
  let best = 0;
  for (let k = 1; k < RIG_COUNT; k++) if (Math.abs(RIG_GAPS_MM[k] - mm) < Math.abs(RIG_GAPS_MM[best] - mm)) best = k;
  return best;
}
export const RIG_TOUCH = rigAtGap(0);
