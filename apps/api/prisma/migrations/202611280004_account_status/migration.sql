BEGIN;
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'INACTIVE');
ALTER TABLE users ADD COLUMN status "UserStatus" NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN version integer NOT NULL DEFAULT 1;
UPDATE users SET status = CASE WHEN is_active THEN 'ACTIVE'::"UserStatus" ELSE 'INACTIVE'::"UserStatus" END;
ALTER TABLE users DROP COLUMN is_active,
  ADD CONSTRAINT users_version_positive CHECK (version > 0);

CREATE OR REPLACE FUNCTION enforce_action_actor() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE creator_id uuid; current_status "PoStatus"; current_version integer; required_role "Role"; latest_revision uuid; snapshot_version integer;
BEGIN
  SELECT created_by_id, status, version INTO creator_id, current_status, current_version
    FROM purchase_orders WHERE id = NEW.purchase_order_id FOR UPDATE;
  IF NEW.to_status <> current_status OR NEW.po_version <> current_version THEN
    RAISE EXCEPTION 'History must describe the current purchase order version' USING ERRCODE = '23514';
  END IF;
  IF NEW.action IN ('APPROVED', 'REJECTED') THEN
    IF NEW.actor_id = creator_id THEN
      RAISE EXCEPTION 'The creator cannot approve or reject their own purchase order' USING ERRCODE = '23514';
    END IF;
    required_role := 'APPROVER';
  ELSE
    IF NEW.actor_id <> creator_id THEN
      RAISE EXCEPTION 'Only the creator may create, edit, or submit this purchase order' USING ERRCODE = '23514';
    END IF;
    required_role := 'CREATOR';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM users u
    WHERE u.id = NEW.actor_id AND u.status = 'ACTIVE' AND required_role = ANY(u.roles)) THEN
    RAISE EXCEPTION 'The actor lacks the required active role' USING ERRCODE = '23514';
  END IF;
  IF NEW.revision_id IS NOT NULL THEN
    SELECT id, po_version INTO latest_revision, snapshot_version FROM purchase_order_revisions
      WHERE purchase_order_id = NEW.purchase_order_id ORDER BY number DESC LIMIT 1;
    IF NEW.revision_id IS DISTINCT FROM latest_revision OR
      (NEW.action = 'SUBMITTED' AND snapshot_version <> NEW.po_version) THEN
      RAISE EXCEPTION 'The action must reference the current submission snapshot' USING ERRCODE = '23514';
    END IF;
  END IF;
  NEW.occurred_at := clock_timestamp();
  RETURN NEW;
END;
$$;
COMMIT;
