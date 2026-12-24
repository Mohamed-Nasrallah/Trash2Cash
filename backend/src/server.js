import dotenv from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import app from './app.js';
import { getPool } from './config/db.js';

const currentDir = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(currentDir, '../.env') });

const port = process.env.PORT || 5002;

async function startServer() {
  try {
    await getPool();
    const server = app.listen(port, process.env.HOST || undefined, () => {
      console.log(`Trash2Cash API running on http://localhost:${port}`);
    });
    server.on('error', error => {
      console.error('Unable to listen on port', port, error.message);
      process.exit(1);
    });
  } catch (error) {
    console.error('Unable to start server:', error.message);
    process.exit(1);
  }
}

startServer();
