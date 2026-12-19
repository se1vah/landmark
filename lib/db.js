import mysql from 'mysql2/promise';

// Reuse connection pool across hot reloads in development
let pool;

const TRANSIENT_CONNECTION_CODES = new Set([
  'ECONNRESET',
  'PROTOCOL_CONNECTION_LOST',
  'EPIPE',
  'ETIMEDOUT',
  'ER_CLIENT_INTERACTION_TIMEOUT',
]);

function isTransientConnectionError(error) {
  if (!error) return false;
  const code = error.code || '';
  if (TRANSIENT_CONNECTION_CODES.has(code)) return true;
  const msg = String(error.message || '');
  return (
    msg.includes('ECONNRESET') ||
    msg.includes('Connection lost') ||
    msg.includes('closed state')
  );
}

function isReadOnlySql(sql) {
  return /^\s*(SELECT|SHOW|DESCRIBE|EXPLAIN)\b/i.test(String(sql || ''));
}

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

  const config = {
    host,
    port,
    user,
    password,
    database,
  };

  if (process.env.DB_SSL === 'true') {
    config.ssl = { rejectUnauthorized: false };
  }

  return config;
}

function createManagedPool(dbConfig) {
  const newPool = mysql.createPool({
    ...dbConfig,
    dateStrings: true,
    waitForConnections: true,
    connectionLimit: Number(process.env.DB_CONNECTION_LIMIT) || 5,
    maxIdle: 2,
    idleTimeout: 20000,
    connectTimeout: 15000,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
  });

  // Prevent unhandled pool-level connection errors from crashing the process
  newPool.on('error', (err) => {
    console.error('MySQL pool background error:', err?.code || err?.message);
  });

  return newPool;
}

async function resetPool() {
  const oldPool = pool || global._mysqlPool;
  pool = null;
  global._mysqlPool = null;
  global._mysqlPoolKey = null;
  if (oldPool) {
    try {
      await oldPool.end();
    } catch {
      // Ignore cleanup errors on dead pools
    }
  }
}

export function getPool() {
  const dbConfig = getDbConfig();
  const configKey = JSON.stringify(dbConfig);

  if (global._mysqlPool && global._mysqlPoolKey !== configKey) {
    const stale = global._mysqlPool;
    global._mysqlPool = null;
    pool = null;
    stale.end().catch(() => { });
  }

  if (!pool) {
    if (!global._mysqlPool) {
      global._mysqlPool = createManagedPool(dbConfig);
      global._mysqlPoolKey = configKey;
    }
    pool = global._mysqlPool;
  }
  return pool;
}

/**
 * Execute a parameterized SQL query safely with automatic recovery from stale
 * pooled connection resets (e.g. remote MySQL closing idle sockets with ECONNRESET).
 * @param {string} sql - Parameterized SQL query
 * @param {Array} params - Values to safely bind
 * @returns {Promise<any>}
 */
export async function query(sql, params = []) {
  const readOnly = isReadOnlySql(sql);
  const maxAttempts = readOnly ? 3 : 2;
  let lastError;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let connection;
    let statementStarted = false;
    try {
      const connectionPool = getPool();
      connection = await connectionPool.getConnection();

      // Always verify socket health before non-idempotent writes or on retries
      if (!readOnly || attempt > 1) {
        await connection.ping();
      }

      statementStarted = true;
      const [results] = await connection.execute(sql, params);
      connection.release();
      return results;
    } catch (error) {
      console.log("___", error)
      lastError = error;

      if (connection) {
        if (isTransientConnectionError(error) || error.fatal) {
          try {
            connection.destroy();
          } catch {
            // Ignore destroy errors
          }
        } else {
          try {
            connection.release();
          } catch {
            // Ignore release errors
          }
        }
      }

      const canSafelyRetry = readOnly || !statementStarted;
      const shouldRetry =
        attempt < maxAttempts &&
        canSafelyRetry &&
        isTransientConnectionError(error);
      console.log("1111", { shouldRetry, maxAttempts, attempt })
      if (shouldRetry) {
        console.warn(
          `Transient database connection error (${error.code || error.message}) on attempt ${attempt}; retrying with fresh connection...`
        );
        if (attempt >= 2) {
          await resetPool();
        }
        continue;
      }

      console.error('Database query error:', error.message);
      throw error;
    }
  }

  throw lastError;
}

/**
 * Execute a database transaction safely with automatic rollback on error
 * and pre-transaction stale-socket recovery.
 * @param {Function} callback - Async function receiving connection: async (conn) => { ... }
 * @returns {Promise<any>}
 */
export async function withTransaction(callback) {
  let connection;

  // Acquire a healthy connection before starting the transaction
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const connectionPool = getPool();
      connection = await connectionPool.getConnection();
      await connection.ping();
      await connection.beginTransaction();
      break;
    } catch (error) {
      if (connection) {
        try {
          connection.destroy();
        } catch {
          // Ignore destroy errors
        }
        connection = null;
      }
      if (attempt === 1 && isTransientConnectionError(error)) {
        console.warn(
          `Transient database error before transaction (${error.code || error.message}); reacquiring connection...`
        );
        await resetPool();
        continue;
      }
      throw error;
    }
  }

  let fatalError = false;
  try {
    const result = await callback(connection);
    await connection.commit();
    return result;
  } catch (error) {
    fatalError = isTransientConnectionError(error) || Boolean(error?.fatal);
    try {
      await connection.rollback();
    } catch {
      // Ignore rollback errors if connection already closed
    }
    throw error;
  } finally {
    if (connection) {
      if (fatalError) {
        try {
          connection.destroy();
        } catch {
          // Ignore destroy errors
        }
      } else {
        try {
          connection.release();
        } catch {
          // Ignore release errors
        }
      }
    }
  }
}

export default {
  getPool,
  query,
  withTransaction,
};
