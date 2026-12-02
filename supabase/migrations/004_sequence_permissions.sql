
-- =====================================================
-- CENTRAL DA IGREJA V2.0 CLOUD
-- MIGRATION 004
-- PERMISSOES DAS SEQUENCIAS DE IDENTIFICACAO
-- =====================================================

begin;

grant usage, select on sequence
  public.publications_id_seq,
  public.events_id_seq,
  public.notices_id_seq,
  public.prayer_requests_id_seq,
  public.gallery_albums_id_seq,
  public.gallery_photos_id_seq
to authenticated;

commit;
