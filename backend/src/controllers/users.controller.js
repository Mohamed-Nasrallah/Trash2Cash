import { boundedText, decimal, positiveId, routeId } from '../utils/constraints.js';
import { z } from 'zod';
import { getPool, sql } from '../config/db.js';
import { getSettingsMap, numberSetting } from '../services/settings.service.js';
import { ApiError } from '../utils/apiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const TREE_DONATION_POINTS = 150;
const CASH_REDEMPTION_BLOCK_POINTS = 200;
const CASH_REDEMPTION_BLOCK_EGP = 50;


export const profileSchema = z.object({
  body: z.object({
    full_name: boundedText(2, 160),
    phone: boundedText(6, 40),
    address: boundedText(5, 500)
  })
});

export const adminUserSchema = z.object({
  body: z.object({
    full_name: boundedText(2, 160).optional(),
    phone: boundedText(6, 40).optional(),
    address: boundedText(5, 500).optional(),
    plan_id: positiveId.optional(),
    status: z.enum(['active', 'suspended']).optional(),
    role: z.enum(['user', 'admin']).optional()
  })
});

async function fetchLeaderboardSnapshot(userId, period = 'all-time') {
  const pool = await getPool();
  const isMonthly = period === 'monthly';
  const bagDateFilter = isMonthly
    ? `AND COALESCE(pickup.updated_at, b.created_at) >= DATEFROMPARTS(YEAR(SYSUTCDATETIME()), MONTH(SYSUTCDATETIME()), 1)`
    : '';

  const result = await pool
    .request()
    .input('userId', sql.Int, userId)
    .query(`
      WITH BagStats AS (
        SELECT b.user_id,
          SUM(CAST(b.total_points AS BIGINT)) AS leaderboard_points,
          SUM(b.total_weight) AS total_recycled_weight,
          COUNT(*) AS total_bags
        FROM Bags b
        LEFT JOIN Bookings pickup ON pickup.booking_id = b.booking_id
        WHERE b.status = 'credited' ${bagDateFilter}
        GROUP BY b.user_id
      ),
      AchievementStats AS (
        SELECT
          ua.user_id,
          COUNT(*) AS achievement_count,
          STRING_AGG(a.title, ', ') AS badge_summary
        FROM User_Achievements ua
        JOIN Achievements a ON a.achievement_id = ua.achievement_id
        GROUP BY ua.user_id
      ),
      UserStats AS (
        SELECT
          u.user_id,
          u.full_name,
          u.email,
          u.created_at,
          p.name AS plan_name,
          u.total_points AS available_points,
          ISNULL(bs.leaderboard_points, 0) AS points,
          ISNULL(bs.total_recycled_weight, 0) AS total_recycled_weight,
          ISNULL(bs.total_bags, 0) AS total_bags,
          ISNULL(ast.achievement_count, 0) AS achievement_count,
          ast.badge_summary
        FROM Users u
        LEFT JOIN Plans p ON p.plan_id = u.plan_id
        LEFT JOIN BagStats bs ON bs.user_id = u.user_id
        LEFT JOIN AchievementStats ast ON ast.user_id = u.user_id
        WHERE u.role = 'user' AND u.status = 'active'
      ),
      Ranked AS (
        SELECT
          *,
          ROW_NUMBER() OVER (
            ORDER BY points DESC, total_recycled_weight DESC, created_at ASC
          ) AS rank
        FROM UserStats
      )
      SELECT *
      INTO #Ranked
      FROM Ranked;

      SELECT TOP 10 *
      FROM #Ranked
      ORDER BY rank ASC;

      SELECT *
      FROM #Ranked
      WHERE user_id = @userId;

      SELECT COUNT(*) AS participants
      FROM #Ranked;

      DROP TABLE #Ranked;
    `);

  const formatRow = (row) => ({
    ...row,
    rank: Number(row.rank),
    points: Number(row.points),
    available_points: Number(row.available_points),
    total_recycled_weight: Number(Number(row.total_recycled_weight || 0).toFixed(2)),
    total_bags: Number(row.total_bags),
    achievement_count: Number(row.achievement_count),
    badges: [
      row.plan_name,
      ...(row.badge_summary ? row.badge_summary.split(', ').slice(0, 2) : []),
      ...(row.badge_summary ? [] : ['Rising recycler'])
    ].filter(Boolean)
  });

  return {
    period,
    period_label: isMonthly
      ? new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date())
      : 'All time',
    top_users: result.recordsets[0].map(formatRow),
    current_user: result.recordsets[1][0] ? formatRow(result.recordsets[1][0]) : null,
    participants: Number(result.recordsets[2][0]?.participants || 0)
  };
}

