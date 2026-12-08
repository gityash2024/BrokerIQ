import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatINR,
  formatPriceShort,
  normalizeIndianPhone,
  phoneForWhatsApp,
  slugify,
  renderTemplate,
  calculateEmi,
  whatsappLink,
  whatsappComposerMode,
} from '../utils';
import { INTEGRATIONS } from '../integrations/registry';
import { DEFAULT_APP_CONFIG } from '../app-config';

test('formatINR uses Indian grouping', () => {
  assert.equal(formatINR(1234567), '₹12,34,567');
  assert.equal(formatINR(999), '₹999');
});
test('formatPriceShort', () => {
  assert.equal(formatPriceShort(12500000), '₹1.25 Cr');
  assert.equal(formatPriceShort(4500000), '₹45 L');
  assert.equal(formatPriceShort(35000), '₹35,000');
});
test('normalizeIndianPhone', () => {
  assert.equal(normalizeIndianPhone('98765 43210'), '+919876543210');
  assert.equal(normalizeIndianPhone('+91-98765-43210'), '+919876543210');
  assert.equal(normalizeIndianPhone('09876543210'), '+919876543210');
  assert.equal(normalizeIndianPhone('919876543210'), '+919876543210');
  assert.equal(normalizeIndianPhone('12345'), null);
});
test('slugify', () => assert.equal(slugify('Sector 65, Golf Course Ext. Road'), 'sector-65-golf-course-ext-road'));
test('renderTemplate', () => assert.equal(renderTemplate('Hi {{name}}, {{org.name}}!', { name: 'Ravi', org: { name: 'ABC' } }), 'Hi Ravi, ABC!'));
test('emi', () => assert.equal(Math.round(calculateEmi(5000000, 8.5, 20)), 43391));
test('registry keys are unique and have steps', () => {
  const keys = new Set(INTEGRATIONS.map((i) => i.key));
  assert.equal(keys.size, INTEGRATIONS.length);
  for (const i of INTEGRATIONS) assert.ok(i.steps.length >= 2, i.key);
});
test('default app config parses', () => assert.equal(DEFAULT_APP_CONFIG.city, 'Gurgaon'));

test('phoneForWhatsApp adds the country code to local numbers', () => {
  assert.equal(phoneForWhatsApp('98111 00077'), '919811100077');
  assert.equal(phoneForWhatsApp('+91 98111-00077'), '919811100077');
  assert.equal(phoneForWhatsApp('+14155550100'), '14155550100');
  assert.equal(whatsappLink('9811100077', 'hi'), 'https://wa.me/919811100077?text=hi');
});

test('WhatsApp composer routes eligible replies to the API or a manual draft', () => {
  const active = { canSend: true, connected: true, windowOpen: true, phone: '+919811100077' };
  assert.equal(whatsappComposerMode(active), 'send');
  assert.equal(whatsappComposerMode({ ...active, windowOpen: false }), 'draft');
  assert.equal(whatsappComposerMode({ ...active, connected: false }), 'draft');
  assert.equal(whatsappComposerMode({ ...active, preferDraft: true }), 'draft');
  assert.equal(whatsappComposerMode({ ...active, blocked: true }), 'read-only');
  assert.equal(whatsappComposerMode({ ...active, canSend: false }), 'read-only');
  assert.equal(whatsappComposerMode({ ...active, phone: '000' }), 'unavailable');
  assert.equal(whatsappComposerMode({ ...active, leadPhone: '+919811100088' }), 'unavailable');
});
