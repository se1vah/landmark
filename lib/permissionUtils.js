export const FULL_PERMISSIONS = Object.freeze({
  create_access: true,
  edit_access: true,
  delete_access: true,
  canCreate: true,
  canEdit: true,
  canDelete: true,
  isCompanyAdmin: true,
});

export const DENIED_PERMISSIONS = Object.freeze({
  create_access: false,
  edit_access: false,
  delete_access: false,
  canCreate: false,
  canEdit: false,
  canDelete: false,
  isCompanyAdmin: false,
});

/**
 * Convert MySQL BOOLEAN / TINYINT(1) / nullable value strictly to boolean.
 * NULL, undefined, 0, '0', false => false (denied).
 * true, 1, '1' => true (allowed).
 */
export function toPermissionBool(value) {
  return value === true || value === 1 || value === '1';
}

/**
 * Build a normalized permission state object used across backend responses and React UI.
 * Company Admin always receives full Create, Edit, and Delete access.
 */
export function buildPermissionState(record = null, isCompanyAdmin = false) {
  if (isCompanyAdmin) {
    return { ...FULL_PERMISSIONS };
  }

  const create_access = toPermissionBool(record?.create_access);
  const edit_access = toPermissionBool(record?.edit_access);
  const delete_access = toPermissionBool(record?.delete_access);

  return {
    create_access,
    edit_access,
    delete_access,
    canCreate: create_access,
    canEdit: edit_access,
    canDelete: delete_access,
    isCompanyAdmin: false,
  };
}