export const dashboard = asyncHandler(async (req, res) => {
  const pool = await getPool();
  const settings = await getSettingsMap();
  const result = await pool
    .request()
    .input('userId', sql.Int, req.user.user_id)
    .query(`
      DECLARE @currentMonthStart DATE = DATEFROMPARTS(YEAR(SYSUTCDATETIME()), MONTH(SYSUTCDATETIME()), 1);
      DECLARE @previousMonthStart DATE = DATEADD(MONTH, -1, @currentMonthStart);
      DECLARE @analyticsStart DATE = DATEADD(MONTH, -11, @currentMonthStart);

      DECLARE @RecycledBags TABLE (
        total_weight DECIMAL(10,2),
        total_points INT,
        recycled_at DATETIME2
      );
      INSERT INTO @RecycledBags (total_weight, total_points, recycled_at)
      SELECT b.total_weight, b.total_points, COALESCE(pickup.updated_at, b.created_at)
      FROM Bags b
      LEFT JOIN Bookings pickup ON pickup.booking_id = b.booking_id
      WHERE b.user_id = @userId AND b.status = 'credited';

      SELECT
        (SELECT ISNULL(SUM(total_weight), 0) FROM @RecycledBags) AS total_weight,
        (SELECT COUNT(*) FROM Bags WHERE user_id = @userId) AS total_bags,
        (SELECT COUNT(*) FROM Bookings WHERE user_id = @userId AND status IN ('scheduled', 'assigned', 'on_the_way')) AS active_pickups,
        (SELECT total_points FROM Users WHERE user_id = @userId) AS lifetime_points,
        (SELECT TOP 1 name FROM Plans WHERE plan_id = (SELECT plan_id FROM Users WHERE user_id = @userId)) AS plan_name,
        (SELECT ISNULL(SUM(CAST(total_points AS BIGINT)), 0) FROM @RecycledBags WHERE recycled_at >= @currentMonthStart) AS points_this_month,
        (SELECT ISNULL(SUM(CAST(total_points AS BIGINT)), 0) FROM @RecycledBags WHERE recycled_at >= @previousMonthStart AND recycled_at < @currentMonthStart) AS previous_month_points,
        (SELECT ISNULL(SUM(total_weight), 0) FROM @RecycledBags WHERE recycled_at >= @currentMonthStart) AS recycled_weight_this_month,
        (SELECT ISNULL(SUM(total_weight), 0) FROM @RecycledBags WHERE recycled_at >= @previousMonthStart AND recycled_at < @currentMonthStart) AS previous_month_recycled_weight,
        (SELECT COUNT(*) FROM Bags WHERE user_id = @userId AND created_at >= @currentMonthStart) AS total_bags_this_month,
        (SELECT COUNT(*) FROM Bags WHERE user_id = @userId AND created_at >= @previousMonthStart AND created_at < @currentMonthStart) AS previous_month_bags;

      SELECT TOP 6 bag_id, total_weight, total_points, status, created_at
      FROM Bags
      WHERE user_id = @userId
      ORDER BY created_at DESC;

      SELECT TOP 6 booking_id, pickup_date, pickup_time, status, estimated_arrival
      FROM Bookings
      WHERE user_id = @userId
      ORDER BY pickup_date DESC, pickup_time DESC;

      SELECT c.name, ISNULL(SUM(bi.weight), 0) AS weight
      FROM Bag_Items bi
      JOIN Bags b ON b.bag_id = bi.bag_id
      JOIN Categories c ON c.category_id = bi.category_id
      WHERE b.user_id = @userId AND b.status = 'credited'
      GROUP BY c.name
      ORDER BY weight DESC;

      WITH MonthlyPoints AS (
        SELECT DATEFROMPARTS(YEAR(recycled_at), MONTH(recycled_at), 1) AS month_start,
          SUM(CAST(total_points AS BIGINT)) AS points,
          SUM(total_weight) AS recycled_weight
        FROM @RecycledBags
        WHERE recycled_at >= @analyticsStart
        GROUP BY DATEFROMPARTS(YEAR(recycled_at), MONTH(recycled_at), 1)
      ),
      MonthlyBags AS (
        SELECT
          DATEFROMPARTS(YEAR(created_at), MONTH(created_at), 1) AS month_start,
          COUNT(*) AS bags
        FROM Bags
        WHERE user_id = @userId AND created_at >= @analyticsStart
        GROUP BY DATEFROMPARTS(YEAR(created_at), MONTH(created_at), 1)
      ),
      Months AS (
        SELECT month_start FROM MonthlyPoints
        UNION
        SELECT month_start FROM MonthlyBags
      )
      SELECT
        CONCAT(YEAR(m.month_start), '-', RIGHT('0' + CAST(MONTH(m.month_start) AS VARCHAR(2)), 2)) AS month_key,
        LEFT(DATENAME(MONTH, m.month_start), 3) + ' ' + CAST(YEAR(m.month_start) AS VARCHAR(4)) AS month_label,
        ISNULL(mp.points, 0) AS points,
        ISNULL(mb.bags, 0) AS bags,
        ISNULL(mp.recycled_weight, 0) AS recycled_weight
      FROM Months m
      LEFT JOIN MonthlyPoints mp ON mp.month_start = m.month_start
      LEFT JOIN MonthlyBags mb ON mb.month_start = m.month_start
      ORDER BY m.month_start ASC;

      SELECT
        c.name,
        ISNULL(SUM(bi.weight), 0) AS weight
      FROM Bag_Items bi
      JOIN Bags b ON b.bag_id = bi.bag_id
      JOIN Categories c ON c.category_id = bi.category_id
      WHERE b.user_id = @userId AND b.status = 'credited'
      GROUP BY c.name
      ORDER BY weight DESC;
    `);

  const rawStats = result.recordsets[0][0];
  const totalWeight = Number(rawStats.total_weight);
  const currentMonthPoints = Number(rawStats.points_this_month);
  const previousMonthPoints = Number(rawStats.previous_month_points);
  const pointsGrowthPercentage = previousMonthPoints === 0
    ? (currentMonthPoints > 0 ? 100 : 0)
    : Number((((currentMonthPoints - previousMonthPoints) / previousMonthPoints) * 100).toFixed(1));
  const co2Rate = numberSetting(settings, 'co2_saved_kg_per_kg_recycled', 0);
  const waterRate = numberSetting(settings, 'water_saved_liters_per_kg_recycled', 0);

  res.json({
    stats: rawStats,
    analytics_overview: {
      total_points: Number(rawStats.lifetime_points),
      points_this_month: currentMonthPoints,
      previous_month_points: previousMonthPoints,
      monthly_growth_percentage: pointsGrowthPercentage,
      recycled_weight_this_month: Number(rawStats.recycled_weight_this_month),
      previous_month_recycled_weight: Number(rawStats.previous_month_recycled_weight),
      total_bags_this_month: Number(rawStats.total_bags_this_month),
      previous_month_bags: Number(rawStats.previous_month_bags)
    },
    recent_bags: result.recordsets[1],
    upcoming_bookings: result.recordsets[2],
    category_breakdown: result.recordsets[3],
    analytics_series: result.recordsets[4].map((row) => ({
      ...row,
      points: Number(row.points),
      bags: Number(row.bags),
      recycled_weight: Number(Number(row.recycled_weight).toFixed(2))
    })),
    waste_distribution: result.recordsets[5].map((row) => ({
      ...row,
      weight: Number(Number(row.weight).toFixed(2))
    })),
    environmental_impact: {
      co2_saved_kg: Number((totalWeight * co2Rate).toFixed(2)),
      water_saved_liters: Number((totalWeight * waterRate).toFixed(2))
    }
  });
});

