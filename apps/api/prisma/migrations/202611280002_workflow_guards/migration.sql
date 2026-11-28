-- Prisma defines the tables/relations; these checks protect invariants it cannot express.
ALTER TABLE users ADD CONSTRAINT users_username_canonical CHECK (
  username = lower(btrim(username)) AND username ~ '^[a-z0-9][a-z0-9_.-]{1,79}$'
);
ALTER TABLE auth_sessions ADD CONSTRAINT sessions_valid_token_and_expiry CHECK (
  refresh_token_hash ~ '^[0-9a-f]{64}$' AND expires_at > created_at
);
ALTER TABLE users ALTER COLUMN roles SET NOT NULL;
ALTER TABLE users ADD CONSTRAINT users_roles_no_null_members CHECK (array_position(roles, NULL) IS NULL);
ALTER TABLE purchase_orders ADD CONSTRAINT po_original_pdf_complete CHECK (
  num_nonnulls(original_file_bucket, original_file_key, original_filename, original_file_size_bytes,
    original_file_content_type, original_file_sha256, original_file_uploaded_at) = 0 OR
  (num_nonnulls(original_file_bucket, original_file_key, original_filename, original_file_size_bytes,
    original_file_content_type, original_file_sha256, original_file_uploaded_at) = 7
    AND length(btrim(original_file_bucket)) > 0 AND length(btrim(original_file_key)) > 0
    AND length(btrim(original_filename)) > 0 AND original_file_size_bytes BETWEEN 1 AND 5242880
    AND original_file_content_type = 'application/pdf' AND original_file_sha256 ~ '^[0-9a-f]{64}$')
);
ALTER TABLE purchase_orders ADD CONSTRAINT po_number_canonical CHECK (
  (po_number IS NULL AND po_number_normalized IS NULL) OR
  (po_number IS NOT NULL AND po_number_normalized IS NOT NULL
    AND length(btrim(po_number)) > 0 AND po_number_normalized = upper(btrim(po_number)))
);
ALTER TABLE purchase_orders ADD CONSTRAINT po_valid_values CHECK (
  version > 0 AND currency = 'INR'
  AND (vendor_name IS NULL OR length(btrim(vendor_name)) > 0)
  AND (document_total_paise IS NULL OR document_total_paise BETWEEN 0 AND 9007199254740991)
);
ALTER TABLE purchase_orders ADD CONSTRAINT po_required_when_submitted CHECK (
  status NOT IN ('SUBMITTED', 'APPROVED') OR
  (po_number IS NOT NULL AND po_date IS NOT NULL AND vendor_name IS NOT NULL
    AND document_total_paise IS NOT NULL AND original_file_key IS NOT NULL)
);
ALTER TABLE purchase_order_line_items ADD CONSTRAINT items_valid_values CHECK (
  position > 0
  AND (quantity IS NULL OR (quantity >= 0 AND quantity < 100000000000000))
  AND (unit_price_paise IS NULL OR unit_price_paise BETWEEN 0 AND 9007199254740991)
  AND (line_total_paise IS NULL OR line_total_paise BETWEEN 0 AND 9007199254740991)
);
ALTER TABLE purchase_order_revisions ADD CONSTRAINT revisions_valid_snapshot CHECK (
  number > 0 AND po_version > 0 AND schema_version > 0 AND jsonb_typeof(snapshot) = 'object'
);
ALTER TABLE purchase_order_actions ADD CONSTRAINT actions_valid_transition CHECK ((
  (action = 'CREATED' AND from_status IS NULL AND to_status = 'DRAFT') OR
  (action = 'UPDATED' AND from_status IS NOT NULL AND from_status = to_status AND to_status IN ('DRAFT', 'REJECTED')) OR
  (action = 'SUBMITTED' AND from_status = 'DRAFT' AND to_status = 'SUBMITTED') OR
  (action = 'RESUBMITTED' AND from_status = 'REJECTED' AND to_status = 'SUBMITTED') OR
  (action = 'APPROVED' AND from_status = 'SUBMITTED' AND to_status = 'APPROVED') OR
  (action = 'REJECTED' AND from_status = 'SUBMITTED' AND to_status = 'REJECTED')
) IS TRUE);
ALTER TABLE purchase_order_actions ADD CONSTRAINT actions_revision_and_reason CHECK (
  po_version > 0
  AND (action <> 'REJECTED' OR (remark IS NOT NULL AND remark ~ '[^[:space:]]'))
  AND ((action IN ('CREATED', 'UPDATED') AND revision_id IS NULL)
    OR (action NOT IN ('CREATED', 'UPDATED') AND revision_id IS NOT NULL))
);

