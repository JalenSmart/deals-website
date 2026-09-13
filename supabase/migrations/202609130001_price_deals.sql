BEGIN;

CREATE SCHEMA IF NOT EXISTS price_deals_private;
REVOKE ALL ON SCHEMA price_deals_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA price_deals_private TO service_role;
GRANT USAGE ON SCHEMA public TO service_role;

CREATE TABLE IF NOT EXISTS public.price_deals (
  id text PRIMARY KEY,
  data text NOT NULL CHECK (jsonb_typeof(data::jsonb) = 'object'),
  first_seen text NOT NULL,
  last_seen text NOT NULL,
  expires_at bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS price_deals_expiry ON public.price_deals (expires_at);
CREATE INDEX IF NOT EXISTS price_deals_first_seen ON public.price_deals (first_seen DESC);
CREATE TABLE IF NOT EXISTS public.price_records (
  key text PRIMARY KEY,
  kind text NOT NULL,
  value text NOT NULL CHECK (value::jsonb IS NOT NULL),
  updated_at bigint NOT NULL,
  expires_at bigint
);
CREATE INDEX IF NOT EXISTS price_records_kind ON public.price_records (kind);
CREATE INDEX IF NOT EXISTS price_records_expiry ON public.price_records (expires_at);
CREATE TABLE IF NOT EXISTS public.price_locks (
  name text PRIMARY KEY,
  owner text NOT NULL,
  until bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS price_locks_expiry ON public.price_locks (until);
CREATE TABLE IF NOT EXISTS public.price_limits (
  key text PRIMARY KEY,
  count integer NOT NULL CHECK (count >= 0),
  expires_at bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS price_limits_expiry ON public.price_limits (expires_at);

ALTER TABLE public.price_deals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.price_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.price_locks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.price_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.price_deals, public.price_records, public.price_locks, public.price_limits FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.price_deals, public.price_records, public.price_locks, public.price_limits TO service_role;
-- No public/anon/authenticated RLS policies are created. service_role bypasses RLS.

CREATE OR REPLACE FUNCTION price_deals_private.epoch_ms(p_text text)
RETURNS bigint LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path = '' SET timezone = 'UTC'
AS $$
DECLARE v_time timestamptz;
BEGIN
  IF p_text IS NULL OR p_text = '' THEN RETURN NULL; END IF;
  BEGIN
    v_time := p_text::timestamptz;
    IF NOT pg_catalog.isfinite(v_time) THEN RETURN NULL; END IF;
    RETURN pg_catalog.floor(EXTRACT(EPOCH FROM v_time) * 1000)::bigint;
  EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow OR numeric_value_out_of_range THEN
    RETURN NULL;
  END;
END;
$$;
REVOKE ALL ON FUNCTION price_deals_private.epoch_ms(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION price_deals_private.epoch_ms(text) TO service_role;

CREATE OR REPLACE FUNCTION public.pd_read_deals(p_now bigint)
RETURNS TABLE(data text, first_seen text) LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT d.data, d.first_seen FROM public.price_deals AS d
  WHERE d.expires_at > p_now
    AND (d.data::jsonb->>'endsAt' IS NULL OR price_deals_private.epoch_ms(d.data::jsonb->>'endsAt') > p_now)
  ORDER BY d.first_seen DESC, d.id LIMIT 2500;
$$;

CREATE OR REPLACE FUNCTION public.pd_get_deal(p_id text, p_now bigint)
RETURNS TABLE(data text, first_seen text) LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT d.data, d.first_seen FROM public.price_deals AS d
  WHERE d.id = p_id AND d.expires_at > p_now
    AND (d.data::jsonb->>'endsAt' IS NULL OR price_deals_private.epoch_ms(d.data::jsonb->>'endsAt') > p_now);
$$;

CREATE OR REPLACE FUNCTION public.pd_write_deals(p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path = '' SET timezone = 'UTC'
AS $$
DECLARE
  v_now bigint := pg_catalog.floor(EXTRACT(EPOCH FROM pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_written bigint;
BEGIN
  IF p_rows IS NULL OR pg_catalog.jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'p_rows must be a JSON array' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.jsonb_array_elements(p_rows) AS e(row)
    WHERE pg_catalog.jsonb_typeof(e.row) <> 'object'
      OR NULLIF(e.row->>'id', '') IS NULL
      OR pg_catalog.length(e.row->>'id') > 600
      OR e.row->>'data' IS NULL
      OR e.row->>'expires_at' IS NULL
      OR price_deals_private.epoch_ms(e.row->>'first_seen') IS NULL
      OR price_deals_private.epoch_ms(e.row->>'last_seen') IS NULL
      OR pg_catalog.jsonb_typeof((e.row->>'data')::jsonb) <> 'object'
      OR price_deals_private.epoch_ms((e.row->>'data')::jsonb->>'lastChecked') IS NULL
      OR pg_catalog.jsonb_typeof((e.row->>'data')::jsonb->'price') IS DISTINCT FROM 'number'
  ) THEN RAISE EXCEPTION 'Invalid deal row' USING ERRCODE = '22023'; END IF;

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
    SELECT p.*, CASE WHEN p.payload->>'source' = 'bestbuy' THEN 3600000::bigint WHEN p.payload->>'source' = 'amazon' THEN 43200000::bigint ELSE 7200000::bigint END AS max_ttl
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
    expires_at = EXCLUDED.expires_at;
  GET DIAGNOSTICS v_written = ROW_COUNT;
  RETURN pg_catalog.jsonb_build_object('written', v_written);
END;
$$;

CREATE OR REPLACE FUNCTION public.pd_get_record(p_key text, p_now bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT (SELECT r.value::jsonb FROM public.price_records AS r
    WHERE r.key = p_key AND (r.expires_at IS NULL OR r.expires_at > p_now));
$$;

CREATE OR REPLACE FUNCTION public.pd_put_record(p_key text, p_kind text, p_value text, p_now bigint, p_expires bigint)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.price_records (key, kind, value, updated_at, expires_at)
  VALUES (p_key, p_kind, (p_value::jsonb)::text, p_now, p_expires)
  ON CONFLICT (key) DO UPDATE SET kind = EXCLUDED.kind, value = EXCLUDED.value, updated_at = EXCLUDED.updated_at, expires_at = EXCLUDED.expires_at;
  RETURN pg_catalog.jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.pd_list_records(p_kind text, p_now bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT COALESCE(pg_catalog.jsonb_agg(x.value::jsonb ORDER BY x.key), '[]'::jsonb)
  FROM (SELECT r.key, r.value FROM public.price_records AS r
    WHERE r.kind = p_kind AND (r.expires_at IS NULL OR r.expires_at > p_now)
    ORDER BY r.key LIMIT 1000) AS x;
$$;

CREATE OR REPLACE FUNCTION public.pd_claim(p_name text, p_owner text, p_now bigint, p_until bigint)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE v_claimed text;
BEGIN
  IF p_name IS NULL OR p_name = '' OR p_owner IS NULL OR p_owner = '' OR p_now IS NULL OR p_until IS NULL OR p_until <= p_now THEN RETURN false; END IF;
  INSERT INTO public.price_locks AS existing (name, owner, until) VALUES (p_name, p_owner, p_until)
  ON CONFLICT (name) DO UPDATE SET owner = EXCLUDED.owner, until = EXCLUDED.until
    WHERE existing.until <= p_now
  RETURNING name INTO v_claimed;
  RETURN v_claimed IS NOT NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.pd_release(p_name text, p_owner text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE v_deleted bigint;
BEGIN
  DELETE FROM public.price_locks WHERE name = p_name AND owner = p_owner;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN pg_catalog.jsonb_build_object('released', v_deleted > 0);
END;
$$;

CREATE OR REPLACE FUNCTION public.pd_consume_limit(p_key text, p_max integer, p_now bigint, p_expires bigint)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE v_count integer;
BEGIN
  IF p_key IS NULL OR p_key = '' OR p_max IS NULL OR p_max <= 0 OR p_now IS NULL OR p_expires IS NULL OR p_expires <= p_now THEN RETURN false; END IF;
  INSERT INTO public.price_limits AS existing (key, count, expires_at) VALUES (p_key, 1, p_expires)
  ON CONFLICT (key) DO UPDATE SET
    count = CASE WHEN existing.expires_at <= p_now THEN 1 ELSE existing.count + 1 END,
    expires_at = CASE WHEN existing.expires_at <= p_now THEN EXCLUDED.expires_at ELSE existing.expires_at END
  WHERE existing.expires_at <= p_now OR existing.count < p_max
  RETURNING count INTO v_count;
  RETURN v_count IS NOT NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.pd_withdraw_deals(p_ids text[], p_now bigint)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE v_updated bigint;
BEGIN
  UPDATE public.price_deals SET expires_at = LEAST(expires_at, p_now) WHERE id = ANY(p_ids);
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN pg_catalog.jsonb_build_object('withdrawn', v_updated);
END;
$$;

CREATE OR REPLACE FUNCTION public.pd_cleanup(p_now bigint)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE v_deals bigint; v_records bigint; v_limits bigint; v_locks bigint;
BEGIN
  DELETE FROM public.price_deals WHERE expires_at < p_now - 172800000;
  GET DIAGNOSTICS v_deals = ROW_COUNT;
  DELETE FROM public.price_records WHERE expires_at IS NOT NULL AND expires_at < p_now;
  GET DIAGNOSTICS v_records = ROW_COUNT;
  DELETE FROM public.price_limits WHERE expires_at < p_now;
  GET DIAGNOSTICS v_limits = ROW_COUNT;
  DELETE FROM public.price_locks WHERE until < p_now;
  GET DIAGNOSTICS v_locks = ROW_COUNT;
  RETURN pg_catalog.jsonb_build_object('deals', v_deals, 'records', v_records, 'limits', v_limits, 'locks', v_locks);
END;
$$;

REVOKE ALL ON FUNCTION public.pd_read_deals(bigint), public.pd_get_deal(text,bigint), public.pd_write_deals(jsonb), public.pd_get_record(text,bigint), public.pd_put_record(text,text,text,bigint,bigint), public.pd_list_records(text,bigint), public.pd_claim(text,text,bigint,bigint), public.pd_release(text,text), public.pd_consume_limit(text,integer,bigint,bigint), public.pd_withdraw_deals(text[],bigint), public.pd_cleanup(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pd_read_deals(bigint), public.pd_get_deal(text,bigint), public.pd_write_deals(jsonb), public.pd_get_record(text,bigint), public.pd_put_record(text,text,text,bigint,bigint), public.pd_list_records(text,bigint), public.pd_claim(text,text,bigint,bigint), public.pd_release(text,text), public.pd_consume_limit(text,integer,bigint,bigint), public.pd_withdraw_deals(text[],bigint), public.pd_cleanup(bigint) TO service_role;

CREATE OR REPLACE FUNCTION public.pd_watch_deals(p_source text,p_before bigint,p_now bigint)
RETURNS TABLE(data text,first_seen text) LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT d.data,d.first_seen FROM public.price_deals AS d
  WHERE d.expires_at>p_now AND d.data::jsonb->>'source'=p_source
    AND price_deals_private.epoch_ms(d.data::jsonb->>'lastChecked')<p_before
  ORDER BY price_deals_private.epoch_ms(d.data::jsonb->>'lastChecked') ASC LIMIT 100;
$$;
REVOKE ALL ON FUNCTION public.pd_watch_deals(text,bigint,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pd_watch_deals(text,bigint,bigint) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
