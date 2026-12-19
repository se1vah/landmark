/**
 * Shared helpers for Return Challan items (`return_items` table),
 * including Excess Qty computation and validation.
 */
import { toDateYmd } from '@/lib/dateTime';

/**
 * Calculates excess quantity: Taken Qty - (Return Qty + Scrap Qty) when > 0, else 0.
 */
export function calculateExcessQty(returnQty, takenQty, scrapQty = 0) {
  const ret = parseInt(returnQty, 10) || 0;
  const scrap = parseInt(scrapQty, 10) || 0;
  const taken = Number(takenQty) || 0;
  const diff = taken - (ret + scrap);
  return diff > 0 ? diff : 0;
}

/**
 * Formats a database row from `return_items` (joined with `material`) into the API response shape.
 */
export function mapReturnItemRow(it) {
  const rawQty = Number(it.qty) || 0;
  const returnDate = toDateYmd(it.return_date);

  return {
    id: it.id,
    challan_id: it.challan_id,
    material_id: Number(it.material_id),
    material_name: it.material_name,
    qty: rawQty,
    return_qty: rawQty,
    scrap_qty: Number(it.scrap_qty) || 0,
    excess_qty: Number(it.excess_qty) || 0,
    return_date: returnDate,
    remarks: '',
  };
}

/**
 * Validates incoming Return Challan items against company materials and site balances,
 * computing `excess_qty` automatically when `return_qty > availableBalance`.
 */
