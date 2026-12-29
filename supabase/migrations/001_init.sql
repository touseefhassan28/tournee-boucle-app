-- Tournée Boucle — Phase 2 Initial Schema, Indexes, Triggers, RPCs & RLS
-- Applied to Supabase Postgres (multi-user, offline-first Delta Sync)

CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC;
GRANT USAGE ON SCHEMA app_private TO authenticated;

CREATE TABLE IF NOT EXISTS public.depots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.depot_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  depot_id uuid NOT NULL REFERENCES public.depots(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('manager', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (depot_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.routes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  depot_id uuid NULL REFERENCES public.depots(id) ON DELETE SET NULL,
  name text NOT NULL,
  depot_tour_codes text[] NOT NULL DEFAULT '{}'::text[],
  inbound_slug text UNIQUE,
  mairie_baseline integer NOT NULL DEFAULT 18,
  mairie_count integer NULL,
  language text NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'fr')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.route_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id uuid NOT NULL REFERENCES public.routes(id) ON DELETE CASCADE,
  user_id uuid NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'substitute', 'viewer')),
  active_from timestamptz NOT NULL DEFAULT now(),
  active_until timestamptz NULL,
  invite_email text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.route_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id uuid NOT NULL REFERENCES public.routes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_date date NOT NULL DEFAULT CURRENT_DATE,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz NULL,
  stops_total integer NOT NULL DEFAULT 0,
  stops_completed integer NOT NULL DEFAULT 0,
  stops_missed integer NOT NULL DEFAULT 0,
  mairie_count integer NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id uuid NOT NULL REFERENCES public.routes(id) ON DELETE CASCADE,
  sort_order integer NOT NULL DEFAULT 0,
  street text NOT NULL DEFAULT '',
  number text NOT NULL DEFAULT '',
  building_key text NOT NULL DEFAULT '',
  name text NOT NULL DEFAULT '',
  subscriber_id text NULL,
  er_qty integer NOT NULL DEFAULT 0,
  er_edition text NOT NULL DEFAULT '',
  monde_qty integer NOT NULL DEFAULT 0,
  magazines jsonb NOT NULL DEFAULT '[]'::jsonb,
  mag_day text NOT NULL DEFAULT '',
  days text NOT NULL DEFAULT 'LMMJVSD',
  monde_days text NOT NULL DEFAULT '',
  door_code text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'new', 'stopped')),
  email_alert text NULL,
  lat double precision NULL,
  lng double precision NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id uuid NOT NULL REFERENCES public.routes(id) ON DELETE CASCADE,
  msg_date date NOT NULL DEFAULT CURRENT_DATE,
  tour text NOT NULL DEFAULT '',
  text_fr text NOT NULL DEFAULT '',
  text_en text NOT NULL DEFAULT '',
  pinned boolean NOT NULL DEFAULT false,
  type text NOT NULL DEFAULT 'info',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.delivery_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id uuid NOT NULL REFERENCES public.routes(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  logged_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  log_date date NOT NULL DEFAULT CURRENT_DATE,
  issue_type text NOT NULL CHECK (issue_type IN ('delivered', 'missed', 'short_qty', 'door_locked', 'other')),
  reason text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.magazine_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id uuid NOT NULL REFERENCES public.routes(id) ON DELETE CASCADE,
  week_start date NOT NULL,
  batch_type text NOT NULL CHECK (batch_type IN ('mon', 'thu')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'postponed', 'delivered')),
  assigned_day text NULL,
  delivered_date date NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (route_id, week_start, batch_type)
);

