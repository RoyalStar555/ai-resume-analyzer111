CREATE POLICY "Organization recruiters can update analyses"
  ON public.analyses
  FOR UPDATE
  TO authenticated
  USING (
    org_id IS NOT NULL
    AND public.can_assign_analysis_org(org_id)
  )
  WITH CHECK (
    org_id IS NOT NULL
    AND public.can_assign_analysis_org(org_id)
  );