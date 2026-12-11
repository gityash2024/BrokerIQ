import { z } from 'zod';
import { LEAD_SOURCES, LEAD_STAGES } from './enums';

export const analyticsQuerySchema = z.object({
  from: z.string().min(1).max(40).optional(),
  to: z.string().min(1).max(40).optional(),
  source: z.enum(LEAD_SOURCES).optional(),
  stage: z.enum(LEAD_STAGES).optional(),
  agentId: z.string().trim().min(1).max(100).optional(),
});
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;
export const ANALYTICS_RECORD_KINDS = ['leads', 'visits', 'deals', 'followUps', 'inventory', 'invoices'] as const;
export const analyticsRecordsQuerySchema = analyticsQuerySchema.extend({
  kind: z.enum(ANALYTICS_RECORD_KINDS),
  status: z.string().min(1).max(40).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
export type AnalyticsRecordKind = (typeof ANALYTICS_RECORD_KINDS)[number];
export type AnalyticsRecordsQuery = z.infer<typeof analyticsRecordsQuerySchema>;
export interface AnalyticsRecord {
  id: string;
  title: string;
  status: string;
  date: string;
  amount?: number;
  webHref: string;
  mobileHref: string;
}
export interface AnalyticsRecords {
  items: AnalyticsRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
export interface AnalyticsSummary {
  range: { from: string; to: string };
  filters: AnalyticsQuery;
  scope: 'FIRM' | 'OWN';
  permissions: { leads: boolean; inventory: boolean; deals: boolean; team: boolean };
  /** Leads created in range, grouped by their current stage/source/assignee. */
  totals: {
    leads: number;
    won: number;
    assigned: number;
    unassigned: number;
    conversionRate: number;
    avgFirstResponseMin: number | null;
    medianFirstResponseMin: number | null;
    responses: number;
  };
  bySource: { source: string; total: number; won: number; conversion: number }[];
  byStage: { stage: string; count: number }[];
  daily: { day: string; count: number }[];
  visits: { status: string; count: number }[];
  followUps: { status: string; count: number }[];
  /** Current visible inventory; date and lead source/stage filters do not apply. */
  inventory: { status: string; count: number }[];
  deals: { count: number; value: number; commission: number; received: number; pending: number };
  /** Non-cancelled invoices created in range, verified receipts as of now. */
  invoices: { count: number; total: number; received: number; outstanding: number; overdue: number; overdueCount: number };
  agents: { id: string; name: string; leads: number; won: number; activities: number }[];
  agentOptions: { id: string; name: string }[];
  /** Lifetime counters, never presented as events confined to the selected range. */
  topListings: {
    id: string;
    title: string;
    slug: string;
    views: number;
    enquiryCount: number;
    shortlistCount: number;
    status: string;
    detailsRestricted?: boolean;
  }[];
}
