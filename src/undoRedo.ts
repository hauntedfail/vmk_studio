import { createContext, useCallback, useMemo, useRef, useState } from "react";

export type UndoCallback = () => Promise<void>;

export type DoCallback = () => Promise<UndoCallback>;

export function useUndoRedo(): [
  (dc: DoCallback) => Promise<void>,
  () => Promise<void>,
  () => Promise<void>,
  boolean,
  boolean,
  () => void
] {
  const [locked, setLocked] = useState<boolean>(false);
  const [undoStack, setUndoStack] = useState<Array<[DoCallback, UndoCallback]>>(
    []
  );
  const [redoStack, setRedoStack] = useState<Array<DoCallback>>([]);

  const lockedRef = useRef<boolean>(false);
  const inFlightRef = useRef<number>(0);
  const generationRef = useRef<number>(0);
  const undoStackRef = useRef<Array<[DoCallback, UndoCallback]>>([]);
  const redoStackRef = useRef<Array<DoCallback>>([]);

  const canUndo = useMemo(
    () => !locked && undoStack.length > 0,
    [locked, undoStack]
  );
  const canRedo = useMemo(
    () => !locked && redoStack.length > 0,
    [locked, redoStack]
  );

  const executeDo = useCallback(
    async (doCb: DoCallback, fromRedo: boolean) => {
      const gen = generationRef.current;
      inFlightRef.current += 1;
      lockedRef.current = true;
      setLocked(true);

      try {
        const undoCb = await doCb();
        if (generationRef.current !== gen) {
          return;
        }

        undoStackRef.current = [[doCb, undoCb], ...undoStackRef.current];
        setUndoStack((prev) => [[doCb, undoCb], ...prev]);

        if (fromRedo) {
          redoStackRef.current = redoStackRef.current.slice(1);
          setRedoStack((prev) => prev.slice(1));
        } else {
          redoStackRef.current = [];
          setRedoStack((prev) => (prev.length === 0 ? prev : []));
        }
      } finally {
        if (generationRef.current === gen) {
          inFlightRef.current = Math.max(0, inFlightRef.current - 1);
          if (inFlightRef.current === 0) {
            lockedRef.current = false;
            setLocked(false);
          }
        }
      }
    },
    []
  );

  const doIt = useCallback(
    (doCb: DoCallback) => executeDo(doCb, false),
    [executeDo]
  );

  const undo = useCallback(async () => {
    if (lockedRef.current) {
      throw new Error("undo invoked when existing operation in progress");
    }

    if (undoStackRef.current.length === 0) {
      throw new Error("undo invoked with no operations to undo");
    }

    const gen = generationRef.current;
    const [doCb, undoCb] = undoStackRef.current[0];

    inFlightRef.current += 1;
    lockedRef.current = true;
    setLocked(true);

    try {
      await undoCb();
      if (generationRef.current !== gen) {
        return;
      }

      undoStackRef.current = undoStackRef.current.slice(1);
      redoStackRef.current = [doCb, ...redoStackRef.current];
      setUndoStack((prev) => prev.slice(1));
      setRedoStack((prev) => [doCb, ...prev]);
    } finally {
      if (generationRef.current === gen) {
        inFlightRef.current = Math.max(0, inFlightRef.current - 1);
        if (inFlightRef.current === 0) {
          lockedRef.current = false;
          setLocked(false);
        }
      }
    }
  }, []);

  const redo = useCallback(async () => {
    if (lockedRef.current) {
      throw new Error("redo invoked when existing operation in progress");
    }

    if (redoStackRef.current.length === 0) {
      throw new Error("redo invoked with no operations to redo");
    }

    const doCb = redoStackRef.current[0];
    return await executeDo(doCb, true);
  }, [executeDo]);

  const reset = useCallback(() => {
    generationRef.current += 1;
    inFlightRef.current = 0;
    lockedRef.current = false;
    setLocked(false);
    redoStackRef.current = [];
    undoStackRef.current = [];
    setRedoStack((prev) => (prev.length === 0 ? prev : []));
    setUndoStack((prev) => (prev.length === 0 ? prev : []));
  }, []);

  return [doIt, undo, redo, canUndo, canRedo, reset];
}

export const UndoRedoContext = createContext<
  ((dc: DoCallback) => Promise<void>) | null
>(null);
