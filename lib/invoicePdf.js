import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { getGstinCodeByState } from '@/lib/gstinStateCodes';
import {
  formatInvoiceNo,
  formatShortDateDmy,
  formatSlashDateDmy,
  numberToIndianWords,
} from '@/lib/invoices';

function formatNumber(val) {
  const num = parseFloat(val);
  if (isNaN(num)) return '0.00';
  return num.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatPct(val) {
  const num = parseFloat(val);
  if (isNaN(num)) return '0';
  return Number.isInteger(num) ? String(num) : num.toFixed(2).replace(/\.?0+$/, '');
}

/**
 * Safely embeds a Base64 Data URL image into jsPDF preserving exact aspect ratio.
 */
function addContainedPdfImage(doc, dataUrl, boxX, boxY, boxW, boxH, align = 'center') {
  if (!dataUrl || typeof dataUrl !== 'string') return false;
  try {
    const props = doc.getImageProperties(dataUrl);
    const imgW = props.width || 1;
    const imgH = props.height || 1;
    const scale = Math.min(boxW / imgW, boxH / imgH);
    const drawW = imgW * scale;
    const drawH = imgH * scale;

    let drawX = boxX + (boxW - drawW) / 2;
    if (align === 'right') drawX = boxX + (boxW - drawW);
    else if (align === 'left') drawX = boxX;

    const drawY = boxY + (boxH - drawH) / 2;
    const format = props.fileType || 'PNG';
    doc.addImage(dataUrl, format, drawX, drawY, drawW, drawH, undefined, 'FAST');
    return true;
  } catch (err) {
    console.warn('Skipping invalid PDF image:', err?.message);
    return false;
  }
}

/**
 * Generates an A4 Corporate Tax Invoice PDF matching the attached Tax Invoice reference.
 */
export async function generateInvoicePdf(invoice, items = [], company = {}) {
  const doc = new jsPDF({
    unit: 'mm',
    format: 'a4',
    orientation: 'portrait',
  });

  const pageWidth = 210;
  const margin = 12;
  const contentWidth = pageWidth - margin * 2; // 186mm
  const borderColor = [30, 41, 59];

  const invoiceNo = invoice.invoice_no || formatInvoiceNo(invoice.id);
  const companyName = (company.company_name || 'LAND MARK ASSOCIATES').toUpperCase();
  const companyStateCode = getGstinCodeByState(company.state);

  // Build Company Address Line
  const compAddrParts = [
    company.address_line1,
    company.address_line2,
    company.city,
    company.state ? company.state.toUpperCase() : '',
    companyStateCode || '',
    company.pincode,
  ].filter(Boolean);
  const compAddrStr = compAddrParts.join(', ');

  // ==========================================
  // 1. HEADER BOX (Company Info Left + TAX INVOICE Right)
  // ==========================================
  const headerStartY = 12;
  const leftColW = 126;
  const rightColW = contentWidth - leftColW; // 60mm

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const compAddrLines = compAddrStr ? doc.splitTextToSize(compAddrStr, leftColW - 26) : [];
  const gstLineCount = company.gstin ? 1 : 0;
  const contactLineCount = (company.phone || company.email) ? 1 : 0;
  const headerHeight = Math.max(
    28,
    11 + compAddrLines.length * 3.8 + (gstLineCount + contactLineCount) * 4.2 + 4
  );

  doc.setDrawColor(...borderColor);
  doc.setLineWidth(0.35);
  doc.rect(margin, headerStartY, contentWidth, headerHeight);
  doc.line(margin + leftColW, headerStartY, margin + leftColW, headerStartY + headerHeight);

  // Company Logo on Top-Left (falls back to circular building emblem if not uploaded)
  const logoRendered = company.company_logo
    ? addContainedPdfImage(
        doc,
        company.company_logo,
        margin + 3,
        headerStartY + 3,
        15,
        headerHeight - 6,
        'center'
      )
    : false;

  if (!logoRendered) {
    const logoCx = margin + 10.5;
    const logoCy = headerStartY + headerHeight / 2;
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.3);
    doc.circle(logoCx, logoCy, 7.5, 'FD');

    doc.setFillColor(15, 23, 42);
    doc.rect(logoCx - 4.2, logoCy - 1.5, 2.2, 5.2, 'F');
    doc.rect(logoCx - 1.4, logoCy - 4.2, 2.8, 7.9, 'F');
    doc.rect(logoCx + 2.0, logoCy - 2.4, 2.2, 6.1, 'F');
  }

  // Company Text Block
  const compTextX = margin + 21;
  let compTextY = headerStartY + 7.2;

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.text(companyName, compTextX, compTextY);

  compTextY += 4.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(30, 41, 59);
  compAddrLines.forEach((line) => {
    doc.text(line, compTextX, compTextY);
    compTextY += 3.8;
  });

  if (company.gstin) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text(`GSTIN: ${company.gstin}`, compTextX, compTextY + 0.4);
    compTextY += 4.2;
  }

  if (company.phone || company.email) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    const contactStr = [
      company.phone ? `Ph: ${company.phone}` : '',
      company.email ? `Email: ${company.email}` : '',
    ]
      .filter(Boolean)
      .join('  |  ');
    doc.text(contactStr, compTextX, compTextY + 0.4);
  }

  // Right Header: TAX INVOICE, Date, Invoice No
  const rightX = margin + contentWidth - 4;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('TAX INVOICE', rightX, headerStartY + 8, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Date: ${formatSlashDateDmy(invoice.invoice_date)}`, rightX, headerStartY + 14.5, {
    align: 'right',
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(`INVOICE NO: ${invoiceNo}`, rightX, headerStartY + 20.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Period: ${formatShortDateDmy(invoice.from_date)} to ${formatShortDateDmy(invoice.to_date)}`,
    rightX,
    headerStartY + 25.5,
    { align: 'right' }
  );

  // ==========================================
  // 2. BILL TO & SHIP TO BOX
  // ==========================================
  const partyStartY = headerStartY + headerHeight;
  const halfW = contentWidth / 2; // 93mm
  const labelRowH = 6.5;

  doc.setDrawColor(...borderColor);
  doc.setLineWidth(0.35);
  doc.rect(margin, partyStartY, contentWidth, labelRowH);
  doc.line(margin + halfW, partyStartY, margin + halfW, partyStartY + labelRowH);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('Bill To', margin + 3, partyStartY + 4.5);
  doc.text('Ship To', margin + halfW + 3, partyStartY + 4.5);

  const partyStateCode = getGstinCodeByState(invoice.party_state);
  const siteStateCode = getGstinCodeByState(invoice.site_state);

  const billLines = [];
  if (invoice.party_name) billLines.push({ text: String(invoice.party_name).toUpperCase(), bold: true });
  const partyAddr = [
    invoice.party_address1,
    invoice.party_address2,
    invoice.party_place,
    invoice.party_state
      ? `${String(invoice.party_state).toUpperCase()}${partyStateCode ? ` (${partyStateCode})` : ''}`
      : '',
    invoice.party_pincode,
  ]
    .filter(Boolean)
    .join(', ');
  if (partyAddr) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.splitTextToSize(partyAddr, halfW - 6).forEach((l) => billLines.push({ text: l, bold: false }));
  }
  if (invoice.party_gst) {
    billLines.push({ text: `GSTIN: ${invoice.party_gst}`, bold: false });
  }
  const siteMobileLine = [
    invoice.site_id ? `Site No: ${invoice.site_id}` : '',
    invoice.party_mobile ? `Mobile: ${invoice.party_mobile}` : '',
  ]
    .filter(Boolean)
    .join(', ');
  if (siteMobileLine) {
    billLines.push({ text: siteMobileLine, bold: false });
  }

  const shipLines = [];
  if (invoice.party_name) shipLines.push({ text: String(invoice.party_name).toUpperCase(), bold: true });
  const siteAddr = [
    invoice.site_address1,
    invoice.site_address_line2,
    invoice.site_place,
    invoice.site_pincode,
  ]
    .filter(Boolean)
    .join(', ');
  if (siteAddr) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.splitTextToSize(siteAddr, halfW - 6).forEach((l) => shipLines.push({ text: l, bold: false }));
  }
  if (invoice.site_state) {
    const pos = `Place of Supply: ${String(invoice.site_state).toUpperCase()}${siteStateCode ? `(${siteStateCode})` : ''}`;
    shipLines.push({ text: pos, bold: false });
  }
  if (invoice.ship_to_gstin) {
    shipLines.push({ text: `Ship To GSTIN: ${invoice.ship_to_gstin}`, bold: false });
  }

  const maxLines = Math.max(billLines.length, shipLines.length, 3);
  const partyBodyH = Math.max(20, maxLines * 4.2 + 5);
  const partyBodyY = partyStartY + labelRowH;

  doc.setDrawColor(...borderColor);
  doc.rect(margin, partyBodyY, contentWidth, partyBodyH);
  doc.line(margin + halfW, partyBodyY, margin + halfW, partyBodyY + partyBodyH);

  doc.setFontSize(8.2);
  doc.setTextColor(15, 23, 42);
  let by = partyBodyY + 4.8;
  billLines.forEach((line) => {
    doc.setFont('helvetica', line.bold ? 'bold' : 'normal');
    doc.text(line.text, margin + 3, by);
    by += 4.2;
  });

  let sy = partyBodyY + 4.8;
  shipLines.forEach((line) => {
    doc.setFont('helvetica', line.bold ? 'bold' : 'normal');
    doc.text(line.text, margin + halfW + 3, sy);
    sy += 4.2;
  });

  // ==========================================
  // 3. RENTAL ITEMS TABLE (Exact Image 2 columns)
  // ==========================================
  const tableStartY = partyBodyY + partyBodyH;

  const tableHead = [
    ['Rental Item', 'SAC', 'Qty', 'From', 'To', 'Days', 'Rate', 'Amount'],
  ];

  const tableBody = (items || []).map((item) => [
    item.material_name || `Material #${item.material}`,
    '995457',
    String(parseInt(item.qty || 0, 10)),
    formatShortDateDmy(item.from_date),
    formatShortDateDmy(item.to_date),
    String(parseInt(item.days || 0, 10)),
    formatNumber(item.rate),
    formatNumber(item.amount),
  ]);

  autoTable(doc, {
    startY: tableStartY,
    head: tableHead,
    body: tableBody,
    margin: { left: margin, right: margin, bottom: 20 },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.3,
      cellPadding: { top: 2.2, right: 2.5, bottom: 2.2, left: 2.5 },
      lineColor: borderColor,
      lineWidth: 0.3,
      textColor: [15, 23, 42],
      valign: 'middle',
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      lineColor: borderColor,
      lineWidth: 0.35,
    },
    columnStyles: {
      0: { cellWidth: 56, halign: 'left' },
      1: { cellWidth: 18, halign: 'left' },
      2: { cellWidth: 16, halign: 'right' },
      3: { cellWidth: 22, halign: 'left' },
      4: { cellWidth: 22, halign: 'left' },
      5: { cellWidth: 14, halign: 'right' },
      6: { cellWidth: 16, halign: 'right' },
      7: { cellWidth: 22, halign: 'right' },
    },
    didParseCell: (data) => {
      if (data.section === 'head') {
        if ([2, 5, 6, 7].includes(data.column.index)) {
          data.cell.styles.halign = 'right';
        } else {
          data.cell.styles.halign = 'left';
        }
      }
    },
  });

  // ==========================================
  // 4. TOTALS, GST BREAKDOWN & FOOTER SECTION
  // ==========================================
  let currentY = doc.lastAutoTable ? doc.lastAutoTable.finalY : tableStartY + 30;
  const pageHeight = 297;

  const taxableAmount = parseFloat(invoice.taxable_amount || 0);
  const gstPct = parseFloat(invoice.gst_value || 0);
  const totalGst = parseFloat(invoice.total_gst_value || 0);
  const grandTotal = parseFloat(invoice.invoice_total || 0);

  const isSameState =
    company.state &&
    invoice.site_state &&
    String(company.state).trim().toLowerCase() === String(invoice.site_state).trim().toLowerCase();
  const useCgstSgst = Boolean(invoice.SGST_CGST) || (!invoice.IGST && isSameState);

  const taxRows = [
    { label: 'Taxable Amount', value: formatNumber(taxableAmount), bold: false },
  ];

  if (gstPct > 0) {
    if (useCgstSgst) {
      const halfPct = formatPct(gstPct / 2);
      const halfAmt = totalGst / 2;
      taxRows.push({ label: `CGST @ ${halfPct}%`, value: formatNumber(halfAmt), bold: false });
      taxRows.push({ label: `SGST @ ${halfPct}%`, value: formatNumber(halfAmt), bold: false });
    } else if (invoice.IGST) {
      taxRows.push({ label: `IGST @ ${formatPct(gstPct)}%`, value: formatNumber(totalGst), bold: false });
    } else {
      taxRows.push({ label: `GST @ ${formatPct(gstPct)}%`, value: formatNumber(totalGst), bold: false });
    }
  } else {
    taxRows.push({ label: `GST @ 0%`, value: formatNumber(0), bold: false });
  }

  taxRows.push({ label: 'Total GST Value', value: formatNumber(totalGst), bold: false });
  taxRows.push({ label: 'Invoice Total (Rs.)', value: formatNumber(grandTotal), bold: true });

  const wordsText = numberToIndianWords(grandTotal);
  const leftSummaryW = 108;
  const rightSummaryW = contentWidth - leftSummaryW; // 78mm

  const wordsLines = doc.splitTextToSize(wordsText, leftSummaryW - 6);
  const hasBank = Boolean(
    company.name_of_the_bank ||
      company.account_no ||
      company.ifc_code ||
      company.account_name
  );
  const hasQr = Boolean(company.qr_code);
  const hasSignature = Boolean(company.authorized_signature);
  const bankQrNeededH = hasQr ? 26 : hasBank ? 20 : 10;
  const leftNeededH = 12 + wordsLines.length * 4 + bankQrNeededH;
  const rightNeededH = taxRows.length * 6.5;
  const summaryH = Math.max(leftNeededH, rightNeededH);
  const signH = hasSignature ? 28 : 24;

  // Ensure summary & footer fit nicely on the page
  if (currentY + summaryH + signH + 12 > pageHeight) {
    doc.addPage();
    currentY = 14;
  }

  // Draw Left & Right Summary Outer Boxes
  doc.setDrawColor(...borderColor);
  doc.setLineWidth(0.35);
  doc.rect(margin, currentY, leftSummaryW, summaryH);
  doc.rect(margin + leftSummaryW, currentY, rightSummaryW, summaryH);

  // Left Summary: Amount in Words & Bank Details
  let ly = currentY + 5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  doc.text('Amount Chargeable (in words):', margin + 3, ly);
  ly += 4.2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.3);
  doc.setTextColor(15, 23, 42);
  wordsLines.forEach((line) => {
    doc.text(line, margin + 3, ly);
    ly += 4;
  });

  if (hasBank || hasQr) {
    ly += 2;
    const qrBoxSize = 21;
    const qrBoxX = margin + leftSummaryW - qrBoxSize - 4;
    const qrBoxY = currentY + summaryH - qrBoxSize - 5.5;

    if (hasBank) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(71, 85, 105);
      doc.text('Bank Details:', margin + 3, ly);
      ly += 3.8;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(15, 23, 42);
      const bankTextMaxW = hasQr ? leftSummaryW - qrBoxSize - 11 : leftSummaryW - 6;

      if (company.name_of_the_bank) {
        const bankLines = doc.splitTextToSize(`Bank: ${company.name_of_the_bank}`, bankTextMaxW);
        bankLines.forEach((bl) => {
          doc.text(bl, margin + 3, ly);
          ly += 3.6;
        });
      }
      if (company.account_name) {
        const acNameLines = doc.splitTextToSize(`Account Name: ${company.account_name}`, bankTextMaxW);
        acNameLines.forEach((al) => {
          doc.text(al, margin + 3, ly);
          ly += 3.6;
        });
      }
      if (company.account_no || company.ifc_code) {
        const bankRow = [
          company.account_no ? `A/C No: ${company.account_no}` : '',
          company.ifc_code ? `IFSC: ${company.ifc_code}` : '',
        ]
          .filter(Boolean)
          .join(' | ');
        const rowLines = doc.splitTextToSize(bankRow, bankTextMaxW);
        rowLines.forEach((rl) => {
          doc.text(rl, margin + 3, ly);
          ly += 3.5;
        });
      }
    }

    if (hasQr) {
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.25);
      doc.rect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize);
      addContainedPdfImage(
        doc,
        company.qr_code,
        qrBoxX + 0.8,
        qrBoxY + 0.8,
        qrBoxSize - 1.6,
        qrBoxSize - 1.6,
        'center'
      );
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(71, 85, 105);
      doc.text('Scan to Pay', qrBoxX + qrBoxSize / 2, qrBoxY + qrBoxSize + 3.2, { align: 'center' });
    }
  }

  // Right Summary: Tax & Totals Rows
  const rowH = summaryH / taxRows.length;
  taxRows.forEach((row, idx) => {
    const ry = currentY + idx * rowH;
    if (row.bold) {
      doc.setFillColor(241, 245, 249);
      doc.rect(margin + leftSummaryW, ry, rightSummaryW, rowH, 'F');
    }
    if (idx > 0) {
      doc.setDrawColor(...borderColor);
      doc.setLineWidth(0.25);
      doc.line(margin + leftSummaryW, ry, margin + contentWidth, ry);
    }

    doc.setFont('helvetica', row.bold ? 'bold' : 'normal');
    doc.setFontSize(row.bold ? 9 : 8.2);
    doc.setTextColor(15, 23, 42);

    const textY = ry + rowH / 2 + 1.3;
    doc.text(row.label, margin + leftSummaryW + 3, textY);
    doc.setFont('helvetica', 'bold');
    doc.text(row.value, margin + contentWidth - 3, textY, { align: 'right' });
  });

  // Draw Declaration & Signature Footer Box
  const footerY = currentY + summaryH;
  doc.setDrawColor(...borderColor);
  doc.setLineWidth(0.35);
  doc.rect(margin, footerY, leftSummaryW, signH);
  doc.rect(margin + leftSummaryW, footerY, rightSummaryW, signH);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Terms & Declaration:', margin + 3, footerY + 4.8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.text(
    'We declare that this invoice shows the actual price of the rental services described',
    margin + 3,
    footerY + 9
  );
  doc.text('and that all particulars are true and correct.', margin + 3, footerY + 12.8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(15, 23, 42);
  doc.text("Customer's Signature", margin + 3, footerY + signH - 3.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.text(`For ${companyName}`, margin + contentWidth - 3, footerY + 5.5, { align: 'right' });

  if (hasSignature) {
    addContainedPdfImage(
      doc,
      company.authorized_signature,
      margin + contentWidth - 46,
      footerY + 7.2,
      43,
      signH - 13.5,
      'right'
    );
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.text('Authorised Signatory', margin + contentWidth - 3, footerY + signH - 3.5, { align: 'right' });

  return Buffer.from(doc.output('arraybuffer'));
}
