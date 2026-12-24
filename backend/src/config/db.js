import dotenv from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tediousSql from 'mssql';
import windowsSql from 'mssql/msnodesqlv8.js';

const currentDir = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(currentDir, '../../.env') });

const useWindowsAuth =
  Boolean(process.env.DB_CONNECTION_STRING) ||
  process.env.DB_AUTH === 'windows' ||
  process.env.DB_TRUSTED_CONNECTION === 'true';

const sql = useWindowsAuth ? windowsSql : tediousSql;

function buildConnectionString() {
  if (process.env.DB_CONNECTION_STRING) {
    return process.env.DB_CONNECTION_STRING;
  }

  const driver = process.env.DB_DRIVER || 'ODBC Driver 18 for SQL Server';
  const server = process.env.DB_SERVER || 'localhost';
  const database = process.env.DB_DATABASE || 'Trash2Cash';

  return [
    `Driver={${driver}}`,
    `Server=${server}`,
    `Database=${database}`,
    'Trusted_Connection=yes',
    'TrustServerCertificate=yes'
  ].join(';');
}

const poolConfig = {
  max: 10,
  min: 0,
  idleTimeoutMillis: 30000
};

const config = useWindowsAuth
  ? {
      connectionString: buildConnectionString(),
      pool: poolConfig
    }
  : {
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      server: process.env.DB_SERVER,
      database: process.env.DB_DATABASE,
      port: Number(process.env.DB_PORT || 1433),
      options: {
        encrypt: process.env.DB_ENCRYPT === 'true',
        trustServerCertificate: process.env.DB_TRUST_SERVER_CERTIFICATE !== 'false'
      },
      pool: poolConfig
    };

let pool;

export async function getPool() {
  if (!pool || pool.connected === false) {
    pool = await sql.connect(config);
  }
  return pool;
}

export { sql };
