ALTER TABLE purchase_orders
  ADD COLUMN deleted_at TIMESTAMPTZ(3);

DROP INDEX purchase_orders_po_number_key;
CREATE UNIQUE INDEX purchase_orders_po_number_key
  ON purchase_orders (po_number)
  WHERE deleted_at IS NULL;

ALTER TABLE purchase_orders ADD CONSTRAINT po_deleted_only_when_draft
  CHECK (deleted_at IS NULL OR status = 'DRAFT');

ALTER TABLE purchase_order_actions
  DROP CONSTRAINT actions_valid_transition,
  DROP CONSTRAINT actions_revision_and_reason;

ALTER TABLE purchase_order_actions ADD CONSTRAINT actions_valid_transition CHECK ((
  (action = 'CREATED' AND from_status IS NULL AND to_status = 'DRAFT') OR
  (action = 'UPDATED' AND from_status IS NOT NULL AND from_status = to_status AND to_status IN ('DRAFT', 'REJECTED')) OR
  (action = 'DELETED' AND from_status = 'DRAFT' AND to_status = 'DRAFT') OR
  (action = 'SUBMITTED' AND from_status IN ('DRAFT', 'REJECTED') AND to_status = 'SUBMITTED') OR
  (action = 'APPROVED' AND from_status = 'SUBMITTED' AND to_status = 'APPROVED') OR
  (action = 'REJECTED' AND from_status = 'SUBMITTED' AND to_status = 'REJECTED')
) IS TRUE);

ALTER TABLE purchase_order_actions ADD CONSTRAINT actions_revision_and_reason CHECK (
  po_version > 0
  AND (action <> 'REJECTED' OR (remark IS NOT NULL AND remark ~ '[^[:space:]]'))
  AND ((action IN ('CREATED', 'UPDATED', 'DELETED') AND revision_id IS NULL)
    OR (action NOT IN ('CREATED', 'UPDATED', 'DELETED') AND revision_id IS NOT NULL))
);

CREATE FUNCTION prevent_deleted_purchase_order_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'A deleted draft is immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW.deleted_at IS NOT NULL AND OLD.status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Only drafts may be deleted' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER purchase_order_deleted_guard BEFORE UPDATE ON purchase_orders
FOR EACH ROW EXECUTE FUNCTION prevent_deleted_purchase_order_mutation();

CREATE OR REPLACE FUNCTION enforce_line_item_write() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_id uuid; parent_status "PoStatus"; parent_deleted_at TIMESTAMPTZ(3);
BEGIN
  IF TG_OP = 'DELETE' THEN parent_id := OLD.purchase_order_id;
  ELSE parent_id := NEW.purchase_order_id; END IF;
  IF TG_OP = 'UPDATE' AND NEW.purchase_order_id <> OLD.purchase_order_id THEN
    RAISE EXCEPTION 'A line item cannot move to another purchase order' USING ERRCODE = '23514';
  END IF;
  SELECT status, deleted_at INTO parent_status, parent_deleted_at
    FROM purchase_orders WHERE id = parent_id FOR UPDATE;
  IF parent_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Deleted draft line items are immutable' USING ERRCODE = '23514';
  END IF;
  IF parent_status NOT IN ('DRAFT', 'REJECTED') THEN
    RAISE EXCEPTION 'Line items are locked in the current state' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION require_purchase_order_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE expected_action "PoAction"; expected_from "PoStatus";
BEGIN
  IF TG_OP = 'INSERT' THEN
    expected_action := 'CREATED';
    expected_from := NULL;
  ELSE
    expected_from := OLD.status;
    IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
      expected_action := 'DELETED';
    ELSIF NEW.status = OLD.status THEN
      expected_action := 'UPDATED';
    ELSIF NEW.status = 'APPROVED' THEN
      expected_action := 'APPROVED';
    ELSIF NEW.status = 'REJECTED' THEN
      expected_action := 'REJECTED';
    ELSE
      expected_action := 'SUBMITTED';
    END IF;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM purchase_order_actions
    WHERE purchase_order_id = NEW.id
      AND po_version = NEW.version
      AND action = expected_action
      AND to_status = NEW.status
      AND from_status IS NOT DISTINCT FROM expected_from
  ) THEN
    RAISE EXCEPTION 'Purchase order writes require matching transactional history' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
