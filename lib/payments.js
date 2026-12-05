import { query } from '@/lib/db';

/**
 * Payment Service Module
 * Handles CRUD and synchronization for payments
 */

/**
 * Creates a new payment record.
 * Can be executed within an existing transaction by passing `connection`.
 *
 * @param {object} params
 * @param {number} params.company_id
 * @param {'Received'|'Send'} params.category
 * @param {number|string} params.amount
 * @param {object} [connection] - Optional MySQL transaction connection
 * @returns {Promise<{ id: number, company_id: number, category: string, amount: number }>}
 */
export async function createPaymentRecord({ company_id, category = 'Received', amount = 0 }, connection = null) {
  const compId = Number(company_id);
  if (!compId || isNaN(compId)) {
    throw new Error('Valid company_id is required for payment creation.');
  }

  const validCategory = category === 'Send' ? 'Send' : 'Received';
  const parsedAmount = parseFloat(amount);
  if (isNaN(parsedAmount) || parsedAmount < 0) {
    throw new Error('Valid non-negative payment amount is required.');
  }

  const sql = `
    INSERT INTO \`payments\` (company_id, category, amount, created_at)
    VALUES (?, ?, ?, NOW())
  `;
  const params = [compId, validCategory, parsedAmount];

  if (connection) {
    const [result] = await connection.execute(sql, params);
    return {
      id: result.insertId,
      company_id: compId,
      category: validCategory,
      amount: parsedAmount,
    };
  } else {
    const result = await query(sql, params);
    return {
      id: result.insertId,
      company_id: compId,
      category: validCategory,
      amount: parsedAmount,
    };
  }
}

/**
 * Updates an existing payment record.
 * Can be executed within an existing transaction by passing `connection`.
 *
 * @param {number} id
 * @param {object} params
 * @param {'Received'|'Send'} [params.category]
 * @param {number|string} [params.amount]
 * @param {number} company_id
 * @param {object} [connection]
 * @returns {Promise<boolean>}
 */
export async function updatePaymentRecord(id, { category, amount }, company_id, connection = null) {
  const paymentId = Number(id);
  const compId = Number(company_id);
  if (!paymentId || !compId) {
    throw new Error('Valid payment ID and company_id are required.');
  }

  const updates = [];
  const params = [];

  if (category !== undefined) {
    const validCategory = category === 'Send' ? 'Send' : 'Received';
    updates.push('`category` = ?');
    params.push(validCategory);
  }

  if (amount !== undefined) {
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount < 0) {
      throw new Error('Valid non-negative payment amount is required.');
    }
    updates.push('`amount` = ?');
    params.push(parsedAmount);
  }

  if (updates.length === 0) return true;

  const sql = `UPDATE \`payments\` SET ${updates.join(', ')} WHERE id = ? AND company_id = ?`;
  params.push(paymentId, compId);

  if (connection) {
    const [result] = await connection.execute(sql, params);
    return result.affectedRows > 0;
  } else {
    const result = await query(sql, params);
    return result.affectedRows > 0;
  }
}

/**
 * Deletes a payment record.
 * Verifies that the payment belongs to the company.
 *
 * @param {number} id
 * @param {number} company_id
 * @param {object} [connection]
 * @returns {Promise<boolean>}
 */
export async function deletePaymentRecord(id, company_id, connection = null) {
  const paymentId = Number(id);
  const compId = Number(company_id);
  if (!paymentId || !compId) {
    throw new Error('Valid payment ID and company_id are required.');
  }

  const sql = `DELETE FROM \`payments\` WHERE id = ? AND company_id = ?`;
  const params = [paymentId, compId];

  if (connection) {
    const [result] = await connection.execute(sql, params);
    return result.affectedRows > 0;
  } else {
    const result = await query(sql, params);
    return result.affectedRows > 0;
  }
}

/**
 * Checks if a payment is linked to any challan
 *
 * @param {number} id
 * @param {number} company_id
 * @param {object} [connection]
 * @returns {Promise<object|null>}
 */
export async function getPaymentChallanLink(id, company_id, connection = null) {
  const sql = `SELECT challan_no, customer_name FROM \`challan\` WHERE payment_id = ? AND company_id = ? LIMIT 1`;
  const params = [Number(id), Number(company_id)];

  if (connection) {
    const [rows] = await connection.execute(sql, params);
    return rows && rows.length > 0 ? rows[0] : null;
  } else {
    const rows = await query(sql, params);
    return rows && rows.length > 0 ? rows[0] : null;
  }
}

export default {
  createPaymentRecord,
  updatePaymentRecord,
  deletePaymentRecord,
  getPaymentChallanLink,
};

