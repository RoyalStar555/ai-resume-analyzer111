ALTER TABLE public.analyses
  ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.organizations(id),
  ADD COLUMN IF NOT EXISTS priority_score integer NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS next_retry_at timestamptz,
  ADD COLUMN IF NOT EXISTS composite_hash text,
  ADD COLUMN IF NOT EXISTS last_error text,
  ADD COLUMN IF NOT EXISTS cache_hit boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_analyses_user_queue_priority
  ON public.analyses (user_id, status, priority_score, created_at);

CREATE INDEX IF NOT EXISTS idx_analyses_org_queue_priority
  ON public.analyses (org_id, status, priority_score, created_at);

CREATE POLICY "Organization recruiters can view analyses"
  ON public.analyses
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.user_roles AS viewer_role
      WHERE viewer_role.user_id = auth.uid()
        AND (
          viewer_role.role IN ('supreme_controller', 'admin')
          OR (
            viewer_role.role = 'recruiter'
            AND viewer_role.org_id = analyses.org_id
          )
        )
    )
  );

ALTER PUBLICATION supabase_realtime ADD TABLE public.analyses;