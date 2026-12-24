import { decimal, SQL_INT_MAX } from '../utils/constraints.js';
import { z } from 'zod';
import { getPool, sql } from '../config/db.js';
import { listSettings, upsertSetting } from '../services/settings.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const rewardSettings = {
  minimum_bag_weight_kg: decimal().min(1, 'Minimum bag weight must be greater than or equal to 1 kg.'),
  ideal_weight_kg: decimal().min(0.01),
  ideal_weight_tolerance_kg: decimal(),
  bonus_multiple_categories_points: z.number().int().min(0).max(SQL_INT_MAX),
  bonus_weekly_consistency_points: z.number().int().min(0).max(SQL_INT_MAX),
  bonus_ideal_weight_points: z.number().int().min(0).max(SQL_INT_MAX),
  co2_saved_kg_per_kg_recycled: decimal(),
  water_saved_liters_per_kg_recycled: decimal()
};

export const settingsSchema = z.object({
  body: z.object({
    settings: z.record(z.string().trim().min(1).max(120), z.union([z.string(), z.number(), z.boolean()]))
      .superRefine((settings, context) => {
        for (const [key, value] of Object.entries(settings)) {
          if (!Object.hasOwn(rewardSettings, key)) continue;
          const numeric = typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim())
            ? Number(value)
            : value;
          if (!rewardSettings[key].safeParse(numeric).success) {
            context.addIssue({ code: 'custom', path: [key], message: `Invalid value for ${key}.` });
          }
        }
      })
  })
});

export const overview = asyncHandler(async (_req, res) => {
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT
      (SELECT COUNT(*) FROM Users WHERE role = 'user') AS users,
      (SELECT COUNT(*) FROM Bookings) AS bookings,
      (SELECT ISNULL(SUM(total_weight), 0) FROM Bags WHERE status = 'credited') AS recycled_weight,
      (SELECT ISNULL(SUM(CAST(total_points AS BIGINT)), 0) FROM Bags WHERE status = 'credited') AS points_issued,
      (SELECT COUNT(*) FROM Trucks) AS trucks,
      (SELECT COUNT(*) FROM Service_Areas WHERE is_active = 1) AS active_areas,
      (SELECT COUNT(*) FROM Partners WHERE is_active = 1) AS active_partners,
      (SELECT COUNT(*) FROM Partner_Offers WHERE is_active = 1 AND (expiry_date IS NULL OR expiry_date >= CAST(SYSUTCDATETIME() AS DATE))) AS active_partner_offers,
      (SELECT COUNT(*) FROM Redemptions) AS redemptions;

    SELECT TOP 6 sa.area_name, sa.city, COUNT(b.booking_id) AS pickups
    FROM Service_Areas sa
    LEFT JOIN Bookings b ON b.area_id = sa.area_id
    GROUP BY sa.area_name, sa.city
    ORDER BY pickups DESC;

    SELECT TOP 6 c.name, ISNULL(SUM(CASE WHEN bag.status = 'credited' THEN bi.weight ELSE 0 END), 0) AS total_weight
    FROM Categories c
    LEFT JOIN Bag_Items bi ON bi.category_id = c.category_id
    LEFT JOIN Bags bag ON bag.bag_id = bi.bag_id
    GROUP BY c.name
    ORDER BY total_weight DESC;

    SELECT status, COUNT(*) AS count
    FROM Bookings
    GROUP BY status;
  `);

  res.json({
    stats: result.recordsets[0][0],
    active_areas: result.recordsets[1],
    waste_types: result.recordsets[2],
    booking_statuses: result.recordsets[3]
  });
});

export const listAdminBookings = asyncHandler(async (_req, res) => {
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT b.*, u.full_name, u.email, t.plate_number, t.driver_name, sa.area_name, sa.city
    FROM Bookings b
    JOIN Users u ON u.user_id = b.user_id
    LEFT JOIN Trucks t ON t.truck_id = b.truck_id
    LEFT JOIN Service_Areas sa ON sa.area_id = b.area_id
    ORDER BY b.pickup_date DESC, b.pickup_time DESC
  `);
  res.json({ bookings: result.recordset });
});

export const listAdminBags = asyncHandler(async (_req, res) => {
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT b.*, u.full_name, u.email
    FROM Bags b
    JOIN Users u ON u.user_id = b.user_id
    ORDER BY b.created_at DESC
  `);
  res.json({ bags: result.recordset });
});

export const getSettings = asyncHandler(async (_req, res) => {
  res.json({ settings: await listSettings() });
});

export const updateSettings = asyncHandler(async (req, res) => {
  const entries = Object.entries(req.validated.body.settings);
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  const updated = [];
  try {
    for (const [key, value] of entries.sort(([a], [b]) => a.localeCompare(b))) {
      updated.push(await upsertSetting(key, value, transaction));
    }
    await transaction.commit();
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
  res.json({ settings: updated });
});

export const monthlyReport = asyncHandler(async (_req, res) => {
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT FORMAT(COALESCE(pickup.updated_at, b.created_at), 'yyyy-MM') AS month,
           SUM(b.total_weight) AS recycled_weight,
           SUM(CAST(b.total_points AS BIGINT)) AS points,
           COUNT(*) AS bags
    FROM Bags b
    LEFT JOIN Bookings pickup ON pickup.booking_id = b.booking_id
    WHERE b.status = 'credited'
    GROUP BY FORMAT(COALESCE(pickup.updated_at, b.created_at), 'yyyy-MM')
    ORDER BY month DESC;
  `);
  res.json({ monthly: result.recordset });
});
