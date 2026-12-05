'use client';

import { getGstinCodeByState } from '@/lib/gstinStateCodes';
import CompanyLogo from '@/components/CompanyLogo';
import {
  formatInvoiceNo,
  formatShortDateDmy,
  formatSlashDateDmy,
  numberToIndianWords,
} from '@/lib/invoices';

function formatMoney(val) {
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
 * Corporate A4 Tax Invoice View / Print Layout
 * Closely follows the attached Tax Invoice reference design.
 */
export default function TaxInvoicePreview({ invoice, items = [], company = {} }) {
  if (!invoice) return null;

  const invoiceNo = invoice.invoice_no || formatInvoiceNo(invoice.id);
  const companyName = (company?.company_name || 'LAND MARK ASSOCIATES').toUpperCase();
  const companyStateCode = getGstinCodeByState(company?.state);
  const partyStateCode = getGstinCodeByState(invoice.party_state);
  const siteStateCode = getGstinCodeByState(invoice.site_state);

  const companyAddr = [
    company?.address_line1,
    company?.address_line2,
    company?.city,
    company?.state ? String(company.state).toUpperCase() : '',
    companyStateCode || '',
    company?.pincode,
  ]
    .filter(Boolean)
    .join(', ');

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

  const siteAddr = [
    invoice.site_address1,
    invoice.site_address_line2,
    invoice.site_place,
    invoice.site_pincode,
  ]
    .filter(Boolean)
    .join(', ');

  const taxableAmount = parseFloat(invoice.taxable_amount || 0);
  const gstPct = parseFloat(invoice.gst_value || 0);
  const totalGst = parseFloat(invoice.total_gst_value || 0);
  const grandTotal = parseFloat(invoice.invoice_total || 0);

  const isSameState =
    company?.state &&
    invoice.site_state &&
    String(company.state).trim().toLowerCase() === String(invoice.site_state).trim().toLowerCase();
  const useCgstSgst = Boolean(invoice.SGST_CGST) || (!invoice.IGST && isSameState);

  const hasBank = Boolean(
    company?.name_of_the_bank ||
      company?.account_no ||
      company?.ifc_code ||
      company?.account_name
  );
  const hasQrCode = Boolean(company?.qr_code);
  const hasSignature = Boolean(company?.authorized_signature);

  return (
    <div className="tax-invoice-sheet" id="printable-tax-invoice">
      {/* 1. HEADER BOX */}
      <div className="tax-inv-header-box">
        <div className="tax-inv-company-block">
          <div className="tax-inv-logo-circle">
            <CompanyLogo
              logo={company?.company_logo}
              companyName={companyName}
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
              fallback={
                <svg width="36" height="36" viewBox="0 0 40 40" fill="none" aria-hidden="true">
                  <circle cx="20" cy="20" r="19" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth="1" />
                  <rect x="10" y="16" width="5" height="13" fill="#0f172a" />
                  <rect x="16.5" y="10" width="7" height="19" fill="#0f172a" />
                  <rect x="25" y="14" width="5" height="15" fill="#0f172a" />
                  <path d="M8 30 C15 27, 25 27, 32 30" stroke="#0f172a" strokeWidth="1.5" fill="none" />
                </svg>
              }
            />
          </div>
          <div className="tax-inv-company-info">
            <div className="tax-inv-company-name">{companyName}</div>
            {companyAddr && <div className="tax-inv-company-addr">{companyAddr}</div>}
            {company?.gstin && <div className="tax-inv-company-gst">GSTIN: {company.gstin}</div>}
            {(company?.phone || company?.email) && (
              <div className="tax-inv-company-contact">
                {[company?.phone ? `Ph: ${company.phone}` : '', company?.email ? `Email: ${company.email}` : '']
                  .filter(Boolean)
                  .join('  |  ')}
              </div>
            )}
          </div>
        </div>

        <div className="tax-inv-meta-block">
          <div className="tax-inv-title">TAX INVOICE</div>
          <div className="tax-inv-meta-line">
            Date: {formatSlashDateDmy(invoice.invoice_date)}
          </div>
          <div className="tax-inv-meta-no">INVOICE NO: {invoiceNo}</div>
          <div className="tax-inv-meta-period">
            Period: {formatShortDateDmy(invoice.from_date)} to {formatShortDateDmy(invoice.to_date)}
          </div>
        </div>
      </div>

      {/* 2. BILL TO / SHIP TO */}
      <div className="tax-inv-party-grid">
        <div className="tax-inv-party-col tax-inv-party-left">
          <div className="tax-inv-party-heading">Bill To</div>
          <div className="tax-inv-party-body">
            <div className="tax-inv-party-name">{(invoice.party_name || '').toUpperCase()}</div>
            {partyAddr && <div className="tax-inv-party-line">{partyAddr}</div>}
            {invoice.party_gst && <div className="tax-inv-party-line">GSTIN: {invoice.party_gst}</div>}
            {(invoice.site_id || invoice.party_mobile) && (
              <div className="tax-inv-party-line">
                {[
                  invoice.site_id ? `Site No: ${invoice.site_id}` : '',
                  invoice.party_mobile ? `Mobile: ${invoice.party_mobile}` : '',
                ]
                  .filter(Boolean)
                  .join(', ')}
              </div>
            )}
          </div>
        </div>

        <div className="tax-inv-party-col">
          <div className="tax-inv-party-heading">Ship To</div>
          <div className="tax-inv-party-body">
            <div className="tax-inv-party-name">{(invoice.party_name || '').toUpperCase()}</div>
            {siteAddr && <div className="tax-inv-party-line">{siteAddr}</div>}
            {invoice.site_state && (
              <div className="tax-inv-party-line">
                Place of Supply: {String(invoice.site_state).toUpperCase()}
                {siteStateCode ? `(${siteStateCode})` : ''}
              </div>
            )}
            {invoice.ship_to_gstin && (
              <div className="tax-inv-party-line">Ship To GSTIN: {invoice.ship_to_gstin}</div>
            )}
          </div>
        </div>
      </div>

      {/* 3. RENTAL ITEMS TABLE */}
      <table className="tax-inv-items-table">
        <thead>
          <tr>
            <th style={{ textAlign: 'left', width: '28%' }}>Rental Item</th>
            <th style={{ textAlign: 'left', width: '10%' }}>SAC</th>
            <th style={{ textAlign: 'right', width: '8%' }}>Qty</th>
            <th style={{ textAlign: 'left', width: '12%' }}>From</th>
            <th style={{ textAlign: 'left', width: '12%' }}>To</th>
            <th style={{ textAlign: 'right', width: '8%' }}>Days</th>
            <th style={{ textAlign: 'right', width: '10%' }}>Rate</th>
            <th style={{ textAlign: 'right', width: '12%' }}>Amount</th>
          </tr>
        </thead>
        <tbody>
          {items.length > 0 ? (
            items.map((item, idx) => (
              <tr key={item.id || `${item.material}-${item.from_date}-${idx}`}>
                <td style={{ textAlign: 'left' }}>{item.material_name || `Material #${item.material}`}</td>
                <td style={{ textAlign: 'left' }}>995457</td>
                <td style={{ textAlign: 'right' }}>{parseInt(item.qty || 0, 10)}</td>
                <td style={{ textAlign: 'left', whiteSpace: 'nowrap' }}>{formatShortDateDmy(item.from_date)}</td>
                <td style={{ textAlign: 'left', whiteSpace: 'nowrap' }}>{formatShortDateDmy(item.to_date)}</td>
                <td style={{ textAlign: 'right' }}>{parseInt(item.days || 0, 10)}</td>
                <td style={{ textAlign: 'right' }}>{formatMoney(item.rate)}</td>
                <td style={{ textAlign: 'right' }}>{formatMoney(item.amount)}</td>
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={8} style={{ textAlign: 'center', padding: '16px', color: '#64748b' }}>
                No rental items recorded.
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {/* 4. SUMMARY & TAX CALCULATION SECTION */}
      <div className="tax-inv-summary-grid">
        <div className="tax-inv-summary-left">
          <div className="tax-inv-words-block">
            <div className="tax-inv-sub-label">Amount Chargeable (in words):</div>
            <div className="tax-inv-words-val">{numberToIndianWords(grandTotal)}</div>
          </div>

          {(hasBank || hasQrCode) && (
            <div className="tax-inv-bank-qr-row">
              {hasBank && (
                <div className="tax-inv-bank-block">
                  <div className="tax-inv-sub-label">Company&apos;s Bank Details:</div>
                  {company?.name_of_the_bank && (
                    <div>Bank: {company.name_of_the_bank}</div>
                  )}
                  {company?.account_name && <div>Account Name: {company.account_name}</div>}
                  {(company?.account_no || company?.ifc_code) && (
                    <div>
                      {[
                        company?.account_no ? `A/C No: ${company.account_no}` : '',
                        company?.ifc_code ? `IFSC: ${company.ifc_code}` : '',
                      ]
                        .filter(Boolean)
                        .join('  |  ')}
                    </div>
                  )}
                </div>
              )}

              {hasQrCode && (
                <div className="tax-inv-qr-box">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={company.qr_code}
                    alt="Payment QR Code"
                    className="tax-inv-qr-img"
                  />
                  <span className="tax-inv-qr-caption">Scan to Pay</span>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="tax-inv-summary-right">
          <div className="tax-inv-total-row">
            <span>Taxable Amount</span>
            <strong>₹ {formatMoney(taxableAmount)}</strong>
          </div>

          {gstPct > 0 ? (
            useCgstSgst ? (
              <>
                <div className="tax-inv-total-row">
                  <span>CGST @ {formatPct(gstPct / 2)}%</span>
                  <strong>₹ {formatMoney(totalGst / 2)}</strong>
                </div>
                <div className="tax-inv-total-row">
                  <span>SGST @ {formatPct(gstPct / 2)}%</span>
                  <strong>₹ {formatMoney(totalGst / 2)}</strong>
                </div>
              </>
            ) : invoice.IGST ? (
              <div className="tax-inv-total-row">
                <span>IGST @ {formatPct(gstPct)}%</span>
                <strong>₹ {formatMoney(totalGst)}</strong>
              </div>
            ) : (
              <div className="tax-inv-total-row">
                <span>GST @ {formatPct(gstPct)}%</span>
                <strong>₹ {formatMoney(totalGst)}</strong>
              </div>
            )
          ) : (
            <div className="tax-inv-total-row">
              <span>GST @ 0%</span>
              <strong>₹ 0.00</strong>
            </div>
          )}

          <div className="tax-inv-total-row">
            <span>Total GST Value</span>
            <strong>₹ {formatMoney(totalGst)}</strong>
          </div>

          <div className="tax-inv-total-row tax-inv-grand-total">
            <span>Invoice Total</span>
            <strong>₹ {formatMoney(grandTotal)}</strong>
          </div>
        </div>
      </div>

      {/* 5. FOOTER DECLARATION & SIGNATURE */}
      <div className="tax-inv-footer-grid">
        <div className="tax-inv-footer-left">
          <div className="tax-inv-decl-title">Terms &amp; Declaration:</div>
          <div className="tax-inv-decl-text">
            We declare that this invoice shows the actual price of the rental services described
            and that all particulars are true and correct.
          </div>
          <div className="tax-inv-sign-label" style={{ marginTop: 18 }}>
            Customer&apos;s Signature
          </div>
        </div>

        <div className="tax-inv-footer-right">
          <div className="tax-inv-for-company">For {companyName}</div>
          {hasSignature && (
            <div className="tax-inv-signature-wrap">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={company.authorized_signature}
                alt="Authorized Signature"
                className="tax-inv-signature-img"
              />
            </div>
          )}
          <div className="tax-inv-sign-label">Authorised Signatory</div>
        </div>
      </div>
    </div>
  );
}
