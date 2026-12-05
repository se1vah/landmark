import { query } from '@/lib/db';
import { calculateInvoiceTotals, toYmdDate } from '@/lib/invoices';

/**
 * Shared server-side validation for invoice creation and updates.
 */
export async function validateInvoicePayload(body, companyId) {
  const invoiceDate = toYmdDate(body.invoice_date);
  const fromDate = toYmdDate(body.from_date);
  const toDate = toYmdDate(body.to_date);

  if (!invoiceDate) {
    return { error: 'Invoice Date is required (YYYY-MM-DD).', status: 400 };
  }
  if (!fromDate) {
    return { error: 'From Date is required (YYYY-MM-DD).', status: 400 };
  }
  if (!toDate) {
    return { error: 'To Date is required (YYYY-MM-DD).', status: 400 };
  }
  if (toDate < fromDate) {
    return { error: 'To Date cannot be earlier than From Date.', status: 400 };
  }

  const partyId = Number(body.party_id);
  if (!partyId || isNaN(partyId) || !Number.isInteger(partyId) || partyId <= 0) {
    return { error: 'A valid Party must be selected.', status: 400 };
  }

  const partyRows = await query(
    `SELECT id, party_name FROM \`parties\` WHERE id = ? AND company_id = ? LIMIT 1`,
    [partyId, companyId]
  );
  if (!partyRows || partyRows.length === 0) {
    return { error: 'Selected party does not exist or does not belong to your company.', status: 400 };
  }

  const siteId = Number(body.site_id);
  if (!siteId || isNaN(siteId) || !Number.isInteger(siteId) || siteId <= 0) {
    return { error: 'A valid Site must be selected.', status: 400 };
  }

  const siteRows = await query(
    `SELECT id, party_id FROM \`site\` WHERE id = ? AND company_id = ? LIMIT 1`,
    [siteId, companyId]
  );
  if (!siteRows || siteRows.length === 0) {
    return { error: 'Selected site does not exist or does not belong to your company.', status: 400 };
  }
  if (Number(siteRows[0].party_id) !== partyId) {
    return { error: 'Selected site does not belong to the selected party.', status: 400 };
  }

  const rawGst = body.gst_value !== undefined && body.gst_value !== null && body.gst_value !== ''
    ? parseFloat(body.gst_value)
    : 0;
  if (isNaN(rawGst) || rawGst < 0 || rawGst > 100) {
    return { error: 'GST Percentage must be between 0 and 100.', status: 400 };
  }
  const gstValue = Number(rawGst.toFixed(2));

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length === 0) {
    return { error: 'At least one invoice material item is required.', status: 400 };
  }

  const materialIds = [
    ...new Set(
      rawItems
        .map((it) => Number(it.material !== undefined ? it.material : it.material_id))
        .filter((id) => !isNaN(id) && id > 0)
    ),
  ];

  if (materialIds.length === 0) {
    return { error: 'Valid material selection is required for invoice items.', status: 400 };
  }

  const placeholders = materialIds.map(() => '?').join(',');
  const companyMaterials = await query(
    `SELECT id, material_name, per_day_rate FROM \`material\` WHERE id IN (${placeholders}) AND company_id = ?`,
    [...materialIds, companyId]
  );

  const materialMap = new Map();
  (companyMaterials || []).forEach((m) => materialMap.set(Number(m.id), m));

  const seenKeys = new Set();
  const validatedItems = [];

  for (let i = 0; i < rawItems.length; i++) {
    const it = rawItems[i];
    const matId = Number(it.material !== undefined ? it.material : it.material_id);
    if (!matId || !materialMap.has(matId)) {
      return {
        error: `Item #${i + 1} has an invalid material or does not belong to your company.`,
        status: 400,
      };
    }

    const itemFrom = toYmdDate(it.from_date);
    const itemTo = toYmdDate(it.to_date);
    if (!itemFrom || !itemTo) {
      return {
        error: `Item #${i + 1} (${materialMap.get(matId).material_name}) requires valid From Date and To Date.`,
        status: 400,
      };
    }
    if (itemTo < itemFrom) {
      return {
        error: `Item #${i + 1} (${materialMap.get(matId).material_name}) To Date cannot be earlier than From Date.`,
        status: 400,
      };
    }

    const dedupKey = `${matId}|${itemFrom}|${itemTo}`;
    if (seenKeys.has(dedupKey)) {
      return {
        error: `Duplicate entry for "${materialMap.get(matId).material_name}" (${itemFrom} to ${itemTo}). Duplicate material entries for the same period are not allowed.`,
        status: 400,
      };
    }
    seenKeys.add(dedupKey);

    const days = parseInt(it.days, 10);
    if (isNaN(days) || days < 0) {
      return { error: `Item #${i + 1} Days must be 0 or greater.`, status: 400 };
    }

    const qty = parseInt(it.qty, 10);
    if (isNaN(qty) || qty <= 0) {
      return { error: `Item #${i + 1} Quantity must be greater than 0.`, status: 400 };
    }

    const rate = parseFloat(it.rate);
    if (isNaN(rate) || rate < 0) {
      return { error: `Item #${i + 1} Rate must be 0 or greater.`, status: 400 };
    }

    const amount = Number((qty * days * rate).toFixed(2));

    validatedItems.push({
      material: matId,
      material_name: materialMap.get(matId).material_name,
      from_date: itemFrom,
      to_date: itemTo,
      days,
      qty,
      rate: Number(rate.toFixed(2)),
      amount,
    });
  }

  const totals = calculateInvoiceTotals(validatedItems, gstValue);

  return {
    data: {
      invoice_date: invoiceDate,
      from_date: fromDate,
      to_date: toDate,
      party_id: partyId,
      site_id: siteId,
      ...totals,
      items: validatedItems,
    },
  };
}
