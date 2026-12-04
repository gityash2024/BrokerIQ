import { createContext, useContext } from 'react';

/** Workspace forms use native inset rows; sign-in and standalone search retain their own field treatment. */
export const NativeFormContext = createContext(false);
export const useNativeForm = () => useContext(NativeFormContext);
