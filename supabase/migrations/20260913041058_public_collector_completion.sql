BEGIN;
-- Prototype only. Root will place this in a CLI-created Site migration.
CREATE OR REPLACE FUNCTION public.pd_complete_public_collector(
  p_source text,
  p_lease text,
  p_rows jsonb,
  p_withdraw_ids text[],
  p_status jsonb,
  p_revision text
)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path = '' SET timezone = 'UTC'
AS $$
DECLARE
  v_lock public.price_locks%ROWTYPE;
  v_lease public.price_records%ROWTYPE;
  v_now bigint;
  v_lease_key text;
  v_row jsonb;
  v_payload jsonb;
  v_requested_expiry bigint;
  v_written bigint;
  v_expected bigint;
BEGIN
  IF p_source IS NULL OR p_source NOT IN ('bestbuy','newegg','walmart','samsclub','rei')
    OR p_lease IS NULL OR p_lease = '' OR pg_catalog.length(p_lease) > 256 THEN
    RETURN false;
  END IF;

  -- Every completion acquires these rows in the same order.
  SELECT l.* INTO v_lock FROM public.price_locks AS l
  WHERE l.name = 'scanner:' || p_source FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  v_lease_key := 'collector:public:' || p_source || ':lease';
  SELECT r.* INTO v_lease FROM public.price_records AS r
  WHERE r.key = v_lease_key FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  -- clock_timestamp is evaluated after lock waits, never supplied by the client.
  v_now := pg_catalog.floor(EXTRACT(EPOCH FROM pg_catalog.clock_timestamp()) * 1000)::bigint;
  IF v_lock.owner IS DISTINCT FROM p_lease OR v_lock.until <= v_now
    OR v_lease.kind IS DISTINCT FROM 'private'
    OR (v_lease.value::jsonb->>'consumed') IS NOT DISTINCT FROM 'true'
    OR v_lease.expires_at IS NULL OR v_lease.expires_at <= v_now
    OR (v_lease.value::jsonb->>'lease') IS DISTINCT FROM p_lease
    OR (v_lease.value::jsonb->>'source') IS DISTINCT FROM p_source THEN
    RETURN false;
  END IF;

  IF p_rows IS NULL OR pg_catalog.jsonb_typeof(p_rows) <> 'array'
    OR pg_catalog.jsonb_array_length(p_rows) > 500
    OR pg_catalog.octet_length(p_rows::text) > 2097152 THEN
    RAISE EXCEPTION 'Invalid or oversized completion rows' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(pg_catalog.cardinality(p_withdraw_ids), 0) > 2000
    OR COALESCE(pg_catalog.array_ndims(p_withdraw_ids), 1) > 1
    OR EXISTS (SELECT 1 FROM pg_catalog.unnest(p_withdraw_ids) AS x(id)
      WHERE x.id IS NULL OR x.id = '' OR pg_catalog.length(x.id) > 600) THEN
    RAISE EXCEPTION 'Invalid or oversized withdrawal IDs' USING ERRCODE = '22023';
  END IF;
  IF p_status IS NULL OR pg_catalog.jsonb_typeof(p_status) <> 'object'
    OR p_status->>'id' IS DISTINCT FROM p_source
    OR pg_catalog.octet_length(p_status::text) > 65536
    OR p_revision IS NULL OR p_revision = '' OR pg_catalog.length(p_revision) > 200 THEN
    RAISE EXCEPTION 'Invalid completion status or revision' USING ERRCODE = '22023';
  END IF;

  FOR v_row IN SELECT e.row FROM pg_catalog.jsonb_array_elements(p_rows) AS e(row) LOOP
    IF pg_catalog.jsonb_typeof(v_row) <> 'object'
      OR NULLIF(v_row->>'id', '') IS NULL OR pg_catalog.length(v_row->>'id') > 600
      OR pg_catalog.jsonb_typeof(v_row->'data') IS DISTINCT FROM 'string'
      OR v_row->>'expires_at' IS NULL
      OR price_deals_private.epoch_ms(v_row->>'first_seen') IS NULL
      OR price_deals_private.epoch_ms(v_row->>'last_seen') IS NULL THEN
      RAISE EXCEPTION 'Invalid deal row' USING ERRCODE = '22023';
    END IF;
    BEGIN
      v_payload := (v_row->>'data')::jsonb;
      v_requested_expiry := (v_row->>'expires_at')::bigint;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'Invalid deal JSON or expiry' USING ERRCODE = '22023';
    END;
    IF pg_catalog.jsonb_typeof(v_payload) IS DISTINCT FROM 'object'
      OR v_payload->>'id' IS DISTINCT FROM v_row->>'id'
      OR v_payload->>'source' IS DISTINCT FROM p_source
      OR price_deals_private.epoch_ms(v_payload->>'lastChecked') IS NULL
      OR pg_catalog.jsonb_typeof(v_payload->'price') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'Invalid or cross-source deal payload' USING ERRCODE = '22023';
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.jsonb_array_elements(p_rows) AS e(row)
    JOIN public.price_deals AS d ON d.id = e.row->>'id'
    WHERE d.data::jsonb->>'source' IS DISTINCT FROM p_source
  ) THEN RETURN false; END IF;

  SELECT pg_catalog.count(DISTINCT e.row->>'id') INTO v_expected
  FROM pg_catalog.jsonb_array_elements(p_rows) AS e(row);

  WITH deduplicated AS (
    SELECT DISTINCT ON (e.row->>'id') e.row
    FROM pg_catalog.jsonb_array_elements(p_rows) WITH ORDINALITY AS e(row, position)
    ORDER BY e.row->>'id', e.position DESC
  ), parsed AS (
    SELECT r.row->>'id' AS id, (r.row->>'data')::jsonb AS payload,
      r.row->>'first_seen' AS first_seen, r.row->>'last_seen' AS last_seen,
      (r.row->>'expires_at')::bigint AS requested_expiry
    FROM deduplicated AS r
  ), bounded AS (
    SELECT p.*, CASE WHEN p.payload->>'source' = 'bestbuy' THEN 10800000::bigint
      ELSE 7200000::bigint END AS max_ttl
    FROM parsed AS p
  )
  INSERT INTO public.price_deals AS existing (id, data, first_seen, last_seen, expires_at)
  SELECT b.id, b.payload::text, b.first_seen, b.last_seen,
    LEAST(b.requested_expiry, v_now + b.max_ttl,
      price_deals_private.epoch_ms(b.payload->>'lastChecked') + b.max_ttl,
      CASE WHEN b.payload->>'endsAt' IS NULL THEN b.requested_expiry
        ELSE COALESCE(price_deals_private.epoch_ms(b.payload->>'endsAt'), v_now) END)
  FROM bounded AS b ORDER BY b.id
  ON CONFLICT (id) DO UPDATE SET
    data = pg_catalog.jsonb_set(EXCLUDED.data::jsonb, '{priceChangedAt}',
      pg_catalog.to_jsonb(CASE
        WHEN (existing.data::jsonb->'price') IS DISTINCT FROM (EXCLUDED.data::jsonb->'price')
          OR existing.expires_at <= v_now THEN EXCLUDED.last_seen
        ELSE COALESCE(existing.data::jsonb->>'priceChangedAt', existing.first_seen)
      END), true)::text,
    last_seen = EXCLUDED.last_seen,
    expires_at = EXCLUDED.expires_at
  WHERE existing.data::jsonb->>'source' = p_source;
  GET DIAGNOSTICS v_written = ROW_COUNT;
  IF v_written <> v_expected THEN
    RAISE EXCEPTION 'Concurrent source ownership collision' USING ERRCODE = 'PDC01';
  END IF;

  UPDATE public.price_deals AS d SET expires_at = LEAST(d.expires_at, v_now)
  WHERE d.id = ANY(p_withdraw_ids) AND d.data::jsonb->>'source' = p_source;

  INSERT INTO public.price_records (key, kind, value, updated_at, expires_at)
  VALUES ('source:' || p_source, 'source', p_status::text, v_now, NULL),
    ('catalog:revision', 'system', pg_catalog.jsonb_build_object('value', p_revision)::text, v_now, NULL)
  ON CONFLICT (key) DO UPDATE SET kind = EXCLUDED.kind, value = EXCLUDED.value,
    updated_at = EXCLUDED.updated_at, expires_at = EXCLUDED.expires_at;

  UPDATE public.price_records AS r SET
    value = (r.value::jsonb || pg_catalog.jsonb_build_object(
      'consumed', true, 'consumedAt', v_now, 'finalizationNonce', p_revision,
      'transactionNow', v_now, 'completionState', p_status->>'state'))::text,
    updated_at = v_now
  WHERE r.key = v_lease_key AND r.kind = 'private'
    AND r.value::jsonb->>'lease' = p_lease AND r.value::jsonb->>'source' = p_source;
  DELETE FROM public.price_locks AS l WHERE l.name = 'scanner:' || p_source AND l.owner = p_lease;
  RETURN true;
