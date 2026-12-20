import { NextResponse } from 'next/server';
import { jwtVerify } from 'jose';

const JWT_SECRET_STRING = process.env.JWT_SECRET || 'landmark_associates_default_secret_key_change_in_production';
const SECRET_KEY = new TextEncoder().encode(JWT_SECRET_STRING);
const COOKIE_NAME = 'company_session';
const CONFIGURED_PUBLIC_ORIGIN = process.env.APP_PUBLIC_URL
  ? new URL(process.env.APP_PUBLIC_URL).origin
  : null;

/**
 * Resolve the origin for redirects:
 * 1. Explicit APP_PUBLIC_URL env var if configured.
 * 2. Reverse-proxy / Host headers from the incoming request.
 * 3. Fallback to request.nextUrl.origin.
 */
function getRequestOrigin(request) {
  if (CONFIGURED_PUBLIC_ORIGIN) {
    return CONFIGURED_PUBLIC_ORIGIN;
  }

  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || request.headers.get('host')?.trim();
  if (host) {
    const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
    const proto = forwardedProto || request.nextUrl.protocol.replace(/:$/, '') || 'http';
    return `${proto}://${host}`;
  }

  return request.nextUrl.origin;
}

/**
 * Build a redirect URL anchored to the active request origin (or APP_PUBLIC_URL if set).
 * Preserves any provided query parameters.
 */
function buildPublicUrl(request, path, queryParams) {
  const url = new URL(path, getRequestOrigin(request));
  if (queryParams) {
    for (const [key, value] of Object.entries(queryParams)) {
      if (value !== undefined && value !== null) {
        url.searchParams.set(key, value);
      }
    }
  }
  return url;
}

export async function middleware(request) {
  const { pathname } = request.nextUrl;
  const token = request.cookies.get(COOKIE_NAME)?.value;

  let isAuthenticated = false;
  let userType = 'company';
  if (token) {
    try {
      const { payload } = await jwtVerify(token, SECRET_KEY);
      if (payload && payload.id && payload.status === 'Active') {
        isAuthenticated = true;
        userType = payload.type || 'company';
      }
    } catch (err) {
      isAuthenticated = false;
    }
  }

  // Protect authenticated routes
  if (
    pathname.startsWith('/dashboard') ||
    pathname.startsWith('/parties') ||
    pathname.startsWith('/sites') ||
    pathname.startsWith('/vendors') ||
    pathname.startsWith('/materials') ||
    pathname.startsWith('/quotation') ||
    pathname.startsWith('/challan') ||
    pathname.startsWith('/invoices') ||
    pathname.startsWith('/payments') ||
    pathname.startsWith('/stock-information') ||
    pathname.startsWith('/inventory') ||
    pathname.startsWith('/user-management') ||
    pathname.startsWith('/activity-history') ||
    pathname.startsWith('/users-management') ||
    pathname.startsWith('/users') ||
    pathname.startsWith('/profile-settings') ||
    pathname.startsWith('/more-settings')
  ) {
    if (!isAuthenticated) {
      const loginUrl = buildPublicUrl(request, '/login', { redirect: pathname });
      const response = NextResponse.redirect(loginUrl);
      // Clean up invalid cookie if any
      if (token && !isAuthenticated) {
        response.cookies.delete(COOKIE_NAME);
      }
      return response;
    }
  }

  // Restrict User Management routes to company accounts only (hide for staff and other types)
  if (
    pathname.startsWith('/user-management') ||
    pathname.startsWith('/activity-history') ||
    pathname.startsWith('/users-management') ||
    pathname.startsWith('/users')
  ) {
    if (isAuthenticated && userType !== 'company') {
      const dashboardUrl = buildPublicUrl(request, '/dashboard');
      return NextResponse.redirect(dashboardUrl);
    }
  }

  // Redirect logged-in users away from auth pages
  if (pathname === '/login' || pathname === '/register') {
    // If arriving with a reason, logout, or force flag, allow accessing the page and clear cookie
    if (
      request.nextUrl.searchParams.has('reason') ||
      request.nextUrl.searchParams.has('logout') ||
      request.nextUrl.searchParams.has('force')
    ) {
      const response = NextResponse.next();
      if (token) {
        response.cookies.delete(COOKIE_NAME);
      }
      return response;
    }

    if (isAuthenticated) {
      const dashboardUrl = buildPublicUrl(request, '/dashboard');
      return NextResponse.redirect(dashboardUrl);
    }
  }

  // Redirect root path to dashboard or login
  if (pathname === '/') {
    const targetUrl = buildPublicUrl(request, isAuthenticated ? '/dashboard' : '/login');
    return NextResponse.redirect(targetUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/',
    '/dashboard/:path*',
    '/parties/:path*',
    '/sites/:path*',
    '/vendors/:path*',
    '/materials/:path*',
    '/quotation/:path*',
    '/challan/:path*',
    '/invoices/:path*',
    '/payments/:path*',
    '/stock-information/:path*',
    '/inventory/:path*',
    '/user-management/:path*',
    '/activity-history/:path*',
    '/users-management/:path*',
    '/users/:path*',
    '/profile-settings/:path*',
    '/more-settings/:path*',
    '/login',
    '/register',
  ],
};
