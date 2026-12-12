import { calendarDate, leaseDaysLeft, leaseFormBody, leaseFormError, type LeaseForm } from '../../components/owners/owner-form';

const form: LeaseForm = {
  tenantName: 'Tenant name',
  tenantPhone: '',
  tenantEmail: '',
  rent: '0',
  startDate: '2028-01-31',
  endDate: '',
  ownerId: '',
  inventoryId: 'private-property',
  listingId: '',
  notes: '',
  rentDueDay: '',
  deposit: '0',
  noticeDays: '0',
  lockInEndDate: '',
  paymentTerms: '',
  utilityTerms: '',
  maintenanceTerms: '',
};

it('rejects calendar overflow instead of silently accepting a different day', () => {
  expect(calendarDate('2027-02-29')).toBe(false);
  expect(calendarDate('2028-02-29')).toBe(true);
  expect(calendarDate('2028-04-31')).toBe(false);
});

it('retains explicit zero terms, optional contacts and a private property without a public listing', () => {
  expect(leaseFormError(form)).toBe('');
  expect(leaseFormBody(form, false)).toMatchObject({ inventoryId: 'private-property', listingId: null, rent: 0, terms: { deposit: 0, noticeDays: 0 } });
  expect(leaseFormBody(form, true)).not.toHaveProperty('inventoryId');
});

it.each([{ rent: 'Infinity' }, { rent: '-1' }, { rent: '' }, { endDate: '2028-01-01' }, { rentDueDay: '29' }, { deposit: '-1' }])(
  'rejects invalid lease input %j',
  (change) => {
    expect(leaseFormError({ ...form, ...change })).not.toBe('');
  },
);

it('keeps the same India calendar-day expiry before and after midnight UTC', () => {
  expect(leaseDaysLeft('2028-02-01T00:00:00Z', Date.parse('2028-01-31T19:00:00Z'))).toBe(0);
  expect(leaseDaysLeft('2028-02-01T00:00:00Z', Date.parse('2028-02-01T01:00:00Z'))).toBe(0);
});
