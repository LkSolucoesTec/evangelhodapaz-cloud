import { supabase, supabaseConfig } from '../lib/supabase';
import { getCurrentAdmin, changeAdminPassword } from './auth';
import { listManagedUsers, deleteManagedUser, setManagedUserActive } from './users';
import { INITIAL_SETTINGS } from '../config/siteSettings';
import {
  uploadDraftImage,
  preparePublishedImage,
  getUniqueMediaReferences,
  getReferencedMediaKeys,
  serializeMediaReference,
} from './storage';

const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json' },
});
const clean = (v: unknown) => String(v ?? '').trim();
const required = (v: unknown) => { const value = clean(v); if (!value) throw new Error('Preencha os campos obrigatórios.'); return value; };
const statusOf = (v: unknown) => v === 'published' ? 'published' : 'draft';

export async function adminFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (!supabaseConfig.isConfigured) return fetch(url, init);
  try {
    const client = supabase;
    const admin = await getCurrentAdmin();
    if (!client || !admin) return reply({ error: 'Sessão inválida.' }, 401);
    const method = (init.method ?? 'GET').toUpperCase();
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : {};
    const [, , , resource, id, sub] = url.split('/');
    if (resource === 'password' && method === 'POST') {
      await changeAdminPassword(body.currentPassword, body.newPassword);
      return reply({ ok: true });
    }
    if (resource === 'users') {
      if (method === 'GET') return reply(await listManagedUsers());
      if (method === 'DELETE' && id) { await deleteManagedUser(id); return reply({ ok: true }); }
      if (method === 'PATCH' && id) { await setManagedUserActive(id, body.is_active === true); return reply({ ok: true }); }
      return reply({ error: 'Criação Cloud aguarda configuração de convite e confirmação de e-mail.' }, 409);
    }
    // =====================================================
// UPLOAD CLOUD — IMAGENS OTIMIZADAS EM WEBP
// =====================================================

if (resource === 'upload' && method === 'POST') {

  if (
    typeof body.dataUrl !== 'string' ||
    !body.dataUrl.startsWith('data:image/webp;base64,')
  ) {
    return reply({
      error: 'A imagem deve estar no formato WebP.',
    }, 400);
  }

  const url = await uploadDraftImage(
    body.dataUrl,
    'general'
  );

  return reply({
    ok: true,
    url,
  }, 201);
}
    if (resource === 'settings' && method === 'PUT') {
      const rows = Object.entries(body).filter(([key]) =>
        Object.prototype.hasOwnProperty.call(INITIAL_SETTINGS, key) &&
        !(admin.role === 'editor' && key.startsWith('pix_'))
      ).map(([key, value]) => ({ key, value: key === 'schedule' ? JSON.stringify(value) : clean(value) }));
      const { error } = await client.from('site_settings').upsert(rows);
      if (error) throw error;
      return reply({ ok: true });
    }
    const tables: Record<string,string> = { publications:'publications', events:'events', notices:'notices', prayers:'prayer_requests', albums:'gallery_albums', gallery:'gallery_photos' };
    const table = tables[resource];
    if (!table) return reply({ error: 'Operação não integrada.' }, 501);
    if (id && !/^\d+$/.test(id)) {
  return reply({ error: 'Identificador inválido.' }, 400);
}
 // =====================================================
// GALERIA CLOUD — ENVIO DE FOTOS PARA ÁLBUNS
// =====================================================

if (
  resource === 'albums' &&
  sub === 'photos' &&
  method === 'POST'
) {
  if (!id) {
    return reply({
      error: 'Identificador do álbum inválido.',
    }, 400);
  }

  if (
    !Array.isArray(body.photos) ||
    body.photos.length === 0 ||
    body.photos.length > 100
  ) {
    return reply({
      error: 'Selecione entre 1 e 100 fotografias.',
    }, 400);
  }

  // Verifica se o álbum existe.
  const { data: album, error: albumError } = await client
    .from('gallery_albums')
    .select('id, status, event_date')
    .eq('id', id)
    .single();

  if (albumError || !album) {
    return reply({
      error: 'Álbum não encontrado.',
    }, 404);
  }

  const rows = [];

  for (const photo of body.photos) {
    let imageUrl = required(photo.image_url);

    // Álbuns publicados recebem imagens públicas.
    if (album.status === 'published') {
      imageUrl = await preparePublishedImage(imageUrl);
    }

    rows.push({
      album_id: album.id,
      title: (clean(photo.title) || 'Foto').slice(0, 160),
      caption: clean(photo.caption).slice(0, 500),
      image_url: imageUrl,
      event_date: clean(photo.event_date) || album.event_date || '',
    });
  }

  // Registra as fotografias vinculadas ao álbum.
  const { data, error } = await client
    .from('gallery_photos')
    .insert(rows)
    .select();

  if (error) throw error;

  return reply({
    ok: true,
    count: data?.length || 0,
    photos: data,
  }, 201);
}

// =====================================================
// GALERIA CLOUD — EXCLUSÃO COMPLETA DO ÁLBUM
// =====================================================

if (resource === 'albums' && method === 'DELETE' && id) {

  // Recupera os dados do álbum.
  const { data: album, error: albumError } = await client
    .from('gallery_albums')
    .select('id, cover_url')
    .eq('id', id)
    .single();

  if (albumError || !album) {
    return reply({
      error: 'Álbum não encontrado.',
    }, 404);
  }

  // Recupera todas as fotografias vinculadas.
  const imageUrls: string[] = [
    clean(album.cover_url),
  ];

  const pageSize = 500;
  let offset = 0;

  while (true) {
    const { data: photos, error: photosError } = await client
      .from('gallery_photos')
      .select('id, image_url')
      .eq('album_id', id)
      .order('id')
      .range(offset, offset + pageSize - 1);

    if (photosError) throw photosError;

    for (const photo of photos || []) {
      imageUrls.push(clean(photo.image_url));
    }

    if (!photos || photos.length < pageSize) break;

    offset += pageSize;
  }

  // Identifica os arquivos gerenciados pelo Storage.
  const references = getUniqueMediaReferences(imageUrls);

  // Nesta etapa, apenas simula a exclusão.
  // Nenhum registro ou arquivo será removido.
  console.info(
    '[Central da Igreja] Prévia de exclusão do álbum:',
    {
      albumId: album.id,
      references,
    }
  );

  // Verifica arquivos utilizados por outros conteúdos.
const referencedKeys = await getReferencedMediaKeys(
  Number(album.id)
);

// Arquivos candidatos à exclusão.
const exclusive = references.filter(reference =>
  !referencedKeys.has(
    serializeMediaReference(reference)
  )
);

// Arquivos que precisam ser preservados.
const shared = references.filter(reference =>
  referencedKeys.has(
    serializeMediaReference(reference)
  )
);

console.info(
  '[Central da Igreja] Análise de exclusão do álbum:',
  {
    albumId: album.id,
    totalFiles: references.length,
    exclusive,
    shared,
  }
);

return reply({
  ok: false,
  error:
    `Simulação concluída. ` +
    `${exclusive.length} arquivos candidatos à exclusão e ` +
    `${shared.length} compartilhados.`,
  exclusive,
  shared,
}, 409);
}

    if (method === 'DELETE' && id) {
      const { data, error } = await client.from(table).delete().eq('id', id).select('id');
      if (error) throw error;
      if (!data?.length) return reply({ error: 'Registro não encontrado ou sem permissão.' }, 404);
      return reply({ ok: true });
    }
    let payload: Record<string, unknown>;
    if (resource === 'publications') {

  const title = required(body.title);
  const category = required(body.category);
  const content = required(body.content);
  const status = statusOf(body.status);

  let imageUrl = clean(body.image_url);

  // Publica a imagem somente quando necessário.
  if (status === 'published' && imageUrl) {
    imageUrl = await preparePublishedImage(imageUrl);
  }

  payload = {
    title,
    category,
    content,
    bible_reference: clean(body.bible_reference),
    image_url: imageUrl,
    published_date:
      clean(body.published_date) ||
      new Date().toISOString().slice(0, 10),
    status,
  };

  if (method === 'POST') {

    payload.slug =
      title
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 80) +
      '-' +
      crypto.randomUUID();

    payload.is_demo = false;
  }

    } else if (resource === 'events') {

  const name = required(body.name);
  const eventTime = required(body.event_time);
  const status = statusOf(body.status);

  let imageUrl = clean(body.image_url);

  // Publica a imagem otimizada no bucket público.
  if (status === 'published' && imageUrl) {
    imageUrl = await preparePublishedImage(imageUrl);
  }

  payload = {
    name,
    event_time: eventTime,
    event_date: clean(body.event_date),
    description: clean(body.description),
    location: clean(body.location) || 'Templo Sede',
    image_url: imageUrl,
    status,
    is_highlighted: Boolean(body.is_highlighted),
  };

} else if (resource === 'notices') {
      payload = { title: required(body.title), content: required(body.content), expires_at: clean(body.expires_at), status: body.status === 'draft' ? 'draft' : 'published', is_highlighted: Boolean(body.is_highlighted) };
    } else if (resource === 'albums') {
      payload = { title: required(body.title), description: clean(body.description), event_date: clean(body.event_date), cover_url: clean(body.cover_url), status: statusOf(body.status) };
    } else if (resource === 'prayers' && method === 'PATCH' && id) {
      payload = { status: body.status === 'prayed' ? 'prayed' : 'pending' };
    } else return reply({ error: 'Operação não integrada.' }, 501);
    if (method === 'POST' && !id && resource !== 'prayers') {
      const { data, error } = await client.from(table).insert(payload).select().single();
      if (error) throw error;
      return reply(data, 201);
    }
    if ((method === 'PUT' || method === 'PATCH') && id) {
      const { data, error } = await client.from(table).update(payload).eq('id', id).select().single();
      if (error) throw error;
      return reply(data);
    }
    return reply({ error: 'Operação não integrada.' }, 501);
  } catch (error) {
    const message = error && typeof error === 'object' && 'message' in error ? String(error.message) : 'Falha na operação.';
    return reply({ error: message }, 400);
  }
}
