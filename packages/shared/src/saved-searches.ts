import { listingSearchSchema } from './schemas';

const pagination = new Set(['page', 'pageSize']);
const switches = new Set(['verified', 'visitVerified']);

export function savedSearchParams(filters: unknown): Record<string, string> {
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) return {};
  return Object.fromEntries(
    Object.entries(listingSearchSchema.shape).flatMap(([key, schema]) => {
      if (pagination.has(key) || !Object.hasOwn(filters, key)) return [];
      const value = (filters as Record<string, unknown>)[key];
      if (value == null || value === '' || !['string', 'number', 'boolean'].includes(typeof value)) return [];
      if (switches.has(key)) return value === true || value === 'true' || value === '1' ? [[key, 'true']] : [];
      const serialized = String(value);
      return typeof value !== 'boolean' && schema.safeParse(value).success && schema.safeParse(serialized).success ? [[key, serialized]] : [];
    }),
  );
}

export function savedSearchHref(filters: unknown) {
  const params = savedSearchParams(filters);
  const root =
    params.purpose === 'SALE' ? (params.category === 'PLOT' ? '/plots' : '/buy') : params.category === 'COMMERCIAL' ? '/user/commercial' : '/user/search';
  if (root !== '/buy' || params.category !== 'COMMERCIAL') delete params.category;
  delete params.purpose;
  const query = new URLSearchParams(params).toString();
  return query ? `${root}?${query}` : root;
}
