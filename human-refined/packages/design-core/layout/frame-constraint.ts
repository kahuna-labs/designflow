import type { HorizontalFrameConstraint, VerticalFrameConstraint } from "../types/domain-identities";

export function constrainAxis(
  constraint: HorizontalFrameConstraint | VerticalFrameConstraint,
  position: number,
  size: number,
  originalParentSize: number,
  parentSize: number,
): { position: number; size: number } {
  if (parentSize === originalParentSize) return { position, size };
  const change = parentSize - originalParentSize;
  switch (constraint) {
    case "right":
    case "bottom":
      return { position: position + change, size };
    case "center":
      return { position: position + change / 2, size };
    case "stretch":
      return { position, size: size + change };
    case "scale":
      if (originalParentSize > 0) {
        return {
          position: (position / originalParentSize) * parentSize,
          size: (size / originalParentSize) * parentSize,
        };
      }
      break;
  }
  return { position, size };
}
