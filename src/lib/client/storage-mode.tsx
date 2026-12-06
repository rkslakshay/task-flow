"use client";

import { createContext, useContext } from "react";

/**
 * Whether this copy of TaskFlow keeps its data in a hosted database rather than a local SQLite
 * file. Decided once on the server (see the app layout) so interface copy can say where data
 * lives. Only this flag is passed down: never a provider, host or connection string.
 */
const HostedDatabase = createContext(false);

export function StorageModeProvider({ hosted, children }: { hosted: boolean; children: React.ReactNode }) {
  return <HostedDatabase.Provider value={hosted}>{children}</HostedDatabase.Provider>;
}

export const useHostedDatabase = () => useContext(HostedDatabase);
