
import { supabase } from '../lib/supabase';
import { getCurrentAdmin } from './auth';

import type {
  Publication,
  ChurchEvent,
  Notice,
  PrayerRequest,
  GalleryPhoto,
  GalleryAlbum,
  SiteSettings,
} from '../types/church';

// =====================================================
// CENTRAL DA IGREJA V2.0 CLOUD
// SERVICO DE LEITURA ADMINISTRATIVA
// =====================================================

export interface AdminOverviewStats {
  publications: {
    total: number;
    published: number;
  };

  events: {
    total: number;
  };

  prayers: {
    total: number;
    pending: number;
  };

  notices: {
    total: number;
  };

  gallery: {
    total: number;
  };
}

export interface AdminData {
  overview: AdminOverviewStats;
  publications: Publication[];
  events: ChurchEvent[];
  notices: Notice[];
  prayers: PrayerRequest[];
  gallery: GalleryPhoto[];
  albums: GalleryAlbum[];
  settings: SiteSettings;
}

type DatabaseRow = Record<string, any>;

// =====================================================
// CLIENTE SUPABASE
// =====================================================

function getClient() {
  if (!supabase) {
    throw new Error(
      'Supabase ainda não configurado.'
    );
  }

  return supabase;
}

// =====================================================
// LEITURA PAGINADA
// Evita o limite padrao de registros do Supabase.
// =====================================================

async function readAllRows(
  table: string,
  orderColumn = 'id',
  ascending = false
): Promise<DatabaseRow[]> {

  const client = getClient();

  const pageSize = 500;

  const rows: DatabaseRow[] = [];

  let offset = 0;

  while (true) {
    let query = client
      .from(table)
      .select('*')
      .order(orderColumn, { ascending });

    if (orderColumn !== 'id' &&
        orderColumn !== 'key') {
      query = query.order('id', {
        ascending: false,
      });
    }

    const { data, error } = await query.range(
      offset,
      offset + pageSize - 1
    );

    if (error) {
      throw new Error(
        `Erro ao consultar ${table}: ${error.message}`
      );
    }

    const page = data ?? [];

    rows.push(...page);

    if (page.length < pageSize) {
      break;
    }

    offset += pageSize;
  }

  return rows;
}

// =====================================================
// CONFIGURACOES INSTITUCIONAIS
// =====================================================

function normalizeSettings(
  rows: DatabaseRow[],
  initialSettings: SiteSettings
): SiteSettings {

  const settings: SiteSettings = {
    ...initialSettings,
    schedule: [...initialSettings.schedule],
  };

  for (const row of rows) {
    const key = row.key as keyof SiteSettings;

    if (
      !Object.prototype.hasOwnProperty.call(
        settings,
        key
      )
    ) {
      continue;
    }

    if (key === 'schedule') {
      try {
        const schedule = JSON.parse(
          String(row.value)
        );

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
        console.warn(
          'Agenda inválida nas configurações.'
        );
      }

      continue;
    }

    settings[key] = String(row.value ?? '');
  }

  return settings;
}

// =====================================================
// CARREGAR DADOS ADMINISTRATIVOS
// =====================================================

export async function getAdminData(
  initialSettings: SiteSettings
): Promise<AdminData> {

  const admin = await getCurrentAdmin();

  if (!admin) {
    throw new Error(
      'Sessão expirada. Entre novamente.'
    );
  }

  // Consultas simultaneas para reduzir a espera.

  const [
    publicationRows,
    eventRows,
    noticeRows,
    prayerRows,
    photoRows,
    albumRows,
    settingsRows,
  ] = await Promise.all([

    readAllRows(
      'publications',
      'published_date'
    ),

    readAllRows('events'),

    readAllRows('notices'),

    readAllRows('prayer_requests'),

    readAllRows('gallery_photos'),

    readAllRows('gallery_albums'),

    readAllRows(
      'site_settings',
      'key',
      true
    ),

  ]);

  // ===================================================
  // PUBLICACOES
  // ===================================================

  const publications: Publication[] =
    publicationRows.map((row) => ({
      ...row,

      is_demo: Number(
        row.is_demo ?? false
      ),

      is_highlighted: Number(
        row.is_highlighted ?? false
      ),

    })) as Publication[];

  // ===================================================
  // EVENTOS
  // ===================================================

  const events: ChurchEvent[] =
    eventRows.map((row) => ({
      ...row,

      is_demo: Number(
        row.is_demo ?? false
      ),

      is_highlighted: Number(
        row.is_highlighted ?? false
      ),

    })) as ChurchEvent[];

  // ===================================================
  // AVISOS
  // ===================================================

  const notices: Notice[] =
    noticeRows.map((row) => ({
      ...row,

      is_highlighted: Number(
        row.is_highlighted ?? false
      ),

    })) as Notice[];

  // ===================================================
  // PEDIDOS DE ORACAO
  // ===================================================

  const prayers: PrayerRequest[] =
    prayerRows.map((row) => ({
      ...row,

      is_anonymous: Number(
        row.is_anonymous ?? false
      ),

      privacy_consent: Number(
        row.privacy_consent ?? false
      ),

    })) as PrayerRequest[];

  // ===================================================
  // GALERIA
  // ===================================================

  const gallery: GalleryPhoto[] =
    photoRows.map((row) => ({
      ...row,
      album_id: row.album_id ?? null,
    })) as GalleryPhoto[];

  // ===================================================
  // ALBUNS E FOTOGRAFIAS
  // ===================================================

  const photosByAlbum = new Map<
    number,
    GalleryPhoto[]
  >();

  for (const photo of gallery) {
    if (photo.album_id == null) {
      continue;
    }

    const photos =
      photosByAlbum.get(photo.album_id) ?? [];

    photos.push(photo);

    photosByAlbum.set(
      photo.album_id,
      photos
    );
  }

  const albums: GalleryAlbum[] =
    albumRows.map((row) => {

      const photos = [
        ...(photosByAlbum.get(row.id) ?? []),
      ].sort((a, b) => a.id - b.id);

      return {
        ...row,

        photos,

        photo_count: photos.length,

        cover_url:
          row.cover_url ||
          photos[0]?.image_url ||
          '',

      } as GalleryAlbum;
    });

  // ===================================================
  // CONFIGURACOES
  // ===================================================

  const settings = normalizeSettings(
    settingsRows,
    initialSettings
  );

  // ===================================================
  // ESTATISTICAS DO DASHBOARD
  // ===================================================

  const overview: AdminOverviewStats = {

    publications: {
      total: publications.length,

      published: publications.filter(
        (item) => item.status === 'published'
      ).length,
    },

    events: {
      total: events.length,
    },

    prayers: {
      total: prayers.length,

      pending: prayers.filter(
        (item) => item.status === 'pending'
      ).length,
    },

    notices: {
      total: notices.length,
    },

    gallery: {
      total: gallery.length,
    },

  };

  // Confirma que a conta continua autorizada
  // antes de entregar os dados ao painel.

  const currentAdmin = await getCurrentAdmin();

  if (
    !currentAdmin ||
    currentAdmin.id !== admin.id
  ) {
    throw new Error(
      'A sessão administrativa foi alterada.'
    );
  }

  return {
    overview,
    publications,
    events,
    notices,
    prayers,
    gallery,
    albums,
    settings,
  };
}
