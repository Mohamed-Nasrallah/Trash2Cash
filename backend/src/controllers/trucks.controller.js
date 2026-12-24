import { boundedText, decimal, positiveId, routeId } from '../utils/constraints.js';
import { z } from 'zod';
import { getPool, sql } from '../config/db.js';
import { ApiError } from '../utils/apiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const truckSchema = z.object({
  body: z.object({
    plate_number: boundedText(3, 40),
    driver_name: boundedText(2, 160),
    current_status: z.enum(['available', 'assigned', 'maintenance']),
    current_area: boundedText(0, 160).optional().default(''),
    area_ids: z.array(positiveId).max(100).optional().default([]).transform(ids => [...new Set(ids)])
  })
});

export const serviceAreaSchema = z.object({
  body: z.object({
    area_name: boundedText(2, 160),
    city: boundedText(2, 120),
    is_active: z.boolean().optional().default(true),
    delivery_fee: decimal()
  })
});

export const listTrucks = asyncHandler(async (_req, res) => {
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT t.*,
           (
             SELECT sa.area_id, sa.area_name, sa.city
             FROM Truck_Areas ta
             JOIN Service_Areas sa ON sa.area_id = ta.area_id
             WHERE ta.truck_id = t.truck_id
             FOR JSON PATH
           ) AS areas_json
    FROM Trucks t
    ORDER BY t.truck_id DESC
  `);

  const trucks = result.recordset.map((truck) => ({
    ...truck,
    areas: truck.areas_json ? JSON.parse(truck.areas_json) : [],
    areas_json: undefined
  }));

  res.json({ trucks });
});

export const createTruck = asyncHandler(async (req, res) => {
  const body = req.validated.body;
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();

  try {
    const result = await new sql.Request(transaction)
      .input('plateNumber', sql.NVarChar(40), body.plate_number)
      .input('driverName', sql.NVarChar(160), body.driver_name)
      .input('currentStatus', sql.NVarChar(40), body.current_status)
      .input('currentArea', sql.NVarChar(160), body.current_area)
      .query(`
        INSERT INTO Trucks (plate_number, driver_name, current_status, current_area)
        OUTPUT inserted.*
        VALUES (@plateNumber, @driverName, @currentStatus, @currentArea)
      `);

    const truck = result.recordset[0];
    for (const areaId of body.area_ids) {
      await new sql.Request(transaction)
        .input('truckId', sql.Int, truck.truck_id)
        .input('areaId', sql.Int, areaId)
        .query('INSERT INTO Truck_Areas (truck_id, area_id) VALUES (@truckId, @areaId)');
    }

    await transaction.commit();
    res.status(201).json({ truck });
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
});

export const updateTruck = asyncHandler(async (req, res) => {
  const body = req.validated.body;
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();

  try {
    const result = await new sql.Request(transaction)
      .input('truckId', sql.Int, routeId(req.params.truckId))
      .input('plateNumber', sql.NVarChar(40), body.plate_number)
      .input('driverName', sql.NVarChar(160), body.driver_name)
      .input('currentStatus', sql.NVarChar(40), body.current_status)
      .input('currentArea', sql.NVarChar(160), body.current_area)
      .query(`
        UPDATE Trucks
        SET plate_number = @plateNumber,
            driver_name = @driverName,
            current_status = @currentStatus,
            current_area = @currentArea,
            updated_at = SYSUTCDATETIME()
        OUTPUT inserted.*
        WHERE truck_id = @truckId
      `);

    if (!result.recordset.length) {
      throw new ApiError(404, 'Truck not found.');
    }

    await new sql.Request(transaction)
      .input('truckId', sql.Int, routeId(req.params.truckId))
      .query('DELETE FROM Truck_Areas WHERE truck_id = @truckId');

    for (const areaId of body.area_ids) {
      await new sql.Request(transaction)
        .input('truckId', sql.Int, routeId(req.params.truckId))
        .input('areaId', sql.Int, areaId)
        .query('INSERT INTO Truck_Areas (truck_id, area_id) VALUES (@truckId, @areaId)');
    }

    await transaction.commit();
    res.json({ truck: result.recordset[0] });
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
});

export const deleteTruck = asyncHandler(async (req, res) => {
  const pool = await getPool();
  await pool.request().input('truckId', sql.Int, routeId(req.params.truckId)).query(`
    DELETE FROM Truck_Areas WHERE truck_id = @truckId;
    DELETE FROM Trucks WHERE truck_id = @truckId;
  `);
  res.status(204).send();
});

export const createServiceArea = asyncHandler(async (req, res) => {
  const body = req.validated.body;
  const pool = await getPool();
  const result = await pool
    .request()
    .input('areaName', sql.NVarChar(160), body.area_name)
    .input('city', sql.NVarChar(120), body.city)
    .input('isActive', sql.Bit, body.is_active)
    .input('deliveryFee', sql.Decimal(10, 2), body.delivery_fee)
    .query(`
      INSERT INTO Service_Areas (area_name, city, is_active, delivery_fee)
      OUTPUT inserted.*
      VALUES (@areaName, @city, @isActive, @deliveryFee)
    `);
  res.status(201).json({ area: result.recordset[0] });
});

export const updateServiceArea = asyncHandler(async (req, res) => {
  const body = req.validated.body;
  const pool = await getPool();
  const result = await pool
    .request()
    .input('areaId', sql.Int, routeId(req.params.areaId))
    .input('areaName', sql.NVarChar(160), body.area_name)
    .input('city', sql.NVarChar(120), body.city)
    .input('isActive', sql.Bit, body.is_active)
    .input('deliveryFee', sql.Decimal(10, 2), body.delivery_fee)
    .query(`
      UPDATE Service_Areas
      SET area_name = @areaName,
          city = @city,
          is_active = @isActive,
          delivery_fee = @deliveryFee,
          updated_at = SYSUTCDATETIME()
      OUTPUT inserted.*
      WHERE area_id = @areaId
    `);

  if (!result.recordset.length) {
    throw new ApiError(404, 'Service area not found.');
  }

  res.json({ area: result.recordset[0] });
});

