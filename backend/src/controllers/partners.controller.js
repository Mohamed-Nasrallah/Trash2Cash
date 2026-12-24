import { randomBytes } from 'node:crypto';
import { boundedText, calendarDate, decimal, positiveId, routeId } from '../utils/constraints.js';
import { z } from 'zod';
import { getPool, sql } from '../config/db.js';
import { ApiError } from '../utils/apiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const discountTypes = ['percentage', 'fixed', 'coupon', 'benefit', 'service'];
const redemptionStatuses = ['pending', 'confirmed', 'fulfilled', 'cancelled'];
const redemptionTransitions = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['fulfilled', 'cancelled'],
  fulfilled: [],
  cancelled: []
};

function mapOffer(offer, currentPoints = 0) {
  return {
    ...offer,
    discount_value: offer.discount_value == null ? null : Number(offer.discount_value),
    points_required: Number(offer.points_required),
    can_redeem: currentPoints >= Number(offer.points_required),
    points_shortfall: Math.max(Number(offer.points_required) - currentPoints, 0),
    confirmation_code: offer.voucher_code || (offer.redemption_id ? `T2C-${String(offer.redemption_id).padStart(6, '0')}` : undefined)
  };
}

export const partnerSchema = z.object({
  body: z.object({
    name: boundedText(2, 160),
    description: boundedText(10, 500),
    category: boundedText(2, 120),
    logo_url: z.string().trim().max(500).url().optional().or(z.literal('')).transform(value => value || null),
    contact_email: z.string().trim().max(255).email().optional().or(z.literal('')).transform(value => value || null),
    phone: boundedText(6, 40).optional().or(z.literal('')).transform(value => value || null),
    is_active: z.boolean().optional().default(true)
  })
});

export const offerSchema = z.object({
  body: z.object({
    partner_id: positiveId,
    title: boundedText(2, 160),
    description: boundedText(10, 500),
    points_required: positiveId,
    discount_type: z.enum(discountTypes),
    discount_value: decimal().nullable().optional(),
    coupon_code: z.string().max(120).optional().or(z.literal('')).transform((value) => value || null),
    expiry_date: calendarDate.optional().or(z.literal('')).transform(value => value || null),
    is_active: z.boolean().optional().default(true)
  }).refine(({ discount_type, discount_value }) => {
    if (discount_type === 'percentage') return discount_value > 0 && discount_value <= 100;
    if (discount_type === 'fixed') return discount_value > 0;
    return true;
  }, { path: ['discount_value'], message: 'Enter a positive fixed discount or a percentage from 0.01 to 100.' })
});

export const redeemSchema = z.object({ body: z.object({ points: positiveId.optional() }).optional() });

export const redemptionStatusSchema = z.object({
  body: z.object({
    status: z.enum(redemptionStatuses),
    code: z.string().trim().max(16).optional()
  })
});

