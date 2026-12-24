import { decimal, positiveId, routeId } from '../utils/constraints.js';
import { z } from 'zod';
import { getPool, sql } from '../config/db.js';
import { calculateBagQuote } from '../services/points.service.js';
import { ApiError } from '../utils/apiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const itemWeight = decimal().positive();

export const bagSchema = z.object({
  body: z.object({
    items: z.array(
      z.object({
        category_id: positiveId,
        weight: z.number().finite()
      })
    ).min(1).max(100).superRefine((items, ctx) => {
      const total = items.reduce((sum, item) => sum + Math.round(item.weight * 100), 0);
      if (total < 100) {
        ctx.addIssue({ code: 'custom', message: 'Bag weight must be greater than or equal to 1 kg.' });
      } else if (items.some(item => !itemWeight.safeParse(item.weight).success)) {
        ctx.addIssue({ code: 'custom', message: 'Use positive item weights with up to two decimal places.' });
      }
    })
  })
});

export const quoteBag = asyncHandler(async (req, res) => {
  const quote = await calculateBagQuote({
    userId: req.user.user_id,
    planId: req.user.plan_id,
    items: req.validated.body.items
  });
  res.json({ quote });
});

export const createBag = asyncHandler(async (req, res) => {
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();

  try {
    const userId = req.user.user_id;
    const account = await new sql.Request(transaction)
      .input('userId', sql.Int, userId)
      .query('SELECT plan_id FROM Users WITH (UPDLOCK) WHERE user_id = @userId');
    const quote = await calculateBagQuote({
      userId,
      planId: account.recordset[0]?.plan_id,
      items: req.validated.body.items,
      transaction
    });

    const bagResult = await new sql.Request(transaction)
      .input('userId', sql.Int, req.user.user_id)
      .input('totalWeight', sql.Decimal(10, 2), quote.total_weight)
      .input('totalPoints', sql.Int, quote.total_points)
      .query(`
        INSERT INTO Bags (user_id, total_weight, total_points, status)
        OUTPUT inserted.*
        VALUES (@userId, @totalWeight, @totalPoints, 'pending')
      `);

    const bag = bagResult.recordset[0];

    for (const item of quote.items) {
      await new sql.Request(transaction)
        .input('bagId', sql.Int, bag.bag_id)
        .input('categoryId', sql.Int, item.category_id)
        .input('weight', sql.Decimal(10, 2), item.weight)
        .input('earnedPoints', sql.Int, item.earned_points)
        .query(`
          INSERT INTO Bag_Items (bag_id, category_id, weight, earned_points)
          VALUES (@bagId, @categoryId, @weight, @earnedPoints)
        `);
    }

    // Points are NOT credited here. They are credited once the pickup that
    // carries this bag is marked completed (see bookings.controller.js).
    await new sql.Request(transaction)
      .input('userId', sql.Int, req.user.user_id)
      .input('title', sql.NVarChar(160), 'Bag submitted')
      .input('message', sql.NVarChar(sql.MAX), `Your ${quote.total_weight} kg bag is ready for pickup. You will earn ${quote.total_points} points once the pickup is completed.`)
      .input('type', sql.NVarChar(40), 'reward')
      .query(`
        INSERT INTO Notifications (user_id, title, message, type)
        VALUES (@userId, @title, @message, @type)
      `);

    await transaction.commit();
    res.status(201).json({ bag, quote });
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
});

export const listMyBags = asyncHandler(async (req, res) => {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('userId', sql.Int, req.user.user_id)
    .query(`
      SELECT b.bag_id, b.booking_id, b.total_weight, b.total_points, b.status, b.created_at,
             (
               SELECT c.category_id, c.name, bi.weight, bi.earned_points
               FROM Bag_Items bi
               JOIN Categories c ON c.category_id = bi.category_id
               WHERE bi.bag_id = b.bag_id
               FOR JSON PATH
             ) AS items_json
      FROM Bags b
      WHERE b.user_id = @userId
      ORDER BY b.created_at DESC
    `);

  const bags = result.recordset.map((bag) => ({
    ...bag,
    items: bag.items_json ? JSON.parse(bag.items_json) : [],
    items_json: undefined
  }));

  res.json({ bags });
});

export const getBag = asyncHandler(async (req, res) => {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('bagId', sql.Int, routeId(req.params.bagId))
    .input('userId', sql.Int, req.user.user_id)
    .input('isAdmin', sql.Bit, req.user.role === 'admin')
    .query(`
      SELECT *
      FROM Bags
      WHERE bag_id = @bagId AND (user_id = @userId OR @isAdmin = 1)
    `);

  if (!result.recordset.length) {
    throw new ApiError(404, 'Bag not found.');
  }

  res.json({ bag: result.recordset[0] });
});

