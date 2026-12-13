import { expect, test, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { inventoryMonth, ROLE_PERMISSIONS_MARKER, ASSIGNED_INVENTORY_EDIT_GRANT, type AuthResponse } from '@brokeriq/shared';
import { API, createBrokerFixture } from './fixtures';
const prisma = () => new (createRequire(resolve(__dirname, '../../api/package.json'))('@prisma/client').PrismaClient)();
async function login(page: Page, session: AuthResponse) {
  await page.addInitScript((s) => {
    localStorage.setItem('biq.auth', JSON.stringify(s));
    localStorage.setItem('biq.lang', 'en');
    localStorage.setItem('biq.lang.prompted', '1');
    document.cookie = `biq_role=${s.user.role};path=/`;
    for (const key of ['inventory', 'inbox', 'workspace', 'broker']) localStorage.setItem(`biq.tour.v1:${s.user.id}:${s.user.role}:${key}`, 'done');
  }, session);
}
function property(session: AuthResponse, houseNo: string) {
  return {
    organizationId: session.user.organization!.id,
    createdById: session.user.id,
    houseNo,
    sector: 'Sector 46',
    purpose: 'RENT',
    bhk: 2,
    roomKind: 'BHK',
    monthlyRent: 40000,
    status: 'ACTIVE',
    availability: 'AVAILABLE',
    verificationStatus: 'VERIFIED',
    category: 'RESIDENTIAL',
    propertyType: 'BUILDER_FLOOR',
    area: 1200,
    areaUnit: 'SQ_FT',
    floor: '2nd',
    furnishing: 'SEMI_FURNISHED',
    directoryMonth: inventoryMonth(),
  };
}
for (const width of [320, 390, 1440])
  test(`sharing keeps selection, requirement/history evidence and duplicate consent at ${width}px`, async ({ page, request }) => {
    const { session } = await createBrokerFixture(request);
    const db = prisma();
    const marker = 'SHARE-' + randomUUID().slice(0, 8);
    let first: any, conversation: any;
    try {
      const lead = await db.lead.create({
        data: {
          organizationId: session.user.organization!.id,
          name: 'Isolated client review',
          phone: '+919811100061',
          requirement: { create: { purpose: 'RENT', bedrooms: [2], maxBudget: 45000, propertyTypes: ['BUILDER_FLOOR'] } },
        },
      });
      conversation = await db.conversation.create({
        data: {
          organizationId: session.user.organization!.id,
          leadId: lead.id,
          channel: 'WHATSAPP',
          contactKey: marker,
          contactPhone: lead.phone,
          contactName: 'Isolated client review',
          lastInboundAt: new Date(),
        },
      });
      first = await db.inventoryItem.create({
        data: {
          ...property(session, marker + '-1'),
          amenities: ['LIFT'],
          details: { propertyGrade: 'A+—Ultra Luxury', tenantTypes: ['FAMILY'] },
          photoUrls: ['https://example.test/authorized.jpg'],
        },
      });
      await db.inventoryItem.create({
        data: { ...property(session, marker + '-2'), details: { propertyGrade: 'D—Economy' }, videoUrls: ['https://example.test/authorized.mp4'] },
      });
      await db.message.create({ data: { conversationId: conversation.id, direction: 'OUTBOUND', status: 'READ', body: 'Property ID: ' + first.propertyCode } });
    } finally {
      await db.$disconnect();
    }
    await page.setViewportSize({ width, height: 900 });
    await login(page, session);
    await page.goto('/broker/inbox?channel=WHATSAPP&c=' + conversation.id);
    await page.getByRole('button', { name: 'Share property', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Share property', exact: true });
    await dialog.getByRole('textbox', { name: 'Search properties', exact: true }).fill(marker);
    const rows = dialog.getByRole('checkbox');
    await expect(rows).toHaveCount(2);
    const row = rows.filter({ hasText: marker + '-1' });
    await expect(row).toContainText('Match 4/4');
    await expect(row).toContainText('Read');
    expect(await row.getByText('Match 4/4', { exact: true }).evaluate((node) => node.parentElement?.className)).toContain('flex-wrap');
    await expect(row.getByLabel('A+—Ultra Luxury', { exact: true })).toBeVisible();
    await row.check();
    await dialog.getByRole('button', { name: 'Selected only', exact: true }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toBeChecked();
    await dialog.getByRole('textbox', { name: 'Search properties', exact: true }).fill('NO-MATCH');
    await expect(rows).toHaveCount(0);
    await dialog.getByRole('textbox', { name: 'Search properties', exact: true }).fill(marker);
    await expect(rows.first()).toBeChecked();
    await dialog.getByRole('button', { name: 'Selected only', exact: true }).click();
    await expect(rows).toHaveCount(2);
    await page.screenshot({ path: test.info().outputPath(`sharing-${width}.png`), fullPage: true });
    await dialog.getByLabel('Choose sharing format', { exact: true }).selectOption('DETAILS');
    await dialog.getByRole('button', { name: 'Preview 1 property', exact: true }).click();
    await expect(dialog).toContainText('already have a successful sharing record');
    await expect(dialog).not.toContainText('Ultra Luxury');
    await expect(dialog).not.toContainText('Allowed tenants');
    await expect(dialog).not.toContainText('Family');
    await dialog.getByRole('button', { name: 'Add properties to editable draft', exact: true }).click();
    await expect(page.getByText('This client already received a selected property. Confirm sharing it again.', { exact: true })).toBeVisible();
    await dialog.getByLabel('I reviewed the history; share again if needed.', { exact: true }).check();
    await dialog.getByRole('button', { name: 'Add properties to editable draft', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const verify = prisma();
    try {
      expect(await verify.message.count({ where: { conversationId: conversation.id } })).toBe(1);
    } finally {
      await verify.$disconnect();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
test('grade shortcut uses a fresh revision and updates only grade while retaining existing card data', async ({ page, request }) => {
  const { session } = await createBrokerFixture(request);
  const db = prisma();
  let item: any;
  try {
    item = await db.inventoryItem.create({
      data: { ...property(session, 'GRADE-' + randomUUID()), notes: 'Preserved internal note', details: { propertyGrade: 'Grade 1—Luxury', propertyAge: 2 } },
    });
  } finally {
    await db.$disconnect();
  }
  await page.setViewportSize({ width: 390, height: 900 });
  await login(page, session);
  await page.goto('/broker/inventory');
  await page.getByPlaceholder('Search Property ID, house, sector or contact').fill(item.houseNo);
  await page.getByRole('button', { name: 'Edit property grade', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Property grade', exact: true });
  await expect(dialog.getByLabel('A—Luxury', { exact: true })).toBeChecked();
  await dialog.getByLabel('D—Economy', { exact: true }).check();
  await dialog.getByRole('button', { name: 'Save grade', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('D', { exact: true })).toBeVisible();
  const verify = prisma();
  try {
    const updated = await verify.inventoryItem.findUniqueOrThrow({ where: { id: item.id } });
    expect(updated).toMatchObject({
      notes: item.notes,
      monthlyRent: item.monthlyRent,
      houseNo: item.houseNo,
      revision: item.revision + 1,
      details: { propertyGrade: 'D—Economy', propertyAge: 2 },
    });
  } finally {
    await verify.$disconnect();
  }
});
test('assigned-only Agent opens the full existing availability form without grade or unrelated management actions', async ({ page, request }) => {
  const { session } = await createBrokerFixture(request);
  const db = prisma();
  const email = 'assigned.' + randomUUID() + '@e2e.test',
    password = 'AssignedFixture123!';
  let item: any;
  try {
    const bcrypt = createRequire(resolve(__dirname, '../../api/package.json'))('bcryptjs');
    const agent = await db.user.create({
      data: {
        email,
        name: 'Assigned Agent reviewer',
        passwordHash: await bcrypt.hash(password, 10),
        role: 'BROKER_AGENT',
        organizationId: session.user.organization!.id,
        emailVerified: true,
        delegatedPermissions: [ROLE_PERMISSIONS_MARKER, 'inventory:view', ASSIGNED_INVENTORY_EDIT_GRANT],
      },
    });
    item = await db.inventoryItem.create({
      data: {
        ...property(session, 'Assigned form'),
        assignedToId: agent.id,
        sourceType: 'SURVEY',
        status: 'DRAFT',
        availability: 'UNKNOWN',
        verificationStatus: 'UNVERIFIED',
        details: { propertyGrade: 'B—Premium' },
      },
    });
  } finally {
    await db.$disconnect();
  }
  const result = await request.post(API + '/auth/login', { data: { email, password }, headers: { 'X-Forwarded-For': '2001:db8:9abc:1111::1' } });
  expect(result.status()).toBe(200);
  await login(page, await result.json());
  await page.goto('/broker/inventory/' + item.id + '/edit?makeAvailable=1');
  await expect(page.getByRole('heading', { name: 'Review property availability', exact: true })).toBeVisible();
  await expect(page.locator('input[name=houseNo]')).toBeEditable();
  await page.getByText('Additional property details', { exact: true }).click();
  await expect(page.getByLabel('Notes', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Notes', { exact: true })).toBeEditable();
  await expect(page.getByText('B—Premium · Set by your firm administrator', { exact: true })).toBeVisible();
  await page.goto('/broker/inventory/' + item.id);
  await expect(page.getByRole('button', { name: /Archive property|Publish/i })).toHaveCount(0);
});
