-- Preserve existing records while applying the reviewed model. Never edit applied migrations.
BEGIN;
LOCK TABLE purchase_orders, purchase_order_actions IN ACCESS EXCLUSIVE MODE;

-- These guards protect business writes. Schema backfill preserves the same logical
-- records/versions; the table lock prevents concurrent writes until guards return.
ALTER TABLE purchase_orders DISABLE TRIGGER purchase_order_write_guard;
ALTER TABLE purchase_orders DISABLE TRIGGER purchase_order_audit_required;
ALTER TABLE purchase_orders ADD COLUMN original_file JSONB;
UPDATE purchase_orders SET
  po_number = po_number_normalized,
  original_file = CASE WHEN original_file_key IS NULL THEN NULL ELSE jsonb_build_object(
    'bucket', original_file_bucket,
    'key', original_file_key,
    'filename', original_filename,
    'sizeBytes', original_file_size_bytes,
    'contentType', original_file_content_type,
    'sha256', original_file_sha256,
    'uploadedAt', to_char(original_file_uploaded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  ) END;
ALTER TABLE purchase_orders
  DROP CONSTRAINT po_original_pdf_complete,
  DROP CONSTRAINT po_number_canonical,
  DROP CONSTRAINT po_required_when_submitted,
  DROP COLUMN po_number_normalized,
  DROP COLUMN original_file_bucket,
  DROP COLUMN original_file_key,
  DROP COLUMN original_filename,
  DROP COLUMN original_file_size_bytes,
  DROP COLUMN original_file_content_type,
  DROP COLUMN original_file_sha256,
  DROP COLUMN original_file_uploaded_at;

CREATE UNIQUE INDEX purchase_orders_po_number_key ON purchase_orders (po_number);
CREATE UNIQUE INDEX purchase_orders_original_file_bucket_key_key
  ON purchase_orders ((original_file ->> 'bucket'), (original_file ->> 'key'))
  WHERE original_file IS NOT NULL;
CREATE INDEX purchase_orders_original_file_sha256_idx ON purchase_orders ((original_file ->> 'sha256'))
  WHERE original_file IS NOT NULL;

ALTER TABLE purchase_orders ADD CONSTRAINT po_number_canonical CHECK (
  po_number IS NULL OR (length(po_number) > 0 AND po_number = upper(btrim(po_number)))
);
ALTER TABLE purchase_orders ADD CONSTRAINT po_original_pdf_complete CHECK ((
  original_file IS NULL OR (
    jsonb_typeof(original_file) = 'object'
    AND original_file ?& ARRAY['bucket', 'key', 'filename', 'sizeBytes', 'contentType', 'sha256', 'uploadedAt']
    AND original_file - ARRAY['bucket', 'key', 'filename', 'sizeBytes', 'contentType', 'sha256', 'uploadedAt'] = '{}'::jsonb
    AND jsonb_typeof(original_file -> 'bucket') = 'string'
    AND length(btrim(original_file ->> 'bucket')) BETWEEN 1 AND 63
    AND jsonb_typeof(original_file -> 'key') = 'string'
    AND length(original_file ->> 'key') BETWEEN 1 AND 1024
    AND jsonb_typeof(original_file -> 'filename') = 'string'
    AND length(btrim(original_file ->> 'filename')) BETWEEN 1 AND 255
    AND CASE WHEN jsonb_typeof(original_file -> 'sizeBytes') = 'number' THEN
      (original_file ->> 'sizeBytes')::numeric BETWEEN 1 AND 5242880
      AND trunc((original_file ->> 'sizeBytes')::numeric) = (original_file ->> 'sizeBytes')::numeric
      ELSE FALSE END
    AND original_file ->> 'contentType' = 'application/pdf'
    AND jsonb_typeof(original_file -> 'sha256') = 'string'
    AND original_file ->> 'sha256' ~ '^[0-9a-f]{64}$'
    AND CASE WHEN jsonb_typeof(original_file -> 'uploadedAt') = 'string'
      AND original_file ->> 'uploadedAt' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?Z$'
      THEN (original_file ->> 'uploadedAt')::timestamptz IS NOT NULL ELSE FALSE END
  )
) IS TRUE);
ALTER TABLE purchase_orders ADD CONSTRAINT po_required_when_submitted CHECK (
  status NOT IN ('SUBMITTED', 'APPROVED') OR
  (po_number IS NOT NULL AND po_date IS NOT NULL AND vendor_name IS NOT NULL
    AND document_total_paise IS NOT NULL AND original_file IS NOT NULL)
);

ALTER TABLE purchase_order_actions
  DROP CONSTRAINT actions_valid_transition,
  DROP CONSTRAINT actions_revision_and_reason;
ALTER TYPE "PoAction" RENAME TO "PoAction_legacy";
CREATE TYPE "PoAction" AS ENUM ('CREATED', 'UPDATED', 'SUBMITTED', 'APPROVED', 'REJECTED');
ALTER TABLE purchase_order_actions ALTER COLUMN action TYPE "PoAction" USING
  (CASE WHEN action::text = 'RESUBMITTED' THEN 'SUBMITTED' ELSE action::text END)::"PoAction";
DROP TYPE "PoAction_legacy";
ALTER TABLE purchase_order_actions ADD CONSTRAINT actions_valid_transition CHECK ((
  (action = 'CREATED' AND from_status IS NULL AND to_status = 'DRAFT') OR
  (action = 'UPDATED' AND from_status IS NOT NULL AND from_status = to_status AND to_status IN ('DRAFT', 'REJECTED')) OR
  (action = 'SUBMITTED' AND from_status IN ('DRAFT', 'REJECTED') AND to_status = 'SUBMITTED') OR
  (action = 'APPROVED' AND from_status = 'SUBMITTED' AND to_status = 'APPROVED') OR
  (action = 'REJECTED' AND from_status = 'SUBMITTED' AND to_status = 'REJECTED')
) IS TRUE);
ALTER TABLE purchase_order_actions ADD CONSTRAINT actions_revision_and_reason CHECK (
  po_version > 0
  AND (action <> 'REJECTED' OR (remark IS NOT NULL AND remark ~ '[^[:space:]]'))
  AND ((action IN ('CREATED', 'UPDATED') AND revision_id IS NULL)
    OR (action NOT IN ('CREATED', 'UPDATED') AND revision_id IS NOT NULL))
);

CREATE OR REPLACE FUNCTION enforce_purchase_order_write() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'DRAFT' OR NEW.version <> 1 THEN
      RAISE EXCEPTION 'A purchase order must start as version 1 in DRAFT' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF NEW.created_by_id <> OLD.created_by_id THEN
      RAISE EXCEPTION 'The original creator is immutable' USING ERRCODE = '23514';
    END IF;
    IF OLD.original_file IS NOT NULL AND NEW.original_file IS DISTINCT FROM OLD.original_file THEN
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
    WHERE u.id = NEW.actor_id AND u.is_active AND required_role = ANY(u.roles)) THEN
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

CREATE OR REPLACE FUNCTION require_purchase_order_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE expected_action "PoAction"; expected_from "PoStatus";
BEGIN
  IF TG_OP = 'INSERT' THEN expected_action := 'CREATED'; expected_from := NULL;
  ELSE
    expected_from := OLD.status;
    IF NEW.status = OLD.status THEN expected_action := 'UPDATED';
    ELSIF NEW.status = 'APPROVED' THEN expected_action := 'APPROVED';
    ELSIF NEW.status = 'REJECTED' THEN expected_action := 'REJECTED';
    ELSE expected_action := 'SUBMITTED'; END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM purchase_order_actions WHERE purchase_order_id = NEW.id
    AND po_version = NEW.version AND action = expected_action AND to_status = NEW.status
    AND from_status IS NOT DISTINCT FROM expected_from) THEN
    RAISE EXCEPTION 'Purchase order writes require matching transactional history' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

ALTER TABLE purchase_orders ENABLE TRIGGER purchase_order_write_guard;
ALTER TABLE purchase_orders ENABLE TRIGGER purchase_order_audit_required;
COMMIT;
