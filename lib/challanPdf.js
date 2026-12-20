import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { parseDateTimeParts } from '@/lib/dateTime';

/**
 * Format currency number in Indian format without symbol for PDF table
 * @param {number|string} val
 * @returns {string}
 */
function formatNumber(val) {
  const num = parseFloat(val);
  if (isNaN(num)) return '0.00';
  return num.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Format date and time to "DD / MM / YYYY, hh:mm AM/PM" format
 * @param {Date|string} dateVal
 * @returns {string}
 */
function formatDateTime(dateVal) {
  const parts = dateVal ? parseDateTimeParts(dateVal) : parseDateTimeParts(new Date());
  if (!parts) return String(dateVal || '');
  const d = String(parts.day).padStart(2, '0');
  const m = String(parts.month).padStart(2, '0');
  const y = parts.year;
  const period = parts.hours >= 12 ? 'PM' : 'AM';
  const hour12 = parts.hours % 12 || 12;
  const hh = String(hour12).padStart(2, '0');
  const mm = String(parts.minutes).padStart(2, '0');
  return `${d} / ${m} / ${y}, ${hh}:${mm} ${period}`;
}

/**
 * Format site address from challan record fields
 * @param {object} challan
 * @returns {string}
 */
function formatSiteAddress(challan) {
  if (challan.site_address && String(challan.site_address).trim()) {
    return String(challan.site_address).trim();
  }
  const parts = [
    challan.site_address1,
    challan.site_address_line2,
    challan.place,
    challan.state
      ? challan.pincode
        ? `${challan.state} - ${challan.pincode}`
        : challan.state
      : challan.pincode || '',
  ].filter((p) => p && String(p).trim());
  return parts.join(', ');
}

/**
 * Normalize multiline customer address into comma-separated single string
 * @param {string} val
 * @returns {string}
 */
function formatCustomerAddressText(val) {
  if (!val) return '';
  return String(val)
    .split(/\r?\n+/)
    .map((part) => part.trim().replace(/,+\s*$/, ''))
    .filter(Boolean)
    .join(', ')
    .replace(/,\s*/g, ', ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Draws the shared Navy Header Banner, Date/Time, Detail Rows, and Centered Badge.
 * Returns the Y position immediately below the badge.
 */
function drawChallanHeaderAndDetails(doc, challan, company, badgeTitle) {
  const pageWidth = 210;
  const margin = 14;

  // 1. TOP HEADER BANNER (Navy Blue)
  const bannerHeight = 36;
  doc.setFillColor(22, 32, 53); // Deep Navy (#162035)
  doc.rect(0, 0, pageWidth, bannerHeight, 'F');

  if (company.company_logo && typeof company.company_logo === 'string') {
    try {
      const props = doc.getImageProperties(company.company_logo);
      const boxW = 22;
      const boxH = 22;
      const scale = Math.min(boxW / (props.width || 1), boxH / (props.height || 1));
      const drawW = (props.width || 1) * scale;
      const drawH = (props.height || 1) * scale;
      const drawX = margin + (boxW - drawW) / 2;
      const drawY = (bannerHeight - drawH) / 2;
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(margin - 1, 6, boxW + 2, boxH + 2, 2, 2, 'F');
      doc.addImage(company.company_logo, props.fileType || 'PNG', drawX, drawY, drawW, drawH, undefined, 'FAST');
    } catch {
      // Fallback gracefully if logo cannot be parsed
    }
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  const companyName = (company.company_name || 'CENTRING MATERIALS').toUpperCase();
  doc.text(companyName, pageWidth / 2, 15, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);

  const addrParts = [];
  if (company.address_line1) addrParts.push(company.address_line1);
  if (company.address_line2) addrParts.push(company.address_line2);
  if (company.city) addrParts.push(company.city);
  if (company.state) {
    const stPin = company.pincode ? `${company.state} - ${company.pincode}` : company.state;
    addrParts.push(stPin);
  } else if (company.pincode) {
    addrParts.push(company.pincode);
  }

  const addrLine1 = addrParts.join(', ');
  if (addrLine1) {
    doc.text(addrLine1, pageWidth / 2, 22, { align: 'center' });
  }

  const contactParts = [];
  if (company.phone) contactParts.push(`Phone: ${company.phone}`);
  if (company.email) contactParts.push(`Email: ${company.email}`);
  if (company.gstin) contactParts.push(`GSTIN: ${company.gstin}`);

  const addrLine2 = contactParts.join('   |   ');
  if (addrLine2) {
    doc.text(addrLine2, pageWidth / 2, 28, { align: 'center' });
  }

  // 2. DATE & TIME
  let currentY = 47;
  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);

  const formattedDateTime = formatDateTime(challan.date_and_time);
  doc.text(`Date: ${formattedDateTime}`, pageWidth - margin, currentY, { align: 'right' });

  // 3. CHALLAN & CUSTOMER DETAILS
  currentY += 7.5;
  const labelWidth = 42;
  const challanNoVal =
    challan.challan_number !== null &&
    challan.challan_number !== undefined &&
    String(challan.challan_number).trim() !== ''
      ? String(challan.challan_number)
      : '';

  const detailFields = [
    { label: 'Challan No', value: challanNoVal },
    { label: 'Customer Name', value: challan.customer_name || '' },
    { label: 'Customer Address', value: formatCustomerAddressText(challan.customer_address) },
    { label: 'Site Address', value: formatSiteAddress(challan) },
    { label: 'Vehicle Number', value: challan.vehicle_no || '' },
    { label: 'Driver Name', value: challan.driver_name || '' },
    { label: 'Mobile Number', value: challan.mobile_number || '' },
  ];

  const lineHeight = 4.5;
  detailFields.forEach((field) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(30, 41, 59);
    doc.text(field.label, margin, currentY);
    doc.text(':', margin + labelWidth - 4, currentY);

    doc.setFont('helvetica', 'normal');
    const valX = margin + labelWidth;
    const maxValW = pageWidth - margin - valX;

    const valStr = String(field.value || '').trim();
    let linesCount = 1;
    if (valStr) {
      const splitText = doc.splitTextToSize(valStr, maxValW);
      linesCount = Math.max(1, splitText.length);
      splitText.forEach((line, idx) => {
        doc.text(line, valX, currentY + idx * lineHeight);
      });
    }

    const lastLineY = currentY + (linesCount - 1) * lineHeight;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.line(valX - 2, lastLineY + 1.5, pageWidth - margin, lastLineY + 1.5);

    currentY = lastLineY + 7.5;
  });

  // 4. CENTERED BADGE
  currentY += 3;
  const badgeWidth = 65;
  const badgeHeight = 8.5;
  const badgeX = (pageWidth - badgeWidth) / 2;

  doc.setFillColor(22, 32, 53);
  doc.roundedRect(badgeX, currentY, badgeWidth, badgeHeight, 1.5, 1.5, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(badgeTitle, pageWidth / 2, currentY + 6, { align: 'center' });

  return currentY + badgeHeight + 5;
}

/**
 * Draws the standard Challan PDF footer.
 */
function drawChallanFooter(doc, { showSignature = false } = {}) {
  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 14;

  if (showSignature) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Management Signature', pageWidth - margin, pageHeight - 24, { align: 'right' });
  }

  let footerY = pageHeight - 16;
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.line(margin, footerY, pageWidth - margin, footerY);

  footerY += 4;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('OUR SERVICES', margin, footerY);

  footerY += 4;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Plan  |  Estimation  |  Approval Drawing  |  Building Construction  |  Interior Work',
    margin,
    footerY
  );
}

/**
 * Generates a Delivery Challan PDF for Taken challans matching the reference layout.
 * @param {object} challan - Challan record with joined site info
 * @param {Array} items - Associated challan items
 * @param {object} company - Logged-in company record
 * @returns {Promise<Buffer>} PDF binary buffer
 */
export async function generateChallanPdf(challan, items = [], company = {}) {
  const doc = new jsPDF({
    unit: 'mm',
    format: 'a4',
    orientation: 'portrait',
  });

  const margin = 14;
  const currentY = drawChallanHeaderAndDetails(doc, challan, company, 'DELIVERY CHALLAN');

  const tableHead = [['S.No', 'Material', 'Qty']];

  const tableBody = items.map((item, index) => [
    index + 1,
    item.material_name || `Material #${item.material_id}`,
    parseInt(item.qty || 0, 10),
  ]);

  const minRows = 5;
  while (tableBody.length < minRows) {
    tableBody.push(['', '', '']);
  }

  tableBody.push([
    {
      content: 'Labour',
      colSpan: 2,
      styles: { fontStyle: 'bold', halign: 'left' },
    },
    {
      content: challan.labour ? 'Yes' : 'No',
      styles: { fontStyle: 'bold', halign: 'right' },
    },
  ]);

  tableBody.push([
    {
      content: 'Oil Cleaning',
      colSpan: 2,
      styles: { fontStyle: 'bold', halign: 'left' },
    },
    {
      content: challan.oil_cleaning ? 'Yes' : 'No',
      styles: { fontStyle: 'bold', halign: 'right' },
    },
  ]);

  tableBody.push([
    {
      content: 'Advance Payment (Rs.)',
      colSpan: 2,
      styles: { fontStyle: 'bold', halign: 'left' },
    },
    {
      content: formatNumber(challan.advance_payment || 0),
      styles: { fontStyle: 'bold', halign: 'right' },
    },
  ]);

  autoTable(doc, {
    startY: currentY,
    head: tableHead,
    body: tableBody,
    margin: { left: margin, right: margin, bottom: 32 },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      cellPadding: 2.2,
      lineColor: [71, 85, 105],
      lineWidth: 0.25,
      textColor: [30, 41, 59],
      valign: 'middle',
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      lineColor: [71, 85, 105],
      lineWidth: 0.35,
      halign: 'center',
    },
    columnStyles: {
      0: { cellWidth: 18, halign: 'center' },
      1: { cellWidth: 134, halign: 'left' },
      2: { cellWidth: 30, halign: 'center' },
    },
    didDrawPage: () => {
      drawChallanFooter(doc, { showSignature: true });
    },
  });

  return Buffer.from(doc.output('arraybuffer'));
}