export const listPartners = asyncHandler(async (req, res) => {
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT
      p.partner_id,
      p.name,
      p.description,
      p.category,
      p.logo_url,
      p.contact_email,
      p.phone,
      p.is_active,
      p.created_at,
      COUNT(o.offer_id) AS active_offers,
      MIN(o.points_required) AS starting_points
    FROM Partners p
    LEFT JOIN Partner_Offers o
      ON o.partner_id = p.partner_id
      AND o.is_active = 1
      AND (o.expiry_date IS NULL OR o.expiry_date >= CAST(SYSUTCDATETIME() AS DATE))
    WHERE p.is_active = 1 AND p.name IN ('Carrefour', 'Hyper One')
    GROUP BY
      p.partner_id, p.name, p.description, p.category, p.logo_url, p.contact_email, p.phone, p.is_active, p.created_at
    ORDER BY p.name ASC;

    SELECT
      o.offer_id,
      o.partner_id,
      o.title,
      o.description,
      o.variable_points,
      o.points_required,
      o.discount_type,
      o.discount_value,
      o.coupon_code,
      o.expiry_date,
      o.is_active,
      p.name AS partner_name,
      p.logo_url,
      p.category
    FROM Partner_Offers o
    JOIN Partners p ON p.partner_id = o.partner_id
    WHERE p.is_active = 1 AND p.name IN ('Carrefour', 'Hyper One')
      AND o.is_active = 1
      AND (o.expiry_date IS NULL OR o.expiry_date >= CAST(SYSUTCDATETIME() AS DATE))
    ORDER BY o.points_required ASC, o.offer_id ASC;
  `);

  const offersByPartner = result.recordsets[1].reduce((map, offer) => {
    const partnerOffers = map.get(offer.partner_id) || [];
    partnerOffers.push(mapOffer(offer, req.user.total_points));
    map.set(offer.partner_id, partnerOffers);
    return map;
  }, new Map());

  const partners = result.recordsets[0].map((partner) => ({
    ...partner,
    active_offers: Number(partner.active_offers),
    starting_points: partner.starting_points == null ? null : Number(partner.starting_points),
    offers: offersByPartner.get(partner.partner_id) || []
  }));

  res.json({ partners });
});

export const listMyRedemptions = asyncHandler(async (req, res) => {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('userId', sql.Int, req.user.user_id)
    .query(`
      SELECT
        r.redemption_id,
        r.voucher_code,
        r.points_used,
        r.redeemed_at,
        r.status,
        o.offer_id,
        o.title,
        o.description,
        o.discount_type,
        o.discount_value,
        o.coupon_code,
        p.partner_id,
        p.name AS partner_name,
        p.logo_url,
        p.category
      FROM Redemptions r
      JOIN Partner_Offers o ON o.offer_id = r.offer_id
      JOIN Partners p ON p.partner_id = o.partner_id
      WHERE r.user_id = @userId
      ORDER BY r.redeemed_at DESC
    `);

  res.json({
    redemptions: result.recordset.map((redemption) => mapOffer(redemption))
  });
});

export const redeemOffer = asyncHandler(async (req, res) => {
  const offerId = routeId(req.params.offerId);
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();

  try {
    const offerResult = await new sql.Request(transaction)
      .input('offerId', sql.Int, offerId)
      .query(`
        SELECT
          o.offer_id,
          o.partner_id,
          o.title,
          o.description,
          o.variable_points,
      o.points_required,
          o.discount_type,
          o.discount_value,
          o.coupon_code,
          o.expiry_date,
          o.is_active,
          p.name AS partner_name,
          p.is_active AS partner_active
        FROM Partner_Offers o
        JOIN Partners p ON p.partner_id = o.partner_id
        WHERE o.offer_id = @offerId
          AND o.is_active = 1
          AND p.is_active = 1 AND p.name IN ('Carrefour', 'Hyper One')
          AND (o.expiry_date IS NULL OR o.expiry_date >= CAST(SYSUTCDATETIME() AS DATE))
      `);

    const offer = offerResult.recordset[0];
    if (!offer || !offer.is_active || !offer.partner_active) {
      throw new ApiError(404, 'Offer is not available.');
    }

    const points = offer.variable_points ? req.validated.body?.points : Number(offer.points_required);
    if (!points) throw new ApiError(400, 'Enter the number of points to use.');
    const code = offer.variable_points ? randomBytes(6).toString('hex').toUpperCase() : null;
    const userResult = await new sql.Request(transaction)
      .input('userId', sql.Int, req.user.user_id)
      .query(`
        SELECT total_points
        FROM Users WITH (UPDLOCK, ROWLOCK)
        WHERE user_id = @userId
      `);

    const currentPoints = Number(userResult.recordset[0]?.total_points ?? 0);
    if (currentPoints < points) {
      throw new ApiError(400, 'You do not have enough points for this redemption.');
    }

    const redemptionResult = await new sql.Request(transaction)
      .input('userId', sql.Int, req.user.user_id)
      .input('offerId', sql.Int, offerId)
      .input('code', sql.VarChar(16), code)
      .input('pointsUsed', sql.Int, points)
      .query(`
        INSERT INTO Redemptions (user_id, offer_id, points_used, status, voucher_code)
        OUTPUT inserted.voucher_code, inserted.redemption_id, inserted.user_id, inserted.offer_id, inserted.points_used, inserted.redeemed_at, inserted.status
        VALUES (@userId, @offerId, @pointsUsed, 'confirmed', @code)
      `);

    const redemption = redemptionResult.recordset[0];
    const remainingPoints = currentPoints - points;
    const confirmation = code || offer.coupon_code || 'T2C-' + String(redemption.redemption_id).padStart(6, '0');
    const couponLine = offer.coupon_code ? ` Coupon: ${offer.coupon_code}.` : '';

    await new sql.Request(transaction)
      .input('userId', sql.Int, req.user.user_id)
      .input('pointsUsed', sql.Int, points)
      .input('reason', sql.NVarChar(255), `Redeemed ${offer.title} from ${offer.partner_name}`)
      .query(`
        INSERT INTO Rewards_History (user_id, points, reason)
        VALUES (@userId, -@pointsUsed, @reason);

        UPDATE Users
        SET total_points = total_points - @pointsUsed
        WHERE user_id = @userId;
      `);

    await new sql.Request(transaction)
      .input('userId', sql.Int, req.user.user_id)
      .input('title', sql.NVarChar(160), 'Reward redeemed')
      .input(
        'message',
        sql.NVarChar(sql.MAX),
        `Your ${offer.title} reward from ${offer.partner_name} is confirmed.${couponLine} Confirmation code: ${confirmation}.`
      )
      .input('type', sql.NVarChar(40), 'reward')
      .query(`
        INSERT INTO Notifications (user_id, title, message, type)
        VALUES (@userId, @title, @message, @type)
      `);

    await transaction.commit();

    res.status(201).json({
      redemption: mapOffer(
        {
          ...redemption,
          ...offer
        },
        remainingPoints
      ),
      remaining_points: remainingPoints,
      confirmation_message: `Reward confirmed for ${offer.partner_name}. Use code ${confirmation}.`
    });
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
});

export const listAdminPartners = asyncHandler(async (_req, res) => {
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT
      p.partner_id,
      p.name,
      p.description,
      p.category,
      p.logo_url,
      p.contact_email,
      p.phone,
      p.is_active,
      p.created_at,
      COUNT(DISTINCT o.offer_id) AS offer_count,
      COUNT(r.redemption_id) AS redemption_count
    FROM Partners p
    LEFT JOIN Partner_Offers o ON o.partner_id = p.partner_id
    LEFT JOIN Redemptions r ON r.offer_id = o.offer_id
    WHERE p.name IN ('Carrefour', 'Hyper One')
    GROUP BY
      p.partner_id, p.name, p.description, p.category, p.logo_url, p.contact_email, p.phone, p.is_active, p.created_at
    ORDER BY p.created_at DESC
  `);

  res.json({
    partners: result.recordset.map((partner) => ({
      ...partner,
      offer_count: Number(partner.offer_count),
      redemption_count: Number(partner.redemption_count)
    }))
  });
});

