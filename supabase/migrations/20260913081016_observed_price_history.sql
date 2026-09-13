-- Observed listing prices and shared source-time ordering guards.
-- No backfill: existing first_seen, originalPrice and priceChangedAt are not history.
BEGIN;

-- PostgreSQL B-tree keys cannot hold an arbitrary 8-KB identity tuple. Hash the
-- index key while keeping/checking the complete tuple to avoid identity mixing.
CREATE FUNCTION price_deals_private.history_hash(p_key text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path=''
AS $$ SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_key,'UTF8')),'hex'); $$;

CREATE TABLE public.price_history_series (
  series_key text NOT NULL,
  series_hash text GENERATED ALWAYS AS (price_deals_private.history_hash(series_key)) STORED PRIMARY KEY,
  deal_id text NOT NULL,
  source text NOT NULL,
  currency text NOT NULL CHECK (currency='USD'),
  first_observed_at bigint NOT NULL,
  first_recorded_at bigint NOT NULL,
  last_observed_at bigint NOT NULL,
  last_recorded_at bigint NOT NULL,
  last_price_cents integer NOT NULL CHECK (last_price_cents BETWEEN 0 AND 100000000)
);
CREATE INDEX price_history_series_listing ON public.price_history_series(deal_id,last_observed_at DESC,series_hash);
CREATE INDEX price_history_series_retention ON public.price_history_series(last_recorded_at);
CREATE TABLE public.price_history_points (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  series_key text NOT NULL,
  series_hash text GENERATED ALWAYS AS (price_deals_private.history_hash(series_key)) STORED,
  deal_id text NOT NULL,
  observed_at bigint NOT NULL,
  recorded_at bigint NOT NULL,
  price_cents integer NOT NULL CHECK (price_cents BETWEEN 0 AND 100000000),
  UNIQUE(series_hash,observed_at)
);
CREATE INDEX price_history_points_listing ON public.price_history_points(deal_id,observed_at DESC,id DESC);
CREATE INDEX price_history_points_retention ON public.price_history_points(observed_at);
ALTER TABLE public.price_history_series ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.price_history_points ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.price_history_series,public.price_history_points FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.price_history_series,public.price_history_points TO service_role;
REVOKE ALL ON SEQUENCE public.price_history_points_id_seq FROM PUBLIC,anon,authenticated;
GRANT USAGE,SELECT ON SEQUENCE public.price_history_points_id_seq TO service_role;

