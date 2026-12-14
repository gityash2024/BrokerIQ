export interface CoBrokeCircle {
  id: string;
  status: string;
  acceptedAt: string | null;
  network: { id: string; name: string; status: string; ownerOrgId: string; createdAt: string };
}
export interface CoBrokeCircleDetail {
  id: string;
  name: string;
  ownerOrgId: string;
  status: string;
  canManage: boolean;
  members: { id: string; status: string; organization: { id: string; name: string; slug: string; verification: string } }[];
}
export interface CoBrokeMaskedProperty {
  id: string;
  submissionId: string;
  propertyCode: string;
  title: string;
  purpose: string;
  price: number;
  bedrooms: number | null;
  propertyType: string;
  furnishing: string | null;
  coBrokingSharePct: number | null;
  masked: true;
  locality: { name: string };
  myRequest: { id: string; status: string; networkId: string | null } | null;
}
export interface CoBrokeSubmissionView {
  id: string;
  status: string;
  organization: { id: string; name: string };
  listing: { id: string; propertyCode: string; propertyType: string; purpose: string; price: number; locality: { name: string } };
}
export interface CoBrokeListingOption {
  id: string;
  title: string;
  propertyCode: string;
  price: number;
  purpose: string;
}
export const coBrokePriceLabel = (price: number, purpose: string) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(price) + (purpose === 'RENT' ? '/month' : '');

export interface CoBrokeClientOption {
  key: string;
  selected: boolean;
  propertyCode: string;
  purpose: string;
  propertyType: string;
  price: number;
  bedrooms: number | null;
  bathrooms: number | null;
  builtUpArea: number | null;
  furnishing: string | null;
  locality: string;
}
export interface CoBrokeClientOptions {
  title: string;
  expiresAt: string;
  revision: string;
  items: CoBrokeClientOption[];
}
export interface CoBrokeShortlistView {
  id: string;
  title: string;
  url: string;
  expiresAt: string;
  revokedAt: string | null;
  updatedAt: string;
}
