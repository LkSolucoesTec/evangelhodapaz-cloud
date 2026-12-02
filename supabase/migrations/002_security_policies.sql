
-- =====================================================
-- CENTRAL DA IGREJA V2.0 CLOUD
-- MIGRATION 002
-- AUTORIZACAO E SEGURANCA RLS
-- =====================================================

begin;

-- =====================================================
-- 1. FUNCOES DE AUTORIZACAO
-- =====================================================

create or replace function public.current_admin_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role
  from public.admin_profiles
  where id = auth.uid()
    and is_active = true
  limit 1;
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    public.current_admin_role()
      in ('dev', 'pastor', 'editor'),
    false
  );
$$;

create or replace function public.is_pastor_or_dev()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    public.current_admin_role()
      in ('dev', 'pastor'),
    false
  );
$$;

create or replace function public.is_dev()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    public.current_admin_role() = 'dev',
    false
  );
$$;

revoke all on function public.current_admin_role()
from public, anon, authenticated;

revoke all on function public.is_admin()
from public, anon, authenticated;

revoke all on function public.is_pastor_or_dev()
from public, anon, authenticated;

revoke all on function public.is_dev()
from public, anon, authenticated;

grant execute on function public.current_admin_role()
to authenticated;

grant execute on function public.is_admin()
to authenticated;

grant execute on function public.is_pastor_or_dev()
to authenticated;

grant execute on function public.is_dev()
to authenticated;

-- =====================================================
-- 2. PRIVILEGIOS DAS TABELAS
-- =====================================================

revoke all on table
  public.admin_profiles,
  public.publications,
  public.events,
  public.notices,
  public.prayer_requests,
  public.gallery_albums,
  public.gallery_photos,
  public.site_settings
from anon, authenticated;

grant select on table
  public.publications,
  public.events,
  public.notices,
  public.gallery_albums,
  public.gallery_photos,
  public.site_settings
to anon, authenticated;

grant select on table
  public.admin_profiles,
  public.prayer_requests
to authenticated;

grant insert, update, delete on table
  public.publications,
  public.events,
  public.notices,
  public.prayer_requests,
  public.gallery_albums,
  public.gallery_photos,
  public.site_settings
to authenticated;

-- =====================================================
-- 3. PERFIS ADMINISTRATIVOS
-- =====================================================

create policy "Read own admin profile"
on public.admin_profiles
for select
to authenticated
using (
  id = auth.uid()
);

create policy "Managers read editor profiles"
on public.admin_profiles
for select
to authenticated
using (
  public.is_pastor_or_dev()
  and role = 'editor'
);

create policy "Developer reads all profiles"
on public.admin_profiles
for select
to authenticated
using (
  public.is_dev()
);

-- Criacao, alteracao de cargos e exclusao de contas
-- serao realizadas por Edge Function segura.
-- Nenhum usuario altera seu proprio cargo diretamente.

-- =====================================================
-- 4. PUBLICACOES
-- =====================================================

create policy "Public reads published publications"
on public.publications
for select
to anon, authenticated
using (
  status = 'published'
);

create policy "Admins manage publications"
on public.publications
for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

-- =====================================================
-- 5. EVENTOS
-- =====================================================

create policy "Public reads published events"
on public.events
for select
to anon, authenticated
using (
  status = 'published'
  and (
    event_date = ''
    or event_date >= to_char(
      now() at time zone 'America/Sao_Paulo',
      'YYYY-MM-DD'
    )
  )
);

create policy "Admins manage events"
on public.events
for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

-- =====================================================
-- 6. AVISOS
-- =====================================================

create policy "Public reads active notices"
on public.notices
for select
to anon, authenticated
using (
  status = 'published'
  and (
    expires_at = ''
    or expires_at >= to_char(
      now() at time zone 'America/Sao_Paulo',
      'YYYY-MM-DD'
    )
  )
);

create policy "Admins manage notices"
on public.notices
for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

