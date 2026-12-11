import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import { addStaffSubscriber, emitAllStaffLogout } from '@/lib/staffLogoutEvents';

export const dynamic = 'force-dynamic';

/**
 * GET /api/all-staff-logout
 * Opens a Server-Sent Events (SSE) stream for logged-in staff users
 * so they receive real-time forced logout events from their company admin.
 */
export async function GET(request) {
  const sessionUser = await getCurrentCompany();
  if (!sessionUser || !sessionUser.id) {
    return NextResponse.json(
      { success: false, code: 'UNAUTHORIZED', message: 'Authentication required.' },
      { status: 401 }
    );
  }

  if (sessionUser.type !== 'staff') {
    return NextResponse.json(
      { success: false, code: 'FORBIDDEN', message: 'SSE logout stream is only for staff sessions.' },
      { status: 403 }
    );
  }

  const companyId = Number(sessionUser.company_id || sessionUser.companyId);
  if (!companyId || isNaN(companyId)) {
    return NextResponse.json(
      { success: false, code: 'FORBIDDEN', message: 'Unable to determine company context.' },
      { status: 403 }
    );
  }

  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;

      const safeEnqueue = (chunk) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };

      const sendLogoutEvent = (payload) => {
        const data = JSON.stringify({
          reason: payload?.reason || 'all_staff_logout',
          timestamp: payload?.timestamp || Date.now(),
        });
        safeEnqueue(`event: force-logout\ndata: ${data}\n\n`);
      };

      const unsubscribe = addStaffSubscriber(companyId, sendLogoutEvent);

      // Initial SSE retry + connection comment
      safeEnqueue(`retry: 3000\n: connected\n\n`);

      const keepAliveTimer = setInterval(() => {
        safeEnqueue(`: keepalive\n\n`);
      }, 25000);

      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(keepAliveTimer);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // Stream may already be closed
        }
      };

      if (request?.signal) {
        request.signal.addEventListener('abort', cleanup, { once: true });
      }
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}

/**
 * POST /api/all-staff-logout
 * Emits a company-scoped SSE force-logout event to all connected staff browsers.
 * Restricted exclusively to Company Admin accounts.
 */
export async function POST() {
  try {
    const sessionUser = await getCurrentCompany();
    if (!sessionUser || !sessionUser.id) {
      return NextResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: 'You must be logged in to perform this action.' },
        { status: 401 }
      );
    }

    if (sessionUser.type === 'staff' || (sessionUser.type && sessionUser.type !== 'company')) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', message: 'Only company administrators can log out all staff users.' },
        { status: 403 }
      );
    }

    const companyId = Number(sessionUser.company_id || sessionUser.companyId || sessionUser.id);
    if (!companyId || isNaN(companyId)) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', message: 'Unable to determine company context.' },
        { status: 403 }
      );
    }

    const notifiedSessions = emitAllStaffLogout(companyId, {
      reason: 'all_staff_logout',
      issuedBy: sessionUser.id,
      timestamp: Date.now(),
    });

    return NextResponse.json(
      {
        success: true,
        message: 'All connected staff users have been logged out.',
        notifiedSessions,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('POST /api/all-staff-logout error:', error);
    return NextResponse.json(
      { success: false, code: 'SERVER_ERROR', message: 'Failed to emit all staff logout event.' },
      { status: 500 }
    );
  }
}