export const createPartner = asyncHandler(async (req, res) => {
  const body = req.validated.body;
  const pool = await getPool();
  const result = await pool
    .request()
    .input('name', sql.NVarChar(160), body.name)
    .input('description', sql.NVarChar(500), body.description)
    .input('category', sql.NVarChar(120), body.category)
    .input('logoUrl', sql.NVarChar(500), body.logo_url)
    .input('contactEmail', sql.NVarChar(255), body.contact_email)
    .input('phone', sql.NVarChar(40), body.phone)
    .input('isActive', sql.Bit, body.is_active)
    .query(`
      INSERT INTO Partners (name, description, category, logo_url, contact_email, phone, is_active)
      OUTPUT inserted.*
      VALUES (@name, @description, @category, @logoUrl, @contactEmail, @phone, @isActive)
    `);

  res.status(201).json({ partner: result.recordset[0] });
});

export const updatePartner = asyncHandler(async (req, res) => {
  const body = req.validated.body;
  const pool = await getPool();
  const result = await pool
    .request()
    .input('partnerId', sql.Int, routeId(req.params.partnerId))
    .input('name', sql.NVarChar(160), body.name)
    .input('description', sql.NVarChar(500), body.description)
    .input('category', sql.NVarChar(120), body.category)
    .input('logoUrl', sql.NVarChar(500), body.logo_url)
    .input('contactEmail', sql.NVarChar(255), body.contact_email)
    .input('phone', sql.NVarChar(40), body.phone)
    .input('isActive', sql.Bit, body.is_active)
    .query(`
      UPDATE Partners
      SET name = @name,
          description = @description,
          category = @category,
          logo_url = @logoUrl,
          contact_email = @contactEmail,
          phone = @phone,
          is_active = @isActive
      OUTPUT inserted.*
      WHERE partner_id = @partnerId
    `);

  if (!result.recordset.length) {
    throw new ApiError(404, 'Partner not found.');
  }

  res.json({ partner: result.recordset[0] });
});

