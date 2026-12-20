-- content_manager: remove institution access.
-- 072 originally granted institutions.view_own; databases that already applied
-- it still hold it. Kept in sync with CONTENT_MANAGER_PERMS in
-- src/constants/permissions.js.

DELETE FROM role_permissions rp
 USING roles r, permissions p
 WHERE rp.role_id       = r.id
   AND rp.permission_id = p.id
   AND r.name           = 'content_manager'
   AND p.code           = 'institutions.view_own';
