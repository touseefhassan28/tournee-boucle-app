-- Tournée Boucle — Phase 2 Migration 005
-- Multi-Depot Architecture, Dynamic Publications, Route Delegations & Audit Logging
-- Idempotent migration that preserves all existing Besançon / Boucle data.

-- ============================================================================
-- 1. UPGRADE DEPOTS TABLE
-- ============================================================================
ALTER TABLE public.depots
  ADD COLUMN IF NOT EXISTS city text NOT NULL DEFAULT 'Besançon',
  ADD COLUMN IF NOT EXISTS country text NOT NULL DEFAULT 'France',
  ADD COLUMN IF NOT EXISTS default_postal_code text NOT NULL DEFAULT '25000',
  ADD COLUMN IF NOT EXISTS settings jsonb NOT NULL DEFAULT '{"auto_advance_enabled": true, "map_turns_enabled": true, "auto_advance_radius_m": 38, "off_route_refetch_m": 45}'::jsonb;

-- ============================================================================
-- 2. PROFILES TABLE (Role-based access: super_admin, depot_manager, courier)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL DEFAULT '',
  full_name text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'courier' CHECK (role IN ('super_admin', 'depot_manager', 'courier')),
  depot_id uuid NULL REFERENCES public.depots(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_depot_id ON public.profiles (depot_id);
CREATE INDEX IF NOT EXISTS idx_profiles_email_lower ON public.profiles (lower(email));

-- ============================================================================
-- 3. UPGRADE ROUTES & CLIENTS TABLES
-- ============================================================================
ALTER TABLE public.routes
  ADD COLUMN IF NOT EXISTS assigned_courier_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS default_city text NOT NULL DEFAULT 'Besançon',
  ADD COLUMN IF NOT EXISTS default_postal_code text NOT NULL DEFAULT '25000',
  ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS idx_routes_assigned_courier ON public.routes (assigned_courier_id) WHERE assigned_courier_id IS NOT NULL;

ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS depot_id uuid NULL REFERENCES public.depots(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_clients_depot_id ON public.clients (depot_id);

-- ============================================================================
-- 4. ROUTE DELEGATIONS TABLE (Date-bounded substitute access)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.route_delegations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id uuid NOT NULL REFERENCES public.routes(id) ON DELETE CASCADE,
  substitute_email text NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  created_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS idx_route_delegations_route_id ON public.route_delegations (route_id);
CREATE INDEX IF NOT EXISTS idx_route_delegations_email_dates ON public.route_delegations (lower(substitute_email), start_date, end_date);

-- Normalize substitute_email to lowercase automatically
CREATE OR REPLACE FUNCTION app_private.normalize_delegation_email()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.substitute_email := lower(trim(NEW.substitute_email));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_route_delegations_email ON public.route_delegations;
CREATE TRIGGER trg_route_delegations_email
  BEFORE INSERT OR UPDATE ON public.route_delegations
  FOR EACH ROW EXECUTE FUNCTION app_private.normalize_delegation_email();

-- ============================================================================
-- 5. PUBLICATIONS TABLE (Database-driven dailies & magazines per depot)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.publications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  depot_id uuid NOT NULL REFERENCES public.depots(id) ON DELETE CASCADE,
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('daily', 'magazine')),
  color text NOT NULL DEFAULT '#64748B',
  default_days text NOT NULL DEFAULT 'LMMJVSD',
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (depot_id, name)
);

CREATE INDEX IF NOT EXISTS idx_publications_depot_sort ON public.publications (depot_id, sort_order);

DROP TRIGGER IF EXISTS trg_publications_updated_at ON public.publications;
CREATE TRIGGER trg_publications_updated_at
  BEFORE UPDATE ON public.publications
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();

-- ============================================================================
-- 6. AUDIT LOG TABLE & TRIGGER (Tracks changes on clients & publications)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  depot_id uuid NULL REFERENCES public.depots(id) ON DELETE SET NULL,
  route_id uuid NULL REFERENCES public.routes(id) ON DELETE SET NULL,
  table_name text NOT NULL,
  record_id uuid NULL,
  action text NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
  changed_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  old_data jsonb NULL,
  new_data jsonb NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_log_depot_created ON public.audit_log (depot_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_route_created ON public.audit_log (route_id, created_at DESC) WHERE route_id IS NOT NULL;

CREATE OR REPLACE FUNCTION app_private.log_audit_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old jsonb := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) ELSE NULL END;
  v_new jsonb := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END;
  v_ref jsonb := COALESCE(v_new, v_old);
  v_depot_id uuid := NULLIF(v_ref ->> 'depot_id', '')::uuid;
  v_route_id uuid := NULLIF(v_ref ->> 'route_id', '')::uuid;
  v_record_id uuid := NULLIF(v_ref ->> 'id', '')::uuid;
