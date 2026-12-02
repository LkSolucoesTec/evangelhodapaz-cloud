
import { supabase } from '../lib/supabase';
import { getCurrentAdmin } from './auth';

// =====================================================
// CENTRAL DA IGREJA V2.0 CLOUD
// SERVIÇO DE ARMAZENAMENTO DE IMAGENS
// =====================================================

export const STORAGE_BUCKETS = {
  public: 'church-media',
  private: 'church-drafts',
} as const;

export type MediaFolder =
  | 'publications'
  | 'events'
  | 'gallery'
  | 'albums'
  | 'general';

export type MediaReference = {
  bucket: typeof STORAGE_BUCKETS[keyof typeof STORAGE_BUCKETS];
  path: string;
};

const MAX_FILE_SIZE = 5 * 1024 * 1024;

const ALLOWED_FOLDERS: MediaFolder[] = [
  'publications',
  'events',
  'gallery',
  'albums',
  'general',
];

// =====================================================
// CLIENTE AUTENTICADO
// =====================================================

async function getStorageClient() {
  if (!supabase) {
    throw new Error('Supabase não configurado.');
  }

  const admin = await getCurrentAdmin();

  if (!admin) {
    throw new Error('Sessão expirada. Entre novamente.');
  }

  return supabase;
}

// =====================================================
// VALIDAR E CONVERTER IMAGEM WEBP
// =====================================================

function dataUrlToBlob(dataUrl: string): Blob {
  const prefix = 'data:image/webp;base64,';

  if (
    typeof dataUrl !== 'string' ||
    !dataUrl.startsWith(prefix)
  ) {
    throw new Error('Formato de imagem inválido.');
  }

  const base64 = dataUrl.slice(prefix.length);

  if (base64.length > Math.ceil(MAX_FILE_SIZE / 3) * 4) {
    throw new Error('A imagem ultrapassa o limite de 5 MB.');
  }

  const binary = atob(base64);

  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  if (!bytes.length || bytes.length > MAX_FILE_SIZE) {
    throw new Error('Tamanho de imagem inválido.');
  }

  // Verifica o cabeçalho RIFF / WEBP.
  const header = String.fromCharCode(...bytes.slice(0, 4));
  const format = String.fromCharCode(...bytes.slice(8, 12));

  if (header !== 'RIFF' || format !== 'WEBP') {
    throw new Error('O arquivo não é uma imagem WebP válida.');
  }

  return new Blob([bytes], {
    type: 'image/webp',
  });
}

// =====================================================
// REFERÊNCIA PERMANENTE DO ARQUIVO
// =====================================================

export function serializeMediaReference(
  reference: MediaReference
): string {
  return `storage://${reference.bucket}/${reference.path}`;
}

export function parseMediaReference(
  value: string
): MediaReference | null {

  const match = value.match(
    /^storage:\/\/(church-media|church-drafts)\/((?:publications|events|gallery|albums|general)\/[a-zA-Z0-9-]+\.webp)$/
  );

  if (!match) {
    return null;
  }

  return {
    bucket: match[1] as MediaReference['bucket'],
    path: match[2],
  };
}

// =====================================================
// UPLOAD PRIVADO
// Toda nova imagem começa como rascunho.
// =====================================================

export async function uploadDraftImage(
  dataUrl: string,
  folder: MediaFolder = 'general'
): Promise<string> {

  const client = await getStorageClient();

  if (!ALLOWED_FOLDERS.includes(folder)) {
    throw new Error('Pasta de armazenamento inválida.');
  }

  const blob = dataUrlToBlob(dataUrl);

  const path = `${folder}/${crypto.randomUUID()}.webp`;

  const { error } = await client.storage
    .from(STORAGE_BUCKETS.private)
    .upload(path, blob, {
      contentType: 'image/webp',
      cacheControl: '3600',
      upsert: false,
    });

  if (error) {
    throw new Error(
      `Falha ao enviar imagem: ${error.message}`
    );
  }

  return serializeMediaReference({
    bucket: STORAGE_BUCKETS.private,
    path,
  });
}

// =====================================================
// RESOLVER URL PARA VISUALIZAÇÃO
// =====================================================

export async function resolveMediaUrl(
  value: string
): Promise<string> {

  if (!value) return '';

  const reference = parseMediaReference(value);

  if (!reference) {
    return value.startsWith('storage://') ? '' : value;
  }

  if (reference.bucket === STORAGE_BUCKETS.public) {
    if (!supabase) {
      throw new Error('Supabase não configurado.');
    }

    const { data } = supabase.storage
      .from(reference.bucket)
      .getPublicUrl(reference.path);

    return data.publicUrl;
  }

  const client = await getStorageClient();

  const { data, error } = await client.storage
    .from(reference.bucket)
    .createSignedUrl(reference.path, 3600);

  if (error) {
    throw new Error(
      `Falha ao visualizar imagem: ${error.message}`
    );
  }

  return data.signedUrl;
}

