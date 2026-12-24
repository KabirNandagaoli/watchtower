-- Future tables must receive explicit privileges and RLS policies. Do not
-- silently grant CRUD to the ordinary application role by default.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM watchtower_app;
