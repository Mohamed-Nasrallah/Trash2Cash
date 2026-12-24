import { boundedText, decimal, positiveId, routeId } from '../utils/constraints.js';
import { z } from 'zod';
import { getPool, sql } from '../config/db.js';
import { ApiError } from '../utils/apiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const planSchema = z.object({
  body: z.object({
    name: boundedText(2, 120),
    monthly_bag_limit: positiveId,
    max_weight_per_bag: decimal().min(1, 'Maximum bag weight must be greater than or equal to 1 kg.'),
    price: decimal(),
    bonus_percentage: decimal(999.99),
    benefits: z.string().optional().default(''),
    is_active: z.boolean().optional().default(true)
  })
});

export const listPlans = asyncHandler(async (_req, res) => {
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT plan_id, name, monthly_bag_limit, max_weight_per_bag, price, bonus_percentage, benefits, is_active
    FROM Plans
    ORDER BY price ASC, plan_id ASC
  `);
  res.json({ plans: result.recordset });
});

export const getPlan = asyncHandler(async (req, res) => {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('planId', sql.Int, routeId(req.params.planId))
    .query(`
      SELECT plan_id, name, monthly_bag_limit, max_weight_per_bag, price, bonus_percentage, benefits, is_active
      FROM Plans
      WHERE plan_id = @planId
    `);

  if (!result.recordset.length) {
    throw new ApiError(404, 'Plan not found.');
  }

  res.json({ plan: result.recordset[0] });
});

export const createPlan = asyncHandler(async (req, res) => {
  const body = req.validated.body;
  const pool = await getPool();
  const result = await pool
    .request()
    .input('name', sql.NVarChar(120), body.name)
    .input('monthlyBagLimit', sql.Int, body.monthly_bag_limit)
    .input('maxWeightPerBag', sql.Decimal(10, 2), body.max_weight_per_bag)
    .input('price', sql.Decimal(10, 2), body.price)
    .input('bonusPercentage', sql.Decimal(5, 2), body.bonus_percentage)
    .input('benefits', sql.NVarChar(sql.MAX), body.benefits)
    .input('isActive', sql.Bit, body.is_active)
    .query(`
      INSERT INTO Plans (name, monthly_bag_limit, max_weight_per_bag, price, bonus_percentage, benefits, is_active)
      OUTPUT inserted.*
      VALUES (@name, @monthlyBagLimit, @maxWeightPerBag, @price, @bonusPercentage, @benefits, @isActive)
    `);
  res.status(201).json({ plan: result.recordset[0] });
});

export const updatePlan = asyncHandler(async (req, res) => {
  const { planId } = req.params;
  const body = req.validated.body;
  const pool = await getPool();
  const result = await pool
    .request()
    .input('planId', sql.Int, Number(planId))
    .input('name', sql.NVarChar(120), body.name)
    .input('monthlyBagLimit', sql.Int, body.monthly_bag_limit)
    .input('maxWeightPerBag', sql.Decimal(10, 2), body.max_weight_per_bag)
    .input('price', sql.Decimal(10, 2), body.price)
    .input('bonusPercentage', sql.Decimal(5, 2), body.bonus_percentage)
    .input('benefits', sql.NVarChar(sql.MAX), body.benefits)
    .input('isActive', sql.Bit, body.is_active)
    .query(`
      UPDATE Plans
      SET name = @name,
          monthly_bag_limit = @monthlyBagLimit,
          max_weight_per_bag = @maxWeightPerBag,
          price = @price,
          bonus_percentage = @bonusPercentage,
          benefits = @benefits,
          is_active = @isActive,
          updated_at = SYSUTCDATETIME()
      OUTPUT inserted.*
      WHERE plan_id = @planId
    `);

  if (!result.recordset.length) {
    throw new ApiError(404, 'Plan not found.');
  }

  res.json({ plan: result.recordset[0] });
});

export const deletePlan = asyncHandler(async (req, res) => {
  const pool = await getPool();
  await pool.request().input('planId', sql.Int, routeId(req.params.planId)).query(`
    UPDATE Plans SET is_active = 0, updated_at = SYSUTCDATETIME()
    WHERE plan_id = @planId
  `);
  res.status(204).send();
});
