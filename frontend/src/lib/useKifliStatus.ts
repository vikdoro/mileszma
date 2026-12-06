// Kifli connection status for one component (product search area, KifliConnection).
// Spec: docs/milestones/02-dishes-and-ingredients/06-linking-kifli-products-in-the-editor.md
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api/client";

export interface KifliStatus {
  /** true / false from GET /api/kifli/status or from what a search learned; null while unknown (loading or failed). */
  connected: boolean | null;
  /** Records what a search or pick learned (200 → true, 409 kifli_not_connected → false); drops any status answer still in flight. */
  report: (connected: boolean) => void;
}

export function useKifliStatus(): KifliStatus {
  const [connected, setConnected] = useState<boolean | null>(null);
  const connectedRef = useRef<boolean | null>(null);
  // Bumped by report() and on unmount: a status answer from an older generation is ignored.
  const generation = useRef(0);
  const inFlight = useRef(false);

  const set = useCallback((value: boolean | null) => {
    connectedRef.current = value;
    setConnected(value);
  }, []);

  const check = useCallback(() => {
    const mine = generation.current;
    inFlight.current = true;
    api.kifliStatus().then(
      (s) => {
        if (mine !== generation.current) return;
        inFlight.current = false;
        set(s.connected);
      },
      () => {
        if (mine === generation.current) inFlight.current = false;
      },
    );
  }, [set]);

  useEffect(() => {
    check();
    const onFocus = () => {
      if (connectedRef.current !== true && !inFlight.current) check();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      generation.current += 1;
      inFlight.current = false;
    };
  }, [check]);

  const report = useCallback(
    (value: boolean) => {
      generation.current += 1;
      inFlight.current = false;
      set(value);
    },
    [set],
  );

  return { connected, report };
}
