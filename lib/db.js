import mysql from 'mysql2/promise';

// Reuse connection pool across hot reloads in development
let pool;

export function getPool() {
  if (!pool) {
    if (!global._mysqlPool) {
      global._mysqlPool = mysql.createPool({
        host: process.env.DB_HOST || 'localhost',
        port: Number(process.env.DB_PORT) || 3306,
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'centering materials',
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