CREATE FUNCTION price_deals_private.history_text(p_value jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $$
  SELECT CASE WHEN pg_catalog.jsonb_typeof(p_value)='string' THEN NULLIF(pg_catalog.btrim(p_value#>>'{}',
    U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'),'') END;
$$;
CREATE FUNCTION price_deals_private.history_key(p_values jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $$
  SELECT '['||pg_catalog.string_agg(e.value::text,',' ORDER BY e.position)||']'
  FROM pg_catalog.jsonb_array_elements(p_values) WITH ORDINALITY AS e(value,position);
$$;

CREATE FUNCTION price_deals_private.history_input(p_id text,p_data text,p_expires bigint,p_now bigint)
RETURNS TABLE(series_key text,deal_id text,source text,currency text,observed_at bigint,price_cents integer)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' SET timezone='UTC'
AS $$
DECLARE
  p jsonb; fields text[]; path text; raw jsonb; source_time text; obs bigint;
  amount numeric; membership jsonb; key_value text; normalized_time text;
BEGIN
  BEGIN p:=p_data::jsonb; EXCEPTION WHEN invalid_text_representation THEN RETURN; END;
  IF pg_catalog.jsonb_typeof(p) IS DISTINCT FROM 'object' THEN RETURN; END IF;
  fields:=ARRAY[
    price_deals_private.history_text(p->'source'),price_deals_private.history_text(p->'retailerId'),
    price_deals_private.history_text(p->'id'),price_deals_private.history_text(p->'url'),
    price_deals_private.history_text(p->'currency'),price_deals_private.history_text(p->'condition'),
    price_deals_private.history_text(p->'priceContext'),price_deals_private.history_text(p#>'{productIdentity,itemId}'),
    price_deals_private.history_text(p#>'{productIdentity,sellerId}'),price_deals_private.history_text(p#>'{productIdentity,variantId}'),
    price_deals_private.history_text(p#>'{productIdentity,offerId}'),price_deals_private.history_text(p#>'{sourceLocation,storeId}'),
    price_deals_private.history_text(p#>'{sourceLocation,postalCode}'),price_deals_private.history_text(p#>'{sourceLocation,city}'),
    COALESCE(price_deals_private.history_text(p#>'{sourceLocation,state}'),price_deals_private.history_text(p#>'{sourceLocation,stateOrProvinceCode}'))
  ];
  IF fields[3] IS DISTINCT FROM p_id OR pg_catalog.length(p_id) NOT BETWEEN 1 AND 200
    OR fields[1] IS NULL OR pg_catalog.length(fields[1]) NOT BETWEEN 1 AND 40
    OR fields[2] IS NULL OR pg_catalog.length(fields[2]) NOT BETWEEN 1 AND 40
    OR fields[4] IS NULL OR pg_catalog.length(fields[4]) NOT BETWEEN 1 AND 2048
    OR fields[5] IS DISTINCT FROM 'USD'
    OR fields[6] IS NULL OR fields[6] NOT IN ('new','used','open-box','refurbished','unknown') THEN RETURN; END IF;
  IF pg_catalog.jsonb_typeof(p->'membershipRequired') IS NOT NULL
    AND pg_catalog.jsonb_typeof(p->'membershipRequired') NOT IN ('null','boolean') THEN RETURN; END IF;
  FOREACH path IN ARRAY ARRAY['priceContext','productIdentity.itemId','productIdentity.sellerId','productIdentity.variantId','productIdentity.offerId','sourceLocation.storeId','sourceLocation.postalCode','sourceLocation.city','sourceLocation.state','sourceLocation.stateOrProvinceCode'] LOOP
    raw:=p#>pg_catalog.string_to_array(path,'.');
    IF pg_catalog.jsonb_typeof(raw) IS NOT NULL AND pg_catalog.jsonb_typeof(raw) NOT IN ('null','string') THEN RETURN; END IF;
  END LOOP;
  IF pg_catalog.length(fields[7])>80 OR pg_catalog.length(fields[8])>200 OR pg_catalog.length(fields[9])>200
    OR pg_catalog.length(fields[10])>200 OR pg_catalog.length(fields[11])>200 OR pg_catalog.length(fields[12])>200
    OR pg_catalog.length(fields[13])>40 OR pg_catalog.length(fields[14])>120 OR pg_catalog.length(fields[15])>120 THEN RETURN; END IF;
  IF pg_catalog.jsonb_typeof(p->'price') IS DISTINCT FROM 'number'
    OR pg_catalog.jsonb_typeof(p->'lastChecked') IS DISTINCT FROM 'string' THEN RETURN; END IF;
  amount:=(p->>'price')::numeric;
  IF amount<0 OR amount>1000000 OR pg_catalog.abs(amount*100-pg_catalog.round(amount*100))>=0.00001 THEN RETURN; END IF;
  source_time:=p->>'lastChecked';obs:=price_deals_private.epoch_ms(source_time);
  IF obs IS NULL OR obs<p_now-2592000000 OR obs>p_now+300000 OR p_expires<=p_now THEN RETURN; END IF;
  normalized_time:=pg_catalog.to_char(pg_catalog.to_timestamp(obs::double precision/1000),'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  IF normalized_time IS DISTINCT FROM (CASE WHEN pg_catalog.length(source_time)=20 THEN pg_catalog.substr(source_time,1,19)||'.000Z' ELSE source_time END) THEN RETURN; END IF;
  membership:=COALESCE(p->'membershipRequired','null'::jsonb);
  key_value:=price_deals_private.history_key(pg_catalog.jsonb_build_array(1,fields[1],fields[2],p_id,fields[4],fields[5],fields[6],membership,
    fields[7],fields[8],fields[9],fields[10],fields[11],fields[12],fields[13],fields[14],fields[15]));
  IF pg_catalog.length(key_value)>8192 THEN RETURN; END IF;
  RETURN QUERY SELECT key_value,p_id,fields[1],fields[5],obs,pg_catalog.round(amount*100)::integer;
END;
$$;

CREATE VIEW public.price_history_input_v1 WITH (security_invoker=true) AS
SELECT h.* FROM public.price_deals d CROSS JOIN LATERAL price_deals_private.history_input(
 d.id,d.data,d.expires_at,pg_catalog.floor(EXTRACT(EPOCH FROM pg_catalog.clock_timestamp())*1000)::bigint) h;
REVOKE ALL ON public.price_history_input_v1 FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.price_history_input_v1 TO service_role;

-- All regular and leased-collector writes pass this fence. No guard runs for an
-- expiry-only withdrawal; equal-time metadata refreshes cannot alter price/identity.
CREATE FUNCTION price_deals_private.history_guard()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=''
AS $$
DECLARE incoming jsonb:=NEW.data::jsonb; previous jsonb; incoming_at bigint; previous_at bigint; path text;
BEGIN
  incoming_at:=price_deals_private.epoch_ms(incoming->>'lastChecked');
  IF TG_OP='INSERT' THEN
    IF NOT EXISTS(SELECT 1 FROM public.price_deals d WHERE d.id=NEW.id)
      AND EXISTS(SELECT 1 FROM public.price_history_series s WHERE s.deal_id=NEW.id AND (incoming_at IS NULL OR s.last_observed_at>=incoming_at)) THEN RETURN NULL; END IF;
    RETURN NEW;
  END IF;
  previous:=OLD.data::jsonb;previous_at:=price_deals_private.epoch_ms(previous->>'lastChecked');
  IF (previous_at IS NOT NULL AND (incoming_at IS NULL OR incoming_at<previous_at))
    OR EXISTS(SELECT 1 FROM public.price_history_series s WHERE s.deal_id=NEW.id AND (incoming_at IS NULL OR s.last_observed_at>incoming_at)) THEN RETURN NULL; END IF;
  IF incoming_at=previous_at THEN
    FOREACH path IN ARRAY ARRAY['price','source','retailerId','id','url','currency','condition','membershipRequired','priceContext','productIdentity','sourceLocation'] LOOP
      IF NULLIF(incoming->path,'null'::jsonb) IS DISTINCT FROM NULLIF(previous->path,'null'::jsonb) THEN RETURN NULL; END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER price_history_guard_insert BEFORE INSERT ON public.price_deals FOR EACH ROW EXECUTE FUNCTION price_deals_private.history_guard();
CREATE TRIGGER price_history_guard_update BEFORE UPDATE OF data ON public.price_deals FOR EACH ROW EXECUTE FUNCTION price_deals_private.history_guard();

CREATE FUNCTION price_deals_private.history_record()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=''
AS $$
DECLARE h record;s public.price_history_series%ROWTYPE;clock_ms bigint;old_at bigint;
BEGIN
  clock_ms:=pg_catalog.floor(EXTRACT(EPOCH FROM pg_catalog.clock_timestamp())*1000)::bigint;
  SELECT * INTO h FROM price_deals_private.history_input(NEW.id,NEW.data,NEW.expires_at,clock_ms);
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF TG_OP='UPDATE' THEN
    old_at:=price_deals_private.epoch_ms(OLD.data::jsonb->>'lastChecked');
    IF old_at IS NOT NULL AND h.observed_at<=old_at THEN RETURN NULL; END IF;
  END IF;
  IF EXISTS(SELECT 1 FROM public.price_history_series w WHERE w.deal_id=NEW.id AND w.last_observed_at>=h.observed_at) THEN RETURN NULL; END IF;
  IF EXISTS(SELECT 1 FROM public.price_history_series x WHERE x.series_hash=price_deals_private.history_hash(h.series_key) AND x.series_key<>h.series_key) THEN
    RAISE EXCEPTION 'History identity hash collision' USING ERRCODE='22023';
  END IF;
  SELECT * INTO s FROM public.price_history_series x WHERE x.series_hash=price_deals_private.history_hash(h.series_key) AND x.series_key=h.series_key;
  IF NOT FOUND OR s.last_price_cents<>h.price_cents THEN
    INSERT INTO public.price_history_points(series_key,deal_id,observed_at,recorded_at,price_cents)
      VALUES(h.series_key,NEW.id,h.observed_at,clock_ms,h.price_cents) ON CONFLICT(series_hash,observed_at) DO NOTHING;
  END IF;
  INSERT INTO public.price_history_series AS current(series_key,deal_id,source,currency,first_observed_at,first_recorded_at,last_observed_at,last_recorded_at,last_price_cents)
    VALUES(h.series_key,NEW.id,h.source,h.currency,h.observed_at,clock_ms,h.observed_at,clock_ms,h.price_cents)
    ON CONFLICT(series_hash) DO UPDATE SET last_observed_at=EXCLUDED.last_observed_at,last_recorded_at=EXCLUDED.last_recorded_at,last_price_cents=EXCLUDED.last_price_cents
    WHERE current.series_key=EXCLUDED.series_key AND EXCLUDED.last_observed_at>current.last_observed_at;
  DELETE FROM public.price_history_points p WHERE p.deal_id=NEW.id AND (p.observed_at<clock_ms-2592000000 OR p.id NOT IN
    (SELECT keep.id FROM public.price_history_points keep WHERE keep.deal_id=NEW.id ORDER BY keep.observed_at DESC,keep.id DESC LIMIT 120));
  DELETE FROM public.price_history_points p WHERE p.deal_id=NEW.id AND p.series_hash NOT IN
    (SELECT keep.series_hash FROM public.price_history_series keep WHERE keep.deal_id=NEW.id ORDER BY keep.last_observed_at DESC,keep.series_key LIMIT 8);
  DELETE FROM public.price_history_series x WHERE x.deal_id=NEW.id AND x.series_hash NOT IN
    (SELECT keep.series_hash FROM public.price_history_series keep WHERE keep.deal_id=NEW.id ORDER BY keep.last_observed_at DESC,keep.series_key LIMIT 8);
  RETURN NULL;
END;
$$;
CREATE TRIGGER price_history_after_insert AFTER INSERT ON public.price_deals FOR EACH ROW EXECUTE FUNCTION price_deals_private.history_record();
CREATE TRIGGER price_history_after_observation AFTER UPDATE OF data,last_seen ON public.price_deals FOR EACH ROW EXECUTE FUNCTION price_deals_private.history_record();

CREATE FUNCTION public.pd_read_price_history(p_id text,p_series_key text,p_observed_through bigint,p_price_cents integer,p_now bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $$
DECLARE matched public.price_history_series%ROWTYPE;points jsonb;now_ms bigint;
BEGIN
  IF p_id IS NULL OR pg_catalog.length(p_id) NOT BETWEEN 1 AND 200 OR p_series_key IS NULL OR pg_catalog.length(p_series_key)>8192
    OR p_observed_through IS NULL OR p_price_cents IS NULL OR p_price_cents NOT BETWEEN 0 AND 100000000 OR p_now IS NULL THEN
    RAISE EXCEPTION 'Invalid history read' USING ERRCODE='22023';
  END IF;
  now_ms:=GREATEST(p_now,pg_catalog.floor(EXTRACT(EPOCH FROM pg_catalog.clock_timestamp())*1000)::bigint);
  SELECT s.* INTO matched FROM public.price_deals d
    CROSS JOIN LATERAL price_deals_private.history_input(d.id,d.data,d.expires_at,now_ms) h
    JOIN public.price_history_series s ON s.series_hash=price_deals_private.history_hash(h.series_key) AND s.series_key=h.series_key
  WHERE d.id=p_id AND h.series_key=p_series_key AND h.observed_at=p_observed_through AND h.price_cents=p_price_cents
    AND s.last_observed_at=p_observed_through AND s.last_price_cents=p_price_cents
    AND (d.data::jsonb->>'endsAt' IS NULL OR price_deals_private.epoch_ms(d.data::jsonb->>'endsAt')>now_ms)
    AND d.data::jsonb->>'availability' IS DISTINCT FROM 'out-of-stock';
  IF NOT FOUND THEN RETURN pg_catalog.jsonb_build_object('series',NULL,'points','[]'::jsonb,'pending',true); END IF;
  SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(p) ORDER BY p.observed_at),'[]'::jsonb) INTO points
    FROM (SELECT observed_at,recorded_at,price_cents FROM public.price_history_points
      WHERE series_hash=price_deals_private.history_hash(p_series_key) AND series_key=p_series_key AND observed_at>=now_ms-2592000000 AND observed_at<=p_observed_through
      ORDER BY observed_at DESC LIMIT 120) p;
  RETURN pg_catalog.jsonb_build_object('series',pg_catalog.to_jsonb(matched)-'series_hash','points',points,'pending',false);
END;
$$;

CREATE FUNCTION public.pd_cleanup_price_history(p_now bigint)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=''
AS $$
BEGIN
  DELETE FROM public.price_history_points WHERE id IN
    (SELECT id FROM public.price_history_points WHERE observed_at<p_now-2592000000 ORDER BY observed_at LIMIT 5000);
  DELETE FROM public.price_history_series WHERE series_hash IN
    (SELECT series_hash FROM public.price_history_series WHERE last_recorded_at<p_now-2592000000 ORDER BY last_recorded_at LIMIT 1000);
END;
$$;

REVOKE ALL ON FUNCTION price_deals_private.history_hash(text),price_deals_private.history_text(jsonb),price_deals_private.history_key(jsonb),
  price_deals_private.history_input(text,text,bigint,bigint),price_deals_private.history_guard(),price_deals_private.history_record(),
  public.pd_read_price_history(text,text,bigint,integer,bigint),public.pd_cleanup_price_history(bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION price_deals_private.history_hash(text),price_deals_private.history_text(jsonb),price_deals_private.history_key(jsonb),
  price_deals_private.history_input(text,text,bigint,bigint),price_deals_private.history_guard(),price_deals_private.history_record(),
  public.pd_read_price_history(text,text,bigint,integer,bigint),public.pd_cleanup_price_history(bigint) TO service_role;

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
  -- BEFORE history guards may skip stale rows. Only an actual source collision
  -- rejects the transaction; later valid rows and the lease still complete.
  IF EXISTS (
    SELECT 1 FROM pg_catalog.jsonb_array_elements(p_rows) AS e(row)
    JOIN public.price_deals AS d ON d.id=e.row->>'id'
    WHERE d.data::jsonb->>'source' IS DISTINCT FROM p_source
  ) THEN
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
  PERFORM public.pd_cleanup_price_history(p_now);
  RETURN pg_catalog.jsonb_build_object('deals', v_deals, 'records', v_records, 'limits', v_limits, 'locks', v_locks);
END;
$$;

COMMIT;
