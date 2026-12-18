import type { AutoLayoutFrameConfiguration } from "../types/responsive-layout.js";

/** Fixed frames keep their authored bounds; center/end alignment can overflow. */
export function autoLayoutLeadingOffset(
  alignment: AutoLayoutFrameConfiguration["mainAxisAlignment"],
  surplus: number,
  hasFillChildren: boolean,
): number {
  if (hasFillChildren) return 0;
  if (alignment === "center") return surplus / 2;
  if (alignment === "end") return surplus;
  return 0;
}
