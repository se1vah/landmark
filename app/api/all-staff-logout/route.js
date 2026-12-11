import { NextResponse } from 'next/server';
import { getCurrentCompany } from '@/lib/auth';
import {
  addStaffSubscriber,
  emitAllStaffLogout,
  getCompanyStaffLogoutVersion,
  incrementCompanyStaffLogoutVersion,
} from '@/lib/staffLogoutEvents';

export const dynamic = 'force-dynamic';

/**
 * GET /api/all-staff-logout
 * Opens a Server-Sent Events (SSE) stream for logged-in staff users
 * so they receive real-time forced logout events from their company admin
 * across both same-server memory and shared-database multi-system sessions.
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

  const tokenLogoutVersion = Number(sessionUser.staffLogoutVersion || 0);
  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      let sentLogout = false;
      let checkingDb = false;

      const safeEnqueue = (chunk) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };

      const sendLogoutEvent = (payload) => {
        if (sentLogout || closed) return;
        sentLogout = true;
        const data = JSON.stringify({
          reason: payload?.reason || 'all_staff_logout',
          logoutVersion: payload?.logoutVersion ?? null,
          timestamp: payload?.timestamp || Date.now(),
        });
        safeEnqueue(`event: force-logout\ndata: ${data}\n\n`);
      };

      const checkPersistedLogout = async () => {
        if (closed || sentLogout || checkingDb) return;
        checkingDb = true;
        try {
          const latestVersion = await getCompanyStaffLogoutVersion(companyId);
          if (latestVersion > tokenLogoutVersion) {
            sendLogoutEvent({
              reason: 'all_staff_logout',
              logoutVersion: latestVersion,
              timestamp: Date.now(),
            });
          }
        } catch {
          // Ignore transient DB check errors during SSE polling
        } finally {
          checkingDb = false;
        }
      };

      const unsubscribe = addStaffSubscriber(companyId, sendLogoutEvent);

      // Initial SSE retry + 2KB flush padding so proxies/browsers deliver events immediately
      safeEnqueue(`retry: 2000\n:${' '.repeat(2048)}\n\n`);

      // Check immediately on stream open in case logout happened before/during reconnect
      checkPersistedLogout();

      // Sync across separate machines / processes every 2 seconds via shared DB
      const dbSyncTimer = setInterval(checkPersistedLogout, 2000);

      const keepAliveTimer = setInterval(() => {
        safeEnqueue(`: keepalive\n\n`);
      }, 15000);

      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(dbSyncTimer);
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
      'Content-Encoding': 'none',
      'X-Accel-Buffering': 'no',
    },
  });
}

/**
 * POST /api/all-staff-logout
 * Emits a company-scoped SSE force-logout event to all connected staff browsers
 * and persists the incremented logout version in MySQL so all systems/processes enforce it.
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

    const logoutVersion = await incrementCompanyStaffLogoutVersion(companyId);

    const notifiedSessions = emitAllStaffLogout(companyId, {
      reason: 'all_staff_logout',
      logoutVersion,
      issuedBy: sessionUser.id,
      timestamp: Date.now(),
    });

    return NextResponse.json(
      {
        success: true,
        message: 'All connected staff users have been logged out.',
        notifiedSessions,
        logoutVersion,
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
