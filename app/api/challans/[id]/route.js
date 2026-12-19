import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { query, withTransaction } from '@/lib/db';
import { createPaymentRecord, updatePaymentRecord, deletePaymentRecord } from '@/lib/payments';
import { mapReturnItemRow, validateAndPrepareReturnItems } from '@/lib/returnItems';
import { toMySqlDateTime, getCurrentIstDateYmd } from '@/lib/dateTime';
import { parseOptionalChallanNumber, checkChallanNumberUnique } from '@/lib/challans';
import { requireActionPermission } from '@/lib/permissions';
import { logAuditTrail } from '@/lib/auditTrail';

/**
 * GET /api/challans/[id]
 * Retrieves complete challan details including associated items (from challan_items for Taken, or return_items for Return), site info, and linked payment.
 */
export async function GET(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to view challan.' },
        { status: 401 }
      );
    }

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const resolvedParams = await params;
    const challanNo = Number(resolvedParams.id);

    if (!challanNo || isNaN(challanNo)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid challan number.' },
        { status: 400 }
      );
    }

    const challanRows = await query(
      `SELECT 
        c.*,
        s.party_id,
        s.site_address1,
        s.site_address_line2,
        s.place,
        s.state,
        s.pincode,
        p.party_name,
        p.mobile AS party_mobile,
        pay.category AS payment_category,
        pay.amount AS payment_amount,
        q.project_name
       FROM \`challan\` c
       LEFT JOIN \`site\` s ON c.site_id = s.id AND s.company_id = c.company_id
       LEFT JOIN \`parties\` p ON s.party_id = p.id AND p.company_id = c.company_id
       LEFT JOIN \`payments\` pay ON c.payment_id = pay.id AND pay.company_id = c.company_id
       LEFT JOIN \`quotation\` q ON c.quotation_id = q.id AND q.company_id = c.company_id
       WHERE c.id = ? AND c.company_id = ?
       LIMIT 1`,
      [challanNo, companyId]
    );

    if (!challanRows || challanRows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Challan not found in your company.' },
        { status: 404 }
      );
    }

    const challan = challanRows[0];
    const isReturn = challan.challan_type === 'Return';

    let formattedItems = [];

    if (isReturn) {
      const returnRows = await query(
        `SELECT ri.*, m.material_name, m.per_day_rate, m.per_month_rate
         FROM \`return_items\` ri
         JOIN \`material\` m ON m.id = ri.material_id AND m.company_id = ri.company_id
         WHERE ri.challan_id = ? AND ri.company_id = ?
         ORDER BY ri.id ASC`,
        [String(challanNo), companyId]
      );

      formattedItems = (returnRows || []).map(mapReturnItemRow);
    } else {
      const items = await query(
        `SELECT ci.*, m.material_name, m.per_day_rate, m.per_month_rate
         FROM \`challan_items\` ci
         JOIN \`material\` m ON m.id = ci.material_id AND m.company_id = ci.company_id
         WHERE ci.challan_id = ? AND ci.company_id = ?
         ORDER BY ci.id ASC`,
        [challanNo, companyId]
      );

      formattedItems = (items || []).map((it) => {
        let userRemarks = it.remarks || '';

        if (it.remarks) {
          try {
            const parsed = JSON.parse(it.remarks);
            if (parsed && typeof parsed === 'object') {
              if (parsed.user_remarks !== undefined) userRemarks = parsed.user_remarks;
            }
          } catch {
            // not JSON, keep defaults
          }
        }

        const rawQty = Number(it.qty) || 0;
        const issueDate = toMySqlDateTime(it.issue_date);

        return {
          id: it.id,
          challan_id: it.challan_id,
          material_id: it.material_id,
          material_name: it.material_name,
          qty: rawQty,
          remarks: userRemarks,
          issue_date: issueDate,
        };
      });
    }

    return NextResponse.json({
      success: true,
      challan: {
        ...challan,
        challan_type: isReturn ? 'Return' : 'Taken',
        labour: Boolean(challan.labour),
        oil_cleaning: Boolean(challan.oil_cleaning),
        advance_payment: parseFloat(challan.advance_payment) || 0,
        items: formattedItems,
      },
    });
  } catch (error) {
    console.error('GET /api/challans/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to retrieve challan.' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/challans/[id]
 * Updates challan details, material items, and synchronizes advance payments if Taken.
 */
export async function PUT(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to update challan.' },
        { status: 401 }
      );
    }

    const permissionError = await requireActionPermission(sessionUser, 'edit');
    if (permissionError) return permissionError;

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const resolvedParams = await params;
    const challanNo = Number(resolvedParams.id);

    if (!challanNo || isNaN(challanNo)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid challan number.' },
        { status: 400 }
      );
    }

    // Verify existing challan
    const existingRows = await query(
      `SELECT * FROM \`challan\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [challanNo, companyId]
    );

    if (!existingRows || existingRows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Challan not found in your company.' },
        { status: 404 }
      );
    }

    const currentChallan = existingRows[0];

    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, code: 'INVALID_JSON', message: 'Invalid JSON payload.' },
        { status: 400 }
      );
    }

    let challanType = currentChallan.challan_type === 'Return' ? 'Return' : 'Taken';
    if (body.challan_type !== undefined && body.challan_type !== null && body.challan_type !== '') {
      const rawType = String(body.challan_type).trim();
      if (rawType === 'Return') {
        challanType = 'Return';
      } else if (rawType === 'Taken' || rawType === 'Rent Out') {
        challanType = 'Taken';
      } else {
        return NextResponse.json(
          {
            success: false,
            code: 'VALIDATION_ERROR',
            message: 'Invalid challan_type. Allowed values are "Taken" and "Return".',
          },
          { status: 400 }
        );
      }
    }

    // Customer Name
    const customerName = body.customer_name !== undefined ? String(body.customer_name).trim() : currentChallan.customer_name;
    if (!customerName) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Customer Name is required.' },
        { status: 400 }
      );
    }
    if (customerName.length > 150) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Customer Name cannot exceed 150 characters.' },
        { status: 400 }
      );
    }

    // Site ID (Required for Taken; optional/nullable for Return)
    let siteId = challanType === 'Return' ? null : currentChallan.site_id;
    if (body.site_id !== undefined) {
      const hasSiteInput = body.site_id !== null && String(body.site_id).trim() !== '';
      if (challanType === 'Taken') {
        const sId = Number(body.site_id);
        if (!sId || isNaN(sId)) {
          return NextResponse.json(
            { success: false, code: 'VALIDATION_ERROR', message: 'Valid site selection is required.' },
            { status: 400 }
          );
        }
        const siteCheck = await query(
          `SELECT s.id FROM \`site\` s 
           INNER JOIN \`parties\` p ON s.party_id = p.id 
           WHERE s.id = ? AND s.company_id = ? AND p.company_id = ? LIMIT 1`,
          [sId, companyId, companyId]
        );
        if (!siteCheck || siteCheck.length === 0) {
          return NextResponse.json(
            { success: false, code: 'INVALID_SITE', message: 'Selected site does not exist in your company.' },
            { status: 400 }
          );
        }
        siteId = sId;
      } else if (hasSiteInput) {
        const sId = Number(body.site_id);
        if (sId && !isNaN(sId)) {
          const siteCheck = await query(
            `SELECT s.id FROM \`site\` s 
             INNER JOIN \`parties\` p ON s.party_id = p.id 
             WHERE s.id = ? AND s.company_id = ? AND p.company_id = ? LIMIT 1`,
            [sId, companyId, companyId]
          );
          if (!siteCheck || siteCheck.length === 0) {
            return NextResponse.json(
              { success: false, code: 'INVALID_SITE', message: 'Selected site does not exist in your company.' },
              { status: 400 }
            );
          }
          siteId = sId;
        }
      } else {
        siteId = null;
      }
    } else if (challanType === 'Taken' && (!siteId || isNaN(Number(siteId)))) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', message: 'Valid site selection is required.' },
        { status: 400 }
      );
    }

    // Quotation ID cannot be changed after Challan creation
    const quotationId = currentChallan.quotation_id;

    const customerAddress = body.customer_address !== undefined
      ? (body.customer_address ? String(body.customer_address).trim() : null)
      : currentChallan.customer_address;

    const mobileNumber = body.mobile_number !== undefined
      ? (body.mobile_number ? String(body.mobile_number).trim().slice(0, 15) : null)
      : currentChallan.mobile_number;

    const vehicleNo = body.vehicle_no !== undefined
      ? (body.vehicle_no ? String(body.vehicle_no).trim().slice(0, 30) : null)
      : currentChallan.vehicle_no;

    const driverName = body.driver_name !== undefined
      ? (body.driver_name ? String(body.driver_name).trim().slice(0, 255) : null)
      : currentChallan.driver_name;

    let challanNumberVal = currentChallan.challan_number !== undefined ? currentChallan.challan_number : null;
    if (body.challan_number !== undefined) {
      const parsedChallanNumber = parseOptionalChallanNumber(body.challan_number);
      if (!parsedChallanNumber.valid) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', message: parsedChallanNumber.message },
          { status: 400 }
        );
      }
      challanNumberVal = parsedChallanNumber.value;

      if (challanNumberVal !== null) {
        const isUnique = await checkChallanNumberUnique(query, challanNumberVal, challanNo);
        if (!isUnique) {
          return NextResponse.json(
            {
              success: false,
              code: 'DUPLICATE_CHALLAN_NUMBER',
              message: `Challan Number ${challanNumberVal} already exists. Please enter a unique Challan Number.`,
            },
            { status: 409 }
          );
        }
      }
    }

    const toBoolean = (val) => val === true || val === 1 || val === 'true' || val === '1';

    const labour = body.labour !== undefined
      ? toBoolean(body.labour)
      : Boolean(currentChallan.labour);

    const oilCleaning = body.oil_cleaning !== undefined
      ? toBoolean(body.oil_cleaning)
      : Boolean(currentChallan.oil_cleaning);

    const newAdvancePayment = challanType === 'Return' ? 0.00 : (body.advance_payment !== undefined ? parseFloat(body.advance_payment) || 0.00 : parseFloat(currentChallan.advance_payment));

    const dateAndTime = body.date_and_time ? toMySqlDateTime(body.date_and_time) : null;
    const updateDate = body.date_and_time !== undefined;

    // Validate Items if provided
    const rawItems = Array.isArray(body.items) ? body.items : null;
    let validatedItems = null;

    if (rawItems !== null) {
      if (challanType === 'Taken') {
        if (rawItems.length === 0) {
          return NextResponse.json(
            { success: false, code: 'VALIDATION_ERROR', message: 'At least one challan material item is required.' },
            { status: 400 }
          );
        }

        const materialIds = [
          ...new Set(
            rawItems
              .map((item) => Number(item.material_id))
              .filter((id) => !isNaN(id) && id > 0)
          ),
        ];

        const placeholders = materialIds.map(() => '?').join(',');
        const companyMaterials = await query(
          `SELECT id, material_name, per_day_rate 
           FROM \`material\` 
           WHERE id IN (${placeholders}) AND company_id = ?`,
          [...materialIds, companyId]
        );

        const materialMap = new Map();
        (companyMaterials || []).forEach((m) => {
          materialMap.set(m.id, m);
        });

        validatedItems = [];
        for (let i = 0; i < rawItems.length; i++) {
          const item = rawItems[i];
          const matId = Number(item.material_id);
          if (!matId || !materialMap.has(matId)) {
            return NextResponse.json(
              {
                success: false,
                code: 'INVALID_MATERIAL',
                message: `Item #${i + 1} has an invalid material or the material does not belong to your company.`,
              },
              { status: 400 }
            );
          }

          const qty = parseInt(item.qty, 10);
          if (isNaN(qty) || qty <= 0) {
            return NextResponse.json(
              { success: false, code: 'VALIDATION_ERROR', message: `Item #${i + 1} Quantity must be an integer greater than 0.` },
              { status: 400 }
            );
          }

          const remarks = item.remarks ? String(item.remarks).trim() : null;
          const issueDate = item.issue_date
            ? toMySqlDateTime(item.issue_date)
            : dateAndTime;

          validatedItems.push({
            material_id: matId,
            qty,
            remarks,
            issue_date: issueDate,
            material_name: materialMap.get(matId).material_name,
          });
        }
      } else {
        // challanType === 'Return'
        const validation = await validateAndPrepareReturnItems(query, {
          companyId,
          siteId,
          customerName,
          rawItems,
          excludeChallanNo: challanNo,
        });
        if (validation.error) {
          return NextResponse.json(
            { success: false, code: validation.error.code, message: validation.error.message },
            { status: validation.error.status }
          );
        }
        validatedItems = validation.items;
      }
    }

    // Execute Update Transaction
    await withTransaction(async (conn) => {
      let finalPaymentId = currentChallan.payment_id;

      // Payment Synchronization Logic (only applies if Taken)
      if (challanType === 'Taken' && newAdvancePayment > 0) {
        if (finalPaymentId) {
          await updatePaymentRecord(
            finalPaymentId,
            { category: 'Received', amount: newAdvancePayment },
            companyId,
            conn
          );
        } else {
          const newPayment = await createPaymentRecord(
            { company_id: companyId, category: 'Received', amount: newAdvancePayment },
            conn
          );
          finalPaymentId = newPayment.id;
        }
      } else {
        // newAdvancePayment is 0.00 or challanType is Return
        if (finalPaymentId) {
          await conn.execute(
            `UPDATE \`challan\` SET payment_id = NULL WHERE id = ? AND company_id = ?`,
            [challanNo, companyId]
          );

          await deletePaymentRecord(finalPaymentId, companyId, conn);
          finalPaymentId = null;
        }
      }

      // Update Challan master record
      let updateSql = `
        UPDATE \`challan\`
        SET 
          challan_type = ?,
          site_id = ?,
          quotation_id = ?,
          customer_name = ?,
          customer_address = ?,
          mobile_number = ?,
          labour = ?,
          oil_cleaning = ?,
          vehicle_no = ?,
          driver_name = ?,
          challan_number = ?,
          advance_payment = ?,
          payment_id = ?
          ${updateDate ? ', date_and_time = ?' : ''}
        WHERE id = ? AND company_id = ?
      `;

      const updateParams = [
        challanType,
        siteId,
        quotationId,
        customerName,
        customerAddress,
        mobileNumber,
        labour ? 1 : 0,
        oilCleaning ? 1 : 0,
        vehicleNo,
        driverName,
        challanNumberVal,
        newAdvancePayment,
        finalPaymentId,
      ];
      if (updateDate) updateParams.push(dateAndTime);
      updateParams.push(challanNo, companyId);

      await conn.execute(updateSql, updateParams);

      // If items were supplied, replace existing items
      if (validatedItems !== null) {
        if (challanType === 'Taken') {
          await conn.execute(
            `DELETE FROM \`challan_items\` WHERE challan_id = ? AND company_id = ?`,
            [challanNo, companyId]
          );
          await conn.execute(
            `DELETE FROM \`return_items\` WHERE challan_id = ? AND company_id = ?`,
            [String(challanNo), companyId]
          );

          for (const it of validatedItems) {
            await conn.execute(
              `INSERT INTO \`challan_items\` (
                challan_id, company_id, material_id, qty, remarks, issue_date
              ) VALUES (?, ?, ?, ?, ?, ?)`,
              [
                challanNo,
                companyId,
                it.material_id,
                it.qty,
                it.remarks || null,
                it.issue_date || null,
              ]
            );
          }
        } else {
          // Return Challan -> replace in return_items
          await conn.execute(
            `DELETE FROM \`return_items\` WHERE challan_id = ? AND company_id = ?`,
            [String(challanNo), companyId]
          );
          await conn.execute(
            `DELETE FROM \`challan_items\` WHERE challan_id = ? AND company_id = ?`,
            [challanNo, companyId]
          );

          const returnDate = dateAndTime ? dateAndTime.slice(0, 10) : getCurrentIstDateYmd();
          for (const it of validatedItems) {
            await conn.execute(
              `INSERT INTO \`return_items\` (
                challan_id, company_id, material_id, return_date, qty, scrap_qty, excess_qty
              ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
              [
                String(challanNo),
                companyId,
                it.material_id,
                returnDate,
                it.qty,
                it.scrap_qty || 0,
                it.excess_qty || 0,
              ]
            );
          }
        }
      }

      await logAuditTrail({
        tableName: 'challan',
        rowId: challanNo,
        action: 'Update',
        sessionUser,
        connection: conn,
      });
    });

    // Fetch updated challan with full details
    const [updated] = await query(
      `SELECT c.*, s.site_address1, s.place, p.party_name, pay.category AS payment_category
       FROM \`challan\` c
       LEFT JOIN \`site\` s ON c.site_id = s.id AND s.company_id = c.company_id
       LEFT JOIN \`parties\` p ON s.party_id = p.id AND p.company_id = c.company_id
       LEFT JOIN \`payments\` pay ON c.payment_id = pay.id AND pay.company_id = c.company_id
       WHERE c.id = ? AND c.company_id = ? 
       LIMIT 1`,
      [challanNo, companyId]
    );

    let formattedUpdatedItems = [];
    if (challanType === 'Return') {
      const returnRows = await query(
        `SELECT ri.*, m.material_name 
         FROM \`return_items\` ri
         JOIN \`material\` m ON m.id = ri.material_id AND m.company_id = ri.company_id
         WHERE ri.challan_id = ? AND ri.company_id = ?
         ORDER BY ri.id ASC`,
        [String(challanNo), companyId]
      );
      formattedUpdatedItems = (returnRows || []).map(mapReturnItemRow);
    } else {
      const updatedItems = await query(
        `SELECT ci.*, m.material_name 
         FROM \`challan_items\` ci
         JOIN \`material\` m ON m.id = ci.material_id AND m.company_id = ci.company_id
         WHERE ci.challan_id = ? AND ci.company_id = ?
         ORDER BY ci.id ASC`,
        [challanNo, companyId]
      );
      formattedUpdatedItems = (updatedItems || []).map((it) => ({
        id: it.id,
        challan_id: it.challan_id,
        material_id: it.material_id,
        material_name: it.material_name,
        qty: Number(it.qty) || 0,
        remarks: it.remarks || '',
        issue_date: toMySqlDateTime(it.issue_date),
      }));
    }

    return NextResponse.json({
      success: true,
      message: 'Challan updated successfully.',
      challan: {
        ...updated,
        challan_type: updated.challan_type === 'Return' ? 'Return' : 'Taken',
        labour: Boolean(updated.labour),
        oil_cleaning: Boolean(updated.oil_cleaning),
        advance_payment: parseFloat(updated.advance_payment) || 0,
        items: formattedUpdatedItems,
      },
    });
  } catch (error) {
    console.error('PUT /api/challans/[id] error:', error);
    if (error?.code === 'ER_DUP_ENTRY') {
      return NextResponse.json(
        {
          success: false,
          code: 'DUPLICATE_CHALLAN_NUMBER',
          message: 'This Challan Number already exists. Please enter a unique Challan Number.',
        },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: error.message || 'Failed to update challan.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/challans/[id]
 */
export async function DELETE(request, { params }) {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to delete challan.' },
        { status: 401 }
      );
    }

    const permissionError = await requireActionPermission(sessionUser, 'delete');
    if (permissionError) return permissionError;

    const companyId = sessionUser.company_id || sessionUser.companyId || sessionUser.id;
    const resolvedParams = await params;
    const challanNo = Number(resolvedParams.id);

    if (!challanNo || isNaN(challanNo)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_ID', message: 'Invalid challan number.' },
        { status: 400 }
      );
    }

    // Verify challan exists
    const existingRows = await query(
      `SELECT id, payment_id, customer_name FROM \`challan\` WHERE id = ? AND company_id = ? LIMIT 1`,
      [challanNo, companyId]
    );

    if (!existingRows || existingRows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', message: 'Challan not found in your company.' },
        { status: 404 }
      );
    }

    const linkedPaymentId = existingRows[0].payment_id;

    // Delete in single transaction
    await withTransaction(async (conn) => {
      // 1. Delete associated items from both challan_items and return_items
      await conn.execute(
        `DELETE FROM \`challan_items\` WHERE challan_id = ? AND company_id = ?`,
        [challanNo, companyId]
      );
      await conn.execute(
        `DELETE FROM \`return_items\` WHERE challan_id = ? AND company_id = ?`,
        [String(challanNo), companyId]
      );

      // 2. Delete challan
      await conn.execute(
        `DELETE FROM \`challan\` WHERE id = ? AND company_id = ?`,
        [challanNo, companyId]
      );

      // 3. If a payment was linked to this challan, clean it up
      if (linkedPaymentId) {
        await deletePaymentRecord(linkedPaymentId, companyId, conn);
      }

      await logAuditTrail({
        tableName: 'challan',
        rowId: challanNo,
        action: 'Delete',
        sessionUser,
        connection: conn,
      });
    });

    return NextResponse.json({
      success: true,
      message: `Challan #${challanNo} deleted successfully.`,
      deletedId: challanNo,
    });
  } catch (error) {
    console.error('DELETE /api/challans/[id] error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to delete challan.' },
      { status: 500 }
    );
  }
}
