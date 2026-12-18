/** Round presentation values upward without exposing floating-point noise. */
export function roundUpEditorNumber(value: number, precision = 2): number {
  const factor = 10 ** precision;
  const shifted = value * factor;
  if (!Number.isFinite(shifted)) return value;
  const rounded = Math.ceil(shifted - Number.EPSILON * Math.max(1, Math.abs(shifted))) / factor;
  return rounded === 0 ? 0 : rounded;
}
