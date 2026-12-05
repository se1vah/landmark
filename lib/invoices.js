/**
 * Shared Invoice Utilities & FIFO Rental Calculation Helpers
 * Landmark Associates - Centering Materials Management
 */

/**
 * Formats an invoice primary ID into an official invoice number (e.g., INV0001).
 */
export function formatInvoiceNo(id) {
  if (id === undefined || id === null || id === '') return 'INV0000';
  const num = Number(id);
  if (isNaN(num) || num <= 0) return String(id);
  return `INV${String(num).padStart(4, '0')}`;
}

/**
 * Returns today's date in YYYY-MM-DD using local calendar date.
 */
export function getTodayYmd() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Safely normalizes a date input to YYYY-MM-DD without UTC off-by-one shifts.
 */
export function toYmdDate(val) {
  if (!val) return '';
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return '';
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const str = String(val).trim();
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  const parsed = new Date(str);
  if (isNaN(parsed.getTime())) return '';
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, '0');
  const d = String(parsed.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parses YYYY-MM-DD as UTC midnight milliseconds for exact calendar day arithmetic.
 */
function ymdToUtcMs(ymd) {
  const clean = toYmdDate(ymd);
  if (!clean) return NaN;
  const [y, m, d] = clean.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/**
 * Calculates calendar days between fromYmd and toYmd (non-negative).
 * Matches rental day logic: 20-Oct -> 18-Nov = 29, 20-Oct -> 04-Dec = 45, 22-Oct -> 04-Dec = 43.
 */
export function diffDays(fromYmd, toYmd) {
  const start = ymdToUtcMs(fromYmd);
  const end = ymdToUtcMs(toYmd);
  if (isNaN(start) || isNaN(end) || end < start) return 0;
  return Math.max(0, Math.round((end - start) / 86400000));
}

/**
 * Formats YYYY-MM-DD as DD-MM-YY (e.g. 20-10-26) matching the Tax Invoice reference.
 */
export function formatShortDateDmy(val) {
  const ymd = toYmdDate(val);
  if (!ymd) return '—';
  const [y, m, d] = ymd.split('-');
  return `${d}-${m}-${y.slice(-2)}`;
}

/**
 * Formats YYYY-MM-DD as DD/MM/YY (e.g. 04/12/26).
 */
export function formatSlashDateDmy(val) {
  const ymd = toYmdDate(val);
  if (!ymd) return '—';
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y.slice(-2)}`;
}

/**
 * Formats YYYY-MM-DD as DD MMM YYYY for UI tables.
 */
export function formatDisplayDate(val) {
  const ymd = toYmdDate(val);
  if (!ymd) return '—';
  const [y, m, d] = ymd.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(d).padStart(2, '0')} ${months[m - 1] || ''} ${y}`;
}

/**
 * Computes invoice summary totals from items and GST percentage.
 */
export function calculateInvoiceTotals(items = [], gstValue = 0) {
  const taxable = (items || []).reduce((sum, it) => {
    const amt = parseFloat(it.amount);
    return sum + (isNaN(amt) ? 0 : amt);
  }, 0);
  const taxableAmount = Number(taxable.toFixed(2));
  const gstPct = Math.max(0, Math.min(100, parseFloat(gstValue) || 0));
  const totalGstValue = Number(((taxableAmount * gstPct) / 100).toFixed(2));
  const invoiceTotal = Number((taxableAmount + totalGstValue).toFixed(2));

  return {
    taxable_amount: taxableAmount,
    gst_value: Number(gstPct.toFixed(2)),
    total_gst_value: totalGstValue,
    invoice_total: invoiceTotal,
  };
}

/**
 * FIFO site-wise & date-wise rental calculation from Taken Challan lots and Return Challan entries.
 *
 * For each material at a site:
 * 1. Taken lots (ordered chronologically) with taken_date <= periodToDate form a FIFO queue.
 * 2. Return entries (ordered chronologically) with return_date <= periodToDate are matched FIFO
 *    against open Taken lots:
 *    - If return_date < periodFromDate, that returned portion settled before this billing period (skipped).
 *    - Otherwise, rental slice spans [max(taken_date, periodFromDate), min(return_date, periodToDate)].
 * 3. Remaining unreturned Taken quantities as of periodToDate span
 *    [max(taken_date, periodFromDate), periodToDate].
 * 4. Slices sharing identical (material_id, from_date, to_date) are merged so no duplicates occur.
 */
export function calculateRentalItems({
  takenLots = [],
  returnEntries = [],
  materialsMap = new Map(),
  periodFromDate,
  periodToDate,
}) {
  const cleanTo = toYmdDate(periodToDate) || getTodayYmd();
  const cleanFrom = toYmdDate(periodFromDate);

  const takenByMat = new Map();
  for (const lot of takenLots) {
    const matId = Number(lot.material_id);
    const qty = parseInt(lot.qty, 10) || 0;
    const takenDate = toYmdDate(lot.taken_date);
    if (!matId || qty <= 0 || !takenDate) continue;
    if (takenDate > cleanTo) continue;

    if (!takenByMat.has(matId)) takenByMat.set(matId, []);
    takenByMat.get(matId).push({
      material_id: matId,
      material_name: lot.material_name || '',
      taken_date: takenDate,
      remaining_qty: qty,
    });
  }

  const returnsByMat = new Map();
  for (const ret of returnEntries) {
    const matId = Number(ret.material_id);
    const qty = parseInt(ret.qty, 10) || 0;
    const returnDate = toYmdDate(ret.return_date);
    if (!matId || qty <= 0 || !returnDate) continue;
    if (returnDate > cleanTo) continue;

    if (!returnsByMat.has(matId)) returnsByMat.set(matId, []);
    returnsByMat.get(matId).push({
      material_id: matId,
      return_date: returnDate,
      qty,
    });
  }

  const mergedSlices = new Map();

  const addSlice = (matId, matName, sliceFrom, sliceTo, qty) => {
    if (!qty || qty <= 0) return;
    const effectiveFrom = cleanFrom && cleanFrom > sliceFrom ? cleanFrom : sliceFrom;
    const effectiveTo = sliceTo > cleanTo ? cleanTo : sliceTo;
    if (effectiveFrom > effectiveTo) return;

    const key = `${matId}|${effectiveFrom}|${effectiveTo}`;
    if (mergedSlices.has(key)) {
      mergedSlices.get(key).qty += qty;
    } else {
      mergedSlices.set(key, {
        material: matId,
        material_id: matId,
        material_name: matName,
        from_date: effectiveFrom,
        to_date: effectiveTo,
        qty,
      });
    }
  };

  for (const [matId, lots] of takenByMat.entries()) {
    const matInfo = materialsMap instanceof Map ? materialsMap.get(matId) : materialsMap?.[matId];
    const fallbackName = matInfo?.material_name || lots[0]?.material_name || `Material #${matId}`;
    const matReturns = returnsByMat.get(matId) || [];

    let lotIndex = 0;
    for (const ret of matReturns) {
      let remReturn = ret.qty;
      while (remReturn > 0 && lotIndex < lots.length) {
        const currentLot = lots[lotIndex];
        if (currentLot.remaining_qty <= 0) {
          lotIndex++;
          continue;
        }
        const matchedQty = Math.min(currentLot.remaining_qty, remReturn);
        currentLot.remaining_qty -= matchedQty;
        remReturn -= matchedQty;

        // If returned before invoice period starts, it does not belong to this period
        if (!cleanFrom || ret.return_date >= cleanFrom) {
          const sliceTo = ret.return_date >= currentLot.taken_date ? ret.return_date : currentLot.taken_date;
          addSlice(matId, currentLot.material_name || fallbackName, currentLot.taken_date, sliceTo, matchedQty);
        }

        if (currentLot.remaining_qty <= 0) {
          lotIndex++;
        }
      }
    }

    // Remaining unreturned quantities are billed until periodToDate
    for (const lot of lots) {
      if (lot.remaining_qty > 0) {
        addSlice(matId, lot.material_name || fallbackName, lot.taken_date, cleanTo, lot.remaining_qty);
      }
    }
  }

  const result = Array.from(mergedSlices.values()).map((item) => {
    const matInfo = materialsMap instanceof Map ? materialsMap.get(item.material) : materialsMap?.[item.material];
    const rate = parseFloat(matInfo?.per_day_rate ?? 0) || 0;
    const days = diffDays(item.from_date, item.to_date);
    const amount = Number((item.qty * days * rate).toFixed(2));
    return {
      ...item,
      days,
      rate: Number(rate.toFixed(2)),
      amount,
    };
  });

  result.sort((a, b) => {
    const nameCmp = (a.material_name || '').localeCompare(b.material_name || '');
    if (nameCmp !== 0) return nameCmp;
    if (a.from_date !== b.from_date) return a.from_date.localeCompare(b.from_date);
    return a.to_date.localeCompare(b.to_date);
  });

  return result;
}

/**
 * Converts a numeric INR amount to English words (Indian numbering system).
 */
export function numberToIndianWords(amount) {
  const num = parseFloat(amount);
  if (isNaN(num) || num === 0) return 'Rupees Zero Only';

  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const convertTwoDigits = (n) => {
    if (n < 20) return ones[n];
    const t = Math.floor(n / 10);
    const o = n % 10;
    return tens[t] + (o ? ' ' + ones[o] : '');
  };

  const convertNumber = (n) => {
    if (n === 0) return '';
    let parts = [];
    const crore = Math.floor(n / 10000000);
    n %= 10000000;
    const lakh = Math.floor(n / 100000);
    n %= 100000;
    const thousand = Math.floor(n / 1000);
    n %= 1000;
    const hundred = Math.floor(n / 100);
    const rest = n % 100;

    if (crore > 0) parts.push(`${convertNumber(crore)} Crore`);
    if (lakh > 0) parts.push(`${convertTwoDigits(lakh)} Lakh`);
    if (thousand > 0) parts.push(`${convertTwoDigits(thousand)} Thousand`);
    if (hundred > 0) parts.push(`${ones[hundred]} Hundred`);
    if (rest > 0) parts.push(convertTwoDigits(rest));
    return parts.join(' ');
  };

  const rupees = Math.floor(Math.abs(num));
  const paise = Math.round((Math.abs(num) - rupees) * 100);

  let str = rupees > 0 ? `Rupees ${convertNumber(rupees)}` : 'Rupees Zero';
  if (paise > 0) {
    str += ` and ${convertTwoDigits(paise)} Paise`;
  }
  return `${str} Only`;
}
