import type { LayerStroke } from "../design-core/types/design-geometry.js";
import { alignedStrokeClip } from "../design-core/geometry/aligned-stroke.js";

export function alignedStrokeMarkup(markup: string, stroke: LayerStroke | null, identity: string): string {
  if (!stroke || !stroke.alignment || stroke.alignment === "center" || stroke.enabled === false || stroke.width <= 0) return markup;
  let index = 0;
  return markup.replace(/<(rect|ellipse|circle|polygon|path)\b([^>]*?)\/>/g, (original, name: string, attrs: string) => {
    const props = Object.fromEntries([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map(match => [match[1], match[2]]));
    if (props.stroke === undefined || props.stroke === "none") return original;
    const shape = alignedStrokeClip(name, props, stroke.width, stroke.alignment!);
    if (!shape) return original;
    const id = `${identity}-aligned-${index++}`;
    const change = (text: string, key: string, value: string) => text.replace(new RegExp(` ${key}="[^"]*"`, "g"), "") + ` ${key}="${value}"`;
    const fill = change(attrs, "stroke", "none");
    let line = change(change(change(attrs, "fill", "none"), "stroke-width", String(stroke.width * 2)), "clip-path", `url(#${id})`);
    if (name === "path") line = change(line, "d", shape.contour);
    const open = shape.open ? `<path${change(change(change(attrs, "d", shape.open), "fill", "none"), "stroke-width", String(stroke.width))}/>` : "";
    return `<g><${name}${fill}/><defs><clipPath id="${id}" clipPathUnits="userSpaceOnUse"><path d="${shape.clip}" clip-rule="evenodd" fill-rule="evenodd"/></clipPath></defs><${name}${line}/>${open}</g>`;
  });
}
