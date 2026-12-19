import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';

const COOKIE_NAME = 'company_session';
const JWT_SECRET_STRING = process.env.JWT_SECRET || 'landmark_associates_default_secret_key_change_in_production';
const SECRET_KEY = new TextEncoder().encode(JWT_SECRET_STRING);

/**
 * Sign a new JWT token for a company session
 * @param {object} payload - Company payload (id, company_name, email, phone, status)
 * @returns {Promise<string>}
 */
export async function signSessionToken(payload) {
  return await new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(SECRET_KEY);
}

/**
 * Verify a JWT session token
 * @param {string} token
 * @returns {Promise<object|null>}
 */
export async function verifySessionToken(token) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, SECRET_KEY);
    return payload;
  } catch (error) {
    return null;
  }
}

/**
 * Get current session user from Next.js server headers/cookies
 * @returns {Promise<object|null>}
 */
export async function getCurrentCompany() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(COOKIE_NAME)?.value;
    if (!token) return null;
    return await verifySessionToken(token);
  } catch (error) {
    return null;
  }
}

/**
 * Set session cookie in response headers or Next.js cookies store
 * @param {string} token
 * @param {object} [cookieStore]
 */
export function getSessionCookieOptions({ request }) {
  const forwardedProto = request.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
    .toLowerCase();
  const isHttps = forwardedProto
    ? forwardedProto === 'https'
    : new URL(request.url).protocol === 'https:';
  return {
    name: COOKIE_NAME,
    httpOnly: true,
    secure: isHttps,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 7, // 7 days in seconds
  };
}

export { COOKIE_NAME };
