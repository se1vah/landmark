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
 * Generates Quotation PDF matching the user reference design
 * @param {object} quotation - Quotation record
 * @param {Array} items - Associated quotation items
 * @param {object} company - Logged-in company record
 * @returns {Buffer} PDF binary buffer
 */
export async function generateQuotationPdf(quotation, items = [], company = {}) {
  const doc = new jsPDF({
    unit: 'mm',
    format: 'a4',
    orientation: 'portrait',
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 14;

  // ==========================================
  // 1. TOP HEADER BANNER (Navy Blue)
  // ==========================================
  const bannerHeight = 36;
  doc.setFillColor(22, 32, 53); // Deep Navy (#162035)
  doc.rect(0, 0, pageWidth, bannerHeight, 'F');

  // Optional Company Logo on left side of banner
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

  // Company Name (Centered, Bold, White)
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  const companyName = (company.company_name || 'CENTRING MATERIALS').toUpperCase();
  doc.text(companyName, pageWidth / 2, 15, { align: 'center' });

  // Company Address Lines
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

  // ==========================================
  // 2. DATE & TIME
  // ==========================================
  let currentY = 47;
  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);

  const formattedDateTime = formatDateTime(quotation.date);
  doc.text(`Date: ${formattedDateTime}`, pageWidth - margin, currentY, { align: 'right' });

  // ==========================================
  // 3. QUOTATION NO, CUSTOMER & PROJECT DETAILS
  // ==========================================
  currentY += 7.5;
  const labelWidth = 42;
  const detailFields = [
    { label: 'Quotation No:', value: quotation.id || '' },
    { label: 'Customer Name', value: quotation.customer_name || '' },
    { label: 'Customer Address', value: formatCustomerAddressText(quotation.customer_address) },
    { label: 'Project Name', value: quotation.project_name || '' },
    { label: 'Site Address', value: quotation.site_address || '' },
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

    // Handle multiline address/text safely
    const valStr = String(field.value || '').trim();
    let linesCount = 1;
    if (valStr) {
      const splitText = doc.splitTextToSize(valStr, maxValW);
      linesCount = Math.max(1, splitText.length);
      splitText.forEach((line, idx) => {
        doc.text(line, valX, currentY + idx * lineHeight);
      });
    }

    // Draw horizontal underline across the value area
    const lastLineY = currentY + (linesCount - 1) * lineHeight;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.line(valX - 2, lastLineY + 1.5, pageWidth - margin, lastLineY + 1.5);

    currentY = lastLineY + 7.5;
  });

  // ==========================================
  // 4. CENTERED BADGE: QUOTATION
  // ==========================================
  currentY += 3;
  const badgeWidth = 65;
  const badgeHeight = 8.5;
  const badgeX = (pageWidth - badgeWidth) / 2;

  doc.setFillColor(22, 32, 53);
  doc.roundedRect(badgeX, currentY, badgeWidth, badgeHeight, 1.5, 1.5, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('QUOTATION', pageWidth / 2, currentY + 6, { align: 'center' });

  // ==========================================
  // 5. QUOTATION ITEMS TABLE
  // ==========================================
  currentY += badgeHeight + 5;

  const tableHead = [
    ['S.No', 'Material', 'Qty', 'Rate', 'Days', 'Amount', 'Remarks'],
  ];

  const tableBody = items.map((item, index) => {
    const qtyVal = parseInt(item.qty || 0, 10);
    const rateVal = parseFloat(item.rate || 0);
    const daysVal = parseInt(item.days || 0, 10);
    const amountVal = parseFloat(item.amount !== undefined && item.amount !== null ? item.amount : qtyVal * rateVal * daysVal);

    return [
      index + 1,
      item.material_name || item.description || `Material #${item.material_id}`,
      qtyVal,
      formatNumber(rateVal),
      daysVal,
      formatNumber(amountVal),
      item.remarks || '',
    ];
  });

  // Pad empty rows if fewer than 5 items to match the reference invoice grid styling
  const minRows = 5;
  while (tableBody.length < minRows) {
    tableBody.push(['', '', '', '', '', '', '']);
  }

  // Bottom Charge rows spanning columns 0 to 4 (S.No, Description, Qty, Rate, Days)
  const loadingCharge = parseFloat(quotation.loading_or_unloading_charge_at_godown || 0);
  const transportCharge = parseFloat(quotation.transport_taken_or_return || 0);
  const depositAmount = parseFloat(
    quotation.total_deposite_amount !== undefined
      ? quotation.total_deposite_amount
      : quotation.total_deposit_amount || 0
  );

  tableBody.push([
    {
      content: 'Loading / Unloading Charge at Godown',
      colSpan: 5,
      styles: { fontStyle: 'bold', halign: 'left' },
    },
    { content: formatNumber(loadingCharge), styles: { fontStyle: 'bold', halign: 'right' } },
    { content: '', styles: {} },
  ]);

  tableBody.push([
    {
      content: 'Transport Taken / Return',
      colSpan: 5,
      styles: { fontStyle: 'bold', halign: 'left' },
    },
    { content: formatNumber(transportCharge), styles: { fontStyle: 'bold', halign: 'right' } },
    { content: '', styles: {} },
  ]);

  tableBody.push([
    {
      content: 'Total Deposit Amount',
      colSpan: 5,
      styles: { fontStyle: 'bold', halign: 'left' },
    },
    { content: formatNumber(depositAmount), styles: { fontStyle: 'bold', halign: 'right' } },
    { content: '', styles: {} },
  ]);

  if (quotation.notes && quotation.notes.trim()) {
    tableBody.push([
      {
        content: `Notes: ${quotation.notes.trim()}`,
        colSpan: 7,
        styles: { fontStyle: 'italic', textColor: [71, 85, 105], halign: 'left' },
      },
    ]);
  }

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
      lineColor: [71, 85, 105], // Slate-600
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
      0: { cellWidth: 14, halign: 'center' },
      1: { cellWidth: 62, halign: 'left' },
      2: { cellWidth: 18, halign: 'right' },
      3: { cellWidth: 20, halign: 'right' },
      4: { cellWidth: 16, halign: 'center' },
      5: { cellWidth: 26, halign: 'right' },
      6: { cellWidth: 26, halign: 'left' },
    },
    didDrawPage: () => {
      // Footer at the bottom of the page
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
    },
  });

  return Buffer.from(doc.output('arraybuffer'));
}

