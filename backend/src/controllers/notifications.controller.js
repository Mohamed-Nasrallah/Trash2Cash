import { boundedText, positiveId, routeId } from '../utils/constraints.js';
import { z } from 'zod';
import { getPool, sql } from '../config/db.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const notificationSchema = z.object({
  body: z.object({
    user_id: positiveId.nullable().optional(),
    title: boundedText(2, 160),
    message: z.string().trim().min(2),
    type: boundedText(2, 40).default('system')
  })
});

export const listMyNotifications = asyncHandler(async (req, res) => {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('userId', sql.Int, req.user.user_id)
    .query(`
      SELECT notification_id, title, message, type, is_read, created_at
      FROM Notifications
      WHERE user_id = @userId
      ORDER BY created_at DESC
    `);
  res.json({ notifications: result.recordset });
});

export const markRead = asyncHandler(async (req, res) => {
  const pool = await getPool();
  await pool
    .request()
    .input('notificationId', sql.Int, routeId(req.params.notificationId))
    .input('userId', sql.Int, req.user.user_id)
    .query(`
      UPDATE Notifications
      SET is_read = 1
      WHERE notification_id = @notificationId AND user_id = @userId
    `);
  res.status(204).send();
});

export const sendNotification = asyncHandler(async (req, res) => {
  const { user_id, title, message, type } = req.validated.body;
  const pool = await getPool();

  if (user_id) {
    const result = await pool
      .request()
      .input('userId', sql.Int, user_id)
      .input('title', sql.NVarChar(160), title)
      .input('message', sql.NVarChar(sql.MAX), message)
      .input('type', sql.NVarChar(40), type)
      .query(`
        INSERT INTO Notifications (user_id, title, message, type)
        OUTPUT inserted.*
        VALUES (@userId, @title, @message, @type)
      `);
    res.status(201).json({ notifications: result.recordset });
    return;
  }

  const result = await pool
    .request()
    .input('title', sql.NVarChar(160), title)
    .input('message', sql.NVarChar(sql.MAX), message)
    .input('type', sql.NVarChar(40), type)
    .query(`
      INSERT INTO Notifications (user_id, title, message, type)
      OUTPUT inserted.*
      SELECT user_id, @title, @message, @type
      FROM Users
      WHERE status = 'active'
    `);

  res.status(201).json({ notifications: result.recordset });
});

