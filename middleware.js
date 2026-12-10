import { NextResponse } from 'next/server';
import { jwtVerify } from 'jose';

const JWT_SECRET_STRING = process.env.JWT_SECRET || 'landmark_associates_default_secret_key_change_in_production';
const SECRET_KEY = new TextEncoder().encode(JWT_SECRET_STRING);
const COOKIE_NAME = 'company_session';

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
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('redirect', pathname);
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
      const dashboardUrl = new URL('/dashboard', request.url);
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
      const dashboardUrl = new URL('/dashboard', request.url);
      return NextResponse.redirect(dashboardUrl);
    }
  }

  // Redirect root path to dashboard or login
  if (pathname === '/') {
    const targetUrl = new URL(isAuthenticated ? '/dashboard' : '/login', request.url);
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
