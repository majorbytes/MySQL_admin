'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { NavTree } from './nav-tree';
import { ContextBar } from './context-bar';

const WIDTH_KEY = 'dbx:nav-width';
const MIN = 180;
const MAX = 560;

/**
 * phpMyAdmin layout: a resizable navigation panel on the left (logo, quick links, database tree)
 * and the main frame on the right (breadcrumb bar + context tabs + page content).
 */
export function AppShell({ host, databases, children }: { host: string; databases: string[]; children: React.ReactNode }) {
  const [width, setWidth] = useState(250);
  const dragging = useRef(false);

  useEffect(() => {
    const saved = Number(localStorage.getItem(WIDTH_KEY));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration from localStorage
    if (saved >= MIN && saved <= MAX) setWidth(saved);
  }, []);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    dragging.current = true;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }, []);
  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (dragging.current) setWidth(Math.min(MAX, Math.max(MIN, e.clientX)));
  }, []);
  const onPointerUp = useCallback(() => {
    dragging.current = false;
    setWidth((w) => {
      localStorage.setItem(WIDTH_KEY, String(w));
      return w;
    });
  }, []);
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowLeft' ? -16 : e.key === 'ArrowRight' ? 16 : 0;
    if (!step) return;
    e.preventDefault();
    setWidth((w) => {
      const next = Math.min(MAX, Math.max(MIN, w + step));
      localStorage.setItem(WIDTH_KEY, String(next));
      return next;
    });
  };

  return (
    <div className="flex h-dvh overflow-hidden">
      <aside style={{ width }} className="relative shrink-0 border-r bg-nav">
        <NavTree databases={databases} />
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize navigation panel"
          aria-valuenow={width}
          aria-valuemin={MIN}
          aria-valuemax={MAX}
          tabIndex={0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onKeyDown={onKeyDown}
          className="absolute inset-y-0 -right-1 z-30 w-2 cursor-col-resize outline-none hover:bg-link/30 focus-visible:bg-link/40"
        />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <ContextBar host={host} />
        <main className="min-h-0 flex-1 overflow-auto">{children}</main>
      </div>
    </div>
  );
}