CREATE FUNCTION enforce_purchase_order_write() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'DRAFT' OR NEW.version <> 1 THEN
      RAISE EXCEPTION 'A purchase order must start as version 1 in DRAFT' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF NEW.created_by_id <> OLD.created_by_id THEN
      RAISE EXCEPTION 'The original creator is immutable' USING ERRCODE = '23514';
    END IF;
    IF OLD.original_file_key IS NOT NULL AND
      ROW(NEW.original_file_bucket, NEW.original_file_key, NEW.original_filename, NEW.original_file_size_bytes,
        NEW.original_file_content_type, NEW.original_file_sha256, NEW.original_file_uploaded_at) IS DISTINCT FROM
      ROW(OLD.original_file_bucket, OLD.original_file_key, OLD.original_filename, OLD.original_file_size_bytes,
        OLD.original_file_content_type, OLD.original_file_sha256, OLD.original_file_uploaded_at) THEN
      RAISE EXCEPTION 'The original PDF is immutable' USING ERRCODE = '23514';
    END IF;
    IF OLD.status = 'APPROVED' THEN
      RAISE EXCEPTION 'An approved purchase order is final' USING ERRCODE = '23514';
    END IF;
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'Purchase order updates must increment the version' USING ERRCODE = '23514';
    END IF;
    IF NOT (
      (OLD.status = 'DRAFT' AND NEW.status IN ('DRAFT', 'SUBMITTED')) OR
      (OLD.status = 'REJECTED' AND NEW.status IN ('REJECTED', 'SUBMITTED')) OR
      (OLD.status = 'SUBMITTED' AND NEW.status IN ('APPROVED', 'REJECTED'))
    ) THEN
      RAISE EXCEPTION 'Invalid purchase order transition' USING ERRCODE = '23514';
    END IF;
    IF OLD.status = 'SUBMITTED' AND
      (to_jsonb(NEW) - ARRAY['status', 'version', 'updated_at']) IS DISTINCT FROM
      (to_jsonb(OLD) - ARRAY['status', 'version', 'updated_at']) THEN
      RAISE EXCEPTION 'Submitted purchase order content is locked' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.status = 'SUBMITTED' THEN
    IF EXISTS (
      SELECT 1 FROM purchase_order_line_items WHERE purchase_order_id = NEW.id AND (
        sku IS NULL OR btrim(sku) = '' OR description IS NULL OR btrim(description) = ''
        OR quantity IS NULL OR quantity <= 0 OR unit_price_paise IS NULL OR unit_price_paise <= 0
        OR line_total_paise IS NULL OR abs(quantity * unit_price_paise - line_total_paise) > 100
      )
    ) THEN
      RAISE EXCEPTION 'Line items must be complete, positive, and arithmetically valid' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM purchase_order_line_items WHERE purchase_order_id = NEW.id)
      AND abs((SELECT sum(line_total_paise) FROM purchase_order_line_items WHERE purchase_order_id = NEW.id) - NEW.document_total_paise) > 100 THEN
      RAISE EXCEPTION 'Line totals do not match the document total within one rupee' USING ERRCODE = '23514';
    END IF;
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;
CREATE TRIGGER purchase_order_write_guard BEFORE INSERT OR UPDATE ON purchase_orders
FOR EACH ROW EXECUTE FUNCTION enforce_purchase_order_write();

CREATE FUNCTION enforce_line_item_write() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_id uuid; parent_status "PoStatus";
BEGIN
  IF TG_OP = 'DELETE' THEN parent_id := OLD.purchase_order_id;
  ELSE parent_id := NEW.purchase_order_id; END IF;
  IF TG_OP = 'UPDATE' AND NEW.purchase_order_id <> OLD.purchase_order_id THEN
    RAISE EXCEPTION 'A line item cannot move to another purchase order' USING ERRCODE = '23514';
  END IF;
  SELECT status INTO parent_status FROM purchase_orders WHERE id = parent_id FOR UPDATE;
  IF parent_status NOT IN ('DRAFT', 'REJECTED') THEN
    RAISE EXCEPTION 'Line items are locked in the current state' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;