BEGIN
  IF v_depot_id IS NULL AND v_route_id IS NOT NULL THEN
    SELECT r.depot_id INTO v_depot_id FROM public.routes r WHERE r.id = v_route_id;
  END IF;

  INSERT INTO public.audit_log (
    depot_id, route_id, table_name, record_id, action, changed_by, old_data, new_data
  ) VALUES (
    v_depot_id, v_route_id, TG_TABLE_NAME, v_record_id, TG_OP, (SELECT auth.uid()), v_old, v_new
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_clients ON public.clients;
CREATE TRIGGER trg_audit_clients
  AFTER INSERT OR UPDATE OR DELETE ON public.clients
  FOR EACH ROW EXECUTE FUNCTION app_private.log_audit_event();

DROP TRIGGER IF EXISTS trg_audit_publications ON public.publications;
CREATE TRIGGER trg_audit_publications
  AFTER INSERT OR UPDATE OR DELETE ON public.publications
  FOR EACH ROW EXECUTE FUNCTION app_private.log_audit_event();

-- Auto-create profile row for newly registered auth.users
CREATE OR REPLACE FUNCTION app_private.handle_new_user_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_full_name text;
BEGIN
  v_full_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(trim(NEW.raw_user_meta_data ->> 'name'), ''),
    split_part(COALESCE(NEW.email, ''), '@', 1)
  );
  INSERT INTO public.profiles (id, email, full_name, role)
  VALUES (NEW.id, lower(COALESCE(NEW.email, '')), v_full_name, 'courier')
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auth_user_profile ON auth.users;
CREATE TRIGGER trg_auth_user_profile
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION app_private.handle_new_user_profile();

-- ============================================================================
-- 7. SEED DEFAULT DEPOT, BACKFILL ROUTES/CLIENTS, PROFILES & PUBLICATIONS
-- ============================================================================
DO $$
DECLARE
  v_depot_id uuid;
  v_owner_uid uuid;
  v_owner_email text;
  v_owner_name text;
