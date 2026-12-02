import { createContext, useContext } from 'react';

// Filter density is opt-in; ordinary entry forms retain their existing layout.
export const FilterDensityContext = createContext(false);
export const useCompactFilters = () => useContext(FilterDensityContext);
