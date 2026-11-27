CREATE OR REPLACE FUNCTION public.can_assign_analysis_org(_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $function$
  SELECT _org_id IS NULL OR EXISTS (
    SELECT 1
    FROM public.user_roles AS assigning_role
    WHERE assigning_role.user_id = auth.uid()
      AND (
        assigning_role.role IN ('supreme_controller', 'admin')
        OR (
          assigning_role.role = 'recruiter'
          AND assigning_role.org_id = _org_id
        )
      )
  );
$function$;

REVOKE ALL ON FUNCTION public.can_assign_analysis_org(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_assign_analysis_org(uuid) TO authenticated;

DROP POLICY "Users can create their own analyses" ON public.analyses;
CREATE POLICY "Users can create their own analyses"
  ON public.analyses
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND public.can_assign_analysis_org(org_id)
  );

DROP POLICY "Users can update their own analyses" ON public.analyses;
CREATE POLICY "Users can update their own analyses"
  ON public.analyses
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND public.can_assign_analysis_org(org_id)
  );