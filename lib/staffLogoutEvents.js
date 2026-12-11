const GLOBAL_SUBSCRIBERS_KEY = '__staffLogoutSubscribers';

function getSubscribersMap() {
  if (!globalThis[GLOBAL_SUBSCRIBERS_KEY]) {
    globalThis[GLOBAL_SUBSCRIBERS_KEY] = new Map();
  }
  return globalThis[GLOBAL_SUBSCRIBERS_KEY];
}

/**
 * Subscribe an active SSE staff connection for a specific company.
 * Returns an unsubscribe cleanup callback.
 */
export function addStaffSubscriber(companyId, listener) {
  const key = Number(companyId);
  const map = getSubscribersMap();
  if (!map.has(key)) {
    map.set(key, new Set());
  }
  const set = map.get(key);
  set.add(listener);

  return () => {
    set.delete(listener);
    if (set.size === 0) {
      map.delete(key);
    }
  };
}

/**
 * Emit a force-logout event to all connected staff SSE streams for a company.
 * Returns the number of connected streams notified.
 */
export function emitAllStaffLogout(companyId, payload = {}) {
  const key = Number(companyId);
  const map = getSubscribersMap();
  const set = map.get(key);
  if (!set || set.size === 0) {
    return 0;
  }

  let delivered = 0;
  for (const listener of Array.from(set)) {
    try {
      listener(payload);
      delivered += 1;
    } catch {
      set.delete(listener);
    }
  }
  return delivered;
}
