-- content_manager: remove messages and notifications.
-- 072 originally granted messages.send / messages.view / notifications.view /
-- notifications.manage_own; databases that already applied it still hold them.
-- Kept in sync with CONTENT_MANAGER_PERMS in src/constants/permissions.js.

DELETE FROM role_permissions rp
 USING roles r, permissions p
 WHERE rp.role_id       = r.id
   AND rp.permission_id = p.id
   AND r.name           = 'content_manager'
   AND p.code IN ('messages.send', 'messages.view', 'notifications.view', 'notifications.manage_own');
