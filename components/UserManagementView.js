'use client';

import { useState, useEffect, useMemo } from 'react';
import ToastNotification from '@/components/ToastNotification';
import { toPermissionBool } from '@/lib/permissionUtils';
import TablePaginationBar from '@/components/TablePaginationBar';

export default function UserManagementView() {
  // State: Data
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // State: Notifications
  const [notification, setNotification] = useState(null); // { type: 'success' | 'error', message: string }

  // State: Modals
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isRolesModalOpen, setIsRolesModalOpen] = useState(false);

  // State: Active Item
  const [selectedUser, setSelectedUser] = useState(null);
  const [selectedRole, setSelectedRole] = useState(null);

  // State: Forms
  const [createForm, setCreateForm] = useState({
    name: '',
    contact: '',
    email: '',
    password: '',
    user_role_type_id: '',
    status: 'Active',
    create_access: false,
    edit_access: false,
    delete_access: false,
  });
  const [createErrors, setCreateErrors] = useState({});
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [showCreatePassword, setShowCreatePassword] = useState(false);

  const [editForm, setEditForm] = useState({
    name: '',
    contact: '',
    email: '',
    password: '',
    user_role_type_id: '',
    status: 'Active',
    create_access: false,
    edit_access: false,
    delete_access: false,
  });
  const [editErrors, setEditErrors] = useState({});
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [showEditPassword, setShowEditPassword] = useState(false);

  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [isLoggingOutAllStaff, setIsLoggingOutAllStaff] = useState(false);

  // State: Roles Management inside Modal
  const [newRoleForm, setNewRoleForm] = useState({ role_type_name: '', description: '' });
  const [newRoleSubmitting, setNewRoleSubmitting] = useState(false);
  const [roleError, setRoleError] = useState('');

  // Show Toast
  const showToast = (message, type = 'success') => {
    setNotification({ type, message });
    setTimeout(() => {
      setNotification((curr) => (curr?.message === message ? null : curr));
    }, 4500);
  };

  // Emit SSE event to log out all connected staff users
  const handleAllStaffLogout = async () => {
    if (isLoggingOutAllStaff) return;
    setIsLoggingOutAllStaff(true);
    try {
      const res = await fetch('/api/all-staff-logout', {
        method: 'POST',
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data.message || 'Failed to log out all staff users.', 'error');
        return;
      }
      const count = Number(data.notifiedSessions) || 0;
      const msg = count > 0
        ? `Logged out all active staff sessions (${count} local connected; remote sessions synced).`
        : 'All staff logout triggered successfully. Active staff sessions will be logged out.';
      showToast(msg, 'success');
    } catch (err) {
      console.error('Failed to trigger all staff logout:', err);
      showToast('Network error while logging out all staff users.', 'error');
    } finally {
      setIsLoggingOutAllStaff(false);
    }
  };

  // Fetch Roles
  const fetchRoles = async () => {
    try {
      const res = await fetch('/api/user-role-types');
      const data = await res.json();
      if (data.success && data.roles) {
        setRoles(data.roles);
        return data.roles;
      }
    } catch (err) {
      console.error('Failed to fetch role types:', err);
    }
    return [];
  };

  // Fetch Users
  const fetchUsers = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/users');
      const data = await res.json();
      if (data.success && data.users) {
        setUsers(data.users);
      } else {
        showToast(data.message || 'Failed to load users.', 'error');
      }
    } catch (err) {
      console.error('Failed to fetch users:', err);
      showToast('Network error while loading users.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRoles();
    fetchUsers();
  }, []);

  // Filtered Users
  const filteredUsers = useMemo(() => {
    if (!searchQuery.trim()) return users;
    const query = searchQuery.toLowerCase().trim();
    return users.filter((u) => {
      const name = (u.name || '').toLowerCase();
      const contact = (u.contact || '').toLowerCase();
      const email = (u.email || '').toLowerCase();
      const role = (u.role_type_name || '').toLowerCase();
      const status = (u.status || '').toLowerCase();
      return (
        name.includes(query) ||
        contact.includes(query) ||
        email.includes(query) ||
        role.includes(query) ||
        status.includes(query)
      );
    });
  }, [users, searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedUsers = useMemo(() => {
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredUsers.slice(start, start + pageSize);
  }, [filteredUsers, safeCurrentPage, pageSize]);

  // Statistics
  const stats = useMemo(() => {
    const total = users.length;
    const active = users.filter((u) => u.status === 'Active').length;
    const inactive = total - active;
    const totalRoles = roles.length;
    return { total, active, inactive, totalRoles };
  }, [users, roles]);

  // ==========================================
  // CREATE USER HANDLERS
  // ==========================================
  const openCreateModal = () => {
    setCreateForm({
      name: '',
      contact: '',
      email: '',
      password: '',
      user_role_type_id: '',
      status: 'Active',
      create_access: false,
      edit_access: false,
      delete_access: false,
    });
    setCreateErrors({});
    setShowCreatePassword(false);
    setIsCreateOpen(true);
  };

  const validateCreateForm = () => {
    const errors = {};
    if (!createForm.name.trim()) errors.name = 'Full Name is required';
    if (!createForm.contact.trim()) {
      errors.contact = 'Contact number is required';
    } else if (createForm.contact.trim().length < 5) {
      errors.contact = 'Contact number must be at least 5 digits';
    }
    if (!createForm.email.trim()) {
      errors.email = 'Email address is required';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(createForm.email.trim())) {
      errors.email = 'Please provide a valid email address';
    }
    if (!createForm.password) {
      errors.password = 'Password is required';
    } else if (createForm.password.length < 6) {
      errors.password = 'Password must be at least 6 characters';
    }
    if (!createForm.user_role_type_id) {
      errors.user_role_type_id = roles.length === 0
        ? 'No roles exist yet. Please create a role in "Manage Roles" first.'
        : 'Please select a role type';
    }
    setCreateErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    if (!validateCreateForm()) return;

    setCreateSubmitting(true);
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(createForm),
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || 'User created successfully!', 'success');
        setIsCreateOpen(false);
        fetchUsers();
      } else {
        showToast(data.message || 'Failed to create user.', 'error');
      }
    } catch (err) {
      showToast('Network error while creating user.', 'error');
    } finally {
      setCreateSubmitting(false);
    }
  };

  // ==========================================
  // EDIT USER HANDLERS
  // ==========================================
  const openEditModal = (user) => {
    setSelectedUser(user);
    setEditForm({
      name: user.name || '',
      contact: user.contact || '',
      email: user.email || '',
      password: '',
      user_role_type_id: String(user.user_role_type_id || ''),
      status: user.status || 'Active',
      create_access: toPermissionBool(user.create_access),
      edit_access: toPermissionBool(user.edit_access),
      delete_access: toPermissionBool(user.delete_access),
    });
    setEditErrors({});
    setShowEditPassword(false);
    setIsEditOpen(true);
  };

  const validateEditForm = () => {
    const errors = {};
    if (!editForm.name.trim()) errors.name = 'Full Name is required';
    if (!editForm.contact.trim()) {
      errors.contact = 'Contact number is required';
    } else if (editForm.contact.trim().length < 5) {
      errors.contact = 'Contact number must be at least 5 digits';
    }
    if (!editForm.email.trim()) {
      errors.email = 'Email address is required';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editForm.email.trim())) {
      errors.email = 'Please provide a valid email address';
    }
    if (editForm.password && editForm.password.length < 6) {
      errors.password = 'New password must be at least 6 characters';
    }
    if (!editForm.user_role_type_id) {
      errors.user_role_type_id = 'Please select a role type';
    }
    setEditErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!validateEditForm() || !selectedUser) return;

    setEditSubmitting(true);
    try {
      const res = await fetch(`/api/users/${selectedUser.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editForm),
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || 'User updated successfully!', 'success');
        setIsEditOpen(false);
        fetchUsers();
      } else {
        showToast(data.message || 'Failed to update user.', 'error');
      }
    } catch (err) {
      showToast('Network error while updating user.', 'error');
    } finally {
      setEditSubmitting(false);
    }
  };

  // ==========================================
  // DELETE USER HANDLERS
  // ==========================================
  const openDeleteModal = (user) => {
    setSelectedUser(user);
    setIsDeleteOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!selectedUser) return;
    setDeleteSubmitting(true);
    try {
      const res = await fetch(`/api/users/${selectedUser.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || 'User deleted successfully!', 'success');
        setIsDeleteOpen(false);
        // Instant optimistic update
        setUsers((prev) => prev.filter((u) => u.id !== selectedUser.id));
        fetchUsers();
      } else {
        showToast(data.message || 'Failed to delete user.', 'error');
      }
    } catch (err) {
      showToast('Network error while deleting user.', 'error');
    } finally {
      setDeleteSubmitting(false);
    }
  };

  // ==========================================
  // ROLES MANAGEMENT HANDLERS
  // ==========================================
  const handleCreateRole = async (e) => {
    e.preventDefault();
    if (!newRoleForm.role_type_name.trim()) {
      setRoleError('Role name is required.');
      return;
    }
    setRoleError('');
    setNewRoleSubmitting(true);
    try {
      const res = await fetch('/api/user-role-types', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newRoleForm),
      });
      const data = await res.json();
      if (data.success) {
        showToast('Role created successfully!', 'success');
        setNewRoleForm({ role_type_name: '', description: '' });
        await fetchRoles();
      } else {
        setRoleError(data.message || 'Failed to create role.');
      }
    } catch (err) {
      setRoleError('Network error while creating role.');
    } finally {
      setNewRoleSubmitting(false);
    }
  };

  const handleDeleteRole = async (roleId, roleName) => {
    if (!confirm(`Are you sure you want to delete role "${roleName}"?`)) return;
    try {
      const res = await fetch(`/api/user-role-types/${roleId}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.success) {
        showToast(`Role "${roleName}" deleted successfully!`, 'success');
        await fetchRoles();
        fetchUsers();
      } else {
        showToast(data.message || 'Failed to delete role.', 'error');
      }
    } catch (err) {
      showToast('Network error while deleting role.', 'error');
    }
  };

  // Helper for initials
  const getInitials = (name) => {
    if (!name) return 'U';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return parts[0].slice(0, 2).toUpperCase();
  };

  return (
    <div className="um-page-container">
      {/* Toast Notification */}
      <ToastNotification notification={notification} onClose={() => setNotification(null)} />

      {/* Page Header */}
      <div className="um-header" style={{ alignItems: 'center' }}>
        <div className="um-header-title-group">
          <h1 className="um-page-title">
            <span>Staff Management</span>
            <span className="saas-count-pill">{users.length}</span>
          </h1>
          <p className="um-page-subtitle">
            Create, view, manage, and configure team member accounts and access roles.
          </p>
        </div>

        <div className="um-actions-group">
          <button
            type="button"
            className="btn-manage-roles"
            onClick={() => setIsRolesModalOpen(true)}
            title="Manage Roles and Permissions"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
            <span>Manage Roles</span>
          </button>

          <button
            type="button"
            className="btn-logout-all-staff"
            onClick={handleAllStaffLogout}
            disabled={isLoggingOutAllStaff}
            id="all-staff-logout-btn"
            title="Log out all currently logged-in staff users"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            <span>{isLoggingOutAllStaff ? 'Logging Out...' : 'All Staff Logout'}</span>
          </button>

          <button
            type="button"
            className="btn-create-user"
            onClick={openCreateModal}
            id="create-user-btn"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            <span>Create User</span>
          </button>
        </div>
      </div>

      {/* Quick Stats Grid */}
      <div className="um-stats-grid">
        <div className="um-stat-card">
          <div className="um-stat-icon-wrap um-stat-icon-primary">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
          </div>
          <div className="um-stat-info">
            <span className="um-stat-value">{stats.total}</span>
            <span className="um-stat-label">Total Users</span>
          </div>
        </div>

        <div className="um-stat-card">
          <div className="um-stat-icon-wrap um-stat-icon-success">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <polyline points="22 4 12 14.01 9 11.01" />
            </svg>
          </div>
          <div className="um-stat-info">
            <span className="um-stat-value">{stats.active}</span>
            <span className="um-stat-label">Active Users</span>
          </div>
        </div>

        <div className="um-stat-card">
          <div className="um-stat-icon-wrap um-stat-icon-warning">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
            </svg>
          </div>
          <div className="um-stat-info">
            <span className="um-stat-value">{stats.inactive}</span>
            <span className="um-stat-label">Inactive Users</span>
          </div>
        </div>

        <div className="um-stat-card">
          <div className="um-stat-icon-wrap um-stat-icon-accent">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
              <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
            </svg>
          </div>
          <div className="um-stat-info">
            <span className="um-stat-value">{stats.totalRoles}</span>
            <span className="um-stat-label">Assigned Roles</span>
          </div>
        </div>
      </div>

      {/* Toolbar: Search Input (flex: 1) + Reset Button */}
      <div className="ps-toolbar-row saas-toolbar-card">
        <div className="ps-search-box-expanded">
          <span className="um-search-icon" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </span>
          <input
            type="text"
            className="um-search-input"
            placeholder="Search by name, contact, email, role, status..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search users"
          />
          {searchQuery && (
            <button
              type="button"
              className="um-search-clear-btn"
              onClick={() => setSearchQuery('')}
              title="Clear search"
              aria-label="Clear search"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          )}
        </div>

        <button
          type="button"
          className="saas-reset-btn"
          onClick={() => setSearchQuery('')}
          disabled={!searchQuery}
          title="Reset search"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
            <path d="M3 3v5h5" />
          </svg>
          <span>Reset</span>
        </button>
      </div>

      {/* Users Table Card */}
      <div className="um-table-card">
        {loading ? (
          <div className="um-loading-state">
            <div className="spinner spinner-primary" style={{ width: 36, height: 36, borderWidth: 3 }} />
            <span>Loading company users...</span>
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="um-empty-state">
            <div className="um-empty-icon-wrap">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <line x1="17" y1="8" x2="23" y2="14" />
                <line x1="23" y1="8" x2="17" y2="14" />
              </svg>
            </div>
            {searchQuery ? (
              <>
                <h3 className="um-empty-title">No matching users found</h3>
                <p className="um-empty-desc">
                  No records matched your search query &ldquo;<strong>{searchQuery}</strong>&rdquo;. Try searching with another name, contact, or email.
                </p>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setSearchQuery('')}
                >
                  Clear Search
                </button>
              </>
            ) : (
              <>
                <h3 className="um-empty-title">No users created yet</h3>
                <p className="um-empty-desc">
                  Your company doesn&apos;t have any team members added yet. Click &ldquo;Create User&rdquo; to add your first user.
                </p>
                <button
                  type="button"
                  className="btn-create-user"
                  onClick={openCreateModal}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  <span>Create First User</span>
                </button>
              </>
            )}
          </div>
        ) : (
          <>
            <div className="saas-desktop-table-wrap">
              <div className="um-table-responsive">
                <table className="um-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Contact</th>
                      <th>Email</th>
                      <th>User Role Type</th>
                      <th>Access Permissions</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedUsers.map((user) => {
                      const roleClass =
                        user.role_type_name?.toLowerCase().includes('admin')
                          ? 'role-admin'
                          : user.role_type_name?.toLowerCase().includes('manager')
                            ? 'role-manager'
                            : 'role-staff';

                      return (
                        <tr key={user.id}>
                          <td>
                            <div className="um-user-cell">
                              <div className="um-user-avatar">
                                {getInitials(user.name)}
                              </div>
                              <div className="um-user-name-box">
                                <span className="um-user-name">{user.name}</span>
                                <span className="um-user-meta">ID: {user.id}</span>
                              </div>
                            </div>
                          </td>

                          <td>
                            <div className="um-contact-cell">
                              <span className="um-cell-icon" aria-hidden="true">
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                                </svg>
                              </span>
                              <span>{user.contact}</span>
                            </div>
                          </td>

                          <td>
                            <div className="um-email-cell">
                              <span className="um-cell-icon" aria-hidden="true">
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <rect width="20" height="16" x="2" y="4" rx="2" />
                                  <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                                </svg>
                              </span>
                              <span>{user.email}</span>
                            </div>
                          </td>

                          <td>
                            <span className={`um-role-badge ${roleClass}`}>
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
                              </svg>
                              {user.role_type_name || 'Unassigned'}
                            </span>
                          </td>

                          <td>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                              {toPermissionBool(user.create_access) && (
                                <span
                                  style={{
                                    fontSize: '0.72rem',
                                    fontWeight: 600,
                                    padding: '2px 8px',
                                    borderRadius: 999,
                                    background: 'rgba(16, 185, 129, 0.12)',
                                    color: '#047857',
                                  }}
                                >
                                  Create
                                </span>
                              )}
                              {toPermissionBool(user.edit_access) && (
                                <span
                                  style={{
                                    fontSize: '0.72rem',
                                    fontWeight: 600,
                                    padding: '2px 8px',
                                    borderRadius: 999,
                                    background: 'rgba(37, 99, 235, 0.12)',
                                    color: '#1d4ed8',
                                  }}
                                >
                                  Edit
                                </span>
                              )}
                              {toPermissionBool(user.delete_access) && (
                                <span
                                  style={{
                                    fontSize: '0.72rem',
                                    fontWeight: 600,
                                    padding: '2px 8px',
                                    borderRadius: 999,
                                    background: 'rgba(239, 68, 68, 0.12)',
                                    color: '#b91c1c',
                                  }}
                                >
                                  Delete
                                </span>
                              )}
                              {!toPermissionBool(user.create_access) &&
                                !toPermissionBool(user.edit_access) &&
                                !toPermissionBool(user.delete_access) && (
                                  <span
                                    style={{
                                      fontSize: '0.72rem',
                                      fontWeight: 600,
                                      padding: '2px 8px',
                                      borderRadius: 999,
                                      background: 'var(--slate-100)',
                                      color: 'var(--slate-500)',
                                    }}
                                  >
                                    View Only
                                  </span>
                                )}
                            </div>
                          </td>

                          <td>
                            <span className={`um-status-pill ${user.status === 'Active' ? 'status-active' : 'status-inactive'}`}>
                              <span className="um-status-dot" aria-hidden="true" />
                              {user.status}
                            </span>
                          </td>

                          <td style={{ textAlign: 'right' }}>
                            <div className="um-actions-cell" style={{ justifyContent: 'flex-end' }}>
                              <button
                                type="button"
                                className="um-action-btn edit-btn"
                                title={`Edit ${user.name}`}
                                aria-label={`Edit ${user.name}`}
                                onClick={() => openEditModal(user)}
                              >
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                                  <path d="m15 5 4 4" />
                                </svg>
                              </button>

                              <button
                                type="button"
                                className="um-action-btn delete-btn"
                                title={`Delete ${user.name}`}
                                aria-label={`Delete ${user.name}`}
                                onClick={() => openDeleteModal(user)}
                              >
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M3 6h18" />
                                  <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                                  <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                                  <line x1="10" y1="11" x2="10" y2="17" />
                                  <line x1="14" y1="11" x2="14" y2="17" />
                                </svg>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Mobile Card List */}
            <div className="saas-mobile-cards-list" style={{ padding: 12 }}>
              {paginatedUsers.map((user) => {
                const roleClass =
                  user.role_type_name?.toLowerCase().includes('admin')
                    ? 'role-admin'
                    : user.role_type_name?.toLowerCase().includes('manager')
                      ? 'role-manager'
                      : 'role-staff';
                return (
                  <div key={`mobile-user-${user.id}`} className="saas-mobile-card">
                    <div className="saas-mobile-card-top">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <div className="um-user-avatar" style={{ width: 32, height: 32, fontSize: '0.8rem' }}>
                          {getInitials(user.name)}
                        </div>
                        <div>
                          <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '0.9rem' }}>{user.name}</div>
                          <span className={`um-role-badge ${roleClass}`} style={{ padding: '2px 8px', fontSize: '0.72rem' }}>
                            {user.role_type_name || 'Unassigned'}
                          </span>
                        </div>
                      </div>

                      <div className="saas-mobile-card-actions">
                        <button
                          type="button"
                          className="um-action-btn edit-btn"
                          title={`Edit ${user.name}`}
                          onClick={() => openEditModal(user)}
                        >
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          className="um-action-btn delete-btn"
                          title={`Delete ${user.name}`}
                          onClick={() => openDeleteModal(user)}
                        >
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M3 6h18" />
                            <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                          </svg>
                        </button>
                      </div>
                    </div>

                    <div className="saas-mobile-card-lines">
                      <div className="saas-mobile-card-line">
                        <span>{user.contact} · {user.email}</span>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                        {toPermissionBool(user.create_access) && (
                          <span className="saas-inline-pill" style={{ background: 'rgba(16, 185, 129, 0.12)', color: '#047857' }}>Create</span>
                        )}
                        {toPermissionBool(user.edit_access) && (
                          <span className="saas-inline-pill" style={{ background: 'rgba(37, 99, 235, 0.12)', color: '#1d4ed8' }}>Edit</span>
                        )}
                        {toPermissionBool(user.delete_access) && (
                          <span className="saas-inline-pill" style={{ background: 'rgba(239, 68, 68, 0.12)', color: '#b91c1c' }}>Delete</span>
                        )}
                        {!toPermissionBool(user.create_access) &&
                          !toPermissionBool(user.edit_access) &&
                          !toPermissionBool(user.delete_access) && (
                            <span className="saas-inline-pill">View Only</span>
                          )}
                      </div>
                      <div className="saas-mobile-card-footer">
                        <span style={{ fontSize: '0.75rem', color: '#64748b' }}>ID: {user.id}</span>
                        <span className={`um-status-pill ${user.status === 'Active' ? 'status-active' : 'status-inactive'}`}>
                          <span className="um-status-dot" aria-hidden="true" />
                          {user.status}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <TablePaginationBar
              totalItems={filteredUsers.length}
              currentPage={safeCurrentPage}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              onPageSizeChange={setPageSize}
              itemLabel="entries"
            />
          </>
        )}
      </div>

      {/* ========================================================================= */}
      {/* MODAL 1: CREATE USER                                                     */}
      {/* ========================================================================= */}
      {isCreateOpen && (
        <div className="um-modal-backdrop" onClick={() => setIsCreateOpen(false)}>
          <div
            className="um-modal-dialog"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-modal-title"
          >
            {/* Header */}
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <line x1="19" y1="8" x2="19" y2="14" />
                    <line x1="22" y1="11" x2="16" y2="11" />
                  </svg>
                </div>
                <div>
                  <h2 id="create-modal-title" className="um-modal-title">Create New User</h2>
                  <p className="um-modal-subtitle">Add a new team member to your company account</p>
                </div>
              </div>
              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => setIsCreateOpen(false)}
                aria-label="Close"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            {/* Form Body */}
            <form onSubmit={handleCreateSubmit}>
              <div className="um-modal-body">
                {/* Name */}
                <div className="um-form-group">
                  <label className="um-form-label">
                    Full Name <span className="um-required">*</span>
                  </label>
                  <div className="um-form-input-wrap">
                    <span className="um-input-icon">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                        <circle cx="12" cy="7" r="4" />
                      </svg>
                    </span>
                    <input
                      type="text"
                      className={`um-form-input ${createErrors.name ? 'has-error' : ''}`}
                      placeholder="Enter the user's full name"
                      value={createForm.name}
                      onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                      required
                    />
                  </div>
                  {createErrors.name && <span className="um-input-error">{createErrors.name}</span>}
                </div>

                {/* Contact */}
                <div className="um-form-group">
                  <label className="um-form-label">
                    Contact Number <span className="um-required">*</span>
                  </label>
                  <div className="um-form-input-wrap">
                    <span className="um-input-icon">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                      </svg>
                    </span>
                    <input
                      type="tel"
                      className={`um-form-input ${createErrors.contact ? 'has-error' : ''}`}
                      placeholder="e.g., 9876543210"
                      value={createForm.contact}
                      onChange={(e) => setCreateForm({ ...createForm, contact: e.target.value })}
                      required
                    />
                  </div>
                  {createErrors.contact && <span className="um-input-error">{createErrors.contact}</span>}
                </div>

                {/* Email */}
                <div className="um-form-group">
                  <label className="um-form-label">
                    Email Address <span className="um-required">*</span>
                  </label>
                  <div className="um-form-input-wrap">
                    <span className="um-input-icon">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect width="20" height="16" x="2" y="4" rx="2" />
                        <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                      </svg>
                    </span>
                    <input
                      type="email"
                      className={`um-form-input ${createErrors.email ? 'has-error' : ''}`}
                      placeholder="user@company.com"
                      value={createForm.email}
                      onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                      required
                    />
                  </div>
                  {createErrors.email && <span className="um-input-error">{createErrors.email}</span>}
                </div>

                {/* Password */}
                <div className="um-form-group">
                  <label className="um-form-label">
                    Password <span className="um-required">*</span>
                  </label>
                  <div className="um-form-input-wrap">
                    <span className="um-input-icon">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                    </span>
                    <input
                      type={showCreatePassword ? 'text' : 'password'}
                      className={`um-form-input ${createErrors.password ? 'has-error' : ''}`}
                      placeholder="Minimum 6 characters"
                      value={createForm.password}
                      onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                      required
                    />
                    <button
                      type="button"
                      className="um-password-toggle"
                      onClick={() => setShowCreatePassword(!showCreatePassword)}
                      title={showCreatePassword ? 'Hide password' : 'Show password'}
                    >
                      {showCreatePassword ? (
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
                          <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
                          <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
                          <line x1="2" y1="2" x2="22" y2="22" />
                        </svg>
                      ) : (
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                      )}
                    </button>
                  </div>
                  {createErrors.password && <span className="um-input-error">{createErrors.password}</span>}
                </div>

                {/* Role and Status (Side by Side) */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  {/* User Role Type */}
                  <div className="um-form-group">
                    <label className="um-form-label">
                      User Role Type <span className="um-required">*</span>
                    </label>
                    <div className="um-form-input-wrap">
                      <span className="um-input-icon">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                        </svg>
                      </span>
                      <select
                        className="um-form-select"
                        value={createForm.user_role_type_id}
                        onChange={(e) => setCreateForm({ ...createForm, user_role_type_id: e.target.value })}
                        required
                      >
                        <option value="" disabled>
                          {roles.length === 0 ? 'No roles available (Create in "Manage Roles")' : 'Select Role Type'}
                        </option>
                        {roles.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.role_type_name}
                          </option>
                        ))}
                      </select>
                    </div>
                    {createErrors.user_role_type_id && (
                      <span className="um-input-error">{createErrors.user_role_type_id}</span>
                    )}
                  </div>

                  {/* Status */}
                  <div className="um-form-group">
                    <label className="um-form-label">Account Status</label>
                    <div className="um-form-input-wrap">
                      <span className="um-input-icon">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="10" />
                          <circle cx="12" cy="12" r="4" />
                        </svg>
                      </span>
                      <select
                        className="um-form-select"
                        value={createForm.status}
                        onChange={(e) => setCreateForm({ ...createForm, status: e.target.value })}
                      >
                        <option value="Active">Active</option>
                        <option value="Inactive">Inactive</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Access Permissions */}
                <div className="um-form-group" style={{ marginTop: 14 }}>
                  <label className="um-form-label" style={{ marginBottom: 8 }}>
                    Access Permissions
                  </label>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                      gap: 10,
                      padding: '12px 14px',
                      borderRadius: 10,
                      border: '1px solid var(--slate-200)',
                      background: 'var(--slate-50)',
                    }}
                  >
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.88rem', fontWeight: 500, color: 'var(--slate-700)' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(createForm.create_access)}
                        onChange={(e) => setCreateForm({ ...createForm, create_access: e.target.checked })}
                      />
                      <span>Create Access</span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.88rem', fontWeight: 500, color: 'var(--slate-700)' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(createForm.edit_access)}
                        onChange={(e) => setCreateForm({ ...createForm, edit_access: e.target.checked })}
                      />
                      <span>Edit Access</span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.88rem', fontWeight: 500, color: 'var(--slate-700)' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(createForm.delete_access)}
                        onChange={(e) => setCreateForm({ ...createForm, delete_access: e.target.checked })}
                      />
                      <span>Delete Access</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="um-modal-footer">
                <button
                  type="button"
                  className="btn-modal-cancel"
                  onClick={() => setIsCreateOpen(false)}
                  disabled={createSubmitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-modal-submit"
                  disabled={createSubmitting}
                >
                  {createSubmitting ? (
                    <>
                      <span className="spinner" style={{ width: 16, height: 16 }} />
                      <span>Creating...</span>
                    </>
                  ) : (
                    <span>Create User</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: EDIT USER                                                       */}
      {/* ========================================================================= */}
      {isEditOpen && selectedUser && (
        <div className="um-modal-backdrop" onClick={() => setIsEditOpen(false)}>
          <div
            className="um-modal-dialog"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-modal-title"
          >
            {/* Header */}
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                    <path d="m15 5 4 4" />
                  </svg>
                </div>
                <div>
                  <h2 id="edit-modal-title" className="um-modal-title">Edit User Details</h2>
                  <p className="um-modal-subtitle">Update contact details, role type, or password</p>
                </div>
              </div>
              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => setIsEditOpen(false)}
                aria-label="Close"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            {/* Form Body */}
            <form onSubmit={handleEditSubmit}>
              <div className="um-modal-body">
                {/* Name */}
                <div className="um-form-group">
                  <label className="um-form-label">
                    Full Name <span className="um-required">*</span>
                  </label>
                  <div className="um-form-input-wrap">
                    <span className="um-input-icon">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                        <circle cx="12" cy="7" r="4" />
                      </svg>
                    </span>
                    <input
                      type="text"
                      className={`um-form-input ${editErrors.name ? 'has-error' : ''}`}
                      placeholder="e.g. Rajesh Kumar"
                      value={editForm.name}
                      onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                      required
                    />
                  </div>
                  {editErrors.name && <span className="um-input-error">{editErrors.name}</span>}
                </div>

                {/* Contact */}
                <div className="um-form-group">
                  <label className="um-form-label">
                    Contact Number <span className="um-required">*</span>
                  </label>
                  <div className="um-form-input-wrap">
                    <span className="um-input-icon">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                      </svg>
                    </span>
                    <input
                      type="tel"
                      className={`um-form-input ${editErrors.contact ? 'has-error' : ''}`}
                      placeholder="e.g., 9876543210"
                      value={editForm.contact}
                      onChange={(e) => setEditForm({ ...editForm, contact: e.target.value })}
                      required
                    />
                  </div>
                  {editErrors.contact && <span className="um-input-error">{editErrors.contact}</span>}
                </div>

                {/* Email */}
                <div className="um-form-group">
                  <label className="um-form-label">
                    Email Address <span className="um-required">*</span>
                  </label>
                  <div className="um-form-input-wrap">
                    <span className="um-input-icon">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect width="20" height="16" x="2" y="4" rx="2" />
                        <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                      </svg>
                    </span>
                    <input
                      type="email"
                      className={`um-form-input ${editErrors.email ? 'has-error' : ''}`}
                      placeholder="user@company.com"
                      value={editForm.email}
                      onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                      required
                    />
                  </div>
                  {editErrors.email && <span className="um-input-error">{editErrors.email}</span>}
                </div>

                {/* Password (Optional Change) */}
                <div className="um-form-group">
                  <label className="um-form-label">
                    Change Password <span className="optional-badge">(Leave blank to keep existing password)</span>
                  </label>
                  <div className="um-form-input-wrap">
                    <span className="um-input-icon">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                    </span>
                    <input
                      type={showEditPassword ? 'text' : 'password'}
                      className={`um-form-input ${editErrors.password ? 'has-error' : ''}`}
                      placeholder="Enter new password (optional)"
                      value={editForm.password}
                      onChange={(e) => setEditForm({ ...editForm, password: e.target.value })}
                    />
                    <button
                      type="button"
                      className="um-password-toggle"
                      onClick={() => setShowEditPassword(!showEditPassword)}
                      title={showEditPassword ? 'Hide password' : 'Show password'}
                    >
                      {showEditPassword ? (
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
                          <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
                          <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
                          <line x1="2" y1="2" x2="22" y2="22" />
                        </svg>
                      ) : (
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                      )}
                    </button>
                  </div>
                  {editErrors.password ? (
                    <span className="um-input-error">{editErrors.password}</span>
                  ) : (
                    <span className="um-input-hint">Only fill this field if you want to update the user&apos;s password (min 6 chars).</span>
                  )}
                </div>

                {/* Role and Status */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  {/* User Role Type */}
                  <div className="um-form-group">
                    <label className="um-form-label">
                      User Role Type <span className="um-required">*</span>
                    </label>
                    <div className="um-form-input-wrap">
                      <span className="um-input-icon">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                        </svg>
                      </span>
                      <select
                        className="um-form-select"
                        value={editForm.user_role_type_id}
                        onChange={(e) => setEditForm({ ...editForm, user_role_type_id: e.target.value })}
                        required
                      >
                        <option value="" disabled>
                          {roles.length === 0 ? 'No roles available (Create in "Manage Roles")' : 'Select Role Type'}
                        </option>
                        {roles.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.role_type_name}
                          </option>
                        ))}
                      </select>
                    </div>
                    {editErrors.user_role_type_id && (
                      <span className="um-input-error">{editErrors.user_role_type_id}</span>
                    )}
                  </div>

                  {/* Status */}
                  <div className="um-form-group">
                    <label className="um-form-label">Account Status</label>
                    <div className="um-form-input-wrap">
                      <span className="um-input-icon">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="10" />
                          <circle cx="12" cy="12" r="4" />
                        </svg>
                      </span>
                      <select
                        className="um-form-select"
                        value={editForm.status}
                        onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                      >
                        <option value="Active">Active</option>
                        <option value="Inactive">Inactive</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Access Permissions */}
                <div className="um-form-group" style={{ marginTop: 14 }}>
                  <label className="um-form-label" style={{ marginBottom: 8 }}>
                    Access Permissions
                  </label>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                      gap: 10,
                      padding: '12px 14px',
                      borderRadius: 10,
                      border: '1px solid var(--slate-200)',
                      background: 'var(--slate-50)',
                    }}
                  >
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.88rem', fontWeight: 500, color: 'var(--slate-700)' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(editForm.create_access)}
                        onChange={(e) => setEditForm({ ...editForm, create_access: e.target.checked })}
                      />
                      <span>Create Access</span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.88rem', fontWeight: 500, color: 'var(--slate-700)' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(editForm.edit_access)}
                        onChange={(e) => setEditForm({ ...editForm, edit_access: e.target.checked })}
                      />
                      <span>Edit Access</span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.88rem', fontWeight: 500, color: 'var(--slate-700)' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(editForm.delete_access)}
                        onChange={(e) => setEditForm({ ...editForm, delete_access: e.target.checked })}
                      />
                      <span>Delete Access</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="um-modal-footer">
                <button
                  type="button"
                  className="btn-modal-cancel"
                  onClick={() => setIsEditOpen(false)}
                  disabled={editSubmitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-modal-submit"
                  disabled={editSubmitting}
                >
                  {editSubmitting ? (
                    <>
                      <span className="spinner" style={{ width: 16, height: 16 }} />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>Save Changes</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: DELETE CONFIRMATION                                             */}
      {/* ========================================================================= */}
      {isDeleteOpen && selectedUser && (
        <div className="um-modal-backdrop" onClick={() => setIsDeleteOpen(false)}>
          <div
            className="um-modal-dialog modal-danger"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-modal-title"
          >
            {/* Header */}
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon icon-danger">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 6h18" />
                    <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                    <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                    <line x1="10" y1="11" x2="10" y2="17" />
                    <line x1="14" y1="11" x2="14" y2="17" />
                  </svg>
                </div>
                <div>
                  <h2 id="delete-modal-title" className="um-modal-title">Delete User</h2>
                  <p className="um-modal-subtitle">Permanent action</p>
                </div>
              </div>
              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => setIsDeleteOpen(false)}
                aria-label="Close"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            {/* Body */}
            <div className="um-modal-body">
              <p style={{ fontSize: '0.92rem', color: 'var(--slate-700)', lineHeight: 1.6 }}>
                Are you sure you want to delete user <strong>{selectedUser.name}</strong> (<em>{selectedUser.email}</em>)?
              </p>
              <div style={{
                background: 'var(--rose-50)',
                border: '1px solid var(--rose-200)',
                padding: '12px 16px',
                borderRadius: 'var(--radius-md)',
                color: 'var(--rose-700)',
                fontSize: '0.82rem',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                  <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
                <span>This user will immediately lose system access. This action cannot be reversed.</span>
              </div>
            </div>

            {/* Footer */}
            <div className="um-modal-footer">
              <button
                type="button"
                className="btn-modal-cancel"
                onClick={() => setIsDeleteOpen(false)}
                disabled={deleteSubmitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-modal-delete"
                onClick={handleDeleteConfirm}
                disabled={deleteSubmitting}
              >
                {deleteSubmitting ? (
                  <>
                    <span className="spinner" style={{ width: 16, height: 16 }} />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <span>Delete User</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: MANAGE ROLES (user_role_types CRUD)                             */}
      {/* ========================================================================= */}
      {isRolesModalOpen && (
        <div className="um-modal-backdrop" onClick={() => setIsRolesModalOpen(false)}>
          <div
            className="um-modal-dialog modal-wide"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="roles-modal-title"
          >
            {/* Header */}
            <div className="um-modal-header">
              <div className="um-modal-header-info">
                <div className="um-modal-header-icon">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
                    <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
                  </svg>
                </div>
                <div>
                  <h2 id="roles-modal-title" className="um-modal-title">Company Role Types</h2>
                  <p className="um-modal-subtitle">Define and manage permissions and role designations</p>
                </div>
              </div>
              <button
                type="button"
                className="um-modal-close-btn"
                onClick={() => setIsRolesModalOpen(false)}
                aria-label="Close"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            {/* Body */}
            <div className="um-modal-body">
              {/* Add New Role Form */}
              <form onSubmit={handleCreateRole} style={{
                background: 'var(--slate-50)',
                border: '1px solid var(--slate-200)',
                padding: '16px',
                borderRadius: 'var(--radius-md)',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}>
                <span style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--slate-800)' }}>
                  Add New Role Type
                </span>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr auto', gap: 10, alignItems: 'center' }}>
                  <input
                    type="text"
                    className="um-form-input no-icon"
                    placeholder="Role Name (e.g. Supervisor)"
                    value={newRoleForm.role_type_name}
                    onChange={(e) => setNewRoleForm({ ...newRoleForm, role_type_name: e.target.value })}
                    style={{ height: 38 }}
                  />
                  <input
                    type="text"
                    className="um-form-input no-icon"
                    placeholder="Description (Optional)"
                    value={newRoleForm.description}
                    onChange={(e) => setNewRoleForm({ ...newRoleForm, description: e.target.value })}
                    style={{ height: 38 }}
                  />
                  <button
                    type="submit"
                    className="btn-create-user"
                    style={{ height: 38, padding: '0 16px', fontSize: '0.85rem' }}
                    disabled={newRoleSubmitting}
                  >
                    {newRoleSubmitting ? 'Adding...' : '+ Add Role'}
                  </button>
                </div>

                {roleError && <span className="um-input-error">{roleError}</span>}
              </form>

              {/* Roles Table */}
              <div style={{ border: '1px solid var(--slate-200)', borderRadius: 'var(--radius-md)', overflow: 'hidden' }}>
                <table className="um-table" style={{ fontSize: '0.85rem' }}>
                  <thead>
                    <tr>
                      <th style={{ padding: '10px 14px' }}>Role Type Name</th>
                      <th style={{ padding: '10px 14px' }}>Description</th>
                      <th style={{ padding: '10px 14px', textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {roles.map((role) => (
                      <tr key={role.id}>
                        <td style={{ padding: '12px 14px', fontWeight: 700, color: 'var(--slate-800)' }}>
                          {role.role_type_name}
                        </td>
                        <td style={{ padding: '12px 14px', color: 'var(--slate-600)' }}>
                          {role.description || <span style={{ color: 'var(--slate-400)' }}>No description provided</span>}
                        </td>
                        <td style={{ padding: '12px 14px', textAlign: 'right' }}>
                          <button
                            type="button"
                            className="um-action-btn delete-btn"
                            title={`Delete role ${role.role_type_name}`}
                            onClick={() => handleDeleteRole(role.id, role.role_type_name)}
                            style={{ width: 30, height: 30 }}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M3 6h18" />
                              <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                              <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                            </svg>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Footer */}
            <div className="um-modal-footer">
              <button
                type="button"
                className="btn-modal-cancel"
                onClick={() => setIsRolesModalOpen(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
