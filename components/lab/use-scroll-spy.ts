"use client";

import { useEffect, useMemo, useState } from "react";

type ScrollSpyOptions = {
  rootMargin?: string;
  threshold?: number | number[];
};

const DEFAULT_OPTIONS: Required<ScrollSpyOptions> = {
  rootMargin: "-10% 0px -70% 0px",
  threshold: [0, 0.1, 0.25, 0.5],
};

function normalizeIds(ids: string[]) {
  return ids.map((id) => id.replace(/^#/, "")).filter(Boolean);
}

/**
 * Returns the section id currently considered "active" based on scroll position.
 * Does not mutate the URL hash.
 */
export function useScrollSpySectionId(ids: string[], options?: ScrollSpyOptions) {
  const [activeId, setActiveId] = useState<string | null>(null);

  const normalizedIds = useMemo(() => normalizeIds(ids), [ids]);
  const lastId = useMemo(() => normalizedIds.at(-1) ?? null, [normalizedIds]);
  const effectiveActiveId = useMemo(() => {
    if (!activeId) return null;
    return normalizedIds.includes(activeId) ? activeId : null;
  }, [activeId, normalizedIds]);

  const observerOptions = useMemo(
    () => ({
      rootMargin: options?.rootMargin ?? DEFAULT_OPTIONS.rootMargin,
      threshold: options?.threshold ?? DEFAULT_OPTIONS.threshold,
    }),
    [options?.rootMargin, options?.threshold],
  );

  useEffect(() => {
    if (normalizedIds.length === 0) return;

    if (typeof window === "undefined") return;
    if (!("IntersectionObserver" in window)) return;

    const elements = normalizedIds
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => Boolean(el));

    if (elements.length === 0) return;

    const intersectionState = new Map<string, boolean>();
    for (const el of elements) intersectionState.set(el.id, false);

    const pickBestVisibleId = () => {
      const visibleElements = elements.filter((el) => intersectionState.get(el.id));
      if (visibleElements.length === 0) return null;

      // Choose the element whose top edge is closest to the top of the viewport.
      // Prefer sections that haven't crossed above the viewport yet (top >= 0).
      const best = visibleElements.reduce((acc, curr) => {
        const accTop = acc.getBoundingClientRect().top;
        const currTop = curr.getBoundingClientRect().top;

        const accScore = accTop >= 0 ? accTop : Math.abs(accTop) + 10_000;
        const currScore = currTop >= 0 ? currTop : Math.abs(currTop) + 10_000;

        return currScore < accScore ? curr : acc;
      });

      return best.id;
    };

    const observer = new IntersectionObserver((entries) => {
      // IntersectionObserver callbacks only include entries that changed, not the full set.
      // Track latest intersection state for all sections, then pick the best from the full set.
      for (const entry of entries) {
        if (!(entry.target instanceof HTMLElement)) continue;
        const el = entry.target;
        intersectionState.set(el.id, entry.isIntersecting);
      }

      syncFromState();
    }, observerOptions);

    for (const el of elements) observer.observe(el);

    const isNearBottom = () => {
      const { scrollTop, scrollHeight, clientHeight } = document.documentElement;
      return scrollTop + clientHeight >= scrollHeight - 1;
    };

    const syncFromState = () => {
      if (lastId && isNearBottom()) {
        setActiveId((prev) => (prev === lastId ? prev : lastId));
        return;
      }

      const bestId = pickBestVisibleId();
      if (!bestId) return;
      setActiveId((prev) => (prev === bestId ? prev : bestId));
    };

    const syncBottom = () => {
      syncFromState();
    };

    window.addEventListener("scroll", syncBottom, { passive: true });
    window.addEventListener("resize", syncBottom, { passive: true });
    syncBottom();

    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", syncBottom);
      window.removeEventListener("resize", syncBottom);
    };
  }, [normalizedIds, observerOptions, lastId]);

  return effectiveActiveId;
}

