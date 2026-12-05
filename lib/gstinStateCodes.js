/**
 * Centralized GSTIN State Code Mapping & Validation Utilities
 * Landmark Associates - Centering Materials Management
 */

export const GSTIN_STATE_MAP = [
  { name: 'Andaman and Nicobar Islands', code: '35' },
  { name: 'Andhra Pradesh (Before Division)', code: '28' },
  { name: 'Andhra Pradesh (Newly Added)', code: '37' },
  { name: 'Arunachal Pradesh', code: '12' },
  { name: 'Assam', code: '18' },
  { name: 'Bihar', code: '10' },
  { name: 'Centre Jurisdiction', code: '99' },
  { name: 'Chandigarh', code: '04' },
  { name: 'Chhattisgarh', code: '22' },
  { name: 'Dadra and Nagar Haveli and Daman and Diu', code: '26' },
  { name: 'Delhi', code: '07' },
  { name: 'Goa', code: '30' },
  { name: 'Gujarat', code: '24' },
  { name: 'Haryana', code: '06' },
  { name: 'Himachal Pradesh', code: '02' },
  { name: 'Jammu and Kashmir', code: '01' },
  { name: 'Jharkhand', code: '20' },
  { name: 'Karnataka', code: '29' },
  { name: 'Kerala', code: '32' },
  { name: 'Ladakh', code: '38' },
  { name: 'Lakshadweep', code: '31' },
  { name: 'Madhya Pradesh', code: '23' },
  { name: 'Maharashtra', code: '27' },
  { name: 'Manipur', code: '14' },
  { name: 'Meghalaya', code: '17' },
  { name: 'Mizoram', code: '15' },
  { name: 'Nagaland', code: '13' },
  { name: 'Odisha', code: '21' },
  { name: 'Other Territory', code: '97' },
  { name: 'Puducherry', code: '34' },
  { name: 'Punjab', code: '03' },
  { name: 'Rajasthan', code: '08' },
  { name: 'Sikkim', code: '11' },
  { name: 'Tamil Nadu', code: '33' },
  { name: 'Telangana', code: '36' },
  { name: 'Tripura', code: '16' },
  { name: 'Uttar Pradesh', code: '09' },
  { name: 'Uttarakhand', code: '05' },
  { name: 'West Bengal', code: '19' },
];

export const INDIAN_STATES = GSTIN_STATE_MAP.map((item) => item.name);

/**
 * Extracts the first two digits of a GSTIN as a 2-character string.
 * Preserves leading zeros (e.g. '01', '02', '04', '07').
 */
export function extractGstinStateCode(gstin) {
  if (!gstin) return '';
  const clean = String(gstin).trim();
  if (clean.length < 2) return '';
  return clean.slice(0, 2);
}

/**
 * Exact lookup of State object by its exact 2-digit GSTIN prefix.
 * Does not use fuzzy matching.
 */
export function getStateByGstinCode(code) {
  if (!code) return null;
  const cleanCode = String(code).trim();
  if (cleanCode.length !== 2) return null;
  return GSTIN_STATE_MAP.find((item) => item.code === cleanCode) || null;
}

/**
 * Get 2-digit GSTIN state code for a given state name.
 */
export function getGstinCodeByState(stateName) {
  if (!stateName) return null;
  const clean = String(stateName).trim().toLowerCase().replace(/\s+/g, '');
  const matched = GSTIN_STATE_MAP.find(
    (item) => item.name.toLowerCase().replace(/\s+/g, '') === clean
  );
  if (matched) return matched.code;

  // Backward compatibility for legacy "Andhra Pradesh"
  if (clean === 'andhrapradesh') return '37';
  return null;
}

/**
 * Validate GSTIN state code against selected state.
 * Returns: { isValid: boolean, error?: string, matchedState?: object }
 */
export function validateGstinStateCode(gstin, selectedState) {
  // If GSTIN is empty, do not perform GSTIN state-code matching validation.
  if (!gstin || !String(gstin).trim()) {
    return { isValid: true };
  }

  const cleanGstin = String(gstin).trim();
  if (cleanGstin.length < 2) {
    return {
      isValid: false,
      error: 'GSTIN must contain a valid 2-digit state code prefix.',
    };
  }

  const code = extractGstinStateCode(cleanGstin);
  // Ensure the 2 characters are numeric digits
  if (!/^\d{2}$/.test(code)) {
    return {
      isValid: false,
      error: 'GSTIN must start with a valid 2-digit state code.',
    };
  }

  const matchedState = getStateByGstinCode(code);
  if (!matchedState) {
    return {
      isValid: false,
      error: 'Invalid GSTIN state code prefix. Please verify your GSTIN.',
    };
  }

  if (!selectedState || !String(selectedState).trim()) {
    return {
      isValid: false,
      error: 'GSTIN state code does not match the selected state. Please verify your GSTIN or state selection.',
    };
  }

  const cleanSelected = String(selectedState).trim().toLowerCase().replace(/\s+/g, '');
  const cleanMatched = matchedState.name.toLowerCase().replace(/\s+/g, '');

  const isMatch =
    cleanSelected === cleanMatched ||
    (cleanSelected === 'andhrapradesh' && (code === '37' || code === '28'));

  if (!isMatch) {
    return {
      isValid: false,
      error: 'GSTIN state code does not match the selected state. Please verify your GSTIN or state selection.',
    };
  }

  return { isValid: true, matchedState };
}

/**
 * Centralized resolver for state names, preserving backward compatibility.
 */
export function resolveIndianState(raw) {
  if (!raw) return 'Tamil Nadu';
  const clean = String(raw).trim().toLowerCase().replace(/\s+/g, '');
  const matched = GSTIN_STATE_MAP.find(
    (item) =>
      item.name.toLowerCase().replace(/\s+/g, '') === clean ||
      item.code === String(raw).trim()
  );
  if (matched) return matched.name;

  if (clean === 'andhrapradesh') {
    return 'Andhra Pradesh (Newly Added)';
  }

  return String(raw).trim();
}

