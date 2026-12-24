import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import app from '../src/app.js';
import { getPool, sql } from '../src/config/db.js';

test('SQL workflow enforces limits, access, pickup transitions and one-time rewards', {
  skip: process.env.RUN_SQL_TESTS !== '1',
  timeout: 45000
}, async () => {
  const pool = await getPool();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const email = 'quality-' + randomUUID() + '@example.invalid';
  const previous = { demo: process.env.DEMO_CHECKOUT, brevo: process.env.BREVO_API_KEY };
  process.env.DEMO_CHECKOUT = 'true';
  process.env.BREVO_API_KEY = '';
  let token;
  let userId;
  let offerId;

  async function call(path, method = 'GET', body, expected = 200) {
    const response = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      body: body && JSON.stringify(body)
    });
    const result = await response.json();
    assert.equal(response.status, expected, method + ' ' + path + ': ' + JSON.stringify(result));
    return result;
  }

  try {
    const { plans } = await call('/plans');
    const free = plans.find(plan => Number(plan.price) === 0);
    const paid = plans.find(plan => Number(plan.price) > 0);
    assert.ok(free && paid, 'Seed the free and paid plans before running this suite.');
    const { categories } = await call('/categories');
    const serviceArea = await pool.request().query(`
      SELECT TOP 1 ta.area_id
      FROM Truck_Areas ta
      JOIN Trucks t ON ta.truck_id = t.truck_id
      JOIN Service_Areas a ON ta.area_id = a.area_id
      WHERE a.is_active = 1 AND t.current_status IN ('available', 'assigned')
    `);
    const area = serviceArea.recordset[0];
    assert.ok(area, 'Seed an active service area and available truck.');
    const existing = await pool.request().query('SELECT TOP 1 phone FROM Users ORDER BY user_id');
    assert.ok(existing.recordset[0], 'Seed the database before running this workflow.');
    const phone = existing.recordset[0].phone;
    const registration = { full_name: 'Quality Test', email, address: 'New Cairo', phone, password: 'A1!' + randomUUID() };
    await call('/auth/register', 'POST', { ...registration, password: 'Recycle1' }, 400);
    await call('/auth/register', 'POST', { ...registration, plan_id: paid.plan_id }, 400);
    const account = await call('/auth/register', 'POST', { ...registration, plan_id: free.plan_id }, 201);
    token = account.token;
    userId = account.user.user_id;
    assert.equal(account.user.phone, phone);

    await call('/admin/bookings', 'GET', undefined, 403);
    await call('/bags/2147483648', 'GET', undefined, 400);
    const category_id = categories[0].category_id;
    const weight = Math.min(Number(free.max_weight_per_bag), 2);
    const bag = { items: [{ category_id, weight }] };
    for (const path of ['/bags/quote', '/bags']) {
      const error = await call(path, 'POST', { items: [{ category_id, weight: 0.99 }] }, 400);
      assert.equal(error.message, 'Bag weight must be greater than or equal to 1 kg.');
    }
    await call('/bags/quote', 'POST', { items: [{ category_id, weight: 1 }] });
    const quote = await call('/bags/quote', 'POST', bag);
    const split = await call('/bags/quote', 'POST', { items: [{ category_id, weight: 0.01 }, { category_id, weight: Number((weight - 0.01).toFixed(2)) }] });
    assert.equal(split.quote.base_points, quote.quote.base_points);
    for (let i = 1; i < free.monthly_bag_limit; i++) await call('/bags', 'POST', bag, 201);

    const post = (path, body) => fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body)
    });
    const bags = await Promise.all([post('/bags', bag), post('/bags', bag)]);
    assert.deepEqual(bags.map(result => result.status).sort(), [201, 400]);
    const { bag: saved } = await bags.find(result => result.status === 201).json();
    const pickup = {
      area_id: area.area_id,
      pickup_date: new Date(Date.now() + 172800000).toISOString().slice(0, 10),
      pickup_time: '12:00',
      address: 'https://www.google.com/maps/place/New+Cairo',
      bag_ids: [saved.bag_id]
    };
    await call('/bookings', 'POST', { ...pickup, address: 'New Cairo' }, 400);
    await call('/bookings', 'POST', { ...pickup, bag_ids: [] }, 400);
    const bookings = await Promise.all([post('/bookings', pickup), post('/bookings', pickup)]);
    assert.equal(bookings.filter(result => result.status === 201).length, 1);
    assert.ok(bookings.some(result => [400, 409].includes(result.status)));
    const { booking } = await bookings.find(result => result.status === 201).json();
    assert.equal((await call('/bookings')).bookings.length, 1);
    assert.equal((await call('/auth/me')).user.total_points, 0);
    assert.equal((await call('/users/dashboard')).stats.total_weight, 0);

    await call('/payments/checkout', 'POST', { plan_id: paid.plan_id, cvv: '123' }, 400);
    await call('/payments/checkout', 'POST', { plan_id: paid.plan_id }, 503);
    assert.equal((await call('/auth/me')).user.plan_id, free.plan_id);
    const counts = await pool.request().input('id', sql.Int, userId)
      .query('SELECT COUNT(*) AS n FROM Payments WHERE user_id = @id');
    assert.equal(counts.recordset[0].n, 0);

    await pool.request().input('id', sql.Int, userId).query("UPDATE Users SET role = 'admin' WHERE user_id = @id");
    token = (await call('/auth/login', 'POST', { email, password: registration.password })).token;
    await call('/admin/settings', 'PUT', { settings: { bonus_ideal_weight_points: -1 } }, 400);
    const bookingPath = '/admin/bookings/' + booking.booking_id;
    await call(bookingPath, 'PUT', { status: 'completed' }, 400);
    await call(bookingPath, 'PUT', { status: 'assigned', truck_id: null }, 400);
    await call(bookingPath, 'PUT', { status: 'assigned' });
    await call(bookingPath, 'PUT', { status: 'on_the_way' });
    const completed = await call(bookingPath, 'PUT', { status: 'completed' });
    assert.equal(completed.credited_points, saved.total_points);
    assert.equal(completed.booking.points_credited, true);
    await call(bookingPath, 'PUT', { status: 'completed' }, 400);
    assert.equal((await call('/auth/me')).user.total_points, saved.total_points);
    const dashboard = await call('/users/dashboard');
    assert.equal(dashboard.stats.total_weight, saved.total_weight);
    assert.equal(dashboard.analytics_overview.points_this_month, saved.total_points);

    const partners = await pool.request().query("SELECT TOP 1 partner_id FROM Partners WHERE is_active = 1");
    const offer = await call('/admin/partner-offers', 'POST', {
      partner_id: partners.recordset[0].partner_id,
      title: 'Quality test ' + randomUUID(),
      description: 'Temporary workflow test offer',
      points_required: 1,
      discount_type: 'benefit'
    }, 201);
    offerId = offer.offer.offer_id;
    const redeem = () => call('/partners/offers/' + offerId + '/redeem', 'POST', {}, 201);
    const cancelled = await redeem();
    const cancelledPath = '/admin/redemptions/' + cancelled.redemption.redemption_id;
    await call(cancelledPath, 'PUT', { status: 'cancelled' });
    await call(cancelledPath, 'PUT', { status: 'cancelled' });
    assert.equal((await call('/auth/me')).user.total_points, saved.total_points);
    const fulfilled = await redeem();
    const fulfilledPath = '/admin/redemptions/' + fulfilled.redemption.redemption_id;
    await call(fulfilledPath, 'PUT', { status: 'fulfilled' });
    await call(fulfilledPath, 'PUT', { status: 'cancelled' }, 400);
    assert.equal((await call('/auth/me')).user.total_points, saved.total_points - 1);
    assert.equal((await call('/users/dashboard')).analytics_overview.points_this_month, saved.total_points);

    await call('/users/rewards/cash-redemption', 'POST', { blocks: 1 }, 503);
    const shops = (await call('/partners')).partners;
    assert.deepEqual(shops.map(shop => shop.name), ['Carrefour', 'Hyper One']);
    const voucherOffer = shops[0].offers.find(item => item.variable_points);
    const path = '/partners/offers/' + voucherOffer.offer_id + '/redeem';
    const balance = (await call('/auth/me')).user.total_points;
    await call(path, 'POST', {}, 400);
    await call(path, 'POST', {points: balance + 1}, 400);
    const voucher = await call(path, 'POST', { points: 2 }, 201);
    assert.equal(voucher.remaining_points, balance - 2);
    assert.match(voucher.redemption.confirmation_code, /^[0-9A-F]{12}$/);
    const voucherPath = '/admin/redemptions/' + voucher.redemption.redemption_id;
    await call(voucherPath, 'PUT', {status:'fulfilled', code:'INVALID'}, 400);
    const verify = {status:'fulfilled', code:voucher.redemption.confirmation_code};
    await call(voucherPath, 'PUT', verify);
    await call(voucherPath, 'PUT', verify, 400);

    await assert.rejects(pool.request().input('id', sql.Int, userId).query('UPDATE Users SET total_points = -1 WHERE user_id = @id'));
    await assert.rejects(pool.request().input('id', sql.Int, booking.booking_id).query("UPDATE Bookings SET pickup_time = '99:00' WHERE booking_id = @id"));
    await pool.request().input('id', sql.Int, userId).input('plan', sql.Int, free.plan_id)
      .query("IF NOT EXISTS (SELECT 1 FROM Subscriptions WHERE user_id = @id AND status = 'active') INSERT INTO Subscriptions (user_id, plan_id, status) VALUES (@id, @plan, 'active')");
    await assert.rejects(pool.request().input('id', sql.Int, userId).input('plan', sql.Int, paid.plan_id)
      .query("INSERT INTO Subscriptions (user_id, plan_id, status, started_at) VALUES (@id, @plan, 'active', SYSUTCDATETIME())"));
  } finally {
    try {
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      await pool.request().input('email', sql.NVarChar(255), email).input('offer', sql.Int, offerId ?? null).batch(`
        SET XACT_ABORT ON;
        BEGIN TRANSACTION;
        DECLARE @id int = (SELECT user_id FROM Users WHERE email = @email);
        DELETE FROM Notifications WHERE user_id = @id;
        DELETE FROM Redemptions WHERE user_id = @id;
        DELETE FROM Partner_Offers WHERE offer_id = @offer;
        DELETE FROM Rewards_History WHERE user_id = @id;
        DELETE FROM Subscriptions WHERE user_id = @id;
        DELETE FROM Payments WHERE user_id = @id;
        DELETE FROM Bags WHERE user_id = @id;
        DELETE FROM Bookings WHERE user_id = @id;
        DELETE FROM Users WHERE user_id = @id;
        COMMIT;
      `);
    } finally {
      await pool.close();
      if (previous.demo === undefined) delete process.env.DEMO_CHECKOUT;
      else process.env.DEMO_CHECKOUT = previous.demo;
      if (previous.brevo === undefined) delete process.env.BREVO_API_KEY;
      else process.env.BREVO_API_KEY = previous.brevo;
    }
  }
});
