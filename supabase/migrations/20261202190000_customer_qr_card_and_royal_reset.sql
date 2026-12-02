-- =====================================================================
-- Customer QR (separate from the menu QR), 2026-12-02.
-- A sticker at the counter opens /card. There the customer types their mobile number and first
-- name and gets their own card: cashback balance, Royal points progress and visits.
--   * New number  -> registers the customer (same customer the cashier finds by phone).
--   * Known number -> opens the card only if the first name matches the one on file, so typing
--     someone else's number does not show their card.
--   * Rate limits: 5 tries per number per 10 minutes, 30 per device/IP per hour.
-- Example: Mona scans the counter sticker and types 01012345678 / "منى" -> she is registered
-- (C-00030). She orders 2 lattes and the cashier types the same number -> her card shows
-- "معاك 2 من 6" (if Royal points are on, 6 per reward) and her cashback balance.
-- Runs as one transaction in the SQL Editor: if any step fails, nothing changes.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.customer_card_attempts (
  id bigserial PRIMARY KEY,
  phone_key text NOT NULL,
  ip text,
  ok boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_card_attempts_phone_idx ON public.customer_card_attempts (phone_key, created_at);
CREATE INDEX IF NOT EXISTS customer_card_attempts_ip_idx ON public.customer_card_attempts (ip, created_at);
ALTER TABLE public.customer_card_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_card_attempts FROM PUBLIC, anon, authenticated;

-- Last 10 digits of an Egyptian mobile (01xxxxxxxxx, +201xxxxxxxxx, 00201...) -> "1xxxxxxxxx".
CREATE OR REPLACE FUNCTION public._phone_key(_phone text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT right(regexp_replace(COALESCE(_phone, ''), '\D', '', 'g'), 10)
$$;

CREATE OR REPLACE FUNCTION public._first_name_key(_name text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  -- First word, lower case, Arabic letter variants folded (أ/إ/آ -> ا, ة -> ه, ى -> ي).
  SELECT translate(lower(split_part(btrim(regexp_replace(COALESCE(_name, ''), '\s+', ' ', 'g')), ' ', 1)), 'أإآةى', 'اااهي')
$$;

-- Royal points + cashback for one customer card (used by both card pages).
CREATE OR REPLACE FUNCTION public.customer_card(_barcode text)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _c public.customers; _cfg jsonb; _next jsonb; _vr jsonb; _per int;
BEGIN
  SELECT * INTO _c FROM public.customers WHERE barcode = upper(btrim(_barcode)) AND is_active;
  IF _c.id IS NULL THEN RETURN NULL; END IF;
  _cfg := public.cashback_config(_c.company_id);
  _next := public._cashback_next(_cfg, _c.cashback_progress, _c.cashback_level);
  _vr := public.visit_rewards_config(_c.company_id);
  _per := GREATEST(COALESCE((_vr->>'visits_per_reward')::int, 10), 2);
  RETURN jsonb_build_object(
    'code', _c.code, 'name', _c.name, 'visits', _c.visits, 'barcode', _c.barcode,
    'company', (SELECT name FROM public.companies WHERE id = _c.company_id),
    'wallet_balance', _c.wallet_balance,
    'cashback_enabled', COALESCE((_cfg->>'enabled')::boolean, false),
    'target_amount', (_next->>'next_target')::numeric,
    'reward_amount', (_next->>'next_reward')::numeric,
    'to_next_reward', (_next->>'to_next_reward')::numeric,
    'points_enabled', COALESCE((_vr->>'enabled')::boolean, false),
    'points_balance', COALESCE(_c.points_balance, 0),
    'points_per_reward', _per,
    'points_mode', COALESCE(_vr->>'mode', 'item'));
END $function$;

-- The counter-QR page: open (or create) my card with my number + first name.
CREATE OR REPLACE FUNCTION public.customer_self_card(_phone text, _name text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _key text := public._phone_key(_phone); _nm text := btrim(regexp_replace(COALESCE(_name, ''), '\s+', ' ', 'g'));
  _ip text; _company uuid; _c public.customers; _tries int; _ip_tries int; _code text;
BEGIN
  BEGIN
    _ip := split_part(COALESCE(current_setting('request.headers', true)::jsonb->>'x-forwarded-for', ''), ',', 1);
  EXCEPTION WHEN others THEN _ip := NULL; END;
  _ip := NULLIF(btrim(_ip), '');

  IF _key !~ '^1[0125][0-9]{8}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bad_phone');
  END IF;
  IF char_length(_nm) < 2 OR char_length(_nm) > 60 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bad_name');
  END IF;

  SELECT count(*) INTO _tries FROM public.customer_card_attempts
   WHERE phone_key = _key AND NOT ok AND created_at > now() - interval '10 minutes';
  IF _ip IS NOT NULL THEN
    SELECT count(*) INTO _ip_tries FROM public.customer_card_attempts
     WHERE ip = _ip AND created_at > now() - interval '1 hour';
  END IF;
  IF _tries >= 5 OR COALESCE(_ip_tries, 0) >= 30 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'too_many');
  END IF;

  -- One café: the card belongs to the only (oldest) company.
  SELECT id INTO _company FROM public.companies ORDER BY created_at LIMIT 1;

  SELECT * INTO _c FROM public.customers
   WHERE company_id = _company AND public._phone_key(phone) = _key
   ORDER BY is_active DESC, created_at LIMIT 1;

  IF _c.id IS NOT NULL THEN
    IF NOT _c.is_active THEN
      INSERT INTO public.customer_card_attempts (phone_key, ip, ok) VALUES (_key, _ip, false);
      RETURN jsonb_build_object('ok', false, 'error', 'inactive');
    END IF;
    IF public._first_name_key(_c.name) <> public._first_name_key(_nm) THEN
      INSERT INTO public.customer_card_attempts (phone_key, ip, ok) VALUES (_key, _ip, false);
      RETURN jsonb_build_object('ok', false, 'error', 'name_mismatch');
    END IF;
    INSERT INTO public.customer_card_attempts (phone_key, ip, ok) VALUES (_key, _ip, true);
    RETURN jsonb_build_object('ok', true, 'created', false, 'barcode', _c.barcode);
  END IF;

  _code := 'C-' || lpad(nextval('public.customer_code_seq')::text, 5, '0');
  INSERT INTO public.customers (company_id, code, name, phone, barcode, notes)
  VALUES (_company, _code, _nm, '0' || _key,
          upper(substring(replace(gen_random_uuid()::text, '-', '') from 1 for 12)),
          'سجّل بنفسه من QR الزبون')
  RETURNING * INTO _c;
  INSERT INTO public.customer_card_attempts (phone_key, ip, ok) VALUES (_key, _ip, true);
  RETURN jsonb_build_object('ok', true, 'created', true, 'barcode', _c.barcode);
END $$;
REVOKE ALL ON FUNCTION public.customer_self_card(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.customer_self_card(text, text) TO anon, authenticated;

-- Old attempts are not needed after a day.
DELETE FROM public.customer_card_attempts WHERE created_at < now() - interval '1 day';

-- Royal points: restart counting from zero (all customers or one). Every change is written to the
-- points ledger as kind 'reset' and to the audit log, so nothing is lost.
CREATE OR REPLACE FUNCTION public.reset_royal_points(_customer_id uuid DEFAULT NULL, _reason text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _company uuid := public.current_company_id(); _n int; _profile uuid;
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'Only the Super Admin can reset royal points'; END IF;
  SELECT id INTO _profile FROM public.user_profiles WHERE auth_user_id = auth.uid() LIMIT 1;
  WITH changed AS (
    SELECT id, points_balance AS old FROM public.customers
     WHERE company_id = _company AND COALESCE(points_balance, 0) <> 0
       AND (_customer_id IS NULL OR id = _customer_id)
     FOR UPDATE),
  led AS (
    INSERT INTO public.customer_points_transactions (company_id, customer_id, kind, points, balance_after, description, created_by)
    SELECT _company, id, 'reset', -old, 0, 'تصفير النقاط الملكية' || COALESCE(' — ' || NULLIF(btrim(_reason), ''), ''), _profile FROM changed
    RETURNING customer_id),
  upd AS (
    UPDATE public.customers c SET points_balance = 0, updated_at = now() FROM changed WHERE c.id = changed.id RETURNING c.id)
  SELECT count(*) INTO _n FROM upd;
  PERFORM public.log_audit('royal_points.reset', 'loyalty', 'customers', _customer_id, NULL,
    jsonb_build_object('scope', CASE WHEN _customer_id IS NULL THEN 'all' ELSE 'one' END, 'customers', _n),
    NULLIF(btrim(COALESCE(_reason, '')), ''), NULL);
  RETURN _n;
END $$;
REVOKE ALL ON FUNCTION public.reset_royal_points(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_royal_points(uuid, text) TO authenticated;