CREATE TRIGGER line_item_write_guard BEFORE INSERT OR UPDATE OR DELETE ON purchase_order_line_items
FOR EACH ROW EXECUTE FUNCTION enforce_line_item_write();

CREATE FUNCTION enforce_submission_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_status "PoStatus"; parent_version integer; next_number integer;
BEGIN
  SELECT status, version INTO parent_status, parent_version FROM purchase_orders WHERE id = NEW.purchase_order_id FOR UPDATE;
  SELECT coalesce(max(number), 0) + 1 INTO next_number FROM purchase_order_revisions WHERE purchase_order_id = NEW.purchase_order_id;
  IF parent_status <> 'SUBMITTED' OR NEW.po_version <> parent_version OR NEW.number <> next_number THEN
    RAISE EXCEPTION 'A snapshot must identify the current submission and next revision' USING ERRCODE = '23514';
  END IF;
  NEW.submitted_at := clock_timestamp();
  RETURN NEW;
END;
$$;
CREATE TRIGGER submission_snapshot_guard BEFORE INSERT ON purchase_order_revisions
FOR EACH ROW EXECUTE FUNCTION enforce_submission_snapshot();

CREATE FUNCTION enforce_action_actor() RETURNS trigger LANGUAGE plpgsql AS $$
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
    WHERE u.id = NEW.actor_id AND u.is_active AND required_role = ANY(u.roles)) THEN
    RAISE EXCEPTION 'The actor lacks the required active role' USING ERRCODE = '23514';
  END IF;
  IF NEW.revision_id IS NOT NULL THEN
    SELECT id, po_version INTO latest_revision, snapshot_version FROM purchase_order_revisions
      WHERE purchase_order_id = NEW.purchase_order_id ORDER BY number DESC LIMIT 1;
    IF NEW.revision_id IS DISTINCT FROM latest_revision OR
      (NEW.action IN ('SUBMITTED', 'RESUBMITTED') AND snapshot_version <> NEW.po_version) THEN
      RAISE EXCEPTION 'The action must reference the current submission snapshot' USING ERRCODE = '23514';
    END IF;
  END IF;
  NEW.occurred_at := clock_timestamp();
  RETURN NEW;
END;
$$;
CREATE TRIGGER action_actor_guard BEFORE INSERT ON purchase_order_actions
FOR EACH ROW EXECUTE FUNCTION enforce_action_actor();

-- A status/header write without matching history cannot commit, even if a caller
-- accidentally splits the service operation. Write PO -> snapshot -> event in one transaction.
CREATE FUNCTION require_purchase_order_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE expected_action "PoAction"; expected_from "PoStatus";
BEGIN
  IF TG_OP = 'INSERT' THEN expected_action := 'CREATED'; expected_from := NULL;
  ELSE
    expected_from := OLD.status;
    IF NEW.status = OLD.status THEN expected_action := 'UPDATED';
    ELSIF NEW.status = 'APPROVED' THEN expected_action := 'APPROVED';
    ELSIF NEW.status = 'REJECTED' THEN expected_action := 'REJECTED';
    ELSIF OLD.status = 'DRAFT' THEN expected_action := 'SUBMITTED';
    ELSE expected_action := 'RESUBMITTED'; END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM purchase_order_actions WHERE purchase_order_id = NEW.id
    AND po_version = NEW.version AND action = expected_action AND to_status = NEW.status
    AND from_status IS NOT DISTINCT FROM expected_from) THEN
    RAISE EXCEPTION 'Purchase order writes require matching transactional history' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER purchase_order_audit_required AFTER INSERT OR UPDATE ON purchase_orders
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION require_purchase_order_audit();

CREATE FUNCTION prevent_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'History and submission snapshots are append-only' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER actions_append_only BEFORE UPDATE OR DELETE ON purchase_order_actions
FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
CREATE TRIGGER revisions_append_only BEFORE UPDATE OR DELETE ON purchase_order_revisions
FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
