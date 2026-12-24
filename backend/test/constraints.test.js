import assert from 'node:assert/strict';
import test from 'node:test';
import { settingsSchema } from '../src/controllers/admin.controller.js';
import { registerSchema } from '../src/controllers/auth.controller.js';
import { bagSchema } from '../src/controllers/bags.controller.js';
import { adminBookingSchema, bookingSchema, isFuturePickup } from '../src/controllers/bookings.controller.js';
import { offerSchema } from '../src/controllers/partners.controller.js';
import { calendarDate, routeId, SQL_INT_MAX } from '../src/utils/constraints.js';

const accepts = (schema, body) => schema.safeParse({ body }).success;

test('route IDs fit a positive SQL INT', () => {
  assert.equal(routeId(String(SQL_INT_MAX)), SQL_INT_MAX);
  for (const value of ['0', '-1', '1e2', '1.0', 'NaN', String(SQL_INT_MAX + 1)]) {
    assert.throws(() => routeId(value), { statusCode: 400 });
  }
});

test('bag weights respect SQL decimal precision and item count', () => {
  const item = { category_id: 1, weight: 1 };
  assert.equal(accepts(bagSchema, { items: [item] }), true);
  assert.equal(accepts(bagSchema, { items: [{ ...item, weight: 1.01 }] }), true);
  assert.equal(accepts(bagSchema, { items: [0.4, 0.6].map(weight => ({ ...item, weight })) }), true);
  for (const weight of [0, -1, 0.004, 0.99, 1.001, 100000000]) {
    assert.equal(accepts(bagSchema, { items: [{ ...item, weight }] }), false);
  }
  assert.equal(accepts(bagSchema, { items: [] }), false);
  assert.equal(accepts(bagSchema, { items: Array(101).fill(item) }), false);
});

const member = { full_name: 'Test User', email: 'test@example.com', phone: '0123456789', address: 'New Cairo', password: 'Recycle1!' };

test('registration requires a valid email address', () => {
  assert.equal(accepts(registerSchema, member), true);
  assert.equal(accepts(registerSchema, { ...member, email: 'test.example.com' }), false);
});

test('registration requires at least two characters in the name', () => {
  assert.equal(accepts(registerSchema, { ...member, full_name: 'Ali' }), true);
  assert.equal(accepts(registerSchema, { ...member, full_name: 'A' }), false);
});

test('an empty bag is rejected', () => {
  assert.equal(accepts(bagSchema, { items: [] }), false);
});

test('pickup requires bags, a calendar date, and a valid time', () => {
  const booking = { area_id: 1, pickup_date: '2096-02-29', pickup_time: '23:59', address: 'https://maps.app.goo.gl/Ab123', bag_ids: [1] };
  assert.equal(accepts(bookingSchema, booking), true);
  for (const fields of [{ bag_ids: [] }, { pickup_date: '2096-02-30' }, { pickup_date: '2000-01-01' }, { pickup_time: '24:00' }, { address: '     ' }]) {
    assert.equal(accepts(bookingSchema, { ...booking, ...fields }), false);
  }
  assert.equal(accepts(adminBookingSchema, { pickup_time: '20:00' }), false);
  assert.equal(accepts(adminBookingSchema, { pickup_date: '2096-03-01' }), false);
  assert.equal(calendarDate.safeParse('2100-02-29').success, false);
  assert.equal(accepts(adminBookingSchema, { estimated_arrival: '2096-02-29T09:30' }), true);
});

test('register validates database field lengths and the UTF-8 bcrypt limit', () => {
  const account = { full_name: 'Test User', email: 'test@example.com', phone: '0123456789', address: 'New Cairo', password: 'A1!' + 'x'.repeat(69) };
  assert.equal(accepts(registerSchema, account), true);
  assert.equal(accepts(registerSchema, { ...account, full_name: 'x'.repeat(161) }), false);
  assert.equal(accepts(registerSchema, { ...account, password: 'A1!' + 'é'.repeat(35) }), false);
});

test('new passwords require letters, digits, and symbols', () => {
  const account = { full_name: 'Test User', email: 'test@example.com', phone: '0123456789', address: 'New Cairo' };
  for (const password of ['Recycle1!', 'تدوير١٢!']) {
    assert.equal(accepts(registerSchema, { ...account, password }), true);
  }
  for (const password of ['Recycle!', '1234567!', 'Recycle1', 'Recycle1 ', 'A1!']) {
    assert.equal(accepts(registerSchema, { ...account, password }), false);
  }
});

test('discounts and reward settings obey their business ranges', () => {
  const offer = { partner_id: 1, title: 'Offer', description: 'Partner offer', points_required: 1, discount_type: 'percentage', discount_value: 100 };
  assert.equal(accepts(offerSchema, offer), true);
  assert.equal(accepts(offerSchema, { ...offer, discount_value: 100.01 }), false);
  assert.equal(accepts(offerSchema, { ...offer, discount_value: null }), false);
  assert.equal(accepts(offerSchema, { ...offer, discount_type: 'fixed', discount_value: 0 }), false);
  assert.equal(accepts(settingsSchema, { settings: { minimum_bag_weight_kg: '1.25', bonus_ideal_weight_points: '0' } }), true);
  for (const value of [-1, 1.5, '', 'text', true]) {
    assert.equal(accepts(settingsSchema, { settings: { bonus_ideal_weight_points: value } }), false);
  }
});

test('pickup time must be later than the current Cairo time', () => {
  const now = new Date('2026-12-10T14:15:30Z');
  assert.equal(isFuturePickup('2026-12-10', '16:14', now), false);
  assert.equal(isFuturePickup('2026-12-10', '16:15:30', now), false);
  assert.equal(isFuturePickup('2026-12-10', '16:16', now), true);
  assert.equal(isFuturePickup('2026-12-11', '08:00', now), true);
});

test('pickup address accepts Maps links and rejects unrelated links and plain text', () => {
  for (const address of ['https://www.google.com/maps/place/Cairo', 'https://maps.google.com/?q=30,31', 'https://maps.app.goo.gl/Ab123', 'https://goo.gl/maps/Ab123']) {
    assert.equal(accepts(adminBookingSchema, { address }), true);
  }
  for (const address of ['New Cairo', 'https://google.com', 'https://example.com/maps/place/Cairo', 'https://maps.app.goo.gl.example.com/ABC', 'https://google.com/maps/', 'https://maps.app.goo.gl/']) {
    assert.equal(accepts(adminBookingSchema, { address }), false);
  }
});
