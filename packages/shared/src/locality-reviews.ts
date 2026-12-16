export const LOCALITY_REVIEW_DIMENSIONS = [
  ['water', 'Water'],
  ['power', 'Power backup'],
  ['safety', 'Safety'],
  ['parking', 'Parking'],
  ['connectivity', 'Connectivity'],
  ['maintenance', 'Maintenance'],
] as const;

export const LOCALITY_REVIEW_REPORT_REASONS = [
  { value: 'SPAM', label: 'Spam' },
  { value: 'ABUSE', label: 'Abuse' },
  { value: 'FRAUD', label: 'Fraud' },
  { value: 'OTHER', label: 'Other' },
] as const;

type Dimension = (typeof LOCALITY_REVIEW_DIMENSIONS)[number][0];

export type LocalityReviewInput = Record<Dimension, number> & {
  societyName: string;
  pros: string;
  cons: string;
  isResident: boolean;
  livedYears?: number | null;
};

export type LocalityReviewRecord = Omit<LocalityReviewInput, 'societyName' | 'pros' | 'cons'> & {
  id: string;
  revision: number;
  societyName: string | null;
  pros: string | null;
  cons: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
};

export type PublicLocalityReviews = {
  count: number;
  avg: Record<Dimension, number | null>;
  items: (LocalityReviewRecord & { author: string })[];
};

export function localityReviewForm(society: string | null | undefined, review?: LocalityReviewRecord | null): LocalityReviewInput {
  return {
    societyName: review?.societyName ?? society ?? '',
    water: review?.water ?? 0,
    power: review?.power ?? 0,
    safety: review?.safety ?? 0,
    parking: review?.parking ?? 0,
    connectivity: review?.connectivity ?? 0,
    maintenance: review?.maintenance ?? 0,
    pros: review?.pros ?? '',
    cons: review?.cons ?? '',
    isResident: review?.isResident ?? true,
    livedYears: review?.livedYears,
  };
}
