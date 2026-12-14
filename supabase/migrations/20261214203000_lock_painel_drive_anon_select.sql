-- Anon could list/download every contrato/termo/outro object via the public key.
-- Keep insert for public contract/aceite uploads only; reads go through Next.js
-- /api/drive/signed-url with service role + auth/token checks.

drop policy if exists "painel_drive_anon_select" on storage.objects;
drop policy if exists "painel_drive_anon_delete" on storage.objects;
drop policy if exists "painel_drive_anon_update" on storage.objects;
drop policy if exists "painel_drive_anon_insert" on storage.objects;

create policy "painel_drive_anon_insert"
on storage.objects for insert
to anon
with check (
  bucket_id = 'painel-drive'
  and (
    name like 'contrato/%'
    or name like 'termo/%'
  )
);
