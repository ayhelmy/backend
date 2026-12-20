-- content_manager role — platform-wide simulation catalog editor.
--
-- Can create / edit / delete simulation catalogs and simulations across the
-- whole platform (WebGL uploads, thumbnails, steps, click regions) via
-- simulation_catalogs.manage_global. Cannot assign catalogs to institutions,
-- and has no user / institution / course management.
-- Only super_admin can create content_manager accounts (SUPER_ONLY_ROLES).
-- Kept in sync with CONTENT_MANAGER_PERMS in src/constants/permissions.js.

INSERT INTO roles (name, label, description, is_system) VALUES
  ('content_manager', 'Content Manager',
   'Adds, edits and deletes simulations in the platform simulation catalog', TRUE)
ON CONFLICT (name) DO UPDATE SET
  label       = EXCLUDED.label,
  description = EXCLUDED.description,
  is_system   = TRUE;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r, permissions p
WHERE r.name = 'content_manager'
  AND p.code IN (
    'simulation_catalogs.manage_global',
    'institutions.view_own',
    'simulations.view_catalog',
    'simulations.view_demo',
    'simulations.launch',
    'simulations.launch_demo',
    'messages.send',
    'messages.view',
    'notifications.view',
    'notifications.manage_own'
  )
ON CONFLICT DO NOTHING;
