-- Preserve the RPC result signature while exposing each row's authoritative TTL.
CREATE OR REPLACE FUNCTION public.pd_read_deals(p_now bigint)
RETURNS TABLE(data text, first_seen text) LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT pg_catalog.jsonb_set(d.data::jsonb, '{validUntil}', pg_catalog.to_jsonb(d.expires_at))::text, d.first_seen
  FROM public.price_deals AS d
  WHERE d.expires_at > p_now
    AND (d.data::jsonb->>'endsAt' IS NULL OR price_deals_private.epoch_ms(d.data::jsonb->>'endsAt') > p_now)
  ORDER BY d.first_seen DESC, d.id;
$$;

CREATE OR REPLACE FUNCTION public.pd_get_deal(p_id text, p_now bigint)
RETURNS TABLE(data text, first_seen text) LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT pg_catalog.jsonb_set(d.data::jsonb, '{validUntil}', pg_catalog.to_jsonb(d.expires_at))::text, d.first_seen
  FROM public.price_deals AS d
  WHERE d.id = p_id AND d.expires_at > p_now
    AND (d.data::jsonb->>'endsAt' IS NULL OR price_deals_private.epoch_ms(d.data::jsonb->>'endsAt') > p_now);
$$;

REVOKE ALL ON FUNCTION public.pd_read_deals(bigint), public.pd_get_deal(text,bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pd_read_deals(bigint), public.pd_get_deal(text,bigint) TO service_role;

-- A stable keyset avoids duplicate/missed boundary rows when scans insert offers
-- between catalog pages. first_seen is retained on price updates.
CREATE INDEX IF NOT EXISTS price_deals_catalog_cursor ON public.price_deals (first_seen DESC, id);
CREATE OR REPLACE FUNCTION public.pd_read_deals_page(
  p_now bigint, p_before_first_seen text DEFAULT NULL,
  p_before_id text DEFAULT NULL, p_limit integer DEFAULT 1000
)
RETURNS TABLE(data text, first_seen text, id text) LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT pg_catalog.jsonb_set(d.data::jsonb, '{validUntil}', pg_catalog.to_jsonb(d.expires_at))::text, d.first_seen, d.id
  FROM public.price_deals AS d
  WHERE d.expires_at > p_now
    AND (d.data::jsonb->>'endsAt' IS NULL OR price_deals_private.epoch_ms(d.data::jsonb->>'endsAt') > p_now)
    AND (p_before_first_seen IS NULL OR d.first_seen < p_before_first_seen
      OR (d.first_seen = p_before_first_seen AND d.id > p_before_id))
  ORDER BY d.first_seen DESC, d.id
  LIMIT LEAST(1000, GREATEST(1, COALESCE(p_limit,1000)));
$$;
REVOKE ALL ON FUNCTION public.pd_read_deals_page(bigint,text,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pd_read_deals_page(bigint,text,text,integer) TO service_role;
