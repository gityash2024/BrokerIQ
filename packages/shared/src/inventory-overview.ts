import { inventoryFilterSchema } from './inventory';
import { canonicalInventorySector } from './inventory-folders';

export const inventoryOverviewQuerySchema = inventoryFilterSchema.pick({
  minBudget: true,
  maxBudget: true,
  propertyType: true,
  furnishing: true,
  floor: true,
  minArea: true,
  maxArea: true,
  areaUnit: true,
});

export interface InventoryOverviewCell {
  sector: string;
  purpose: 'RENT' | 'SALE';
  category: string;
  bhk: number | null;
  roomKind: string | null;
  count: number;
  minPrice: number | null;
  maxPrice: number | null;
}
export interface InventoryOverview {
  generatedAt: string;
  cells: InventoryOverviewCell[];
  locations: { sector: string; latitude: number; longitude: number }[];
}
export interface InventoryOverviewFilters {
  purpose?: string;
  category?: string;
  bhk?: string;
  sector?: string;
  minBudget?: string;
  maxBudget?: string;
  sectors?: string[];
  propertyType?: string;
  furnishing?: string;
  floor?: string;
  minArea?: string;
  maxArea?: string;
  areaUnit?: string;
}
/** Route only into current available inventory and retain the user's chosen summary filters. */
export function inventoryOverviewTarget(sector: string, filters: InventoryOverviewFilters = {}) {
  const params: Record<string, string> = { folderMode: 'AVAILABLE', currentInventory: 'true', sector };
  if (filters.purpose) params.purpose = filters.purpose;
  if (filters.category) params.category = filters.category;
  if (filters.bhk === 'RK' || filters.bhk === 'STUDIO') params.roomKinds = filters.bhk;
  else if (filters.bhk && /^\d+ BHK$/.test(filters.bhk)) params.bhk = filters.bhk.split(' ')[0];
  if (filters.minBudget) params.minBudget = filters.minBudget;
  if (filters.maxBudget) params.maxBudget = filters.maxBudget;
  for (const key of ['propertyType', 'furnishing', 'floor', 'minArea', 'maxArea', 'areaUnit'] as const) if (filters[key]) params[key] = filters[key];
  return params;
}
export function inventoryOverviewQuery(filters: InventoryOverviewFilters) {
  return Object.fromEntries(
    ['minBudget', 'maxBudget', 'propertyType', 'furnishing', 'floor', 'minArea', 'maxArea', 'areaUnit'].flatMap((key) => {
      const value = filters[key as keyof InventoryOverviewFilters];
      return typeof value === 'string' && value ? [[key, value]] : [];
    }),
  );
}
export interface InventorySectorSummary {
  sector: string;
  count: number;
  rentCount: number;
  saleCount: number;
  commercialCount: number;
  configurations: { label: string; count: number }[];
  prices: { purpose: 'RENT' | 'SALE'; min: number; max: number }[];
  latitude: number | null;
  longitude: number | null;
}
export function inventoryOverviewSectors(data: InventoryOverview, filters: InventoryOverviewFilters = {}): InventorySectorSummary[] {
  const bins = new Map<string, InventoryOverviewCell[]>();
  for (const cell of data.cells) {
    if ((filters.purpose && cell.purpose !== filters.purpose) || (filters.category && cell.category !== filters.category)) continue;
    const label = cell.roomKind === 'RK' || cell.roomKind === 'STUDIO' ? cell.roomKind : cell.bhk != null ? `${cell.bhk} BHK` : 'Not recorded';
    if (filters.bhk && filters.bhk !== label) continue;
    const sector = canonicalInventorySector(cell.sector);
    if (filters.sectors?.length && !filters.sectors.some((chosen) => canonicalInventorySector(chosen).toLowerCase() === sector.toLowerCase())) continue;
    if (filters.sector && !sector.toLowerCase().includes(filters.sector.trim().toLowerCase())) continue;
    bins.set(sector, [...(bins.get(sector) ?? []), cell]);
  }
  const locations = new Map(data.locations.map((p) => [canonicalInventorySector(p.sector).toLowerCase(), p]));
  return [...bins]
    .map(([sector, cells]) => {
      const configs = new Map<string, number>();
      for (const cell of cells) {
        const label = cell.roomKind === 'RK' || cell.roomKind === 'STUDIO' ? cell.roomKind : cell.bhk != null ? `${cell.bhk} BHK` : 'Not recorded';
        configs.set(label, (configs.get(label) ?? 0) + cell.count);
      }
      const location = locations.get(sector.toLowerCase());
      const prices: InventorySectorSummary['prices'] = [];
      for (const purpose of ['RENT', 'SALE'] as const) {
        const priced = cells.filter((c) => c.purpose === purpose && c.minPrice != null && c.maxPrice != null);
        if (priced.length) prices.push({ purpose, min: Math.min(...priced.map((c) => c.minPrice!)), max: Math.max(...priced.map((c) => c.maxPrice!)) });
      }
      return {
        sector,
        count: cells.reduce((n, c) => n + c.count, 0),
        rentCount: cells.filter((c) => c.purpose === 'RENT').reduce((n, c) => n + c.count, 0),
        saleCount: cells.filter((c) => c.purpose === 'SALE').reduce((n, c) => n + c.count, 0),
        commercialCount: cells.filter((c) => c.category === 'COMMERCIAL').reduce((n, c) => n + c.count, 0),
        configurations: [...configs].map(([label, count]) => ({ label, count })),
        prices,
        latitude: location?.latitude ?? null,
        longitude: location?.longitude ?? null,
      };
    })
    .sort((a, b) => a.sector.localeCompare(b.sector, 'en', { numeric: true }));
}
export const inventoryCountColor = (count: number) => (count >= 50 ? '#7c3aed' : count >= 20 ? '#2563eb' : count >= 5 ? '#0891b2' : '#059669');

