import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';

import logger from '@/logger.js';

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL environment variable is required');
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

pool.on('error', (err: Error) => {
  logger.error({ err }, 'Unexpected PostgreSQL pool error');
});

export const db = drizzle({ client: pool });

export default pool;
