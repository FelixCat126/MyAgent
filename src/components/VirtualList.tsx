import React, { useEffect, useMemo, useRef, useState } from 'react';

export interface VirtualListProps<T> {
  items: readonly T[];
  getKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => React.ReactNode;
  estimateHeight?: number;
  maxHeight?: number;
  overscan?: number;
  className?: string;
  testId?: string;
}

function lowerBound(values: readonly number[], target: number): number {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (values[middle] < target) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function VirtualList<T>({ items, getKey, renderItem, estimateHeight = 88, maxHeight = 600, overscan = 4, className, testId }: VirtualListProps<T>): React.JSX.Element {
  const [scrollTop, setScrollTop] = useState(0);
  const [sizes, setSizes] = useState<Readonly<Record<string, number>>>({});
  const containerRef = useRef<HTMLDivElement | null>(null);
  const keys = useMemo(() => items.map(getKey), [items, getKey]);
  const offsets = useMemo(() => {
    const result = [0];
    for (const key of keys) result.push(result[result.length - 1] + (sizes[key] ?? estimateHeight));
    return result;
  }, [keys, sizes, estimateHeight]);
  const totalHeight = offsets[items.length] ?? 0;
  const viewportHeight = Math.min(maxHeight, totalHeight);
  const start = Math.max(0, Math.min(items.length - 1, lowerBound(offsets, Math.max(0, scrollTop - overscan * estimateHeight)) - 1));
  const end = Math.min(items.length, Math.max(start + 1, lowerBound(offsets, scrollTop + viewportHeight + overscan * estimateHeight)));

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      setSizes((current) => {
        let changed = false;
        const next = { ...current };
        for (const entry of entries) {
          const key = (entry.target as HTMLElement).dataset.virtualKey;
          if (!key) continue;
          const height = entry.contentRect.height;
          if (height > 0 && Math.abs((next[key] ?? 0) - height) > 1) { next[key] = height; changed = true; }
        }
        return changed ? next : current;
      });
    });
    for (const element of container.querySelectorAll<HTMLElement>('[data-virtual-key]')) observer.observe(element);
    return () => observer.disconnect();
  }, [start, end, items]);

  return (
    <div ref={containerRef} className={className} data-testid={testId} style={{ height: viewportHeight, overflowY: totalHeight > viewportHeight ? 'auto' : 'hidden', position: 'relative' }} onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}>
      <div style={{ height: totalHeight, position: 'relative' }}>
        {items.slice(start, end).map((item, localIndex) => {
          const index = start + localIndex;
          const key = keys[index];
          return <div key={key} data-virtual-key={key} style={{ position: 'absolute', top: offsets[index], left: 0, right: 0, paddingBottom: 8 }}>{renderItem(item, index)}</div>;
        })}
      </div>
    </div>
  );
}
