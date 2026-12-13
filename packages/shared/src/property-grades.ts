import { z } from 'zod';
import { hasDelegatedAccess, type FirmPermissionsActor } from './delegated-access';

/** Manual internal quality labels; never derive grades from price or other property facts. */
export const PROPERTY_GRADES = ['A+—Ultra Luxury', 'A—Luxury', 'B—Premium', 'C—Standard', 'D—Economy'] as const;
export type PropertyGrade = (typeof PROPERTY_GRADES)[number];
export const LEGACY_PROPERTY_GRADES = {
  'Grade 1—Luxury': 'A—Luxury',
  'Grade 2—Premium': 'B—Premium',
  'Grade 3—Standard': 'C—Standard',
} as const satisfies Record<string, PropertyGrade>;
export function normalizePropertyGrade(value: unknown): PropertyGrade | null {
  if (typeof value !== 'string') return null;
  return PROPERTY_GRADES.includes(value as PropertyGrade)
    ? (value as PropertyGrade)
    : (LEGACY_PROPERTY_GRADES[value as keyof typeof LEGACY_PROPERTY_GRADES] ?? null);
}
export const propertyGradeSchema = z
  .union([z.enum(PROPERTY_GRADES), z.enum(['Grade 1—Luxury', 'Grade 2—Premium', 'Grade 3—Standard'])])
  .transform((value) => normalizePropertyGrade(value)!);
export function propertyGradeAliases(value: unknown): string[] {
  const grade = normalizePropertyGrade(value);
  return grade
    ? [
        grade,
        ...Object.entries(LEGACY_PROPERTY_GRADES)
          .filter(([, current]) => current === grade)
          .map(([old]) => old),
      ]
    : [];
}
export function propertyGradeLabel(details: unknown): PropertyGrade | null {
  return details && typeof details === 'object' && !Array.isArray(details) ? normalizePropertyGrade((details as Record<string, unknown>).propertyGrade) : null;
}
export function canEditPropertyGrade(actor: (FirmPermissionsActor & { delegatedActor?: boolean }) | null | undefined): boolean {
  if (actor?.role === 'SUPER_ADMIN') return true; // Preserve existing platform administration.
  if (!actor || !['BROKER_ADMIN', 'SUB_BROKER_ADMIN'].includes(actor.role)) return false;
  const effective = actor.delegatedActor ? { ...actor, role: 'SUB_BROKER_ADMIN' } : actor;
  return hasDelegatedAccess(effective, 'inventory', 'view', 'edit');
}