BEGIN
  -- 7.1 Seed default Besançon depot if not present
  SELECT id INTO v_depot_id FROM public.depots WHERE lower(name) = lower('Besançon') LIMIT 1;
  IF v_depot_id IS NULL THEN
    INSERT INTO public.depots (name, city, country, default_postal_code)
    VALUES ('Besançon', 'Besançon', 'France', '25000')
    RETURNING id INTO v_depot_id;
  END IF;

  -- 7.2 Find current route owner (if any exists)
  SELECT rm.user_id INTO v_owner_uid
  FROM public.route_members rm
  WHERE rm.role = 'owner' AND rm.user_id IS NOT NULL
  ORDER BY rm.created_at ASC
  LIMIT 1;

  -- 7.3 Backfill routes (link to default depot + assigned_courier_id + default city/postal)
  UPDATE public.routes
  SET
    depot_id = COALESCE(depot_id, v_depot_id),
    assigned_courier_id = COALESCE(assigned_courier_id, v_owner_uid),
    default_city = COALESCE(NULLIF(default_city, ''), 'Besançon'),
    default_postal_code = COALESCE(NULLIF(default_postal_code, ''), '25000'),
    active = COALESCE(active, true)
  WHERE depot_id IS NULL OR assigned_courier_id IS NULL;

  -- 7.4 Backfill clients.depot_id from their route
  UPDATE public.clients c
  SET depot_id = r.depot_id
  FROM public.routes r
  WHERE c.route_id = r.id
    AND c.depot_id IS NULL;

  -- 7.5 Seed profiles for existing auth.users; promote owner to super_admin
  INSERT INTO public.profiles (id, email, full_name, role, depot_id)
  SELECT
    u.id,
    lower(COALESCE(u.email, '')),
    COALESCE(
      NULLIF(trim(u.raw_user_meta_data ->> 'full_name'), ''),
      NULLIF(trim(u.raw_user_meta_data ->> 'name'), ''),
      split_part(COALESCE(u.email, ''), '@', 1)
    ),
    CASE WHEN u.id = v_owner_uid THEN 'super_admin' ELSE 'courier' END,
    CASE WHEN u.id = v_owner_uid THEN NULL ELSE v_depot_id END
  FROM auth.users u
  ON CONFLICT (id) DO UPDATE
    SET role = CASE WHEN EXCLUDED.role = 'super_admin' THEN 'super_admin' ELSE public.profiles.role END;

  -- 7.6 Seed all current dailies & magazines for Besançon depot
  INSERT INTO public.publications (depot_id, name, type, color, default_days, active, sort_order)
  VALUES
    (v_depot_id, 'L''Est Républicain', 'daily',    '#22D3EE', 'LMMJVSD', true, 10),
    (v_depot_id, 'ici Besançon',       'daily',    '#FB923C', 'LMMJVSD', true, 20),
    (v_depot_id, 'Le Monde',           'daily',    '#EC4899', 'MMJVSD',  true, 30),
    (v_depot_id, 'Paris Match',        'magazine', '#FF2D55', 'Thu',     true, 40),
    (v_depot_id, 'Elle',               'magazine', '#E879F9', 'Thu',     true, 50),
    (v_depot_id, 'TV7',                'magazine', '#3B82F6', 'Mon',     true, 60),
    (v_depot_id, 'Télé Câble',         'magazine', '#FACC15', 'Mon',     true, 70),
    (v_depot_id, 'Maxi',               'magazine', '#22C55E', 'Mon',     true, 80),
    (v_depot_id, 'Le Point',           'magazine', '#A855F7', 'Thu',     true, 90),
    (v_depot_id, 'Marianne',           'magazine', '#F43F5E', 'Thu',     true, 100),
    (v_depot_id, 'Art et Décoration',  'magazine', '#14B8A6', 'Thu',     true, 110)
  ON CONFLICT (depot_id, name) DO NOTHING;
END $$;

-- ============================================================================
-- 8. UPGRADE RLS HELPER FUNCTIONS (super_admin, depot_manager, courier + delegations)
-- ============================================================================
CREATE OR REPLACE FUNCTION app_private.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.role = 'super_admin'
  );
$$;

CREATE OR REPLACE FUNCTION app_private.is_depot_admin(p_depot_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT app_private.is_super_admin()
  OR EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.role = 'depot_manager'
      AND p.depot_id = p_depot_id
  )
  OR EXISTS (
    SELECT 1
    FROM public.depot_members dm
    WHERE dm.depot_id = p_depot_id
      AND dm.user_id = (SELECT auth.uid())
      AND dm.role IN ('manager', 'admin')
  );
$$;

CREATE OR REPLACE FUNCTION app_private.has_active_delegation(p_route_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.route_delegations rd
    WHERE rd.route_id = p_route_id
      AND lower(rd.substitute_email) = lower(coalesce((SELECT auth.jwt() ->> 'email'), ''))
      AND CURRENT_DATE BETWEEN rd.start_date AND rd.end_date
  );
$$;

