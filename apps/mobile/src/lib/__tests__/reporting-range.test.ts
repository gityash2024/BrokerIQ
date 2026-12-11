import { parseReportingRange, reportingRange, reportingRangeDraft } from '../reporting-range';

it('uses India calendar boundaries even when the UTC date is still the previous day', () => {
  expect(reportingRange('7', new Date('2026-12-10T19:00:00.000Z'))).toEqual({ from: '2026-12-05', to: '2026-12-11' });
  expect(reportingRange('30', new Date('2026-12-10T18:29:59.999Z'))).toEqual({ from: '2026-11-11', to: '2026-12-10' });
});
it('starts the financial year at the India midnight boundary on 1 April', () => {
  expect(reportingRange('FY', new Date('2026-03-31T18:29:59.999Z')).from).toBe('2025-04-01');
  expect(reportingRange('FY', new Date('2026-03-31T18:30:00.000Z')).from).toBe('2026-04-01');
});
it('does not apply incomplete, impossible, reversed or oversized date ranges', () => {
  for (const draft of [
    { from: '', to: '11/12/2026' },
    { from: '29/02/2026', to: '11/12/2026' },
    { from: '11/12/2026', to: '10/12/2026' },
    { from: '01/01/2020', to: '11/12/2026' },
  ])
    expect(parseReportingRange(draft)).toBeNull();
});
it('accepts a valid leap day and retains the selected inclusive dates without device timezone conversion', () => {
  const range = { from: '2024-02-29', to: '2024-03-01' };
  expect(parseReportingRange(reportingRangeDraft(range))).toEqual(range);
});