/** Only sector aggregates enter the map; never property coordinates or private records. */
export function inventoryOverviewMapHtml(sectors: InventorySectorSummary[], origin: string, dark = false): string {
  const base = new URL(origin).origin;
  const safe = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
  const points = sectors
    .filter((s) => s.latitude != null && s.longitude != null)
    .map((s) => ({ sector: s.sector, count: s.count, lat: s.latitude, lng: s.longitude, color: inventoryCountColor(s.count) }));
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="strict-origin-when-cross-origin"><link rel="stylesheet" href="${base}/map-assets/leaflet.css"><style>html,body,#map{height:100%;margin:0;overscroll-behavior:none;touch-action:none;font:14px system-ui;background:${dark ? '#101827' : '#f0f9ff'}}.stock-pin{border:2px solid white;border-radius:16px;color:white;font-weight:800;padding:6px 10px;white-space:nowrap;box-shadow:0 3px 12px #0004;display:block}.stock-key{position:absolute;bottom:28px;left:10px;z-index:1000;background:white;color:#334155;border-radius:8px;padding:7px;box-shadow:0 1px 5px #0003;font-size:11px}</style></head><body><div id="map"></div><div class="stock-key">Gurugram · Available inventory<br>Sector centres · approximate locations</div><script src="${base}/map-assets/leaflet.js"></script><script>
const points=${safe(points)},map=L.map('map').setView([28.4595,77.0266],12);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'}).addTo(map);
for(const p of points){const label=document.createElement('span');label.className='stock-pin';label.style.background=p.color;label.textContent=p.sector+' · '+p.count;const marker=L.marker([p.lat,p.lng],{icon:L.divIcon({className:'',html:label,iconSize:null})}).addTo(map);marker.on('click',()=>{const m=JSON.stringify({type:'inventory-sector',sector:p.sector});if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(m);else window.parent.postMessage(m,${safe(base)});});}
if(points.length)map.fitBounds(points.map(p=>[p.lat,p.lng]),{padding:[35,35],maxZoom:14});
</script></body></html>`;
}
