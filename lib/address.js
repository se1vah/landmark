/**
 * Formats a Party or Site address record into:
 * "Address Line 1, Address Line 2, Place, State - Pincode"
 * Omits null/empty parts cleanly without extra commas or separators.
 */
export function formatFullAddress(record) {
  if (!record) return '';

  const addr1 = String(record.address_line1 ?? record.site_address1 ?? '').trim();
  const addr2 = String(record.address_line2 ?? record.site_address_line2 ?? '').trim();
  const place = String(record.place ?? record.site_place ?? '').trim();
  const state = String(record.state ?? record.site_state ?? '').trim();
  const pincode = String(record.pincode ?? record.site_pincode ?? '').trim();

  let statePin = '';
  if (state && pincode) {
    statePin = `${state} - ${pincode}`;
  } else if (state) {
    statePin = state;
  } else if (pincode) {
    statePin = pincode;
  }

  const parts = [];
  if (addr1) parts.push(addr1);
  if (addr2) parts.push(addr2);
  if (place) parts.push(place);
  if (statePin) parts.push(statePin);

  return parts.join(', ');
}