export const updateProfile = asyncHandler(async (req, res) => {
  const { full_name, phone, address } = req.validated.body;
  const pool = await getPool();
  const result = await pool
    .request()
    .input('userId', sql.Int, req.user.user_id)
    .input('fullName', sql.NVarChar(160), full_name)
    .input('phone', sql.NVarChar(40), phone)
    .input('address', sql.NVarChar(500), address)
    .query(`
      UPDATE Users
      SET full_name = @fullName, phone = @phone, address = @address
      OUTPUT inserted.user_id, inserted.full_name, inserted.email, inserted.phone, inserted.address,
             inserted.role, inserted.plan_id, inserted.total_points, inserted.status, inserted.created_at
      WHERE user_id = @userId
    `);
  res.json({ user: result.recordset[0] });
});

export const profileDetails = asyncHandler(async (req, res) => {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('userId', sql.Int, req.user.user_id)
    .query(`
      SELECT
        u.user_id,
        u.full_name,
        u.email,
        u.phone,
        u.address,
        u.total_points,
        u.cash_balance,
        u.status,
        u.created_at,
        p.plan_id,
        p.name AS plan_name,
        p.monthly_bag_limit,
        p.max_weight_per_bag,
        p.price,
        p.benefits,
        s.status AS subscription_status,
        s.started_at AS subscription_started_at
      FROM Users u
      LEFT JOIN Plans p ON p.plan_id = u.plan_id
      LEFT JOIN (
        SELECT TOP 1 user_id, plan_id, status, started_at
        FROM Subscriptions
        WHERE user_id = @userId
        ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, started_at DESC
      ) s ON s.user_id = u.user_id AND s.plan_id = p.plan_id
      WHERE u.user_id = @userId
    `);

  res.json({ profile: result.recordset[0] });
});

