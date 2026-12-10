import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query } from '@/lib/db';
import { toMySqlDateTime } from '@/lib/dateTime';
import { requireActionPermission } from '@/lib/permissions';

/**
 * GET /api/challan-items/[id]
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
    const itemId = Number(resolvedParams.id);

    if (!itemId || isNaN(itemId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid item ID.' },
        { status: 400 }
      );
    }

    const rows = await query(
      `SELECT ci.*, m.material_name 
       FROM \`challan_items\` ci
       JOIN \`material\` m ON m.id = ci.material_id AND m.company_id = ci.company_id
       WHERE ci.id = ? AND ci.company_id = ? LIMIT 1`,
      [itemId, companyId]
    );

    if (!rows || rows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Challan item not found in your company.' },
        { status: 404 }
      );
    }

    const it = rows[0];
    const issueDate = toMySqlDateTime(it.issue_date);

    return NextResponse.json({
      success: true,
      item: {
        id: it.id,
        challan_id: it.challan_id,
        company_id: it.company_id,
        material_id: it.material_id,
        material_name: it.material_name,
        qty: Number(it.qty),
        remarks: it.remarks || '',
        issue_date: issueDate,
      },
    });
  } catch (error) {
    console.error('GET /api/challan-items/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve item.' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/challan-items/[id]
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
    const itemId = Number(resolvedParams.id);

    if (!itemId || isNaN(itemId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid item ID.' },
        { status: 400 }
      );
    }

    const existingRows = await query(
      `SELECT * FROM \`challan_items\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [itemId, companyId]
    );

    if (!existingRows || existingRows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Challan item not found.' },
        { status: 404 }
      );
    }

    const currentItem = existingRows[0];
    const body = await request.json();

    let materialId = currentItem.material_id;
    if (body.material_id !== undefined) {
      const matId = Number(body.material_id);
      if (!matId || isNaN(matId)) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Valid material_id is required.' },
          { status: 400 }
        );
      }
      const matCheck = await query(
        `SELECT id FROM \`material\` WHERE id = ? AND company_id = ? LIMIT 1`,
        [matId, companyId]
      );
      if (!matCheck || matCheck.length === 0) {
        return NextResponse.json(
          { success: false, code: 'INVALID_MATERIAL', message: 'Material not found in your company.' },
          { status: 400 }
        );
      }
      materialId = matId;
    }

    const qty = body.qty !== undefined ? parseInt(body.qty, 10) : Number(currentItem.qty);
    if (isNaN(qty) || qty <= 0) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Quantity must be an integer greater than 0.' },
        { status: 400 }
      );
    }

    const remarks = body.remarks !== undefined
      ? (body.remarks ? String(body.remarks).trim() : null)
      : currentItem.remarks;

    let issueDate = currentItem.issue_date;
    if (body.issue_date !== undefined) {
      issueDate = body.issue_date ? toMySqlDateTime(body.issue_date) : null;
    }

    await query(
      `UPDATE \`challan_items\` 
       SET material_id = ?, qty = ?, remarks = ?, issue_date = ?
       WHERE id = ? AND company_id = ?`,
      [materialId, qty, remarks, issueDate, itemId, companyId]
    );

    const [updated] = await query(
      `SELECT ci.*, m.material_name 
       FROM \`challan_items\` ci
       JOIN \`material\` m ON m.id = ci.material_id AND m.company_id = ci.company_id
       WHERE ci.id = ? AND ci.company_id = ? LIMIT 1`,
      [itemId, companyId]
    );

    return NextResponse.json({
      success: true,
      message: 'Challan item updated successfully.',
      item: {
        id: updated.id,
        challan_id: updated.challan_id,
        company_id: updated.company_id,
        material_id: updated.material_id,
        material_name: updated.material_name,
        qty: Number(updated.qty),
        remarks: updated.remarks || '',
        issue_date: toMySqlDateTime(updated.issue_date),
      },
    });
  } catch (error) {
    console.error('PUT /api/challan-items/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to update item.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/challan-items/[id]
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
    const itemId = Number(resolvedParams.id);

    if (!itemId || isNaN(itemId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid item ID.' },
        { status: 400 }
      );
    }

    const existingRows = await query(
      `SELECT id, challan_id FROM \`challan_items\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [itemId, companyId]
    );

    if (!existingRows || existingRows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Challan item not found.' },
        { status: 404 }
      );
    }

    await query(
      `DELETE FROM \`challan_items\` WHERE id = ? AND company_id = ?`,
      [itemId, companyId]
    );

    return NextResponse.json({
      success: true,
      message: 'Challan item deleted successfully.',
      deletedId: itemId,
    });
  } catch (error) {
    console.error('DELETE /api/challan-items/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to delete item.' },
      { status: 500 }
    );
  }
}