-- =====================================================
-- 7. PEDIDOS DE ORACAO
-- =====================================================

create policy "Admins manage prayer requests"
on public.prayer_requests
for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

-- Nao existe leitura publica de pedidos de oracao.
-- O site atualmente direciona pedidos ao WhatsApp.

-- =====================================================
-- 8. ALBUNS
-- =====================================================

create policy "Public reads published albums"
on public.gallery_albums
for select
to anon, authenticated
using (
  status = 'published'
);

create policy "Admins manage albums"
on public.gallery_albums
for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

-- =====================================================
-- 9. FOTOGRAFIAS
-- =====================================================

create policy "Public reads visible photos"
on public.gallery_photos
for select
to anon, authenticated
using (
  album_id is null
  or exists (
    select 1
    from public.gallery_albums as album
    where album.id = gallery_photos.album_id
      and album.status = 'published'
  )
);

create policy "Admins manage photos"
on public.gallery_photos
for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

-- =====================================================
-- 10. CONFIGURACOES PUBLICAS
-- =====================================================

create policy "Public reads church settings"
on public.site_settings
for select
to anon, authenticated
using (
  key in (
    'church_name',
    'church_subtitle',
    'presidents',
    'motto',
    'email',
    'whatsapp',
    'whatsapp_link',
    'address_line1',
    'address_line2',
    'address_full',
    'facebook_url',
    'instagram_url',
    'pastor_facebook_url',
    'gallery_external_url',
    'bible_online_url',
    'maps_embed_url',
    'maps_directions_url',
    'pix_key',
    'pix_key_type',
    'pix_beneficiary',
    'pix_city',
    'schedule'
  )
);

create policy "Pastor and dev manage settings"
on public.site_settings
for all
to authenticated
using (public.is_pastor_or_dev())
with check (public.is_pastor_or_dev());

create policy "Editors manage nonfinancial settings"
on public.site_settings
for all
to authenticated
using (
  public.current_admin_role() = 'editor'
  and key in (
    'church_name',
    'church_subtitle',
    'presidents',
    'motto',
    'email',
    'whatsapp',
    'whatsapp_link',
    'address_line1',
    'address_line2',
    'address_full',
    'facebook_url',
    'instagram_url',
    'pastor_facebook_url',
    'gallery_external_url',
    'bible_online_url',
    'maps_embed_url',
    'maps_directions_url',
    'schedule'
  )
)
with check (
  public.current_admin_role() = 'editor'
  and key in (
    'church_name',
    'church_subtitle',
    'presidents',
    'motto',
    'email',
    'whatsapp',
    'whatsapp_link',
    'address_line1',
    'address_line2',
    'address_full',
    'facebook_url',
    'instagram_url',
    'pastor_facebook_url',
    'gallery_external_url',
    'bible_online_url',
    'maps_embed_url',
    'maps_directions_url',
    'schedule'
  )
);

-- =====================================================
-- 11. ATUALIZACAO AUTOMATICA DE TIMESTAMPS
-- =====================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger admin_profiles_updated_at
before update on public.admin_profiles
for each row
execute function public.set_updated_at();

create trigger publications_updated_at
before update on public.publications
for each row
execute function public.set_updated_at();

create trigger events_updated_at
before update on public.events
for each row
execute function public.set_updated_at();

create trigger site_settings_updated_at
before update on public.site_settings
for each row
execute function public.set_updated_at();

-- =====================================================
-- 12. INDICES DE PERFORMANCE
-- =====================================================

create index idx_publications_status_date
on public.publications (status, published_date desc);

create index idx_publications_category
on public.publications (category);

create index idx_events_status_date
on public.events (status, event_date);

create index idx_notices_status_expiration
on public.notices (status, expires_at);

create index idx_gallery_photos_album
on public.gallery_photos (album_id);

create index idx_gallery_albums_status
on public.gallery_albums (status);

create index idx_prayer_requests_status
on public.prayer_requests (status);

commit;
