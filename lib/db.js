import mysql from 'mysql2/promise';

// Reuse connection pool across hot reloads in development
let pool;

/**
 * Reads and validates MySQL database connection settings from environment variables.
 * Values are loaded by Next.js from `.env.local` / `.env` / process environment.
 */
function getDbConfig() {
  const host = process.env.DB_HOST?.trim();
  const port = Number(process.env.DB_PORT || 3306);
  const user = process.env.DB_USER?.trim();
  const password = process.env.DB_PASSWORD ?? '';
  const database = process.env.DB_NAME?.trim();

  const missing = [];
  if (!host) missing.push('DB_HOST');
  if (!user) missing.push('DB_USER');
  if (!database) missing.push('DB_NAME');

  if (missing.length > 0) {
    throw new Error(
      `Missing required database environment variable(s): ${missing.join(', ')}. Please configure them in .env.local.`
    );
  }

  if (isNaN(port) || port <= 0) {
    throw new Error(`Invalid DB_PORT environment variable: "${process.env.DB_PORT}".`);
  }

  return {
    host,
    port,
    user,
    password,
    database,
  };
}

export function getPool() {
  if (!pool) {
    if (!global._mysqlPool) {
      const dbConfig = getDbConfig();
      global._mysqlPool = mysql.createPool({
        ...dbConfig,
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0,
        enableKeepAlive: true,
        keepAliveInitialDelay: 0,
      });
    }
    pool = global._mysqlPool;
  }
  return pool;
}

/**
 * Execute a parameterized SQL query safely
 * @param {string} sql - Parameterized SQL query
 * @param {Array} params - Values to safely bind
 * @returns {Promise<any>}
 */
export async function query(sql, params = []) {
  const connectionPool = getPool();
  try {
    const [results] = await connectionPool.execute(sql, params);
    return results;
  } catch (error) {
    console.error('Database query error:', error.message);
    throw error;
  }
}

/**
 * Execute a database transaction safely with automatic rollback on error
 * @param {Function} callback - Async function receiving connection: async (conn) => { ... }
 * @returns {Promise<any>}
 */
export async function withTransaction(callback) {
  const connectionPool = getPool();
  const connection = await connectionPool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await callback(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export default {
  getPool,
  query,
  withTransaction,
};
