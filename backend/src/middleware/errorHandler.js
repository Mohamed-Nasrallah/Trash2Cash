export function notFound(req, _res, next) {
  const error = new Error(`Route not found: ${req.originalUrl}`);
  error.statusCode = 404;
  next(error);
}

export function errorHandler(error, _req, res, _next) {
  const numbers = [error, ...(error.precedingErrors ?? []), error.originalError]
    .flatMap(item => [item?.number, item?.info?.number]);
  if (numbers.some(number => [2601, 2627].includes(number))) {
    return res.status(409).json({ message: 'A record with the same unique value already exists.' });
  }
  if (numbers.some(number => [547, 8115, 8152, 2628].includes(number))) {
    return res.status(400).json({ message: 'The values violate a data constraint or reference an unavailable record.' });
  }
  const statusCode = error.statusCode || 500;
  if (statusCode >= 500) console.error(error.message);
  res.status(statusCode).json({
    message: statusCode === 500 ? 'Unexpected server error' : error.message
  });
}

