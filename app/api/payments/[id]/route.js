import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query, withTransaction } from '@/lib/db';
import { updatePaymentRecord, deletePaymentRecord, getPaymentChallanLink } from '@/lib/payments';
import { requireActionPermission } from '@/lib/permissions';
import { logAuditEntries, logAuditTrail } from '@/lib/auditTrail';

/**
 * GET /api/payments/[id]
 */
export async function GET(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const resolvedParams = await params;
    const paymentId = Number(resolvedParams.id);

    if (!paymentId || isNaN(paymentId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid payment ID.' },
        { status: 400 }
      );
    }

    const rows = await query(
      `SELECT 
        p.*,
        c.id AS challan_id,
        c.customer_name AS challan_customer_name
       FROM \`payments\` p
       LEFT JOIN \`challan\` c ON c.payment_id = p.id AND c.company_id = p.company_id
       WHERE p.id = ? AND p.company_id = ? 
       LIMIT 1`,
      [paymentId, companyId]
    );

    if (!rows || rows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Payment not found in your company.' },
        { status: 404 }
      );
    }

    const payment = rows[0];
    return NextResponse.json({
      success: true,
      payment: {
        ...payment,
        amount: parseFloat(payment.amount) || 0,
        is_linked_to_challan: Boolean(payment.challan_id),
      },
    });
  } catch (error) {
    console.error('GET /api/payments/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve payment.' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/payments/[id]
 * Updates payment details. If linked to a challan, synchronizes the challan's advance_payment.
 */
export async function PUT(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in.' },
        { status: 401 }
      );
    }

    const permissionError = await requireActionPermission(sessionUser, 'edit');
    if (permissionError) return permissionError;

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const resolvedParams = await params;
    const paymentId = Number(resolvedParams.id);

    if (!paymentId || isNaN(paymentId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid payment ID.' },
        { status: 400 }
      );
    }

    const existingRows = await query(
      `SELECT * FROM \`payments\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [paymentId, companyId]
    );

    if (!existingRows || existingRows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Payment not found in your company.' },
        { status: 404 }
      );
    }

    const currentPayment = existingRows[0];
    const body = await request.json();

    const category = body.category !== undefined
      ? (body.category === 'Send' ? 'Send' : 'Received')
      : currentPayment.category;

    const amount = body.amount !== undefined ? parseFloat(body.amount) : parseFloat(currentPayment.amount);

    if (isNaN(amount) || amount <= 0) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Amount must be greater than 0.' },
        { status: 400 }
      );
    }

    // Check if linked to a challan
    const linkedChallan = await getPaymentChallanLink(paymentId, companyId);

    await withTransaction(async (conn) => {
      // 1. Update payment record
      await updatePaymentRecord(paymentId, { category, amount }, companyId, conn);

      const auditEntries = [
        { tableName: 'payments', rowId: paymentId, action: 'Update' },
      ];

      // 2. If linked to a challan, update challan's advance_payment to keep data in sync
      if (linkedChallan && linkedChallan.id) {
        await conn.execute(
          `UPDATE \`challan\` SET advance_payment = ? WHERE id = ? AND company_id = ?`,
          [amount, linkedChallan.id, companyId]
        );
        auditEntries.push({
          tableName: 'challan',
          rowId: linkedChallan.id,
          action: 'Update',
        });
      }

      await logAuditEntries(auditEntries, { sessionUser, connection: conn });
    });

    const [updated] = await query(
      `SELECT * FROM \`payments\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [paymentId, companyId]
    );

    return NextResponse.json({
      success: true,
      message: 'Payment updated successfully.',
      payment: {
        ...updated,
        amount: parseFloat(updated.amount) || 0,
        linked_challan_id: linkedChallan?.id || null,
      },
    });
  } catch (error) {
    console.error('PUT /api/payments/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: error.message || 'Failed to update payment.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/payments/[id]
 * Validates that the payment is NOT linked to any active challan before deleting.
 */
export async function DELETE(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in.' },
        { status: 401 }
      );
    }

    const permissionError = await requireActionPermission(sessionUser, 'delete');
    if (permissionError) return permissionError;

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const resolvedParams = await params;
    const paymentId = Number(resolvedParams.id);

    if (!paymentId || isNaN(paymentId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid payment ID.' },
        { status: 400 }
      );
    }

    // 1. Check payment exists
    const existingRows = await query(
      `SELECT id FROM \`payments\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [paymentId, companyId]
    );

    if (!existingRows || existingRows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Payment not found in your company.' },
        { status: 404 }
      );
    }

    // 2. Validate Challan references
    // Requirement 6: Ensure payment records cannot be deleted or modified through unrelated operations without validating their Challan references.
    const linkedChallan = await getPaymentChallanLink(paymentId, companyId);
    if (linkedChallan && linkedChallan.id) {
      return NextResponse.json(
        {
          success: false,
          code: 'PAYMENT_LINKED_TO_CHALLAN',
          message: `Cannot delete Payment #${paymentId} because it is linked as advance payment to Challan #${linkedChallan.id} (${linkedChallan.customer_name}). Please modify or delete the Challan directly.`,
        },
        { status: 400 }
      );
    }

    // 3. Delete standalone payment
    await withTransaction(async (conn) => {
      const deleted = await deletePaymentRecord(paymentId, companyId, conn);
      if (deleted) {
        await logAuditTrail({
          tableName: 'payments',
          rowId: paymentId,
          action: 'Delete',
          sessionUser,
          connection: conn,
        });
      }
    });

    return NextResponse.json({
      success: true,
      message: `Payment #${paymentId} deleted successfully.`,
      deletedId: paymentId,
    });
  } catch (error) {
    console.error('DELETE /api/payments/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to delete payment.' },
      { status: 500 }
    );
  }
}

