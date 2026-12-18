import { Children, cloneElement, isValidElement, type ReactNode } from "react";
import type { LayerStroke } from "../../models/design-primitives";
import { alignedStrokeClip } from "../../../../../packages/design-core/geometry/aligned-stroke.js";

export function applyAlignedStroke(node: ReactNode, stroke: LayerStroke | null, identity: string): ReactNode {
  if (!stroke || !stroke.alignment || stroke.alignment === "center" || stroke.enabled === false || stroke.width <= 0) return node;
  let index = 0;
  const visit = (value: ReactNode): ReactNode => Children.map(value, child => {
    if (!isValidElement<Record<string, unknown>>(child) || child.type === "defs" || child.type === "clipPath") return child;
    const props = child.props;
    if (typeof child.type === "string" && props.stroke !== undefined && props.stroke !== "none") {
      const shape = alignedStrokeClip(child.type, props, stroke.width, stroke.alignment!);
      if (shape) {
        const id = `${identity}-aligned-${index++}`;
        return <g filter={props.filter as string | undefined}>
          {cloneElement(child, { stroke: "none", filter: undefined })}
          <defs><clipPath id={id} clipPathUnits="userSpaceOnUse"><path d={shape.clip} clipRule="evenodd" fillRule="evenodd" /></clipPath></defs>
          {cloneElement(child, { fill: "none", filter: undefined, strokeWidth: stroke.width * 2, clipPath: `url(#${id})`,
            ...(child.type === "path" ? { d: shape.contour } : {}) })}
          {shape.open ? cloneElement(child, { d: shape.open, fill: "none", filter: undefined, strokeWidth: stroke.width }) : null}
        </g>;
      }
    }
    return props.children === undefined ? child : cloneElement(child, { children: visit(props.children as ReactNode) });
  });
  return visit(node);
}
