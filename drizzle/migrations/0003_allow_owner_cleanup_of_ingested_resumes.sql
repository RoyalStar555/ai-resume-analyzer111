CREATE POLICY "Users can delete resumes from their private ingestion folder"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'enterprise_ingestion_vault'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );