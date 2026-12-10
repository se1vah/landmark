import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query, withTransaction } from '@/lib/db';
import { requireActionPermission } from '@/lib/permissions';
import { logAuditTrail } from '@/lib/auditTrail';

/**
 * GET /api/materials
 * Retrieves all materials. Supports optional search query parameter.
 */
export async function GET(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to view materials.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const { searchParams } = new URL(request.url);
    const searchQuery = searchParams.get('search')?.trim() || '';
    const idParam = searchParams.get('id')?.trim();

    // If fetching single material via query param ?id=
    if (idParam) {
      const materialId = Number(idParam);
      if (!materialId || isNaN(materialId)) {
        return NextResponse.json(
          { success: false, code: 'INVALID_ID', message: 'Invalid material ID.' },
          { status: 400 }
        );
      }

      const rows = await query(
        `SELECT id, material_name, per_day_rate, per_month_rate, company_id 
         FROM \`material\` 
         WHERE id = ? AND company_id = ? 
         LIMIT 1`,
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
    }

    let sql = `SELECT id, material_name, per_day_rate, per_month_rate, company_id FROM \`material\` WHERE company_id = ?`;
    const params = [companyId];

    if (searchQuery) {
      sql += ` AND material_name LIKE ?`;
      params.push(`%${searchQuery}%`);
    }

    const sortParam = searchParams.get('sort');
    if (sortParam === 'id_desc') {
      sql += ` ORDER BY id DESC`;
    } else if (sortParam === 'id_asc') {
      sql += ` ORDER BY id ASC`;
    } else {
      sql += ` ORDER BY material_name ASC`;
    }

    const materials = await query(sql, params);

    return NextResponse.json({
      success: true,
      materials: materials || [],
    });
  } catch (error) {
    console.error('GET /api/materials error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve materials.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/materials
 * Creates a new material for the logged-in company.
 */
export async function POST(request) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to create a material.' },
        { status: 401 }
      );
    }

    const permissionError = await requireActionPermission(sessionUser, 'create');
    if (permissionError) return permissionError;

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;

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
    const materialName = rawName ? String(rawName).trim() : '';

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
    let perDayRate = 0.00;
    if (body.per_day_rate !== undefined && body.per_day_rate !== null && String(body.per_day_rate).trim() !== '') {
      const parsedDayRate = Number(body.per_day_rate);
      if (isNaN(parsedDayRate) || parsedDayRate < 0) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Per Day Rate must be a valid non-negative number.' },
          { status: 400 }
        );
      }
      perDayRate = parsedDayRate;
    }

    let perMonthRate = 0.00;
    if (body.per_month_rate !== undefined && body.per_month_rate !== null && String(body.per_month_rate).trim() !== '') {
      const parsedMonthRate = Number(body.per_month_rate);
      if (isNaN(parsedMonthRate) || parsedMonthRate < 0) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: 'Per Month Rate must be a valid non-negative number.' },
          { status: 400 }
        );
      }
      perMonthRate = parsedMonthRate;
    }

    // Check for duplicate material name within this company
    const existing = await query(
      `SELECT id, material_name FROM \`material\` WHERE company_id = ? AND LOWER(material_name) = LOWER(?) LIMIT 1`,
      [companyId, materialName]
    );

    if (existing && existing.length > 0) {
      return NextResponse.json(
        {
          success: false,
          code: 'DUPLICATE_MATERIAL',
          message: `A material with name "${existing[0].material_name}" already exists in your company.`,
        },
        { status: 409 }
      );
    }

    const newMaterialId = await withTransaction(async (conn) => {
      const [insertResult] = await conn.execute(
        `INSERT INTO \`material\` (material_name, per_day_rate, per_month_rate, company_id) VALUES (?, ?, ?, ?)`,
        [materialName, perDayRate, perMonthRate, companyId]
      );

      const insertedId = insertResult.insertId;
      await logAuditTrail({
        tableName: 'material',
        rowId: insertedId,
        action: 'Create',
        sessionUser,
        connection: conn,
      });

      return insertedId;
    });

    const [newMaterial] = await query(
      `SELECT id, material_name, per_day_rate, per_month_rate, company_id FROM \`material\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [newMaterialId, companyId]
    );

    return NextResponse.json(
      {
        success: true,
        message: 'Material created successfully.',
        material: newMaterial || {
          id: newMaterialId,
          material_name: materialName,
          per_day_rate: perDayRate,
          per_month_rate: perMonthRate,
          company_id: companyId,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('POST /api/materials error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to create material.' },
      { status: 500 }
    );
  }
}
