-- Force a password change on first login.
--
-- Set for accounts created with a default password (every user a super_admin
-- creates) and when an admin sets another user's password. Cleared when the
-- user changes their own password or resets it via the email link. While set,
-- the API only allows: own profile, logout, and changing the own password.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