// =====================================================
// PREPARAR IMAGEM PARA PUBLICAÇÃO
// Mantém o original até confirmar a gravação no banco.
// =====================================================

export async function preparePublishedImage(
  value: string
): Promise<string> {

  if (!value) return '';

  const reference = parseMediaReference(value);

  if (!reference) {
    if (value.startsWith('storage://')) {
      throw new Error('Referência de imagem inválida.');
    }

    return value;
  }

  const client = await getStorageClient();

  if (reference.bucket === STORAGE_BUCKETS.public) {
    const { data } = client.storage
      .from(reference.bucket)
      .getPublicUrl(reference.path);

    return data.publicUrl;
  }

  const { data: blob, error: downloadError } =
    await client.storage
      .from(STORAGE_BUCKETS.private)
      .download(reference.path);

  if (downloadError || !blob) {
    throw new Error(
      downloadError?.message ||
      'Não foi possível recuperar a imagem.'
    );
  }

  const folder = reference.path.split('/')[0];

  const publicPath =
    `${folder}/${crypto.randomUUID()}.webp`;

  const { error: uploadError } = await client.storage
    .from(STORAGE_BUCKETS.public)
    .upload(publicPath, blob, {
      contentType: 'image/webp',
      cacheControl: '3600',
      upsert: false,
    });

  if (uploadError) {
    throw new Error(
      `Falha ao publicar imagem: ${uploadError.message}`
    );
  }

  const { data } = client.storage
    .from(STORAGE_BUCKETS.public)
    .getPublicUrl(publicPath);

  return data.publicUrl;
}
// =====================================================
// IDENTIFICAÇÃO DE ARQUIVOS GERENCIADOS PELO STORAGE
// =====================================================

export function getManagedMediaReference(
  value: string
): MediaReference | null {

  if (!value) return null;

  // Identifica referências internas e privadas.
  const reference = parseMediaReference(value);

  if (reference) return reference;

  // Identifica URLs públicas do nosso Supabase.
  if (!supabase) return null;

  const { data } = supabase.storage
    .from(STORAGE_BUCKETS.public)
    .getPublicUrl('__reference__');

  const prefix = data.publicUrl.slice(
    0,
    -'__reference__'.length
  );

  if (!value.startsWith(prefix)) {
    return null;
  }

  const path = value.slice(prefix.length);

  return parseMediaReference(
    `storage://${STORAGE_BUCKETS.public}/${path}`
  );
}

// =====================================================
// IDENTIFICAÇÃO ÚNICA DE ARQUIVOS
// Evita referências duplicadas.
// =====================================================

export function getUniqueMediaReferences(
  values: string[]
): MediaReference[] {

  const references = new Map<string, MediaReference>();

  for (const value of values) {

    const reference = getManagedMediaReference(value);

    if (!reference) continue;

    const key = serializeMediaReference(reference);

    references.set(key, reference);
  }

  return Array.from(references.values());
}
// =====================================================
// VERIFICAR REFERÊNCIAS DE ARQUIVOS NO BANCO
// =====================================================

export async function getReferencedMediaKeys(
  excludedAlbumId?: number
): Promise<Set<string>> {

  const client = await getStorageClient();

  const keys = new Set<string>();

  const sources = [
    {
      table: 'publications',
      column: 'image_url',
    },
    {
      table: 'events',
      column: 'image_url',
    },
    {
      table: 'gallery_albums',
      column: 'cover_url',
    },
    {
      table: 'gallery_photos',
      column: 'image_url',
    },
  ];

  const pageSize = 500;

  for (const source of sources) {

    let offset = 0;

    while (true) {

      const columns =
        source.table === 'gallery_photos'
          ? `id, album_id, ${source.column}`
          : `id, ${source.column}`;

      const { data, error } = await client
        .from(source.table)
        .select(columns)
        .order('id')
        .range(offset, offset + pageSize - 1);

      if (error) {
        throw new Error(
          `Falha ao verificar referências em ${source.table}: ${error.message}`
        );
      }

      const rows = (data || []) as unknown as
        Record<string, unknown>[];

      for (const row of rows) {

        // Ignora o próprio álbum que será excluído.
        if (excludedAlbumId !== undefined) {

          if (
            source.table === 'gallery_albums' &&
            Number(row.id) === excludedAlbumId
          ) {
            continue;
          }

          if (
            source.table === 'gallery_photos' &&
            Number(row.album_id) === excludedAlbumId
          ) {
            continue;
          }
        }

        const value = String(
          row[source.column] ?? ''
        ).trim();

        const reference =
          getManagedMediaReference(value);

        if (reference) {
          keys.add(
            serializeMediaReference(reference)
          );
        }
      }

      if (rows.length < pageSize) break;

      offset += pageSize;
    }
  }

  return keys;
}