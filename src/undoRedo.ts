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
  const queueRef = useRef<Promise<void>>(Promise.resolve());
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

  const enqueue = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const next = queueRef.current.then(task, task);
    queueRef.current = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }, []);

  const executeDo = useCallback(
    (getDoCb: () => DoCallback | undefined, fromRedo: boolean) => {
      const gen = generationRef.current;
      inFlightRef.current += 1;
      lockedRef.current = true;
      setLocked(true);

      return enqueue(async () => {
        try {
          if (generationRef.current !== gen) {
            return;
          }

          const doCb = getDoCb();
          if (!doCb) {
            return;
          }

          const undoCb = await doCb();
          if (generationRef.current !== gen) {
            return;
          }

          const nextUndo: Array<[DoCallback, UndoCallback]> = [
            [doCb, undoCb],
            ...undoStackRef.current,
          ];
          undoStackRef.current = nextUndo;
          setUndoStack(nextUndo);

          if (fromRedo) {
            const nextRedo = redoStackRef.current.slice(1);
            redoStackRef.current = nextRedo;
            setRedoStack(nextRedo);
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
      });
    },
    [enqueue]
  );

  const doIt = useCallback(
    (doCb: DoCallback) => executeDo(() => doCb, false),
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
    inFlightRef.current += 1;
    lockedRef.current = true;
    setLocked(true);

    return await enqueue(async () => {
      try {
        if (generationRef.current !== gen || undoStackRef.current.length === 0) {
          return;
        }

        const [doCb, undoCb] = undoStackRef.current[0];
        await undoCb();
        if (generationRef.current !== gen) {
          return;
        }

        const nextUndo = undoStackRef.current.slice(1);
        const nextRedo = [doCb, ...redoStackRef.current];
        undoStackRef.current = nextUndo;
        redoStackRef.current = nextRedo;
        setUndoStack(nextUndo);
        setRedoStack(nextRedo);
      } finally {
        if (generationRef.current === gen) {
          inFlightRef.current = Math.max(0, inFlightRef.current - 1);
          if (inFlightRef.current === 0) {
            lockedRef.current = false;
            setLocked(false);
          }
        }
      }
    });
  }, [enqueue]);

  const redo = useCallback(async () => {
    if (lockedRef.current) {
      throw new Error("redo invoked when existing operation in progress");
    }

    if (redoStackRef.current.length === 0) {
      throw new Error("redo invoked with no operations to redo");
    }

    return await executeDo(() => redoStackRef.current[0], true);
  }, [executeDo]);

  const reset = useCallback(() => {
    generationRef.current += 1;
    queueRef.current = Promise.resolve();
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