export const rewards = asyncHandler(async (req, res) => {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('userId', sql.Int, req.user.user_id)
    .query(`
      SELECT reward_id, points, reason, created_at
      FROM Rewards_History
      WHERE user_id = @userId
      ORDER BY created_at DESC;

      SELECT cash_transaction_id, points_redeemed, amount_egp, created_at
      FROM Cash_Transactions
      WHERE user_id = @userId
      ORDER BY created_at DESC;

      SELECT a.achievement_id, a.title, a.description, ua.earned_at
      FROM User_Achievements ua
      JOIN Achievements a ON a.achievement_id = ua.achievement_id
      WHERE ua.user_id = @userId
      ORDER BY ua.earned_at DESC;
    `);
  const balanceResult = await pool.request()
    .input('userId', sql.Int, req.user.user_id)
    .query('SELECT total_points, cash_balance FROM Users WHERE user_id = @userId');
  res.json({
    history: result.recordsets[0],
    cash_history: result.recordsets[1],
    achievements: result.recordsets[2],
    total_points: Number(balanceResult.recordset[0]?.total_points || 0),
    cash_balance: Number(balanceResult.recordset[0]?.cash_balance || 0),
    cash_redemption_rate: { points: CASH_REDEMPTION_BLOCK_POINTS, amount_egp: CASH_REDEMPTION_BLOCK_EGP }
  });
});

export const donateTree = asyncHandler(async (req, res) => {
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);

  await transaction.begin();
  try {
    const userRequest = new sql.Request(transaction);
    const userResult = await userRequest
      .input('userId', sql.Int, req.user.user_id)
      .query(`
        SELECT total_points
        FROM Users WITH (UPDLOCK, ROWLOCK)
        WHERE user_id = @userId
      `);

    const currentPoints = Number(userResult.recordset[0]?.total_points ?? 0);
    if (currentPoints < TREE_DONATION_POINTS) {
      throw new ApiError(400, `You need ${TREE_DONATION_POINTS} points to donate a tree.`);
    }

    const donationRequest = new sql.Request(transaction);
    await donationRequest
      .input('userId', sql.Int, req.user.user_id)
      .input('points', sql.Int, TREE_DONATION_POINTS)
      .input('reason', sql.NVarChar(255), 'Donated points to plant a tree')
      .input('title', sql.NVarChar(160), 'Tree donation confirmed')
      .input('message', sql.NVarChar(sql.MAX), `You donated ${TREE_DONATION_POINTS} points to help plant a tree.`)
      .query(`
        INSERT INTO Rewards_History (user_id, points, reason)
        VALUES (@userId, -@points, @reason);

        UPDATE Users
        SET total_points = total_points - @points
        WHERE user_id = @userId;

        INSERT INTO Notifications (user_id, title, message, type)
        VALUES (@userId, @title, @message, 'reward');
      `);

    await transaction.commit();
    res.json({
      donated_points: TREE_DONATION_POINTS,
      remaining_points: currentPoints - TREE_DONATION_POINTS,
      confirmation_message: `Thank you. Your ${TREE_DONATION_POINTS} points donation will help plant a tree.`
    });
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
});

export const leaderboard = asyncHandler(async (req, res) => {
  const period = req.query.period === 'monthly' ? 'monthly' : 'all-time';
  res.json(await fetchLeaderboardSnapshot(req.user.user_id, period));
});

export const listUsers = asyncHandler(async (_req, res) => {
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT u.user_id, u.full_name, u.email, u.phone, u.address, u.role, u.plan_id, p.name AS plan_name,
           u.total_points, u.status, u.created_at
    FROM Users u
    LEFT JOIN Plans p ON p.plan_id = u.plan_id
    ORDER BY u.created_at DESC
  `);
  res.json({ users: result.recordset });
});

export const updateUserByAdmin = asyncHandler(async (req, res) => {
  const pool = await getPool();
  const existing = await pool
    .request()
    .input('userId', sql.Int, routeId(req.params.userId))
    .query('SELECT * FROM Users WHERE user_id = @userId');

  if (!existing.recordset.length) {
    throw new ApiError(404, 'User not found.');
  }

  const user = { ...existing.recordset[0], ...req.validated.body };
  const result = await pool
    .request()
    .input('userId', sql.Int, routeId(req.params.userId))
    .input('fullName', sql.NVarChar(160), user.full_name)
    .input('phone', sql.NVarChar(40), user.phone)
    .input('address', sql.NVarChar(500), user.address)
    .input('planId', sql.Int, user.plan_id)
    .input('status', sql.NVarChar(40), user.status)
    .input('role', sql.NVarChar(20), user.role)
    .query(`
      UPDATE Users
      SET full_name = @fullName,
          phone = @phone,
          address = @address,
          plan_id = @planId,
          status = @status,
          role = @role
      OUTPUT inserted.user_id, inserted.full_name, inserted.email, inserted.phone, inserted.address,
             inserted.role, inserted.plan_id, inserted.total_points, inserted.status, inserted.created_at
      WHERE user_id = @userId
    `);
  res.json({ user: result.recordset[0] });
});
