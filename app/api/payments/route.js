import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query } from '@/lib/db';
import { createPaymentRecord } from '@/lib/payments';

/**
 * GET /api/payments
 * Retrieves all payments for the logged-in company.
 * Supports query parameters ?search= and ?category= (Received | Send).
 */
export async function GET(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to view payments.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const { searchParams } = new URL(request.url);
    const searchQuery = searchParams.get('search')?.trim() || '';
    const categoryParam = searchParams.get('category')?.trim();

    let sql = `
      SELECT 
        p.id,
        p.company_id,
        p.category,
        p.amount,
        p.created_at,
        c.challan_no,
        c.customer_name AS challan_customer_name
      FROM \`payments\` p
      LEFT JOIN \`challan\` c ON c.payment_id = p.id AND c.company_id = p.company_id
      WHERE p.company_id = ?
    `;

    const params = [companyId];

    if (categoryParam && (categoryParam === 'Received' || categoryParam === 'Send')) {
      sql += ` AND p.category = ?`;
      params.push(categoryParam);
    }

    if (searchQuery) {
      sql += ` AND (
        CAST(p.id AS CHAR) LIKE ? OR
        p.category LIKE ? OR
        CAST(p.amount AS CHAR) LIKE ? OR
        c.customer_name LIKE ? OR
        CAST(c.challan_no AS CHAR) LIKE ?
      )`;
      const pattern = `%${searchQuery}%`;
      params.push(pattern, pattern, pattern, pattern, pattern);
    }

    sql += ` ORDER BY p.id ASC`;

    const rows = await query(sql, params);

    const payments = (rows || []).map((row) => ({
      ...row,
      amount: parseFloat(row.amount) || 0,
      is_linked_to_challan: Boolean(row.challan_no),
    }));

    return NextResponse.json({
      success: true,
      payments,
    });
  } catch (error) {
    console.error('GET /api/payments error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve payments.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/payments
 * Creates a standalone payment record.
 */
export async function POST(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to create a payment.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;

    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, code: 'INVALID_JSON', message: 'Invalid JSON payload.' },
        { status: 400 }
      );
    }

    const category = body.category === 'Send' ? 'Send' : 'Received';
    const amount = parseFloat(body.amount);

    if (isNaN(amount) || amount <= 0) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Amount must be a positive number greater than 0.' },
        { status: 400 }
      );
    }

    const payment = await createPaymentRecord({
      company_id: companyId,
      category,
      amount,
    });

    const [created] = await query(
      `SELECT * FROM \`payments\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [payment.id, companyId]
    );

    return NextResponse.json(
      {
        success: true,
        message: 'Payment created successfully.',
        payment: {
          ...created,
          amount: parseFloat(created.amount) || 0,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('POST /api/payments error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: error.message || 'Failed to create payment.' },
      { status: 500 }
    );
  }
}

