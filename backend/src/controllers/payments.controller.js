import { positiveId } from '../utils/constraints.js';
import { z } from 'zod';
import { ApiError } from '../utils/apiError.js';

export const checkoutSchema = z.object({
  body: z.object({
    plan_id: positiveId
  }).strict()
});

export function checkout(_req, _res, next) {
  next(new ApiError(503, 'Plan selection is currently unavailable.'));
}
