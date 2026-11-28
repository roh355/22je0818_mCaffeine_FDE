-- Manual-entry POs can be submitted without an uploaded PDF. Headers and line
-- item totals are still validated by the API and the existing database guards.
ALTER TABLE purchase_orders DROP CONSTRAINT po_required_when_submitted;
ALTER TABLE purchase_orders ADD CONSTRAINT po_required_when_submitted CHECK (
  status NOT IN ('SUBMITTED', 'APPROVED') OR
  (po_number IS NOT NULL AND po_date IS NOT NULL AND vendor_name IS NOT NULL
    AND document_total_paise IS NOT NULL)
);
