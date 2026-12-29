-- Split depot_members FOR ALL policy into INSERT/UPDATE/DELETE to avoid overlapping SELECT policies
DROP POLICY IF EXISTS "depot_members_manage" ON public.depot_members;

CREATE POLICY "depot_members_insert" ON public.depot_members
  FOR INSERT TO authenticated
  WITH CHECK (app_private.is_depot_admin(depot_id));

CREATE POLICY "depot_members_update" ON public.depot_members
  FOR UPDATE TO authenticated
  USING (app_private.is_depot_admin(depot_id))
  WITH CHECK (app_private.is_depot_admin(depot_id));

CREATE POLICY "depot_members_delete" ON public.depot_members
  FOR DELETE TO authenticated
  USING (app_private.is_depot_admin(depot_id));
