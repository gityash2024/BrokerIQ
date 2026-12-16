export type SaleProjectUnit = {
  id: string;
  label: string;
  configuration: string;
  floor: string | null;
  areaSqFt: number | null;
  pricePaise: number;
  bookingPaise: number;
  isListed?: boolean;
  tower?: string;
  availability?: 'AVAILABLE' | 'HELD' | 'BOOKED' | 'SOLD';
};

export type SaleProject = {
  id: string;
  name: string;
  slug: string;
  builder: { name: string };
  locality: { name: string };
  localityId: string;
  description?: string | null;
  possession?: 'READY_TO_MOVE' | 'UNDER_CONSTRUCTION' | null;
  possessionDate?: string | null;
  minPrice?: number | null;
  maxPrice?: number | null;
  reraNumber?: string | null;
  brochureUrl?: string | null;
  photos: string[];
  amenities?: string[];
  isActive: boolean;
  towers?: { id: string; name: string; units: SaleProjectUnit[] }[];
};

export type ProjectReservationRecord = {
  id: string;
  status: 'REQUESTED' | 'HELD' | 'BOOKED' | 'EXPIRED' | 'DECLINED' | 'CANCELLED' | 'SOLD';
  holdUntil: string | null;
  pricePaise: number;
  bookingPaise: number;
  leadId?: string;
  dealId?: string | null;
  payment: { status: string; paidAt: string | null } | null;
  unit: { label: string; tower: { name: string; project: { name: string; slug: string; sellerAccount?: { sellerName: string; liveMode: boolean } | null } } };
};

export const projectReservationLabels = {
  REQUESTED: 'Requested',
  HELD: 'On hold',
  BOOKED: 'Booked',
  EXPIRED: 'Hold expired',
  DECLINED: 'Declined',
  CANCELLED: 'Withdrawn',
  SOLD: 'Sold',
};

export const projectScope = (row: ProjectReservationRecord) => [row.unit.tower.project.name, row.unit.tower.name, row.unit.label].join(' · ');

export const projectDetailsForm = (project?: SaleProject) => ({
  name: project?.name ?? '',
  builderName: project?.builder.name ?? '',
  localityId: project?.localityId ?? '',
  reraNumber: project?.reraNumber ?? '',
  possession: project?.possession ?? '',
  possessionDate: project?.possessionDate?.slice(0, 10) ?? '',
  brochureUrl: project?.brochureUrl ?? '',
  minPrice: String(project?.minPrice ?? ''),
  maxPrice: String(project?.maxPrice ?? ''),
  description: project?.description ?? '',
  photos: project?.photos.join('\n') ?? '',
  amenities: project?.amenities?.join(', ') ?? '',
});
export type ProjectDetailsForm = ReturnType<typeof projectDetailsForm>;
export const saleProjectDetailsPayload = (form: ProjectDetailsForm) => ({
  ...form,
  reraNumber: form.reraNumber.trim() || null,
  possession: form.possession || null,
  possessionDate: form.possessionDate || null,
  minPrice: form.minPrice ? Number(form.minPrice) : null,
  maxPrice: form.maxPrice ? Number(form.maxPrice) : null,
  photos: form.photos
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean),
  amenities: form.amenities
    .split(',')
    .map((label) => label.trim())
    .filter(Boolean),
});

export const projectUnitForm = (unit?: SaleProjectUnit) => ({
  label: unit?.label ?? '',
  configuration: unit?.configuration ?? '',
  floor: unit?.floor ?? '',
  areaSqFt: String(unit?.areaSqFt ?? ''),
  price: unit ? String(unit.pricePaise / 100) : '',
  booking: unit ? String(unit.bookingPaise / 100) : '',
  isListed: unit?.isListed ?? false,
});
export type ProjectUnitForm = ReturnType<typeof projectUnitForm>;
export const projectUnitPayload = ({ price, booking, areaSqFt, ...form }: ProjectUnitForm) => ({
  ...form,
  pricePaise: Math.round(Number(price) * 100),
  bookingPaise: Math.round(Number(booking) * 100),
  areaSqFt: areaSqFt ? Number(areaSqFt) : null,
});
