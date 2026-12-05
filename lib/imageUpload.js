/**
 * Client-side Image Optimization & Centralized Company Logo Cache Utilities
 * Supports PNG, JPG, JPEG, and WEBP conversion to Base64 Data URLs.
 */

export const ACCEPTED_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
];

export const MAX_RAW_FILE_BYTES = 10 * 1024 * 1024; // 10 MB input limit before resize
export const MAX_ENCODED_DATA_URL_BYTES = 4.5 * 1024 * 1024; // Fits safely under 5 MB API cap

export const COMPANY_LOGO_UPDATED_EVENT = 'company-logo-updated';

/**
 * Validates file extension/MIME type for PNG, JPG, JPEG, WEBP.
 */
export function isSupportedImageFile(file) {
  if (!file) return false;
  const type = String(file.type || '').toLowerCase();
  if (ACCEPTED_IMAGE_MIME_TYPES.includes(type)) return true;
  const name = String(file.name || '').toLowerCase();
  return /\.(png|jpe?g|webp)$/.test(name);
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Invalid or corrupted image file.'));
    img.src = src;
  });
}

/**
 * Resizes and optimizes an uploaded image into a crisp Base64 Data URL.
 * Preserves aspect ratio, transparency (for PNG/WEBP), and sharp edges for QR codes/signatures.
 */
export async function optimizeImageToDataUrl(
  file,
  { maxDimension = 800, quality = 0.9, preserveSharpness = false } = {}
) {
  if (!isSupportedImageFile(file)) {
    throw new Error('Unsupported format. Please upload a PNG, JPG, JPEG, or WEBP image.');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('Image file is too large. Please select an image under 10 MB.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(rawDataUrl);

  const origW = img.naturalWidth || img.width || 1;
  const origH = img.naturalHeight || img.height || 1;
  const needsResize = origW > maxDimension || origH > maxDimension;

  // Normalize MIME to png / jpeg / webp
  const rawMime = String(file.type || '').toLowerCase();
  let targetMime = 'image/png';
  if (rawMime === 'image/jpeg' || rawMime === 'image/jpg') {
    targetMime = preserveSharpness ? 'image/png' : 'image/jpeg';
  } else if (rawMime === 'image/webp') {
    targetMime = 'image/webp';
  }

  if (!needsResize && rawDataUrl.length <= MAX_ENCODED_DATA_URL_BYTES && rawMime !== '') {
    // Already compact and within target bounds; keep exact pixel sharpness
    return rawDataUrl;
  }

  const scale = needsResize ? Math.min(maxDimension / origW, maxDimension / origH) : 1;
  const targetW = Math.max(1, Math.round(origW * scale));
  const targetH = Math.max(1, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return rawDataUrl;
  }

  if (targetMime === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
  }
  ctx.imageSmoothingEnabled = !preserveSharpness;
  if (!preserveSharpness) {
    ctx.imageSmoothingQuality = 'high';
  }
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let optimizedUrl =
    targetMime === 'image/png'
      ? canvas.toDataURL('image/png')
      : canvas.toDataURL(targetMime, quality);

  // If PNG output grew large and didn't strictly require lossless transparency, fallback to high-quality WEBP/JPEG
  if (optimizedUrl.length > MAX_ENCODED_DATA_URL_BYTES && targetMime === 'image/png') {
    const webpUrl = canvas.toDataURL('image/webp', 0.9);
    if (webpUrl.startsWith('data:image/webp') && webpUrl.length < optimizedUrl.length) {
      optimizedUrl = webpUrl;
    }
  }

  // Prefer smaller original if no resize was needed
  if (!needsResize && rawDataUrl.length < optimizedUrl.length) {
    optimizedUrl = rawDataUrl;
  }

  if (optimizedUrl.length > MAX_ENCODED_DATA_URL_BYTES) {
    throw new Error('Optimized image still exceeds the 4.5 MB limit. Please choose a smaller image.');
  }

  return optimizedUrl;
}

/**
 * Centralized browser cache & broadcast helpers for Company Logo.
 */
export function getCachedCompanyLogo() {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem('company_logo') || null;
  } catch {
    return null;
  }
}

export function setCachedCompanyLogo(logoDataUrl, { broadcast = true } = {}) {
  if (typeof window === 'undefined') return;
  try {
    if (logoDataUrl) {
      localStorage.setItem('company_logo', logoDataUrl);
    } else {
      localStorage.removeItem('company_logo');
    }
  } catch {
    // Ignore localStorage quota exceeded errors; server/API remains authoritative
  }

  if (broadcast) {
    window.dispatchEvent(
      new CustomEvent(COMPANY_LOGO_UPDATED_EVENT, {
        detail: { company_logo: logoDataUrl || null },
      })
    );
  }
}