EXCEPTION WHEN SQLSTATE 'PDC01' THEN
  -- Roll back every write if an ownership collision appeared after validation.
  RETURN false;
END;
$$;
REVOKE ALL ON FUNCTION public.pd_complete_public_collector(text,text,jsonb,text[],jsonb,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pd_complete_public_collector(text,text,jsonb,text[],jsonb,text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.pd_begin_public_collector(
  p_source text,
  p_lease text,
  p_value text,
  p_expires bigint
)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path = '' SET timezone = 'UTC'
AS $$
DECLARE
  v_lock public.price_locks%ROWTYPE;
  v_now bigint;
  v_value jsonb;
  v_expires bigint;
BEGIN
  IF p_source IS NULL OR p_source NOT IN ('bestbuy','newegg','walmart','samsclub','rei')
    OR p_lease IS NULL OR p_lease = '' OR pg_catalog.length(p_lease) > 256 THEN
    RETURN false;
  END IF;
  SELECT l.* INTO v_lock FROM public.price_locks AS l
  WHERE l.name = 'scanner:' || p_source FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  IF p_value IS NULL OR pg_catalog.octet_length(p_value) > 65536 THEN
    RAISE EXCEPTION 'Invalid or oversized collector lease payload' USING ERRCODE = '22023';
  END IF;
  BEGIN
    v_value := p_value::jsonb;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'Invalid collector lease JSON' USING ERRCODE = '22023';
  END;
  IF pg_catalog.jsonb_typeof(v_value) IS DISTINCT FROM 'object'
    OR v_value->>'source' IS DISTINCT FROM p_source
    OR v_value->>'lease' IS DISTINCT FROM p_lease
    OR v_value->>'mode' IS DISTINCT FROM 'public-v1'
    OR (v_value->>'consumed') IS NOT DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Invalid collector lease identity' USING ERRCODE = '22023';
  END IF;

  v_now := pg_catalog.floor(EXTRACT(EPOCH FROM pg_catalog.clock_timestamp()) * 1000)::bigint;
  IF v_lock.owner IS DISTINCT FROM p_lease OR v_lock.until <= v_now
    OR p_expires IS NULL OR p_expires <= v_now THEN
    RETURN false;
  END IF;
  v_expires := LEAST(p_expires, v_lock.until);
  INSERT INTO public.price_records (key, kind, value, updated_at, expires_at)
  VALUES ('collector:public:' || p_source || ':lease', 'private', v_value::text, v_now, v_expires)
  ON CONFLICT (key) DO UPDATE SET kind = EXCLUDED.kind, value = EXCLUDED.value,
    updated_at = EXCLUDED.updated_at, expires_at = EXCLUDED.expires_at;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.pd_begin_public_collector(text,text,text,bigint)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pd_begin_public_collector(text,text,text,bigint)
  TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
