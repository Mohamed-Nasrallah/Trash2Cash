import jwt from 'jsonwebtoken';
import { getPool, sql } from '../config/db.js';
import { ApiError } from '../utils/apiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const authenticate = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;

  if (!token) {
    throw new ApiError(401, 'Authentication required.');
  }

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    throw new ApiError(401, 'Invalid or expired token.');
  }

  const pool = await getPool();
  const result = await pool
    .request()
    .input('userId', sql.Int, payload.user_id)
    .query(`
      SELECT user_id, full_name, email, phone, address, role, plan_id, total_points, status, created_at
      FROM Users
      WHERE user_id = @userId
    `);

  const user = result.recordset[0];
  if (!user || user.status === 'suspended') {
    throw new ApiError(401, 'Account is unavailable.');
  }

  req.user = user;
  next();
});

export const optionalAuthenticate = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;

  if (!token) {
    next();
    return;
  }

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const pool = await getPool();
    const result = await pool
      .request()
      .input('userId', sql.Int, payload.user_id)
      .query(`
        SELECT user_id, full_name, email, phone, address, role, plan_id, total_points, status, created_at
        FROM Users
        WHERE user_id = @userId
      `);

    const user = result.recordset[0];
    if (user && user.status !== 'suspended') {
      req.user = user;
    }
  } catch {
    req.user = undefined;
  }

  next();
});

export function authorizeRoles(...roles) {
  return (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      throw new ApiError(403, 'You do not have permission to access this resource.');
    }
    next();
  };
}
