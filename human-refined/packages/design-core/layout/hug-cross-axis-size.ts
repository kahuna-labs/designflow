/** Cross-axis Fill receives its size after Hug is measured. */
export function hugCrossAxisSize(
  intrinsicSizes: number[],
  childCount: number,
  authoredSize: number,
  padding: number,
): number {
  // Legacy auto layouts can stretch every child on a Hug axis. With no
  // independent child to measure, the container's implicit extent is the basis.
  if (intrinsicSizes.length === 0 && childCount > 0) {
    return Math.max(0, authoredSize - padding);
  }
  return Math.max(0, ...intrinsicSizes);
}