CREATE OR REPLACE FUNCTION app_private.has_route_access(p_route_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT app_private.is_super_admin()
  OR EXISTS (
    SELECT 1
    FROM public.routes r
    WHERE r.id = p_route_id
      AND (
        r.assigned_courier_id = (SELECT auth.uid())
        OR (r.depot_id IS NOT NULL AND app_private.is_depot_admin(r.depot_id))
      )
  )
  OR app_private.has_active_delegation(p_route_id)
  OR EXISTS (
    SELECT 1
    FROM public.route_members rm
    WHERE rm.route_id = p_route_id
      AND rm.user_id = (SELECT auth.uid())
      AND now() >= rm.active_from
      AND (rm.active_until IS NULL OR now() <= rm.active_until)
  );
$$;

CREATE OR REPLACE FUNCTION app_private.can_write_route_data(p_route_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT app_private.is_super_admin()
  OR EXISTS (
    SELECT 1
    FROM public.routes r
    WHERE r.id = p_route_id
      AND (
        r.assigned_courier_id = (SELECT auth.uid())
        OR (r.depot_id IS NOT NULL AND app_private.is_depot_admin(r.depot_id))
      )
  )
  OR app_private.has_active_delegation(p_route_id)
  OR EXISTS (
    SELECT 1
    FROM public.route_members rm
    WHERE rm.route_id = p_route_id
      AND rm.user_id = (SELECT auth.uid())
      AND rm.role IN ('owner', 'substitute')
      AND now() >= rm.active_from
      AND (rm.active_until IS NULL OR now() <= rm.active_until)
  );
$$;

CREATE OR REPLACE FUNCTION app_private.can_manage_route(p_route_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT app_private.is_super_admin()
  OR EXISTS (
    SELECT 1
    FROM public.routes r
    WHERE r.id = p_route_id
      AND (
        r.assigned_courier_id = (SELECT auth.uid())
        OR (r.depot_id IS NOT NULL AND app_private.is_depot_admin(r.depot_id))
      )
  )
  OR EXISTS (
    SELECT 1
    FROM public.route_members rm
    WHERE rm.route_id = p_route_id
      AND rm.user_id = (SELECT auth.uid())
      AND rm.role = 'owner'
      AND now() >= rm.active_from
      AND (rm.active_until IS NULL OR now() <= rm.active_until)
  );
$$;

CREATE OR REPLACE FUNCTION app_private.has_depot_access(p_depot_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT app_private.is_depot_admin(p_depot_id)
  OR EXISTS (
    SELECT 1
    FROM public.routes r
    WHERE r.depot_id = p_depot_id
      AND app_private.has_route_access(r.id)
  );
$$;

REVOKE ALL ON FUNCTION app_private.is_super_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.has_active_delegation(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.has_depot_access(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.is_super_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_private.has_active_delegation(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_private.has_depot_access(uuid) TO authenticated, service_role;

-- Update create_route RPC to link default depot + assigned_courier_id
CREATE OR REPLACE FUNCTION public.create_route(
  p_name text,
  p_depot_tour_codes text[] DEFAULT '{}'::text[],
  p_inbound_slug text DEFAULT NULL,
  p_mairie_baseline integer DEFAULT 18,
  p_language text DEFAULT 'en'
)
RETURNS public.routes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid;
  v_email text;
  v_slug text;
  v_depot_id uuid;
  v_city text := 'Besançon';
  v_postal text := '25000';
  v_route public.routes;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  v_email := lower(coalesce((SELECT auth.jwt() ->> 'email'), ''));
  v_slug := nullif(trim(coalesce(p_inbound_slug, '')), '');
  IF v_slug IS NULL THEN
    v_slug := lower(regexp_replace(trim(p_name), '[^a-zA-Z0-9]+', '-', 'g')) || '-' || substr(gen_random_uuid()::text, 1, 6);
  END IF;

  SELECT COALESCE(p.depot_id, (SELECT d.id FROM public.depots d ORDER BY d.created_at ASC LIMIT 1))
  INTO v_depot_id
  FROM public.profiles p
  WHERE p.id = v_uid;

  IF v_depot_id IS NOT NULL THEN
    SELECT d.city, d.default_postal_code INTO v_city, v_postal FROM public.depots d WHERE d.id = v_depot_id;
  END IF;

  INSERT INTO public.routes (depot_id, assigned_courier_id, name, depot_tour_codes, inbound_slug, mairie_baseline, language, default_city, default_postal_code)
  VALUES (
    v_depot_id,
    v_uid,
    trim(p_name),
    coalesce(p_depot_tour_codes, '{}'::text[]),
    v_slug,
    coalesce(p_mairie_baseline, 18),
    CASE WHEN p_language IN ('en', 'fr') THEN p_language ELSE 'en' END,
    coalesce(v_city, 'Besançon'),
    coalesce(v_postal, '25000')
  )
  RETURNING * INTO v_route;

  INSERT INTO public.route_members (route_id, user_id, role, invite_email)
  VALUES (v_route.id, v_uid, 'owner', nullif(v_email, ''));

  RETURN v_route;
END;
$$;

-- ============================================================================
-- 9. ENABLE RLS & POLICIES ON NEW/UPDATED TABLES
-- ============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.route_delegations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.publications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

-- depots: couriers with route access can read their depot settings; admins can update/insert
DROP POLICY IF EXISTS "depots_select" ON public.depots;
CREATE POLICY "depots_select" ON public.depots
  FOR SELECT TO authenticated
  USING (app_private.has_depot_access(id));

DROP POLICY IF EXISTS "depots_insert" ON public.depots;
CREATE POLICY "depots_insert" ON public.depots
  FOR INSERT TO authenticated
  WITH CHECK (app_private.is_super_admin());

DROP POLICY IF EXISTS "depots_update" ON public.depots;
CREATE POLICY "depots_update" ON public.depots
  FOR UPDATE TO authenticated
  USING (app_private.is_depot_admin(id))
  WITH CHECK (app_private.is_depot_admin(id));

-- profiles
DROP POLICY IF EXISTS "profiles_select" ON public.profiles;
CREATE POLICY "profiles_select" ON public.profiles
  FOR SELECT TO authenticated
  USING (
    (SELECT auth.uid()) = id
    OR app_private.is_super_admin()
    OR (depot_id IS NOT NULL AND app_private.is_depot_admin(depot_id))
  );

DROP POLICY IF EXISTS "profiles_update_self" ON public.profiles;
CREATE POLICY "profiles_update_self" ON public.profiles
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = id OR app_private.is_super_admin())
  WITH CHECK ((SELECT auth.uid()) = id OR app_private.is_super_admin());

-- route_delegations
DROP POLICY IF EXISTS "route_delegations_select" ON public.route_delegations;
CREATE POLICY "route_delegations_select" ON public.route_delegations
  FOR SELECT TO authenticated
  USING (
    app_private.can_manage_route(route_id)
    OR lower(substitute_email) = lower(coalesce((SELECT auth.jwt() ->> 'email'), ''))
  );

DROP POLICY IF EXISTS "route_delegations_insert" ON public.route_delegations;
CREATE POLICY "route_delegations_insert" ON public.route_delegations
  FOR INSERT TO authenticated
  WITH CHECK (app_private.can_manage_route(route_id));

DROP POLICY IF EXISTS "route_delegations_update" ON public.route_delegations;
CREATE POLICY "route_delegations_update" ON public.route_delegations
  FOR UPDATE TO authenticated
  USING (app_private.can_manage_route(route_id))
  WITH CHECK (app_private.can_manage_route(route_id));

DROP POLICY IF EXISTS "route_delegations_delete" ON public.route_delegations;
CREATE POLICY "route_delegations_delete" ON public.route_delegations
  FOR DELETE TO authenticated
  USING (app_private.can_manage_route(route_id));

-- publications
DROP POLICY IF EXISTS "publications_select" ON public.publications;
CREATE POLICY "publications_select" ON public.publications
  FOR SELECT TO authenticated
  USING (app_private.has_depot_access(depot_id));

DROP POLICY IF EXISTS "publications_insert" ON public.publications;
CREATE POLICY "publications_insert" ON public.publications
  FOR INSERT TO authenticated
  WITH CHECK (app_private.is_depot_admin(depot_id) OR app_private.has_depot_access(depot_id));

DROP POLICY IF EXISTS "publications_update" ON public.publications;
CREATE POLICY "publications_update" ON public.publications
  FOR UPDATE TO authenticated
  USING (app_private.is_depot_admin(depot_id) OR app_private.has_depot_access(depot_id))
  WITH CHECK (app_private.is_depot_admin(depot_id) OR app_private.has_depot_access(depot_id));

DROP POLICY IF EXISTS "publications_delete" ON public.publications;
CREATE POLICY "publications_delete" ON public.publications
  FOR DELETE TO authenticated
  USING (app_private.is_depot_admin(depot_id));

-- audit_log (read-only for admins; inserts happen via SECURITY DEFINER trigger)
DROP POLICY IF EXISTS "audit_log_select" ON public.audit_log;
CREATE POLICY "audit_log_select" ON public.audit_log
  FOR SELECT TO authenticated
  USING (
    app_private.is_super_admin()
    OR (depot_id IS NOT NULL AND app_private.is_depot_admin(depot_id))
  );

-- Explicit API grants for newly created tables
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles, public.route_delegations, public.publications, public.audit_log TO authenticated, service_role;