/**
 * Generates a Return Challan PDF for Return challans matching the reference layout.
 * @param {object} challan - Challan record with joined site info
 * @param {Array} items - Associated return items
 * @param {object} company - Logged-in company record
 * @returns {Promise<Buffer>} PDF binary buffer
 */
export async function generateReturnChallanPdf(challan, items = [], company = {}) {
  const doc = new jsPDF({
    unit: 'mm',
    format: 'a4',
    orientation: 'portrait',
  });

  const margin = 14;
  const currentY = drawChallanHeaderAndDetails(doc, challan, company, 'RETURN CHALLAN');

  const tableHead = [['S.No', 'Material', 'Return Qty', 'Scrap Qty', 'Total Qty']];

  const tableBody = items.map((item, index) => {
    const returnQty = parseInt(item.qty || 0, 10);
    const scrapQty = parseInt(item.scrap_qty || 0, 10);
    return [
      index + 1,
      item.material_name || `Material #${item.material_id}`,
      returnQty,
      scrapQty,
      returnQty + scrapQty,
    ];
  });

  const minRows = 5;
  while (tableBody.length < minRows) {
    tableBody.push(['', '', '', '', '']);
  }

  tableBody.push([
    {
      content: 'Labour',
      colSpan: 4,
      styles: { fontStyle: 'bold', halign: 'left' },
    },
    {
      content: challan.labour ? 'Yes' : 'No',
      styles: { fontStyle: 'bold', halign: 'right' },
    },
  ]);

  tableBody.push([
    {
      content: 'Oil Cleaning',
      colSpan: 4,
      styles: { fontStyle: 'bold', halign: 'left' },
    },
    {
      content: challan.oil_cleaning ? 'Yes' : 'No',
      styles: { fontStyle: 'bold', halign: 'right' },
    },
  ]);

  autoTable(doc, {
    startY: currentY,
    head: tableHead,
    body: tableBody,
    margin: { left: margin, right: margin, bottom: 25 },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      cellPadding: 2.2,
      lineColor: [71, 85, 105],
      lineWidth: 0.25,
      textColor: [30, 41, 59],
      valign: 'middle',
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      lineColor: [71, 85, 105],
      lineWidth: 0.35,
      halign: 'center',
    },
    columnStyles: {
      0: { cellWidth: 16, halign: 'center' },
      1: { cellWidth: 94, halign: 'left' },
      2: { cellWidth: 24, halign: 'center' },
      3: { cellWidth: 24, halign: 'center' },
      4: { cellWidth: 24, halign: 'center' },
    },
    didDrawPage: () => {
      drawChallanFooter(doc, { showSignature: false });
    },
  });

  return Buffer.from(doc.output('arraybuffer'));
}
