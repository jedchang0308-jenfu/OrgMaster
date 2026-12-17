SET ROLE jenfu_orgmaster_migrator;
DO $test$
DECLARE op text;
BEGIN
 FOREACH op IN ARRAY ARRAY[
  'UPDATE orgmaster_core.erp_admin_ratification_v1 SET valid_until=clock_timestamp() WHERE assignment_version=43',
  'DELETE FROM orgmaster_core.erp_admin_ratification_v1',
  'TRUNCATE orgmaster_core.erp_admin_ratification_v1'
 ] LOOP
  BEGIN
   EXECUTE op;
   RAISE EXCEPTION 'independent ratification mutation succeeded';
  EXCEPTION WHEN SQLSTATE '55000' THEN
   ASSERT SQLERRM LIKE 'ERP ratification is immutable.%';
  END;
 END LOOP;
 ASSERT (SELECT count(*)=2 AND bool_and(valid_until IS NULL) FROM orgmaster_core.erp_admin_ratification_v1);
END $test$;
RESET ROLE;
