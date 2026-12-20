/** Presentation only. Progress is distance along a logged hex edge, after easing. */
export function smoothStep(value: number) {
  const q = Math.max(0, Math.min(1, value));
  return q * q * (3 - 2 * q);
}

/** One stride spans one cell. The middle foot lands at half a cell. The other boot
 * stays at the start, passes it, and plants on the destination. Both finish at rest.
 * Return an offset from the moving hips, so a planted boot stays fixed on both axes. */
export function hexBoot(q: number, middle: boolean) {
  // A short passing phase keeps the stride within the reach of these short legs.
  const swing = middle ? (q < 0.5 ? q / 0.3 : (q - 0.7) / 0.3) : (q - 0.2) / 0.6;
  const progress = Math.max(0, Math.min(1, swing));
  const ground = middle
    ? (q < 0.5 ? 0 : 0.5) + smoothStep(progress) * 0.5
    : smoothStep(progress);
  return { offset: ground - q, lift: Math.sin(Math.PI * progress) };
}

/** Match the slopes across consecutive steps, including the short pause until the next sim tick. */
export function edgeProgress(p: number, entering: boolean, leaving: boolean) {
  const rest = 1 - p;
  return smoothStep(p) + (entering ? p * rest * rest : 0) - (leaving ? p * p * rest : 0);
}

export function chargeProgress(p: number) {
  return p * (0.28 + p * (1.06 - 0.34 * p));
}

/** A sharp reaction followed by a longer recovery. Zero outside the impact window. */
export function impactWeight(ms: number, peak: number, end: number) {
  return ms < peak ? smoothStep(ms / peak) : 1 - smoothStep((ms - peak) / (end - peak));
}
