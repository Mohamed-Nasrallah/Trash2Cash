import { isMapsLink, mapsLinkMessage } from '../../../shared/maps-link.mjs';
import { boundedText, calendarDate, pickupTime, positiveId, routeId } from '../utils/constraints.js';
import { z } from 'zod';
import { getPool, sql } from '../config/db.js';
import { ApiError } from '../utils/apiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const BOOKING_STATUSES = ['scheduled', 'assigned', 'on_the_way', 'completed', 'cancelled'];

// Allowed status transitions. Completed and cancelled are final.
const BOOKING_TRANSITIONS = {
  scheduled: ['assigned', 'cancelled'],
  assigned: ['on_the_way', 'cancelled'],
  on_the_way: ['completed', 'cancelled'],
  completed: [],
  cancelled: []
};

const USER_CANCELLABLE = ['scheduled', 'assigned'];

const cairoClock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});

export function isFuturePickup(date, time, now = new Date()) {
  const clockTime = time.length === 5 ? time + ':00' : time;
  return date + ' ' + clockTime > cairoClock.format(now);
}

export const bookingSchema = z.object({
  body: z.object({
    area_id: positiveId,
    pickup_date: calendarDate,
    pickup_time: pickupTime,
    address: boundedText(5, 500).refine(isMapsLink, mapsLinkMessage),
    bag_ids: z.array(positiveId).min(1).max(100)
  }).refine(body => isFuturePickup(body.pickup_date, body.pickup_time), {
    path: ['pickup_time'], message: 'Choose a future pickup date and time (Cairo time).'
  })
});

export const adminBookingSchema = z.object({
  body: z.object({
    truck_id: positiveId.nullable().optional(),
    address: boundedText(5, 500).refine(isMapsLink, mapsLinkMessage).optional(),
    status: z.enum(BOOKING_STATUSES).optional(),
    estimated_arrival: z.string().datetime({ local: true }).or(z.literal('').transform(() => null)).nullable().optional()
  }).strict()
});

export const listServiceAreas = asyncHandler(async (req, res) => {
  const pool = await getPool();
  const includeInactive = req.user?.role === 'admin' && req.query.includeInactive === 'true';
  const result = await pool.request().query(`
    SELECT area_id, area_name, city, is_active, delivery_fee
    FROM Service_Areas
    ${includeInactive ? '' : 'WHERE is_active = 1'}
    ORDER BY city, area_name
  `);
  res.json({ areas: result.recordset });
});

