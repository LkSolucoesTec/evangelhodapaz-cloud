
import {
  createClient,
  type SupabaseClient,
} from '@supabase/supabase-js';

// =====================================================
// CENTRAL DA IGREJA V2.0 CLOUD
// CLIENTE SUPABASE
// =====================================================

const url =
  import.meta.env.VITE_SUPABASE_URL?.trim() ?? '';

const publishableKey = (
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  ''
).trim();

const isConfigured = Boolean(
  url && publishableKey && import.meta.env.VITE_CLOUD_ENABLED === 'true'
);

export const supabaseConfig = {
  url,
  anonKey: publishableKey,
  isConfigured,
};

export const supabase: SupabaseClient | null =
  isConfigured
    ? createClient(url, publishableKey, {
        auth: {
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: true,

          storage: window.sessionStorage,

          storageKey: 'central-igreja-cloud-auth',
        },
      })
    : null;