export const listAdminOffers = asyncHandler(async (_req, res) => {
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT
      o.offer_id,
      o.partner_id,
      o.title,
      o.description,
      o.variable_points,
      o.points_required,
      o.discount_type,
      o.discount_value,
      o.coupon_code,
      o.expiry_date,
      o.is_active,
      p.name AS partner_name,
      COUNT(r.redemption_id) AS redemption_count
    FROM Partner_Offers o
    JOIN Partners p ON p.partner_id = o.partner_id
    LEFT JOIN Redemptions r ON r.offer_id = o.offer_id
    WHERE p.name IN ('Carrefour', 'Hyper One')
    GROUP BY
      o.offer_id, o.partner_id, o.title, o.description, o.variable_points,
      o.points_required, o.discount_type, o.discount_value,
      o.coupon_code, o.expiry_date, o.is_active, p.name
    ORDER BY o.offer_id DESC
  `);

  res.json({
    offers: result.recordset.map((offer) => ({
      ...offer,
      points_required: Number(offer.points_required),
      discount_value: offer.discount_value == null ? null : Number(offer.discount_value),
      redemption_count: Number(offer.redemption_count)
    }))
  });
});

export const createOffer = asyncHandler(async (req, res) => {
  const body = req.validated.body;
  const pool = await getPool();
  const result = await pool
    .request()
    .input('partnerId', sql.Int, body.partner_id)
    .input('title', sql.NVarChar(160), body.title)
    .input('description', sql.NVarChar(500), body.description)
    .input('pointsRequired', sql.Int, body.points_required)
    .input('discountType', sql.NVarChar(60), body.discount_type)
    .input('discountValue', sql.Decimal(10, 2), body.discount_value ?? null)
    .input('couponCode', sql.NVarChar(120), body.coupon_code)
    .input('expiryDate', sql.Date, body.expiry_date)
    .input('isActive', sql.Bit, body.is_active)
    .query(`
      INSERT INTO Partner_Offers (
        partner_id, title, description, points_required, discount_type, discount_value, coupon_code, expiry_date, is_active
      )
      OUTPUT inserted.*
      VALUES (
        @partnerId, @title, @description, @pointsRequired, @discountType, @discountValue, @couponCode, @expiryDate, @isActive
      )
    `);

  res.status(201).json({
    offer: {
      ...result.recordset[0],
      points_required: Number(result.recordset[0].points_required),
      discount_value: result.recordset[0].discount_value == null ? null : Number(result.recordset[0].discount_value)
    }
  });
});

export const updateOffer = asyncHandler(async (req, res) => {
  const body = req.validated.body;
  const pool = await getPool();
  const result = await pool
    .request()
    .input('offerId', sql.Int, routeId(req.params.offerId))
    .input('partnerId', sql.Int, body.partner_id)
    .input('title', sql.NVarChar(160), body.title)
    .input('description', sql.NVarChar(500), body.description)
    .input('pointsRequired', sql.Int, body.points_required)
    .input('discountType', sql.NVarChar(60), body.discount_type)
    .input('discountValue', sql.Decimal(10, 2), body.discount_value ?? null)
    .input('couponCode', sql.NVarChar(120), body.coupon_code)
    .input('expiryDate', sql.Date, body.expiry_date)
    .input('isActive', sql.Bit, body.is_active)
    .query(`
      UPDATE Partner_Offers
      SET partner_id = @partnerId,
          title = @title,
          description = @description,
          points_required = @pointsRequired,
          discount_type = @discountType,
          discount_value = @discountValue,
          coupon_code = @couponCode,
          expiry_date = @expiryDate,
          is_active = @isActive
      OUTPUT inserted.*
      WHERE offer_id = @offerId
    `);

  if (!result.recordset.length) {
    throw new ApiError(404, 'Offer not found.');
  }

  res.json({
    offer: {
      ...result.recordset[0],
      points_required: Number(result.recordset[0].points_required),
      discount_value: result.recordset[0].discount_value == null ? null : Number(result.recordset[0].discount_value)
    }
  });
});

export const deleteOffer = asyncHandler(async (req, res) => {
  const pool = await getPool();
  await pool
    .request()
    .input('offerId', sql.Int, routeId(req.params.offerId))
    .query(`
      UPDATE Partner_Offers
      SET is_active = 0
      WHERE offer_id = @offerId
    `);

  res.status(204).send();
});

export const listAdminRedemptions = asyncHandler(async (_req, res) => {
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT
      r.redemption_id,
      r.user_id,
      CAST(CASE WHEN r.voucher_code IS NULL THEN 0 ELSE 1 END AS BIT) AS requires_code,
      r.offer_id,
      r.points_used,
      r.redeemed_at,
      r.status,
      u.full_name,
      u.email,
      o.title AS offer_title,
      o.coupon_code,
      p.name AS partner_name,
      p.category
    FROM Redemptions r
    JOIN Users u ON u.user_id = r.user_id
    JOIN Partner_Offers o ON o.offer_id = r.offer_id
    JOIN Partners p ON p.partner_id = o.partner_id
    ORDER BY r.redeemed_at DESC
  `);

  res.json({ redemptions: result.recordset });
});

