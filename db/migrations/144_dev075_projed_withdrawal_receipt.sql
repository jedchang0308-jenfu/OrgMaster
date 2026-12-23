-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: consumes projed_contract.v_external_withdrawal_receipts_v1
-- compatibility: additive
-- Depends on ProJet 0070 before activation.
-- governance-review: DEV-075 / ProJet DEV-151
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- An active grant must never be published as withdrawn while ProJet still
-- accepts the old sessions. Pending invitations confer no resource access.
CREATE FUNCTION orgmaster_core.require_projed_withdrawal_receipt_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF to_regclass('projed_contract.v_external_withdrawal_receipts_v1') IS NULL THEN
    RAISE EXCEPTION 'PROJED_REVOCATION_CONTRACT_UNAVAILABLE';
  END IF;
  IF OLD.invitation_id IS DISTINCT FROM OLD.request_id::text OR NOT EXISTS (
    SELECT 1 FROM projed_contract.v_external_withdrawal_receipts_v1
    WHERE request_id=OLD.request_id
  ) THEN
    RAISE EXCEPTION 'EXTERNAL_CONFLICT';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION orgmaster_core.require_projed_withdrawal_receipt_v1() FROM PUBLIC;
CREATE TRIGGER require_projed_withdrawal_receipt_v1
BEFORE UPDATE OF status ON orgmaster_core.projed_external_requests_v1
FOR EACH ROW WHEN (OLD.status='ACTIVE' AND NEW.status='WITHDRAWN')
EXECUTE FUNCTION orgmaster_core.require_projed_withdrawal_receipt_v1();
COMMIT;