CREATE INDEX IF NOT EXISTS idx_depot_members_depot_id ON public.depot_members (depot_id);
CREATE INDEX IF NOT EXISTS idx_depot_members_user_id ON public.depot_members (user_id);
CREATE INDEX IF NOT EXISTS idx_routes_depot_id ON public.routes (depot_id);
CREATE INDEX IF NOT EXISTS idx_route_members_route_id ON public.route_members (route_id);
CREATE INDEX IF NOT EXISTS idx_route_members_user_id ON public.route_members (user_id);
CREATE INDEX IF NOT EXISTS idx_route_members_invite_email_lower ON public.route_members (lower(invite_email)) WHERE invite_email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_route_sessions_route_date ON public.route_sessions (route_id, session_date);
CREATE INDEX IF NOT EXISTS idx_route_sessions_user_id ON public.route_sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_clients_route_updated_at ON public.clients (route_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_clients_route_sort ON public.clients (route_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_clients_building_key ON public.clients (route_id, building_key);
CREATE INDEX IF NOT EXISTS idx_clients_subscriber_id ON public.clients (route_id, subscriber_id) WHERE subscriber_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_messages_route_created_at ON public.messages (route_id, created_at);
CREATE INDEX IF NOT EXISTS idx_delivery_logs_route_date ON public.delivery_logs (route_id, log_date);
CREATE INDEX IF NOT EXISTS idx_delivery_logs_client_id ON public.delivery_logs (client_id);
CREATE INDEX IF NOT EXISTS idx_delivery_logs_logged_by ON public.delivery_logs (logged_by);
CREATE INDEX IF NOT EXISTS idx_magazine_batches_route_week ON public.magazine_batches (route_id, week_start);

CREATE OR REPLACE FUNCTION app_private.set_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END;
$$;

DROP TRIGGER IF EXISTS trg_routes_updated_at ON public.routes;
CREATE TRIGGER trg_routes_updated_at BEFORE UPDATE ON public.routes FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
DROP TRIGGER IF EXISTS trg_clients_updated_at ON public.clients;
CREATE TRIGGER trg_clients_updated_at BEFORE UPDATE ON public.clients FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();
DROP TRIGGER IF EXISTS trg_magazine_batches_updated_at ON public.magazine_batches;
CREATE TRIGGER trg_magazine_batches_updated_at BEFORE UPDATE ON public.magazine_batches FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();

CREATE OR REPLACE FUNCTION app_private.is_depot_admin(p_depot_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.depot_members dm WHERE dm.depot_id = p_depot_id AND dm.user_id = (SELECT auth.uid()) AND dm.role IN ('manager', 'admin'));
$$;

CREATE OR REPLACE FUNCTION app_private.has_route_access(p_route_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.route_members rm WHERE rm.route_id = p_route_id AND rm.user_id = (SELECT auth.uid()) AND now() >= rm.active_from AND (rm.active_until IS NULL OR now() <= rm.active_until))
  OR EXISTS (SELECT 1 FROM public.routes r JOIN public.depot_members dm ON dm.depot_id = r.depot_id WHERE r.id = p_route_id AND dm.user_id = (SELECT auth.uid()) AND dm.role IN ('manager', 'admin'));
$$;

CREATE OR REPLACE FUNCTION app_private.can_write_route_data(p_route_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.route_members rm WHERE rm.route_id = p_route_id AND rm.user_id = (SELECT auth.uid()) AND rm.role IN ('owner', 'substitute') AND now() >= rm.active_from AND (rm.active_until IS NULL OR now() <= rm.active_until))
  OR EXISTS (SELECT 1 FROM public.routes r JOIN public.depot_members dm ON dm.depot_id = r.depot_id WHERE r.id = p_route_id AND dm.user_id = (SELECT auth.uid()) AND dm.role IN ('manager', 'admin'));
$$;

CREATE OR REPLACE FUNCTION app_private.can_manage_route(p_route_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.route_members rm WHERE rm.route_id = p_route_id AND rm.user_id = (SELECT auth.uid()) AND rm.role = 'owner' AND now() >= rm.active_from AND (rm.active_until IS NULL OR now() <= rm.active_until))
  OR EXISTS (SELECT 1 FROM public.routes r JOIN public.depot_members dm ON dm.depot_id = r.depot_id WHERE r.id = p_route_id AND dm.user_id = (SELECT auth.uid()) AND dm.role IN ('manager', 'admin'));
$$;

REVOKE ALL ON FUNCTION app_private.is_depot_admin(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.has_route_access(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.can_write_route_data(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.can_manage_route(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.is_depot_admin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION app_private.has_route_access(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION app_private.can_write_route_data(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION app_private.can_manage_route(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.claim_pending_invites() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_uid uuid; v_email text; v_count integer;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  v_email := lower(coalesce((SELECT auth.jwt() ->> 'email'), ''));
  IF v_email = '' THEN RETURN 0; END IF;
  UPDATE public.route_members SET user_id = v_uid WHERE user_id IS NULL AND invite_email IS NOT NULL AND lower(invite_email) = v_email;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_pending_invites() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_pending_invites() TO authenticated;

CREATE OR REPLACE FUNCTION public.create_route(p_name text, p_depot_tour_codes text[] DEFAULT '{}'::text[], p_inbound_slug text DEFAULT NULL, p_mairie_baseline integer DEFAULT 18, p_language text DEFAULT 'en') RETURNS public.routes LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_uid uuid; v_email text; v_slug text; v_route public.routes;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  v_email := lower(coalesce((SELECT auth.jwt() ->> 'email'), ''));
  v_slug := nullif(trim(coalesce(p_inbound_slug, '')), '');
  IF v_slug IS NULL THEN v_slug := lower(regexp_replace(trim(p_name), '[^a-zA-Z0-9]+', '-', 'g')) || '-' || substr(gen_random_uuid()::text, 1, 6); END IF;
  INSERT INTO public.routes (name, depot_tour_codes, inbound_slug, mairie_baseline, language)
  VALUES (trim(p_name), coalesce(p_depot_tour_codes, '{}'::text[]), v_slug, coalesce(p_mairie_baseline, 18), CASE WHEN p_language IN ('en', 'fr') THEN p_language ELSE 'en' END)
  RETURNING * INTO v_route;
  INSERT INTO public.route_members (route_id, user_id, role, invite_email) VALUES (v_route.id, v_uid, 'owner', nullif(v_email, ''));
  RETURN v_route;
END;
$$;
REVOKE ALL ON FUNCTION public.create_route(text, text[], text, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_route(text, text[], text, integer, text) TO authenticated;

ALTER TABLE public.depots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.depot_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.route_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.route_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.magazine_batches ENABLE ROW LEVEL SECURITY;

CREATE POLICY "depots_select" ON public.depots FOR SELECT TO authenticated USING (app_private.is_depot_admin(id));
CREATE POLICY "depots_update" ON public.depots FOR UPDATE TO authenticated USING (app_private.is_depot_admin(id)) WITH CHECK (app_private.is_depot_admin(id));
CREATE POLICY "depot_members_select" ON public.depot_members FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id OR app_private.is_depot_admin(depot_id));
CREATE POLICY "depot_members_manage" ON public.depot_members FOR ALL TO authenticated USING (app_private.is_depot_admin(depot_id)) WITH CHECK (app_private.is_depot_admin(depot_id));
CREATE POLICY "routes_select" ON public.routes FOR SELECT TO authenticated USING (app_private.has_route_access(id));
CREATE POLICY "routes_update" ON public.routes FOR UPDATE TO authenticated USING (app_private.can_manage_route(id)) WITH CHECK (app_private.can_manage_route(id));
CREATE POLICY "routes_delete" ON public.routes FOR DELETE TO authenticated USING (app_private.can_manage_route(id));
CREATE POLICY "route_members_select" ON public.route_members FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id OR app_private.can_manage_route(route_id));
CREATE POLICY "route_members_insert" ON public.route_members FOR INSERT TO authenticated WITH CHECK (app_private.can_manage_route(route_id));
CREATE POLICY "route_members_update" ON public.route_members FOR UPDATE TO authenticated USING (app_private.can_manage_route(route_id)) WITH CHECK (app_private.can_manage_route(route_id));
CREATE POLICY "route_members_delete" ON public.route_members FOR DELETE TO authenticated USING (app_private.can_manage_route(route_id));
CREATE POLICY "route_sessions_select" ON public.route_sessions FOR SELECT TO authenticated USING (app_private.has_route_access(route_id));
CREATE POLICY "route_sessions_insert" ON public.route_sessions FOR INSERT TO authenticated WITH CHECK (app_private.can_write_route_data(route_id) AND (SELECT auth.uid()) = user_id);
CREATE POLICY "route_sessions_update" ON public.route_sessions FOR UPDATE TO authenticated USING (app_private.can_write_route_data(route_id)) WITH CHECK (app_private.can_write_route_data(route_id));
CREATE POLICY "clients_select" ON public.clients FOR SELECT TO authenticated USING (app_private.has_route_access(route_id));
CREATE POLICY "clients_insert" ON public.clients FOR INSERT TO authenticated WITH CHECK (app_private.can_write_route_data(route_id));
CREATE POLICY "clients_update" ON public.clients FOR UPDATE TO authenticated USING (app_private.can_write_route_data(route_id)) WITH CHECK (app_private.can_write_route_data(route_id));
CREATE POLICY "clients_delete" ON public.clients FOR DELETE TO authenticated USING (app_private.can_manage_route(route_id));
CREATE POLICY "messages_select" ON public.messages FOR SELECT TO authenticated USING (app_private.has_route_access(route_id));
CREATE POLICY "messages_insert" ON public.messages FOR INSERT TO authenticated WITH CHECK (app_private.can_write_route_data(route_id));
CREATE POLICY "messages_update" ON public.messages FOR UPDATE TO authenticated USING (app_private.can_write_route_data(route_id)) WITH CHECK (app_private.can_write_route_data(route_id));
CREATE POLICY "delivery_logs_select" ON public.delivery_logs FOR SELECT TO authenticated USING (app_private.has_route_access(route_id));
CREATE POLICY "delivery_logs_insert" ON public.delivery_logs FOR INSERT TO authenticated WITH CHECK (app_private.can_write_route_data(route_id) AND (SELECT auth.uid()) = logged_by);
CREATE POLICY "delivery_logs_delete" ON public.delivery_logs FOR DELETE TO authenticated USING (app_private.can_write_route_data(route_id) AND (SELECT auth.uid()) = logged_by);
CREATE POLICY "magazine_batches_select" ON public.magazine_batches FOR SELECT TO authenticated USING (app_private.has_route_access(route_id));
CREATE POLICY "magazine_batches_insert" ON public.magazine_batches FOR INSERT TO authenticated WITH CHECK (app_private.can_write_route_data(route_id));
CREATE POLICY "magazine_batches_update" ON public.magazine_batches FOR UPDATE TO authenticated USING (app_private.can_write_route_data(route_id)) WITH CHECK (app_private.can_write_route_data(route_id));
