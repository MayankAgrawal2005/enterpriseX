-- Enforce valid role and organization membership combination (after UserRole enum commit)
ALTER TABLE "User"
  ADD CONSTRAINT chk_user_platform_role_org CHECK (
    ("role" = 'PLATFORM_SUPER_ADMIN' AND "organizationId" IS NULL) OR
    ("role" <> 'PLATFORM_SUPER_ADMIN' AND "organizationId" IS NOT NULL)
  );
