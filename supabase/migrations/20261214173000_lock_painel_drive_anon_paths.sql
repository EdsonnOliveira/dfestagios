-- Tighten painel-drive: keep anon usable for public contract/termo uploads
-- (browser uses the anon key), but scope to known prefixes and drop update.

drop policy if exists "painel_drive_anon_select" on storage.objects;
drop policy if exists "painel_drive_anon_insert" on storage.objects;
drop policy if exists "painel_drive_anon_update" on storage.objects;
drop policy if exists "painel_drive_anon_delete" on storage.objects;

create policy "painel_drive_anon_select"
on storage.objects for select
to anon
using (
  bucket_id = 'painel-drive'
  and (
    name like 'contrato/%'
    or name like 'termo/%'
    or name like 'outro/%'
  )
);

create policy "painel_drive_anon_insert"
on storage.objects for insert
to anon
with check (
  bucket_id = 'painel-drive'
  and (
    name like 'contrato/%'
    or name like 'termo/%'
    or name like 'outro/%'
  )
);

create policy "painel_drive_anon_delete"
on storage.objects for delete
to anon
using (
  bucket_id = 'painel-drive'
  and (
    name like 'contrato/%'
    or name like 'termo/%'
    or name like 'outro/%'
  )
);
