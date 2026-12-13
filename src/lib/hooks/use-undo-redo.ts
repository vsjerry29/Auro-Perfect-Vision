"use client";

import { useCallback, useMemo, useState } from "react";

export interface UseUndoRedoResult<T> {
  present: T;
  baseline: T;
  canUndo: boolean;
  canRedo: boolean;
  isDirty: boolean;
  undoCount: number;
  redoCount: number;
  set: (updater: T | ((prev: T) => T)) => void;
  undo: () => void;
  redo: () => void;
  discard: () => void;
  reset: (nextBaseline: T) => void;
}

export function useUndoRedo<T>(initialState: T, maxHistory = 40): UseUndoRedoResult<T> {
  const [baseline, setBaseline] = useState<T>(initialState);
  const [past, setPast] = useState<T[]>([]);
  const [present, setPresent] = useState<T>(initialState);
  const [future, setFuture] = useState<T[]>([]);

  const set = useCallback(
    (updater: T | ((prev: T) => T)) => {
      setPresent((prev) => {
        const next = typeof updater === "function" ? (updater as (p: T) => T)(prev) : updater;
        if (JSON.stringify(next) === JSON.stringify(prev)) {
          return prev;
        }
        setPast((p) => [...p.slice(-(maxHistory - 1)), prev]);
        setFuture([]);
        return next;
      });
    },
    [maxHistory]
  );

  const undo = useCallback(() => {
    setPast((prevPast) => {
      if (prevPast.length === 0) return prevPast;
      const previous = prevPast[prevPast.length - 1];
      const nextPast = prevPast.slice(0, -1);
      setPresent((curr) => {
        setFuture((f) => [curr, ...f]);
        return previous;
      });
      return nextPast;
    });
  }, []);

  const redo = useCallback(() => {
    setFuture((prevFuture) => {
      if (prevFuture.length === 0) return prevFuture;
      const next = prevFuture[0];
      const remaining = prevFuture.slice(1);
      setPresent((curr) => {
        setPast((p) => [...p, curr]);
        return next;
      });
      return remaining;
    });
  }, []);

  const discard = useCallback(() => {
    setPresent(baseline);
    setPast([]);
    setFuture([]);
  }, [baseline]);

  const reset = useCallback((nextBaseline: T) => {
    setBaseline(nextBaseline);
    setPresent(nextBaseline);
    setPast([]);
    setFuture([]);
  }, []);

  const isDirty = useMemo(
    () => JSON.stringify(present) !== JSON.stringify(baseline),
    [present, baseline]
  );

  return {
    present,
    baseline,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    isDirty,
    undoCount: past.length,
    redoCount: future.length,
    set,
    undo,
    redo,
    discard,
    reset,
  };
}
