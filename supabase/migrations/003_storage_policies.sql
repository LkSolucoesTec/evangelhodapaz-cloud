
-- =====================================================
-- CENTRAL DA IGREJA V2.0 CLOUD
-- MIGRATION 003
-- STORAGE E SEGURANCA DE IMAGENS
-- =====================================================

begin;

-- =====================================================
-- 1. BUCKET PUBLICO
-- =====================================================

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'church-media',
  'church-media',
  true,
  5242880,
  array[
    'image/webp',
    'image/jpeg',
    'image/png'
  ]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- =====================================================
-- 2. BUCKET PRIVADO
-- =====================================================

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'church-drafts',
  'church-drafts',
  false,
  5242880,
  array[
    'image/webp',
    'image/jpeg',
    'image/png'
  ]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- =====================================================
-- 3. LEITURA ADMINISTRATIVA
-- =====================================================

create policy "Church admins read media"
on storage.objects
for select
to authenticated
using (
  bucket_id in (
    'church-media',
    'church-drafts'
  )
  and public.is_admin()
);

-- =====================================================
-- 4. UPLOAD DE IMAGENS
-- =====================================================

create policy "Church admins upload media"
on storage.objects
for insert
to authenticated
with check (
  bucket_id in (
    'church-media',
    'church-drafts'
  )
  and public.is_admin()
  and (storage.foldername(name))[1] in (
    'publications',
    'events',
    'gallery',
    'albums',
    'general'
  )
  and lower(storage.extension(name)) in (
    'webp',
    'jpg',
    'jpeg',
    'png'
  )
);

-- =====================================================
-- 5. ATUALIZACAO DE IMAGENS
-- =====================================================

create policy "Church admins update media"
on storage.objects
for update
to authenticated
using (
  bucket_id in (
    'church-media',
    'church-drafts'
  )
  and public.is_admin()
)
with check (
  bucket_id in (
    'church-media',
    'church-drafts'
  )
  and public.is_admin()
  and (storage.foldername(name))[1] in (
    'publications',
    'events',
    'gallery',
    'albums',
    'general'
  )
  and lower(storage.extension(name)) in (
    'webp',
    'jpg',
    'jpeg',
    'png'
  )
);

-- =====================================================
-- 6. EXCLUSAO ADMINISTRATIVA
-- =====================================================

create policy "Church admins delete media"
on storage.objects
for delete
to authenticated
using (
  bucket_id in (
    'church-media',
    'church-drafts'
  )
  and public.is_admin()
);

commit;

-- =====================================================
-- FIM DA MIGRATION 003
-- =====================================================
