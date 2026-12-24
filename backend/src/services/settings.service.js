import { getPool, sql } from '../config/db.js';

export async function getSettingsMap(transaction) {
  const pool = transaction || await getPool();
  const result = await pool.request().query(`
    SELECT setting_key, setting_value
    FROM System_Settings
  `);

  return result.recordset.reduce((map, row) => {
    map[row.setting_key] = row.setting_value;
    return map;
  }, {});
}

export function numberSetting(settings, key, fallback = 0) {
  const value = Number(settings[key]);
  return Number.isFinite(value) ? value : fallback;
}

export async function listSettings() {
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT setting_id, setting_key, setting_value, updated_at
    FROM System_Settings
    ORDER BY setting_key
  `);
  return result.recordset;
}

export async function upsertSetting(key, value, transaction) {
  const pool = transaction || await getPool();
  const result = await pool
    .request()
    .input('key', sql.NVarChar(120), key)
    .input('value', sql.NVarChar(sql.MAX), String(value))
    .query(`
      MERGE System_Settings AS target
      USING (SELECT @key AS setting_key, @value AS setting_value) AS source
      ON target.setting_key = source.setting_key
      WHEN MATCHED THEN
        UPDATE SET setting_value = source.setting_value, updated_at = SYSUTCDATETIME()
      WHEN NOT MATCHED THEN
        INSERT (setting_key, setting_value) VALUES (source.setting_key, source.setting_value)
      OUTPUT inserted.setting_id, inserted.setting_key, inserted.setting_value, inserted.updated_at;
    `);

  return result.recordset[0];
}

