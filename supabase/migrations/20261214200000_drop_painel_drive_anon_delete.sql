-- Anon could delete any contrato/termo object under previous policy.
-- Public forms only need insert (+ select for signed download URLs via app).
-- Deletes of replaced files should run with service role or authenticated panel.

drop policy if exists "painel_drive_anon_delete" on storage.objects;
