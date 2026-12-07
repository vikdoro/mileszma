// The Kifli switch on the frontend: loaded once per app from GET /api/config.
// Spec: docs/milestones/04-kifli-switch/02-navigation-and-dish-list-without-kifli.md
import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { api } from "../api/client";

/** true = Kifli on. Without a provider (component tests that predate the switch) it reads as on. */
export const KifliSwitchContext = createContext<boolean>(true);

export function useKifliEnabled(): boolean {
  return useContext(KifliSwitchContext);
}

/** Renders nothing until the state is known, so nothing Kifli can flash. A state that fails to load is off. */
export function KifliSwitchProvider({ children }: { children: ReactNode }) {
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    let mounted = true;
    api.getConfig().then(
      (config) => mounted && setEnabled(config?.kifli_enabled === true),
      () => mounted && setEnabled(false),
    );
    return () => {
      mounted = false;
    };
  }, []);

  if (enabled === null) return null;
  return <KifliSwitchContext.Provider value={enabled}>{children}</KifliSwitchContext.Provider>;
}
