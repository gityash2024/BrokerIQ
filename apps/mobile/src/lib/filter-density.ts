import { createContext, useContext } from 'react';

// Filter-specific wrapping remains opt-in; both filters and entry forms use compact shared controls.
export const FilterDensityContext = createContext(false);
export const useCompactFilters = () => useContext(FilterDensityContext);
