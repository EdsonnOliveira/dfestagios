-- Public form uploads now go through /api/drive/form-upload (service role +
-- signed form-link token). Anon must not insert into painel-drive.

drop policy if exists "painel_drive_anon_insert" on storage.objects;
drop policy if exists "painel_drive_anon_select" on storage.objects;
drop policy if exists "painel_drive_anon_update" on storage.objects;
drop policy if exists "painel_drive_anon_delete" on storage.objects;
