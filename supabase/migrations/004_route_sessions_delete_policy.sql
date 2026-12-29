-- Allow couriers with write access to delete/reset an active route_session (e.g. Reset timer)
DROP POLICY IF EXISTS "route_sessions_delete" ON public.route_sessions;
CREATE POLICY "route_sessions_delete" ON public.route_sessions
  FOR DELETE TO authenticated
  USING (app_private.can_write_route_data(route_id));
