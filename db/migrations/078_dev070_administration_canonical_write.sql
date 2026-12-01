-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core
-- contract-impact: private administration writer, same canonical bytes and receipt
-- compatibility: backward-compatible
-- governance-review: DEV-070
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- Scalars already have the required jsonb text representation. Only enter
-- the recursive function for children whose keys or elements need ordering.
CREATE OR REPLACE FUNCTION orgmaster_core.administration_canonical_json_v1(value jsonb)
RETURNS text LANGUAGE plpgsql IMMUTABLE STRICT SET search_path=pg_catalog AS $canonical$
BEGIN
  CASE jsonb_typeof(value)
    WHEN 'object' THEN
      RETURN (SELECT '{' || coalesce(string_agg(
        to_jsonb(key)::text || ':' || CASE WHEN jsonb_typeof(item) IN ('object','array')
          THEN orgmaster_core.administration_canonical_json_v1(item) ELSE item::text END,
        ',' ORDER BY key COLLATE "C"), '') || '}'
        FROM jsonb_each(value) AS entry(key,item));
    WHEN 'array' THEN
      RETURN (SELECT '[' || coalesce(string_agg(
        CASE WHEN jsonb_typeof(item) IN ('object','array')
          THEN orgmaster_core.administration_canonical_json_v1(item) ELSE item::text END,
        ',' ORDER BY ordinal), '') || ']'
        FROM jsonb_array_elements(value) WITH ORDINALITY AS entry(item,ordinal));
    ELSE
      RETURN value::text;
  END CASE;
END;
$canonical$;

-- Publishing includes every prior version. Render that document once, and
-- derive its content hash and stored byte count from the same text.
DO $writer$
DECLARE
  definition text := pg_get_functiondef(
    'orgmaster_core.submit_administration_command_private_v1(jsonb,text,text,jsonb)'::regprocedure);
  old_declaration constant text := 'next_document jsonb;';
  old_hash constant text := 'next_hash:=orgmaster_core.administration_sha256_v1(next_document);';
  old_length constant text := 'octet_length(orgmaster_core.administration_canonical_json_v1(next_document))';
  anchor text;
BEGIN
  FOREACH anchor IN ARRAY ARRAY[old_declaration, old_hash, old_length] LOOP
    IF length(definition) - length(replace(definition,anchor,'')) <> length(anchor) THEN
      RAISE EXCEPTION 'ADMINISTRATION_CANONICAL_WRITE_PREDECESSOR_DRIFT';
    END IF;
  END LOOP;
  definition := replace(definition,old_declaration,'next_document jsonb; canonical_document text;');
  definition := replace(definition,old_hash,$hash$canonical_document:=orgmaster_core.administration_canonical_json_v1(next_document);
 next_hash:=encode(public.digest(convert_to(canonical_document,'UTF8'),'sha256'),'hex');$hash$);
  EXECUTE replace(definition,old_length,'octet_length(canonical_document)');
END;
$writer$;
COMMIT;
