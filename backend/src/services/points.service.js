import { SQL_INT_MAX } from '../utils/constraints.js';
import { getPool, sql } from '../config/db.js';
import { ApiError } from '../utils/apiError.js';
import { getSettingsMap, numberSetting } from './settings.service.js';

export async function calculateBagQuote({ userId, planId, items, transaction }) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new ApiError(400, 'At least one bag item is required.');
  }

  const pool = transaction || await getPool();
  const settings = await getSettingsMap(transaction);
  const minBagWeight = Math.max(1, numberSetting(settings, 'minimum_bag_weight_kg', 1));
  const idealWeight = numberSetting(settings, 'ideal_weight_kg', 5);
  const idealTolerance = numberSetting(settings, 'ideal_weight_tolerance_kg', 1);

  const planResult = await pool
    .request()
    .input('planId', sql.Int, planId)
    .query(`
      SELECT plan_id, name, monthly_bag_limit, max_weight_per_bag, bonus_percentage, is_active
      FROM Plans
      WHERE plan_id = @planId
    `);

  const plan = planResult.recordset[0];
  if (!plan || !plan.is_active) {
    throw new ApiError(400, 'Selected plan is not available.');
  }

  const weights = new Map();
  for (const { category_id, weight } of items) {
    weights.set(category_id, (weights.get(category_id) ?? 0) + Math.round(weight * 100));
  }
  const categoryIds = [...weights.keys()];
  const categoryRequest = pool.request();
  categoryIds.forEach((id, index) => categoryRequest.input(`category${index}`, sql.Int, id));
  const categoryQuery = `
    SELECT category_id, name, points_per_kg, is_active
    FROM Categories
    WHERE category_id IN (${categoryIds.map((_id, index) => `@category${index}`).join(',')})
  `;
  const categoryResult = await categoryRequest.query(categoryQuery);
  const categoryMap = new Map(categoryResult.recordset.map((category) => [category.category_id, category]));

  let basePoints = 0;
  let totalWeightHundredths = 0;
  const lineItems = [...weights].map(([categoryId, weightHundredths]) => {
    const weight = weightHundredths / 100;
    const category = categoryMap.get(categoryId);

    if (!category || !category.is_active) {
      throw new ApiError(400, `Category ${categoryId} is not available.`);
    }

    const pointsPerKgHundredths = Math.round(Number(category.points_per_kg) * 100);
    const earnedPoints = Math.round(weightHundredths * pointsPerKgHundredths / 10000);
    totalWeightHundredths += weightHundredths;
    basePoints += earnedPoints;

    return {
      category_id: categoryId,
      category_name: category.name,
      weight,
      earned_points: earnedPoints
    };
  });

  const totalWeight = totalWeightHundredths / 100;
  if (totalWeight < minBagWeight) {
    throw new ApiError(400, `Bag must weigh at least ${minBagWeight} kg.`);
  }

  if (totalWeight > Number(plan.max_weight_per_bag)) {
    throw new ApiError(400, `Bag exceeds ${plan.name} max weight of ${plan.max_weight_per_bag} kg.`);
  }

  const monthResult = await pool
    .request()
    .input('userId', sql.Int, userId)
    .query(`
      SELECT COUNT(*) AS bag_count
      FROM Bags
      WHERE user_id = @userId
        AND created_at >= DATEFROMPARTS(YEAR(SYSUTCDATETIME()), MONTH(SYSUTCDATETIME()), 1)
        AND status <> 'cancelled'
    `);

  if (Number(monthResult.recordset[0].bag_count) >= Number(plan.monthly_bag_limit)) {
    throw new ApiError(400, `${plan.name} monthly bag limit has been reached.`);
  }

  const bonuses = [];

  if (categoryIds.length > 1) {
    bonuses.push({
      key: 'multiple_categories',
      label: 'Multiple categories',
      points: numberSetting(settings, 'bonus_multiple_categories_points', 10)
    });
  }

  if (Math.abs(totalWeightHundredths - Math.round(idealWeight * 100)) <= Math.round(idealTolerance * 100)) {
    bonuses.push({
      key: 'ideal_weight',
      label: 'Ideal weight',
      points: numberSetting(settings, 'bonus_ideal_weight_points', 5)
    });
  }

  const consistencyResult = await pool
    .request()
    .input('userId', sql.Int, userId)
    .query(`
      SELECT COUNT(*) AS recent_bags
      FROM Bags
      WHERE user_id = @userId
        AND created_at >= DATEADD(DAY, -7, SYSUTCDATETIME())
        AND status <> 'cancelled'
    `);

  if (Number(consistencyResult.recordset[0].recent_bags) > 0) {
    bonuses.push({
      key: 'weekly_consistency',
      label: 'Weekly consistency',
      points: numberSetting(settings, 'bonus_weekly_consistency_points', 20)
    });
  }

  const bonusPoints = bonuses.reduce((sum, bonus) => sum + Number(bonus.points), 0);
  const planBonus = Math.round((basePoints + bonusPoints) * (Number(plan.bonus_percentage) / 100));
  const totalPoints = basePoints + bonusPoints + planBonus;
  if (!Number.isSafeInteger(totalPoints) || totalPoints < 0 || totalPoints > SQL_INT_MAX) {
    throw new ApiError(400, 'The calculated reward exceeds the supported points range.');
  }

  return {
    plan,
    total_weight: Number(totalWeight.toFixed(2)),
    base_points: basePoints,
    bonuses,
    plan_bonus_points: planBonus,
    total_points: totalPoints,
    items: lineItems
  };
}
