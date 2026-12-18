import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";

export function VirtualRows<T>({ items, rowHeight = 28, scrollRef, getKey, renderRow, activeKey, pinnedKeys = [] }: {
  items: readonly T[]; rowHeight?: number; scrollRef: RefObject<HTMLElement | null>;
  getKey(item: T): string; renderRow(item: T, index: number): ReactNode;
  activeKey?: string; pinnedKeys?: readonly string[];
}): React.JSX.Element {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const revealed = useRef<{ key?: string; items?: readonly T[] }>({});
  const [range, setRange] = useState({ top: 0, height: 420 });
  useLayoutEffect(() => {
    const scroll = scrollRef.current; const content = contentRef.current;
    if (scroll === null || content === null) return;
    let frame = 0;
    const measure = () => {
      const offset = content.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop;
      const next = { top: Math.max(0, scroll.scrollTop - offset), height: scroll.clientHeight || 420 };
      setRange((current) => current.top === next.top && current.height === next.height ? current : next);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; measure(); }); };
    measure(); scroll.addEventListener("scroll", schedule, { passive: true });
    const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(schedule);
    resize?.observe(scroll);
    return () => { scroll.removeEventListener("scroll", schedule); resize?.disconnect(); if (frame) cancelAnimationFrame(frame); };
  }, [scrollRef, items.length]);
  useLayoutEffect(() => {
    if (activeKey === undefined || scrollRef.current === null || (revealed.current.key === activeKey && revealed.current.items === items)) return;
    revealed.current = { key: activeKey, items };
    const index = items.findIndex((item) => getKey(item) === activeKey); if (index < 0) return;
    const scroll = scrollRef.current; const top = index * rowHeight;
    if (top < range.top) scroll.scrollTop += top - range.top;
    else if (top + rowHeight > range.top + range.height) scroll.scrollTop += top + rowHeight - range.top - range.height;
  }, [activeKey, items, rowHeight, getKey, scrollRef, range.height]);
  const first = Math.min(items.length, Math.max(0, Math.floor(range.top / rowHeight) - 8));
  const last = Math.min(items.length, Math.ceil((range.top + range.height) / rowHeight) + 8);
  const indexes = new Set(Array.from({ length: last - first }, (_v, index) => first + index));
  for (const key of pinnedKeys) { const index = items.findIndex((item) => getKey(item) === key); if (index >= 0) indexes.add(index); }
  return <div ref={contentRef} data-virtual-rows="true" data-row-count={items.length}
    style={{ position: "relative", height: items.length * rowHeight, minWidth: "100%" }}
    onDragOver={(event) => {
      const scroll = scrollRef.current; if (scroll === null) return;
      const bounds = scroll.getBoundingClientRect();
      if (event.clientY < bounds.top + 36) scroll.scrollTop -= 18;
      else if (event.clientY > bounds.bottom - 36) scroll.scrollTop += 18;
    }}>
    {[...indexes].sort((a, b) => a - b).map((index) => <div key={getKey(items[index])}
      style={{ position: "absolute", top: index * rowHeight, height: rowHeight, minWidth: "100%" }}>
      {renderRow(items[index], index)}
    </div>)}
  </div>;
}
