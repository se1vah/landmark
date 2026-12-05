import { NextResponse } from 'next/server';
import { COOKIE_NAME } from '@/lib/auth';

export async function GET(request) {
  const loginUrl = new URL('/login', request.url);
  const reason = request.nextUrl.searchParams.get('reason');
  if (reason) {
    loginUrl.searchParams.set('reason', reason);
  }
  const response = NextResponse.redirect(loginUrl);

  response.cookies.set({
    name: COOKIE_NAME,
    value: '',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  });

  return response;
}

export async function POST() {
  const response = NextResponse.json(
    { success: true, message: 'Logged out successfully.' },
    { status: 200 }
  );

  response.cookies.set({
    name: COOKIE_NAME,
    value: '',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  });

  return response;
}