export const updateRedemptionStatus = asyncHandler(async (req, res) => {
  const redemptionId = routeId(req.params.redemptionId);
  const nextStatus = req.validated.body.status;
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();

  try {
    const existing = await new sql.Request(transaction)
      .input('redemptionId', sql.Int, redemptionId)
      .query(`
        SELECT redemption_id, user_id, points_used, status, voucher_code
        FROM Redemptions WITH (UPDLOCK, ROWLOCK)
        WHERE redemption_id = @redemptionId
      `);

    const current = existing.recordset[0];
    if (!current) {
      throw new ApiError(404, 'Redemption not found.');
    }

    if (current.voucher_code && nextStatus === 'fulfilled' &&
        (current.status === 'fulfilled' || current.voucher_code !== req.validated.body.code?.toUpperCase())) {
      throw new ApiError(400, 'Invalid or already used voucher code.');
    }
    if (nextStatus !== current.status && !redemptionTransitions[current.status]?.includes(nextStatus)) {
      throw new ApiError(400, `A ${current.status} redemption cannot move to ${nextStatus}.`);
    }

    const result = await new sql.Request(transaction)
      .input('redemptionId', sql.Int, redemptionId)
      .input('status', sql.NVarChar(40), nextStatus)
      .query(`
        UPDATE Redemptions
        SET status = @status
        OUTPUT inserted.*
        WHERE redemption_id = @redemptionId
      `);

    // Give the points back exactly once, when the redemption moves to cancelled.
    if (nextStatus === 'cancelled' && current.status !== 'cancelled') {
      await new sql.Request(transaction)
        .input('userId', sql.Int, current.user_id)
        .input('points', sql.Int, Number(current.points_used))
        .input('reason', sql.NVarChar(255), `Refund for cancelled redemption #${redemptionId}`)
        .query(`
          INSERT INTO Rewards_History (user_id, points, reason)
          VALUES (@userId, @points, @reason);

          UPDATE Users
          SET total_points = total_points + @points
          WHERE user_id = @userId;
        `);

      await new sql.Request(transaction)
        .input('userId', sql.Int, current.user_id)
        .input('title', sql.NVarChar(160), 'Redemption cancelled')
        .input('message', sql.NVarChar(sql.MAX), `Your redemption #${redemptionId} was cancelled and ${Number(current.points_used)} points were returned to your balance.`)
        .input('type', sql.NVarChar(40), 'reward')
        .query(`
          INSERT INTO Notifications (user_id, title, message, type)
          VALUES (@userId, @title, @message, @type)
        `);
    }

    await transaction.commit();
    res.json({ redemption: result.recordset[0] });
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
});
