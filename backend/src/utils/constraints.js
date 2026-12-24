import { z } from 'zod';
import { ApiError } from './apiError.js';

export const SQL_INT_MAX = 2147483647;
export const positiveId = z.number().int().min(1).max(SQL_INT_MAX);
export const decimal = (max = 99999999.99) => z.number().finite().min(0).max(max).multipleOf(0.01);
export const boundedText = (min, max) => z.string().trim().min(min).max(max);
export const pickupTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/, 'Use a valid pickup time in HH:mm format.');
export const calendarDate = z.string().date();

export function routeId(value) {
  if (!/^\d+$/.test(value) || !positiveId.safeParse(Number(value)).success) {
    throw new ApiError(400, 'ID must be a positive SQL integer.');
  }
  return Number(value);
}
