import { boundedText, decimal, routeId } from '../utils/constraints.js';
import { z } from 'zod';
import { getPool, sql } from '../config/db.js';
import { ApiError } from '../utils/apiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const categorySchema = z.object({
  body: z.object({
    name: boundedText(2, 120),
    points_per_kg: decimal(),
    is_active: z.boolean().optional().default(true)
  })
});

export const listCategories = asyncHandler(async (req, res) => {
  const pool = await getPool();
  const includeInactive = req.user?.role === 'admin' && req.query.includeInactive === 'true';
  const result = await pool.request().query(`
    SELECT category_id, name, points_per_kg, is_active
    FROM Categories
    ${includeInactive ? '' : 'WHERE is_active = 1'}
    ORDER BY name
  `);
  res.json({ categories: result.recordset });
});

export const createCategory = asyncHandler(async (req, res) => {
  const body = req.validated.body;
  const pool = await getPool();
  const result = await pool
    .request()
    .input('name', sql.NVarChar(120), body.name)
    .input('pointsPerKg', sql.Decimal(10, 2), body.points_per_kg)
    .input('isActive', sql.Bit, body.is_active)
    .query(`
      INSERT INTO Categories (name, points_per_kg, is_active)
      OUTPUT inserted.*
      VALUES (@name, @pointsPerKg, @isActive)
    `);
  res.status(201).json({ category: result.recordset[0] });
});

export const updateCategory = asyncHandler(async (req, res) => {
  const body = req.validated.body;
  const pool = await getPool();
  const result = await pool
    .request()
    .input('categoryId', sql.Int, routeId(req.params.categoryId))
    .input('name', sql.NVarChar(120), body.name)
    .input('pointsPerKg', sql.Decimal(10, 2), body.points_per_kg)
    .input('isActive', sql.Bit, body.is_active)
    .query(`
      UPDATE Categories
      SET name = @name,
          points_per_kg = @pointsPerKg,
          is_active = @isActive,
          updated_at = SYSUTCDATETIME()
      OUTPUT inserted.*
      WHERE category_id = @categoryId
    `);

  if (!result.recordset.length) {
    throw new ApiError(404, 'Category not found.');
  }

  res.json({ category: result.recordset[0] });
});

export const deleteCategory = asyncHandler(async (req, res) => {
  const pool = await getPool();
  await pool.request().input('categoryId', sql.Int, routeId(req.params.categoryId)).query(`
    UPDATE Categories SET is_active = 0, updated_at = SYSUTCDATETIME()
    WHERE category_id = @categoryId
  `);
  res.status(204).send();
});
