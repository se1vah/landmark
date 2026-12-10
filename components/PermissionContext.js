'use client';

import { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { DENIED_PERMISSIONS, FULL_PERMISSIONS, buildPermissionState } from '@/lib/permissionUtils';

const PermissionContext = createContext({
  ...DENIED_PERMISSIONS,
  refreshPermissions: async () => {},
});

export function PermissionProvider({ initialPermissions = null, children }) {
  const [permissions, setPermissions] = useState(() =>
    initialPermissions ? { ...DENIED_PERMISSIONS, ...initialPermissions } : { ...DENIED_PERMISSIONS }
  );

  useEffect(() => {
    if (initialPermissions) {
      setPermissions({ ...DENIED_PERMISSIONS, ...initialPermissions });
    }
  }, [
    initialPermissions?.create_access,
    initialPermissions?.edit_access,
    initialPermissions?.delete_access,
    initialPermissions?.isCompanyAdmin,
  ]);

  const refreshPermissions = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data.success) {
        if (data.type === 'company') {
          setPermissions({ ...FULL_PERMISSIONS });
        } else {
          setPermissions(buildPermissionState(data.permissions || data.user, false));
        }
      }
    } catch (err) {
      console.error('Failed to refresh permissions:', err);
    }
  }, []);

  const value = useMemo(
    () => ({
      ...permissions,
      refreshPermissions,
    }),
    [permissions, refreshPermissions]
  );

  return (
    <PermissionContext.Provider value={value}>
      {children}
    </PermissionContext.Provider>
  );
}

export function usePermissions() {
  return useContext(PermissionContext);
}
