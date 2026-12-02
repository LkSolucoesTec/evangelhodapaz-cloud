
import { supabase } from '../lib/supabase';
import type {
  PublicSiteData,
  SiteSettings,
  Publication,
  ChurchEvent,
  Notice,
  GalleryPhoto,
  GalleryAlbum,
} from '../types/church';

export async function getPublicSiteData(
  initialSettings: SiteSettings
): Promise<PublicSiteData> {
  const client = supabase;

  if (!client) {
    throw new Error('Supabase ainda não configurado.');
  }

  const today = new Date().toISOString().slice(0, 10);

  const [
    settingsResult,
    publicationsResult,
    eventsResult,
    noticesResult,
    photosResult,
    albumsResult,
  ] = await Promise.all([
    client
      .from('site_settings')
      .select('key, value'),

    client
      .from('publications')
      .select('*')
      .eq('status', 'published')
      .order('published_date', { ascending: false })
      .order('id', { ascending: false }),

    client
      .from('events')
      .select('*')
      .eq('status', 'published')
      .or(`event_date.eq.,event_date.gte.${today}`)
      .order('is_highlighted', { ascending: false })
      .order('event_date', { ascending: true })
      .order('id', { ascending: false }),

    client
      .from('notices')
      .select('*')
      .eq('status', 'published')
      .or(`expires_at.eq.,expires_at.gte.${today}`)
      .order('is_highlighted', { ascending: false })
      .order('id', { ascending: false }),

    client
      .from('gallery_photos')
      .select('*')
      .order('id', { ascending: false }),

    client
      .from('gallery_albums')
      .select('*')
      .eq('status', 'published')
      .order('id', { ascending: false }),
  ]);

  const results = [
    settingsResult,
    publicationsResult,
    eventsResult,
    noticesResult,
    photosResult,
    albumsResult,
  ];

  for (const result of results) {
    if (result.error) {
      throw new Error(result.error.message);
    }
  }

  // Configurações da igreja
  const settings = { ...initialSettings };

  for (const row of settingsResult.data ?? []) {
    const key = row.key as keyof SiteSettings;

    if (!Object.prototype.hasOwnProperty.call(settings, key)) {
      continue;
    }

    if (key === 'schedule') {
      try {
        const schedule = JSON.parse(row.value);

        if (
          Array.isArray(schedule) &&
          schedule.every(
            (item) =>
              item &&
              typeof item.day === 'string' &&
              typeof item.time === 'string' &&
              typeof item.title === 'string'
          )
        ) {
          settings.schedule = schedule;
        }
      } catch {
        settings.schedule = initialSettings.schedule;
      }
    } else {
      settings[key] = String(row.value);
    }
  }

  // Compatibilidade PostgreSQL / SQLite
  const publications: Publication[] = (
    publicationsResult.data ?? []
  ).map((item) => ({
    ...item,
    is_demo: Number(item.is_demo),
    is_highlighted: Number(item.is_highlighted ?? false),
  }));

  const events: ChurchEvent[] = (
    eventsResult.data ?? []
  ).map((item) => ({
    ...item,
    is_demo: Number(item.is_demo),
    is_highlighted: Number(item.is_highlighted ?? false),
  }));

  // Preserva a ordenação original dos eventos.
  events.sort((a, b) =>
    Number(b.is_highlighted ?? 0) -
      Number(a.is_highlighted ?? 0) ||
    Number(a.event_date === '') -
      Number(b.event_date === '') ||
    a.event_date.localeCompare(b.event_date) ||
    b.id - a.id
  );

  const notices: Notice[] = (
    noticesResult.data ?? []
  ).map((item) => ({
    ...item,
    is_highlighted: Number(item.is_highlighted),
  }));

  // Palavra do Dia: última publicação por ID
  const wordOfTheDay =
    publications
      .filter((item) => item.category === 'palavra_do_dia')
      .sort((a, b) => b.id - a.id)[0] ?? null;

  // Galeria pública
  const publishedAlbumIds = new Set<number>(
    (albumsResult.data ?? []).map((album) => album.id)
  );

  const gallery: GalleryPhoto[] = (
    photosResult.data ?? []
  ).filter(
    (photo) =>
      photo.album_id == null ||
      publishedAlbumIds.has(photo.album_id)
  );

  const albums: GalleryAlbum[] = (
    albumsResult.data ?? []
  ).map((album) => {
    const photos = gallery
      .filter((photo) => photo.album_id === album.id)
      .sort((a, b) => a.id - b.id);

    return {
      ...album,
      photos,
      photo_count: photos.length,
      cover_url:
        album.cover_url ||
        photos[0]?.image_url ||
        '',
    };
  });

  return {
    settings,
    wordOfTheDay,
    publications,
    events,
    notices,
    gallery,
    albums,
  };
}