export const createBooking = asyncHandler(async (req, res) => {
  const { area_id, pickup_date, pickup_time, address, bag_ids } = req.validated.body;
  const pool = await getPool();

  const areaResult = await pool
    .request()
    .input('areaId', sql.Int, area_id)
    .query('SELECT area_id FROM Service_Areas WHERE area_id = @areaId AND is_active = 1');

  if (!areaResult.recordset.length) {
    throw new ApiError(400, 'Selected area is not currently served.');
  }

  const truckResult = await pool
    .request()
    .input('areaId', sql.Int, area_id)
    .query(`
      SELECT TOP 1 t.truck_id
      FROM Trucks t
      JOIN Truck_Areas ta ON ta.truck_id = t.truck_id
      WHERE ta.area_id = @areaId
        AND t.current_status IN ('available', 'assigned')
      ORDER BY CASE WHEN t.current_status = 'available' THEN 0 ELSE 1 END, t.truck_id
    `);

  const truckId = truckResult.recordset[0]?.truck_id || null;
  const uniqueBagIds = [...new Set(bag_ids)];

  const transaction = new sql.Transaction(pool);
  await transaction.begin();

  try {
    if (uniqueBagIds.length) {
      // Only the user's own, still-unlinked, pending bags can be attached.
      const bagCheck = new sql.Request(transaction).input('userId', sql.Int, req.user.user_id);
      uniqueBagIds.forEach((id, index) => bagCheck.input(`bag${index}`, sql.Int, id));
      const valid = await bagCheck.query(`
        SELECT COUNT(*) AS valid_count
        FROM Bags
        WHERE user_id = @userId
          AND booking_id IS NULL
          AND status = 'pending'
          AND bag_id IN (${uniqueBagIds.map((_id, index) => `@bag${index}`).join(',')})
      `);

      if (Number(valid.recordset[0].valid_count) !== uniqueBagIds.length) {
        throw new ApiError(400, 'One or more selected bags are not available for pickup.');
      }
    }

    const result = await new sql.Request(transaction)
      .input('userId', sql.Int, req.user.user_id)
      .input('truckId', sql.Int, truckId)
      .input('areaId', sql.Int, area_id)
      .input('pickupDate', sql.Date, pickup_date)
      .input('pickupTime', sql.VarChar(8), pickup_time)
      .input('address', sql.NVarChar(500), address)
      .query(`
        INSERT INTO Bookings (user_id, truck_id, area_id, pickup_date, pickup_time, address, status, estimated_arrival)
        OUTPUT inserted.*
        VALUES (@userId, @truckId, @areaId, @pickupDate, @pickupTime, @address, 'scheduled', NULL)
      `);

    const booking = result.recordset[0];

    if (uniqueBagIds.length) {
      const link = new sql.Request(transaction)
        .input('bookingId', sql.Int, booking.booking_id)
        .input('userId', sql.Int, req.user.user_id);
      uniqueBagIds.forEach((id, index) => link.input(`bag${index}`, sql.Int, id));
      const linked = await link.query(`
        UPDATE Bags
        SET booking_id = @bookingId
        WHERE user_id = @userId
          AND booking_id IS NULL
          AND status = 'pending'
          AND bag_id IN (${uniqueBagIds.map((_id, index) => `@bag${index}`).join(',')})
      `);

      if (linked.rowsAffected[0] !== uniqueBagIds.length) {
        throw new ApiError(409, 'One or more selected bags are no longer available for pickup.');
      }
    }

    await new sql.Request(transaction)
      .input('userId', sql.Int, req.user.user_id)
      .input('title', sql.NVarChar(160), 'Pickup scheduled')
      .input('message', sql.NVarChar(sql.MAX), 'Your recycling pickup is on the calendar.')
      .input('type', sql.NVarChar(40), 'booking')
      .query(`
        INSERT INTO Notifications (user_id, title, message, type)
        VALUES (@userId, @title, @message, @type)
      `);

    await transaction.commit();
    res.status(201).json({ booking: { ...booking, bag_ids: uniqueBagIds } });
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
});

export const listMyBookings = asyncHandler(async (req, res) => {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('userId', sql.Int, req.user.user_id)
    .query(`
      SELECT b.*, t.plate_number, t.driver_name, sa.area_name, sa.city
      FROM Bookings b
      LEFT JOIN Trucks t ON t.truck_id = b.truck_id
      LEFT JOIN Service_Areas sa ON sa.area_id = b.area_id
      WHERE b.user_id = @userId
      ORDER BY b.pickup_date DESC, b.pickup_time DESC
    `);
  res.json({ bookings: result.recordset });
});

export const trackBooking = asyncHandler(async (req, res) => {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('bookingId', sql.Int, routeId(req.params.bookingId))
    .input('userId', sql.Int, req.user.user_id)
    .input('isAdmin', sql.Bit, req.user.role === 'admin')
    .query(`
      SELECT b.*, t.plate_number, t.driver_name, t.current_status AS truck_status, sa.area_name, sa.city
      FROM Bookings b
      LEFT JOIN Trucks t ON t.truck_id = b.truck_id
      LEFT JOIN Service_Areas sa ON sa.area_id = b.area_id
      WHERE b.booking_id = @bookingId AND (b.user_id = @userId OR @isAdmin = 1)
    `);

  if (!result.recordset.length) {
    throw new ApiError(404, 'Booking not found.');
  }

  const bagsResult = await pool
    .request()
    .input('bookingId', sql.Int, routeId(req.params.bookingId))
    .query(`
      SELECT bag_id, total_weight, total_points, status
      FROM Bags
      WHERE booking_id = @bookingId
      ORDER BY bag_id
    `);

  res.json({ booking: { ...result.recordset[0], bags: bagsResult.recordset } });
});

// Credits points for every pending bag linked to a booking, exactly once.
async function creditBookingPoints(transaction, booking) {
  const claim = await new sql.Request(transaction)
    .input('bookingId', sql.Int, booking.booking_id)
    .query(`
      UPDATE Bookings
      SET points_credited = 1
      OUTPUT inserted.booking_id
      WHERE booking_id = @bookingId AND points_credited = 0
    `);

  // Another request already credited this booking.
  if (!claim.recordset.length) {
    return 0;
  }

  const bagsResult = await new sql.Request(transaction)
    .input('bookingId', sql.Int, booking.booking_id)
    .query(`
      SELECT bag_id, total_points
      FROM Bags
      WHERE booking_id = @bookingId AND status = 'pending'
    `);

  const totalPoints = bagsResult.recordset.reduce((sum, bag) => sum + Number(bag.total_points), 0);
  if (!bagsResult.recordset.length) {
    return 0;
  }

  await new sql.Request(transaction)
    .input('bookingId', sql.Int, booking.booking_id)
    .query(`UPDATE Bags SET status = 'credited' WHERE booking_id = @bookingId AND status = 'pending'`);

  if (totalPoints > 0) {
    await new sql.Request(transaction)
      .input('userId', sql.Int, booking.user_id)
      .input('points', sql.Int, totalPoints)
      .input('reason', sql.NVarChar(255), `Pickup #${booking.booking_id} completed`)
      .query(`
        INSERT INTO Rewards_History (user_id, points, reason)
        VALUES (@userId, @points, @reason);

        UPDATE Users
        SET total_points = total_points + @points
        WHERE user_id = @userId;
      `);

    await new sql.Request(transaction)
      .input('userId', sql.Int, booking.user_id)
      .input('title', sql.NVarChar(160), 'Pickup completed')
      .input('message', sql.NVarChar(sql.MAX), `Pickup #${booking.booking_id} is complete. You earned ${totalPoints} points.`)
      .input('type', sql.NVarChar(40), 'reward')
      .query(`
        INSERT INTO Notifications (user_id, title, message, type)
        VALUES (@userId, @title, @message, @type)
      `);
  }

  return totalPoints;
}

// Releases the bags of a cancelled booking so the user can book them again.
async function releaseBookingBags(transaction, bookingId) {
  await new sql.Request(transaction)
    .input('bookingId', sql.Int, bookingId)
    .query(`UPDATE Bags SET booking_id = NULL WHERE booking_id = @bookingId AND status = 'pending'`);
}

export const updateBooking = asyncHandler(async (req, res) => {
  const body = req.validated.body;
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();

  try {
    const existing = await new sql.Request(transaction)
      .input('bookingId', sql.Int, routeId(req.params.bookingId))
      .query('SELECT * FROM Bookings WITH (UPDLOCK, ROWLOCK) WHERE booking_id = @bookingId');

    if (!existing.recordset.length) {
      throw new ApiError(404, 'Booking not found.');
    }

    const current = existing.recordset[0];
    const nextStatus = body.status ?? current.status;

    if (nextStatus !== current.status) {
      const allowed = BOOKING_TRANSITIONS[current.status] || [];
      if (!allowed.includes(nextStatus)) {
        throw new ApiError(400, `A ${current.status} booking cannot move to ${nextStatus}.`);
      }
    } else if (['completed', 'cancelled'].includes(current.status) && Object.keys(body).length) {
      throw new ApiError(400, `A ${current.status} booking can no longer be edited.`);
    }

    const booking = { ...current, ...body, status: nextStatus };
    if (['assigned', 'on_the_way'].includes(nextStatus) && !booking.truck_id) {
      throw new ApiError(400, 'Assign a truck before advancing this pickup.');
    }
    if ((body.truck_id && body.truck_id !== current.truck_id) || (current.status !== nextStatus && ['assigned', 'on_the_way'].includes(nextStatus))) {
      const truck = await new sql.Request(transaction)
        .input('truckId', sql.Int, booking.truck_id)
        .input('areaId', sql.Int, current.area_id)
        .query(`
          SELECT t.truck_id
          FROM Trucks t
          JOIN Truck_Areas ta ON ta.truck_id = t.truck_id
          WHERE t.truck_id = @truckId AND ta.area_id = @areaId
            AND t.current_status IN ('available', 'assigned')
        `);
      if (!truck.recordset.length) {
        throw new ApiError(400, 'Choose an available truck that serves this pickup area.');
      }
    }
    const result = await new sql.Request(transaction)
      .input('bookingId', sql.Int, routeId(req.params.bookingId))
      .input('truckId', sql.Int, booking.truck_id)
      .input('address', sql.NVarChar(500), booking.address)
      .input('status', sql.NVarChar(40), booking.status)
      .input('estimatedArrival', sql.NVarChar(80), booking.estimated_arrival)
      .query(`
        UPDATE Bookings
        SET truck_id = @truckId,
            address = @address,
            status = @status,
            estimated_arrival = @estimatedArrival,
            updated_at = SYSUTCDATETIME()
        OUTPUT inserted.*
        WHERE booking_id = @bookingId
      `);

    let creditedPoints = 0;
    if (nextStatus !== current.status) {
      if (nextStatus === 'completed') {
        creditedPoints = await creditBookingPoints(transaction, result.recordset[0]);
      } else if (nextStatus === 'cancelled') {
        await releaseBookingBags(transaction, current.booking_id);
      }

      await new sql.Request(transaction)
        .input('userId', sql.Int, current.user_id)
        .input('title', sql.NVarChar(160), 'Pickup update')
        .input('message', sql.NVarChar(sql.MAX), `Your pickup #${current.booking_id} is now ${nextStatus.replaceAll('_', ' ')}.`)
        .input('type', sql.NVarChar(40), 'booking')
        .query(`
          INSERT INTO Notifications (user_id, title, message, type)
          VALUES (@userId, @title, @message, @type)
        `);
    }

    await transaction.commit();
    const updated = result.recordset[0];
    if (nextStatus === 'completed') updated.points_credited = true;
    res.json({ booking: updated, credited_points: creditedPoints });
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
});

export const cancelMyBooking = asyncHandler(async (req, res) => {
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();

  try {
    const existing = await new sql.Request(transaction)
      .input('bookingId', sql.Int, routeId(req.params.bookingId))
      .input('userId', sql.Int, req.user.user_id)
      .query(`
        SELECT * FROM Bookings WITH (UPDLOCK, ROWLOCK)
        WHERE booking_id = @bookingId AND user_id = @userId
      `);

    if (!existing.recordset.length) {
      throw new ApiError(404, 'Booking not found.');
    }

    const current = existing.recordset[0];
    if (!USER_CANCELLABLE.includes(current.status)) {
      throw new ApiError(400, `A ${current.status.replaceAll('_', ' ')} booking can no longer be cancelled.`);
    }

    const result = await new sql.Request(transaction)
      .input('bookingId', sql.Int, current.booking_id)
      .query(`
        UPDATE Bookings
        SET status = 'cancelled', updated_at = SYSUTCDATETIME()
        OUTPUT inserted.*
        WHERE booking_id = @bookingId
      `);

    await releaseBookingBags(transaction, current.booking_id);

    await new sql.Request(transaction)
      .input('userId', sql.Int, req.user.user_id)
      .input('title', sql.NVarChar(160), 'Pickup cancelled')
      .input('message', sql.NVarChar(sql.MAX), `Your pickup #${current.booking_id} was cancelled.`)
      .input('type', sql.NVarChar(40), 'booking')
      .query(`
        INSERT INTO Notifications (user_id, title, message, type)
        VALUES (@userId, @title, @message, @type)
      `);

    await transaction.commit();
    res.json({ booking: result.recordset[0] });
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
});
