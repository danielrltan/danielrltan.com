export function holdOffset(
  s: number,
  s0: number,
  s1: number,
  L: number,
  engage: boolean,
  release: boolean,
): number {
  if (!(L > 0)) return 0;
  const h = L / 2;
  let o = 0;
  if (engage) {
    const u = s - (s0 - h);
    if (u > 0 && u < L) o += u <= h ? (u * u) / (2 * L) : h - u + (u * u) / (2 * L);
  }
  if (release) {
    const u = s - (s1 - h);
    if (u > 0 && u < L) o -= u <= h ? (u * u) / (2 * L) : h - u + (u * u) / (2 * L);
  }
  return o;
}

export function stageTop(
  s: number,
  s0: number,
  s1: number,
  L: number,
  engage: boolean,
  release: boolean,
): number {
  const stuck = s < s0 ? s0 - s : s > s1 ? s1 - s : 0;
  return stuck + holdOffset(s, s0, s1, L, engage, release);
}
