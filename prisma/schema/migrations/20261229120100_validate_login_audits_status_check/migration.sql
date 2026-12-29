-- Scans login_audits under SHARE UPDATE EXCLUSIVE: logins keep inserting meanwhile.
ALTER TABLE "auth"."login_audits" VALIDATE CONSTRAINT "login_audits_status_check";
