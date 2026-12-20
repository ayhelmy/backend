-- platform_viewer role — read-only, platform-wide monitoring.
--
-- Sees every institution, user, department, catalog (+ institution
-- assignments), simulation, report and audit log. Cannot create, edit,
-- delete, assign, suspend or launch anything, and has no messages or
-- notifications. Only super_admin can create platform_viewer accounts
-- (SUPER_ONLY_ROLES); they are created active with a default password.
-- `institutions.view_all` is the "platform read" marker (src/utils/access.js).
-- Kept in sync with PLATFORM_VIEWER_PERMS in src/constants/permissions.js.

INSERT INTO roles (name, label, description, is_system) VALUES
  ('platform_viewer', 'Platform Viewer',
   'Read-only monitoring of institutions, users, simulations, catalogs and audit logs', TRUE)
ON CONFLICT (name) DO UPDATE SET
  label       = EXCLUDED.label,
  description = EXCLUDED.description,
  is_system   = TRUE;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r, permissions p
WHERE r.name = 'platform_viewer'
  AND p.code IN (
    'institutions.view_all',
    'departments.view',
    'users.view_all',
    'simulations.view_catalog',
    'simulations.view_demo',
    'simulation_catalogs.view_assignments',
    'platform.reports.view',
    'reports.view_platform',
    'platform.audit.view',
    'audit.view_platform'
  )
ON CONFLICT DO NOTHING;
