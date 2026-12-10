import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query, withTransaction } from '@/lib/db';
import { requireActionPermission } from '@/lib/permissions';
import { logAuditTrail } from '@/lib/auditTrail';

/**
 * GET /api/materials/[id]
 * Retrieves single material details by ID.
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
    const { id } = await params;
    const materialId = Number(id);

    if (!materialId || isNaN(materialId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid material ID.' },
        { status: 400 }
      );
    }

    const rows = await query(
      `SELECT id, material_name, per_day_rate, per_month_rate, company_id FROM \`material\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [materialId, companyId]
    );

    if (!rows || rows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Material not found in your company.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      material: rows[0],
    });
  } catch (error) {
    console.error('GET /api/materials/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve material.' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/materials/[id]
 * Updates an existing material belonging to the logged-in company.
 */
export async function PUT(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to update a material.' },
        { status: 401 }
      );
    }

    const permissionError = await requireActionPermission(sessionUser, 'edit');
    if (permissionError) return permissionError;

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const { id } = await params;
    const materialId = Number(id);

    if (!materialId || isNaN(materialId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid material ID.' },
        { status: 400 }
      );
    }

    // Check material exists and belongs to this company
    const existingRows = await query(
      `SELECT id, material_name, per_day_rate, per_month_rate, company_id FROM \`material\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [materialId, companyId]
    );

    if (!existingRows || existingRows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Material not found in your company.' },
        { status: 404 }
      );
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, code: 'INVALID_JSON', message: 'Invalid JSON request payload.' },
        { status: 400 }
      );
    }

    const rawName = body.material_name !== undefined ? body.material_name : body.name;
    const materialName = rawName !== undefined ? String(rawName).trim() : existingRows[0].material_name;

    // Validation: Material Name is required
    if (!materialName) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Material Name is required.' },
        { status: 400 }
      );
    }

    if (materialName.length > 150) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Material Name cannot exceed 150 characters.' },
        { status: 400 }
      );
    }

    // Validation: Rates
    let perDayRate = existingRows[0].per_day_rate ?? 0.00;
    if (body.per_day_rate !== undefined && body.per_day_rate !== null) {
      const strVal = String(body.per_day_rate).trim();
      if (strVal === '') {
        perDayRate = 0.00;
      } else {
        const parsedDayRate = Number(strVal);
        if (isNaN(parsedDayRate) || parsedDayRate < 0) {
          return NextResponse.json(
            { success: false, code: 'VALIDATION_ERROR', message: 'Per Day Rate must be a valid non-negative number.' },
            { status: 400 }
          );
        }
        perDayRate = parsedDayRate;
      }
    }

    let perMonthRate = existingRows[0].per_month_rate ?? 0.00;
    if (body.per_month_rate !== undefined && body.per_month_rate !== null) {
      const strVal = String(body.per_month_rate).trim();
      if (strVal === '') {
        perMonthRate = 0.00;
      } else {
        const parsedMonthRate = Number(strVal);
        if (isNaN(parsedMonthRate) || parsedMonthRate < 0) {
          return NextResponse.json(
            { success: false, code: 'VALIDATION_ERROR', message: 'Per Month Rate must be a valid non-negative number.' },
            { status: 400 }
          );
        }
        perMonthRate = parsedMonthRate;
      }
    }

    // Check for duplicate name on another material within the same company
    const duplicate = await query(
      `SELECT id, material_name FROM \`material\` WHERE company_id = ? AND LOWER(material_name) = LOWER(?) AND id != ? LIMIT 1`,
      [companyId, materialName, materialId]
    );

    if (duplicate && duplicate.length > 0) {
      return NextResponse.json(
        {
          success: false,
          code: 'DUPLICATE_MATERIAL',
          message: `Another material with name "${duplicate[0].material_name}" already exists in your company.`,
        },
        { status: 409 }
      );
    }

    await withTransaction(async (conn) => {
      await conn.execute(
        `UPDATE \`material\` SET material_name = ?, per_day_rate = ?, per_month_rate = ? WHERE id = ? AND company_id = ?`,
        [materialName, perDayRate, perMonthRate, materialId, companyId]
      );

      await logAuditTrail({
        tableName: 'material',
        rowId: materialId,
        action: 'Update',
        sessionUser,
        connection: conn,
      });
    });

    const [updatedMaterial] = await query(
      `SELECT id, material_name, per_day_rate, per_month_rate, company_id FROM \`material\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [materialId, companyId]
    );

    return NextResponse.json({
      success: true,
      message: 'Material updated successfully.',
      material: updatedMaterial || {
        id: materialId,
        material_name: materialName,
        per_day_rate: perDayRate,
        per_month_rate: perMonthRate,
        company_id: companyId,
      },
    });
  } catch (error) {
    console.error('PUT /api/materials/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to update material.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/materials/[id]
 * Deletes a material by ID belonging to the logged-in company.
 */
export async function DELETE(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to delete a material.' },
        { status: 401 }
      );
    }

    const permissionError = await requireActionPermission(sessionUser, 'delete');
    if (permissionError) return permissionError;

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const { id } = await params;
    const materialId = Number(id);

    if (!materialId || isNaN(materialId)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid material ID.' },
        { status: 400 }
      );
    }

    // Verify material exists and belongs to this company
    const rows = await query(
      `SELECT id, material_name, company_id FROM \`material\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [materialId, companyId]
    );

    if (!rows || rows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Material not found in your company.' },
        { status: 404 }
      );
    }

    await withTransaction(async (conn) => {
      await conn.execute(
        `DELETE FROM \`material\` WHERE id = ? AND company_id = ?`,
        [materialId, companyId]
      );

      await logAuditTrail({
        tableName: 'material',
        rowId: materialId,
        action: 'Delete',
        sessionUser,
        connection: conn,
      });
    });

    return NextResponse.json({
      success: true,
      message: `Material "${rows[0].material_name}" deleted successfully.`,
      deletedId: materialId,
    });
  } catch (error) {
    console.error('DELETE /api/materials/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to delete material.' },
      { status: 500 }
    );
  }
}