export async function validateAndPrepareReturnItems(
  queryFn,
  { companyId, siteId = null, customerName = '', rawItems, excludeChallanNo = null }
) {
  const returnCandidateItems = (rawItems || []).filter((it) => {
    const retQty = parseInt(it.return_qty !== undefined ? it.return_qty : it.qty, 10) || 0;
    return retQty > 0;
  });

  if (returnCandidateItems.length === 0) {
    return {
      error: {
        status: 400,
        code: 'VALIDATION_ERROR',
        message: 'At least one material item must have Return Qty greater than 0.',
      },
    };
  }

  const materialIds = [
    ...new Set(
      returnCandidateItems
        .map((item) => Number(item.material_id))
        .filter((id) => !isNaN(id) && id > 0)
    ),
  ];

  if (materialIds.length === 0) {
    return {
      error: {
        status: 400,
        code: 'INVALID_MATERIAL',
        message: 'No valid materials found for the return items.',
      },
    };
  }

  const placeholders = materialIds.map(() => '?').join(',');
  const companyMaterials = await queryFn(
    `SELECT id, material_name
     FROM \`material\`
     WHERE id IN (${placeholders}) AND company_id = ?`,
    [...materialIds, companyId]
  );

  const materialMap = new Map();
  (companyMaterials || []).forEach((m) => {
    materialMap.set(Number(m.id), m);
  });

  // Calculate historical taken and returned balance for each material (by site if provided, else by customer)
  const takenMap = new Map();
  const returnMap = new Map();
  const trimmedCustomer = customerName ? String(customerName).trim() : '';

  if (siteId) {
    const takenBalances = await queryFn(
      `SELECT ci.material_id, COALESCE(SUM(ci.qty), 0) AS total_taken
       FROM \`challan_items\` ci
       INNER JOIN \`challan\` c ON c.id = ci.challan_id AND c.company_id = ci.company_id
       WHERE c.site_id = ? AND c.company_id = ? AND c.challan_type = 'Taken' AND ci.material_id IN (${placeholders})
       GROUP BY ci.material_id`,
      [siteId, companyId, ...materialIds]
    );

    (takenBalances || []).forEach((row) => {
      takenMap.set(Number(row.material_id), Number(row.total_taken) || 0);
    });

    let returnBalSql = `
      SELECT ri.material_id, COALESCE(SUM(ri.qty), 0) AS total_returned
      FROM \`return_items\` ri
      INNER JOIN \`challan\` c ON c.id = ri.challan_id AND c.company_id = ri.company_id
      WHERE c.site_id = ? AND c.company_id = ? AND c.challan_type = 'Return'`;
    const returnBalParams = [siteId, companyId];

    if (excludeChallanNo !== null && excludeChallanNo !== undefined) {
      returnBalSql += ` AND c.id != ?`;
      returnBalParams.push(excludeChallanNo);
    }

    returnBalSql += ` AND ri.material_id IN (${placeholders}) GROUP BY ri.material_id`;
    returnBalParams.push(...materialIds);

    const returnBalances = await queryFn(returnBalSql, returnBalParams);
    (returnBalances || []).forEach((row) => {
      returnMap.set(Number(row.material_id), Number(row.total_returned) || 0);
    });
  } else if (trimmedCustomer) {
    const takenBalances = await queryFn(
      `SELECT ci.material_id, COALESCE(SUM(ci.qty), 0) AS total_taken
       FROM \`challan_items\` ci
       INNER JOIN \`challan\` c ON c.id = ci.challan_id AND c.company_id = ci.company_id
       WHERE LOWER(TRIM(c.customer_name)) = LOWER(TRIM(?)) AND c.company_id = ? AND c.challan_type = 'Taken' AND ci.material_id IN (${placeholders})
       GROUP BY ci.material_id`,
      [trimmedCustomer, companyId, ...materialIds]
    );

    (takenBalances || []).forEach((row) => {
      takenMap.set(Number(row.material_id), Number(row.total_taken) || 0);
    });

    let returnBalSql = `
      SELECT ri.material_id, COALESCE(SUM(ri.qty), 0) AS total_returned
      FROM \`return_items\` ri
      INNER JOIN \`challan\` c ON c.id = ri.challan_id AND c.company_id = ri.company_id
      WHERE LOWER(TRIM(c.customer_name)) = LOWER(TRIM(?)) AND c.company_id = ? AND c.challan_type = 'Return'`;
    const returnBalParams = [trimmedCustomer, companyId];

    if (excludeChallanNo !== null && excludeChallanNo !== undefined) {
      returnBalSql += ` AND c.id != ?`;
      returnBalParams.push(excludeChallanNo);
    }

    returnBalSql += ` AND ri.material_id IN (${placeholders}) GROUP BY ri.material_id`;
    returnBalParams.push(...materialIds);

    const returnBalances = await queryFn(returnBalSql, returnBalParams);
    (returnBalances || []).forEach((row) => {
      returnMap.set(Number(row.material_id), Number(row.total_returned) || 0);
    });
  }

  const validatedItems = [];
  for (let i = 0; i < returnCandidateItems.length; i++) {
    const item = returnCandidateItems[i];
    const matId = Number(item.material_id);
    if (!matId || !materialMap.has(matId)) {
      return {
        error: {
          status: 400,
          code: 'INVALID_MATERIAL',
          message: `Item #${i + 1} has an invalid material or the material does not belong to your company.`,
        },
      };
    }

    const materialName = materialMap.get(matId).material_name;
    const returnQty = parseInt(item.return_qty !== undefined ? item.return_qty : item.qty, 10);
    const scrapQty = parseInt(item.scrap_qty || 0, 10);

    if (isNaN(returnQty) || returnQty <= 0) {
      return {
        error: {
          status: 400,
          code: 'VALIDATION_ERROR',
          message: `Return quantity for "${materialName}" must be an integer greater than 0.`,
        },
      };
    }

    if (isNaN(scrapQty) || scrapQty < 0) {
      return {
        error: {
          status: 400,
          code: 'VALIDATION_ERROR',
          message: `Scrap quantity for "${materialName}" cannot be negative.`,
        },
      };
    }

    if (scrapQty > returnQty) {
      return {
        error: {
          status: 400,
          code: 'VALIDATION_ERROR',
          message: `Scrap quantity (${scrapQty}) cannot exceed return quantity (${returnQty}) for "${materialName}".`,
        },
      };
    }

    const totalTaken = takenMap.get(matId) || 0;
    const totalReturned = returnMap.get(matId) || 0;
    const availableBalance = Math.max(0, totalTaken - totalReturned);
    const computedExcessQty = calculateExcessQty(returnQty, availableBalance, scrapQty);

    let excessQty = computedExcessQty;
    if (item.excess_qty !== undefined && item.excess_qty !== null && String(item.excess_qty).trim() !== '') {
      const parsedExcess = parseInt(item.excess_qty, 10);
      if (isNaN(parsedExcess) || parsedExcess < 0) {
        return {
          error: {
            status: 400,
            code: 'VALIDATION_ERROR',
            message: `Excess quantity for "${materialName}" cannot be negative.`,
          },
        };
      }
      excessQty = parsedExcess;
    }

    validatedItems.push({
      material_id: matId,
      qty: returnQty,
      scrap_qty: scrapQty,
      excess_qty: excessQty,
      material_name: materialName,
    });
  }

  return { items: validatedItems };
}
