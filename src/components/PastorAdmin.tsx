import {
  ArrowLeft,
  BookOpen,
  Calendar,
  CheckCircle2,
  Database,
  Edit3,
  HeartHandshake,
  Image as ImageIcon,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Megaphone,
  Menu,
  Plus,
  Quote,
  Save,
  Settings,
  Trash2,
  Upload,
  X,
  ShieldCheck,
} from 'lucide-react';
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import type {
  AdminUser,
  ChurchEvent,
  GalleryAlbum,
  GalleryPhoto,
  Notice,
  PrayerRequest,
  Publication,
  PublicationCategory,
  ServiceScheduleItem,
  SiteSettings,
} from '../types/church.ts';
import { adminFetch } from '../services/adminApi';
import { supabaseConfig } from '../lib/supabase';

import {
  getCurrentAdmin,
  loginAdmin,
  logoutAdmin,
  translateAuthError,
  getRoleLabel,
} from '../services/auth';

import { getAdminData } from '../services/adminData';

import { INITIAL_SETTINGS } from '../config/siteSettings';

import { DevPanel } from './DevPanel';

type AdminTab =
  | 'overview'
  | 'palavra_do_dia'
  | 'estudo_biblico'
  | 'frase_reflexao'
  | 'avisos'
  | 'agenda'
  | 'oracoes'
  | 'galeria'
  | 'configuracoes'
  | 'usuarios'
  | 'dev';

interface OverviewStats {
  publications: { total: number; published: number };
  events: { total: number };
  prayers: { total: number; pending: number };
  notices: { total: number };
  gallery: { total: number };
}

interface PastorAdminProps {
  onBackToSite: () => void;
  onSiteDataChanged: () => void;
}

const MENU_ITEMS: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Visão Geral', icon: LayoutDashboard },
  { id: 'palavra_do_dia', label: 'Palavra do Dia', icon: BookOpen },
  { id: 'estudo_biblico', label: 'Estudos Bíblicos', icon: Layers },
  { id: 'frase_reflexao', label: 'Frases e Reflexões', icon: Quote },
  { id: 'avisos', label: 'Avisos e Lembretes', icon: Megaphone },
  { id: 'agenda', label: 'Agenda de Cultos', icon: Calendar },
  { id: 'oracoes', label: 'Pedidos de Oração', icon: HeartHandshake },
  { id: 'galeria', label: 'Galeria', icon: ImageIcon },
  { id: 'configuracoes', label: 'Configurações', icon: Settings },
  { id: 'usuarios', label: 'Usuários', icon: Lock },
  {
  id: 'dev',
  label: 'Central DEV',
  icon: ShieldCheck,
},
];


async function uploadImageFile(file: File): Promise<string> {
  const supportedTypes = [
    'image/jpeg',
    'image/png',
    'image/webp'
  ];

  if (!supportedTypes.includes(file.type)) {
    throw new Error('Selecione uma imagem JPG, PNG ou WebP.');
  }

  const MAX_ORIGINAL_SIZE = 30 * 1024 * 1024;

  if (file.size > MAX_ORIGINAL_SIZE) {
    throw new Error('A imagem original deve ter até 30 MB.');
  }

  const objectUrl = URL.createObjectURL(file);

  try {
    const image = new Image();

    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(
        new Error('Não foi possível abrir a imagem.')
      );
      image.src = objectUrl;
    });

    const MAX_DIMENSION = 1920;

    const scale = Math.min(
      1,
      MAX_DIMENSION / image.naturalWidth,
      MAX_DIMENSION / image.naturalHeight
    );

    const width = Math.max(
      1,
      Math.round(image.naturalWidth * scale)
    );

    const height = Math.max(
      1,
      Math.round(image.naturalHeight * scale)
    );

    const canvas = document.createElement('canvas');

    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');

    if (!ctx) {
      throw new Error('Falha no processamento da imagem.');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    ctx.drawImage(image, 0, 0, width, height);

    let quality = 0.85;
    let dataUrl = canvas.toDataURL('image/webp', quality);

    const TARGET_SIZE = 350 * 1024;

    const estimateSize = (value: string) =>
      Math.ceil(value.split(',')[1].length * 0.75);

    while (
      estimateSize(dataUrl) > TARGET_SIZE &&
      quality > 0.60
    ) {
      quality = Math.max(0.60, quality - 0.05);
      dataUrl = canvas.toDataURL('image/webp', quality);
    }

    if (!dataUrl.startsWith('data:image/webp;base64,')) {
      throw new Error('Falha na conversão para WebP.');
    }

    if (estimateSize(dataUrl) > 5 * 1024 * 1024) {
      throw new Error('A imagem otimizada ainda é muito grande.');
    }

    const filename =
      file.name.replace(/\.[^.]+$/, '') + '.webp';

    const res = await adminFetch('/api/admin/upload', {
      method: 'POST',

      headers: {
        'Content-Type': 'application/json'
      },

      body: JSON.stringify({
        filename,
        dataUrl
      })
    });

    const data = await res.json();

    if (!res.ok) {
      throw new Error(
        data.error || 'Erro ao enviar imagem.'
      );
    }

    console.info('[Imagem otimizada]', {
      originalKB: Math.round(file.size / 1024),
      optimizedKB: Math.round(estimateSize(dataUrl) / 1024),
      width,
      height,
      quality
    });

    return data.url;

  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}


export function PastorAdmin({ onBackToSite, onSiteDataChanged }: PastorAdminProps) {
  const [authLoading, setAuthLoading] = useState(true);
  const [initialized, setInitialized] = useState(true);
  const [user, setUser] = useState<AdminUser | null>(null);

  // Login / First-time setup form state
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Dashboard state
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState('');

  const [overview, setOverview] = useState<OverviewStats | null>(null);
  const [publications, setPublications] = useState<Publication[]>([]);
  const [events, setEvents] = useState<ChurchEvent[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [prayers, setPrayers] = useState<PrayerRequest[]>([]);
  const [gallery, setGallery] = useState<GalleryPhoto[]>([]);
  const [albums, setAlbums] = useState<GalleryAlbum[]>([]);
  const [settings, setSettings] = useState<SiteSettings | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3200);
  };

  
const loadAuthStatus = useCallback(async () => {
  setAuthLoading(true);
  setAuthError('');

  try {
    // MODO CLOUD - SUPABASE
    if (supabaseConfig.isConfigured) {
      setInitialized(true);

      const admin = await getCurrentAdmin();

      setUser(admin);
      return;
    }

    // MODO LOCAL - COMPATIBILIDADE SQLITE
    const res = await fetch('/api/auth/status');

    if (!res.ok) {
      throw new Error(
        'Não foi possível verificar a autenticação.'
      );
    }

    const data = await res.json();

    setInitialized(Boolean(data.initialized));
    setUser(data.user || null);

  } catch (error) {
    setUser(null);
    setAuthError(translateAuthError(error));

  } finally {
    setAuthLoading(false);
  }
}, []);


 
const loadAllAdminData = useCallback(async () => {
  try {

    // =========================================
    // MODO CLOUD - SUPABASE
    // =========================================

    if (supabaseConfig.isConfigured) {

      const data = await getAdminData(
        INITIAL_SETTINGS
      );

      setOverview(data.overview);
      setPublications(data.publications);
      setEvents(data.events);
      setNotices(data.notices);
      setPrayers(data.prayers);
      setGallery(data.gallery);
      setAlbums(data.albums);
      setSettings(data.settings);

      return;
    }

    // =========================================
    // MODO LOCAL - SQLITE
    // =========================================

    const [
      ovRes,
      pubRes,
      evRes,
      notRes,
      prRes,
      galRes,
      siteRes,
      albRes,
    ] = await Promise.all([

      fetch('/api/admin/overview'),

      fetch('/api/admin/publications'),

      fetch('/api/admin/events'),

      fetch('/api/admin/notices'),

      fetch('/api/admin/prayers'),

      fetch('/api/admin/gallery'),

      fetch('/api/public/site'),

      fetch('/api/admin/albums'),

    ]);

    if (ovRes.ok) {
      setOverview(await ovRes.json());
    }

    if (pubRes.ok) {
      setPublications(await pubRes.json());
    }

    if (evRes.ok) {
      setEvents(await evRes.json());
    }

    if (notRes.ok) {
      setNotices(await notRes.json());
    }

    if (prRes.ok) {
      setPrayers(await prRes.json());
    }

    if (galRes.ok) {
      setGallery(await galRes.json());
    }

    if (albRes.ok) {
      setAlbums(await albRes.json());
    }

    if (siteRes.ok) {
      const siteData = await siteRes.json();

      setSettings(siteData.settings);
    }

  } catch (error) {

    console.error(
      '[Central da Igreja] Falha ao carregar dados:',
      error
    );

    setToast(
      'Não foi possível carregar os dados administrativos.'
    );

    setTimeout(() => {
      setToast('');
    }, 3200);

  }
}, []);


  useEffect(() => {
    loadAuthStatus();
  }, [loadAuthStatus]);

  useEffect(() => {
    if (user) {
      loadAllAdminData();
    }
  }, [user, loadAllAdminData]);

 
const handleAuthSubmit = async (e: FormEvent) => {
  e.preventDefault();

  setAuthError('');
  setAuthSubmitting(true);

  try {
    // =========================================
    // AUTENTICACAO CLOUD - SUPABASE
    // =========================================

    if (supabaseConfig.isConfigured) {
      const admin = await loginAdmin(
        authEmail,
        authPassword
      );

      setUser(admin);
      setInitialized(true);
      setAuthPassword('');
      setActiveTab('overview');

      return;
    }

    // =========================================
    // AUTENTICACAO LOCAL - SQLITE
    // =========================================

    const endpoint = initialized
      ? '/api/auth/login'
      : '/api/auth/setup';

    const payload = initialized
      ? {
          email: authEmail,
          password: authPassword,
        }
      : {
          name: authName,
          email: authEmail,
          password: authPassword,
        };

    const res = await fetch(endpoint, {
      method: 'POST',

      headers: {
        'Content-Type': 'application/json',
      },

      body: JSON.stringify(payload),
    });

    const data = await res.json();

    if (!res.ok) {
      throw new Error(
        data.error || 'Falha na autenticação.'
      );
    }

    setUser(data.user);
    setInitialized(true);
    setAuthPassword('');
    setActiveTab('overview');

  } catch (error) {
    setAuthError(translateAuthError(error));

  } finally {
    setAuthSubmitting(false);
  }
};


  
const handleLogout = async () => {
  try {
    // MODO CLOUD
    if (supabaseConfig.isConfigured) {
      await logoutAdmin();

    } else {
      // MODO LOCAL
      const res = await fetch('/api/auth/logout', {
        method: 'POST',
      });

      if (!res.ok) {
        throw new Error(
          'Não foi possível encerrar a sessão.'
        );
      }
    }

    // LIMPEZA DA SESSAO E DOS DADOS ADMINISTRATIVOS

    setUser(null);
    setAuthPassword('');
    setAuthError('');

    setActiveTab('overview');
    setMobileMenuOpen(false);

    setOverview(null);
    setPublications([]);
    setEvents([]);
    setNotices([]);
    setPrayers([]);
    setGallery([]);
    setAlbums([]);
    setSettings(null);

  } catch (error) {
    showToast(translateAuthError(error));
  }
};


  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#102B4E] flex items-center justify-center text-white">
        <p className="text-sm text-sky-100">Verificando acesso pastoral...</p>
      </div>
    );
  }

  // =========================================================================
  // AUTHENTICATION GATE (REAL LOGIN OR INITIAL PASTOR ACCOUNT CREATION)
  // =========================================================================
    // =====================================================
  // TELA DE ACESSO — CENTRAL DA IGREJA
  // =====================================================

  if (!user) {
    return (
      <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-[#102B4E] px-4 py-8 sm:px-6 sm:py-12">

        {/* =================================================
            FUNDO DECORATIVO
        ================================================= */}

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(57,126,174,0.35),transparent_65%)]"
        />

        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-40 -top-40 h-[500px] w-[500px] rounded-full border border-white/10"
        />

        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-56 -right-40 h-[600px] w-[600px] rounded-full border border-[#C9A24D]/20"
        />

        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-40 -right-24 h-[450px] w-[450px] rounded-full border border-white/10"
        />

        {/* =================================================
            CONTEÚDO PRINCIPAL
        ================================================= */}

        <div className="relative z-10 w-full max-w-[520px]">

          {/* IDENTIDADE INSTITUCIONAL */}

          <div className="mb-8 flex flex-col items-center text-center">

            <div className="mb-5 flex h-24 w-24 items-center justify-center overflow-hidden rounded-2xl border-2 border-[#C9A24D] bg-white p-2 shadow-xl sm:h-28 sm:w-28">

              <img
                src="/assets/aistudio/logo_igreja_d51804f0.jpg"
                alt="Brasão da Igreja O Evangelho da Paz"
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain"
              />

            </div>

            <h1 className="font-serif-church text-3xl font-bold leading-tight text-white sm:text-4xl">

              Central da Igreja

            </h1>

            <div className="mx-auto my-4 h-0.5 w-16 rounded-full bg-[#C9A24D]" />

            <p className="text-base leading-relaxed text-[#E5C16A] sm:text-lg">

              Comunidade Evangélica Pentecostal

            </p>

            <p className="mt-1 font-serif-church text-xl font-bold text-white sm:text-2xl">

              O Evangelho da Paz

            </p>

          </div>

          {/* =================================================
              CARTÃO DE ACESSO
          ================================================= */}

          <div className="rounded-3xl border border-[#C9A24D]/40 bg-[#F8F6F0] p-5 shadow-2xl sm:p-9">

            {/* VOLTAR AO SITE */}

            <button
              type="button"
              onClick={onBackToSite}
              className="mb-6 inline-flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-base font-semibold text-[#102B4E] transition-colors hover:bg-[#F5ECD6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#926A24]"
            >

              <ArrowLeft className="h-5 w-5 shrink-0" />

              <span>Voltar ao site da igreja</span>

            </button>

            <div className="mb-7 border-t border-[#E5DEC9]" />

            {/* SAUDAÇÃO */}

            <div className="mb-8 text-center">

              <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#F5ECD6]">

                <Lock className="h-8 w-8 text-[#926A24]" />

              </div>

              <h2 className="font-serif-church text-3xl font-bold leading-tight text-[#102B4E] sm:text-4xl">

                {initialized
                  ? 'Paz do Senhor!'
                  : 'Primeiro acesso'}

              </h2>

              <p className="mx-auto mt-4 max-w-sm text-lg leading-relaxed text-slate-600">

                {initialized
                  ? 'Entre com seu e-mail e sua senha para acessar a Central da Igreja.'
                  : 'Preencha seus dados para configurar o acesso principal da igreja.'}

              </p>

            </div>

            {/* =================================================
                CONFIGURAÇÃO DO PRIMEIRO ACESSO
            ================================================= */}

            {!initialized && (

              <div className="mb-6 flex items-start gap-3 rounded-xl border border-[#C9A24D]/40 bg-white p-4">

                <ShieldCheck className="mt-1 h-7 w-7 shrink-0 text-[#926A24]" />

                <div>

                  <p className="text-base font-bold text-[#102B4E]">

                    Configuração inicial

                  </p>

                  <p className="mt-2 text-base leading-relaxed text-slate-700">

                    Nenhuma conta pastoral foi cadastrada
                    ainda. Informe seu nome, e-mail e uma
                    senha segura com pelo menos 8 caracteres.

                  </p>

                </div>

              </div>

            )}

            {/* =================================================
                FORMULÁRIO DE AUTENTICAÇÃO
            ================================================= */}

            <form
              onSubmit={handleAuthSubmit}
              className="space-y-6"
            >

              <fieldset
                disabled={authSubmitting}
                className="min-w-0 space-y-6"
              >

                {/* NOME COMPLETO */}

                {!initialized && (

                  <div>

                    <label
                      htmlFor="auth-name"
                      className="mb-2 block text-lg font-semibold text-[#102B4E]"
                    >

                      Nome completo

                    </label>

                    <input
                      id="auth-name"
                      type="text"
                      required
                      autoComplete="name"
                      value={authName}
                      onChange={(e) =>
                        setAuthName(e.target.value)
                      }
                      placeholder="Digite seu nome completo"
                      className="min-h-14 w-full min-w-0 rounded-xl border border-stone-300 bg-white px-4 py-4 text-lg text-[#102B4E] placeholder:text-slate-500 transition-colors focus:border-[#C9A24D] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]/25 disabled:opacity-60"
                    />

                  </div>

                )}

                {/* E-MAIL */}

                <div>

                  <label
                    htmlFor="auth-email"
                    className="mb-2 block text-lg font-semibold text-[#102B4E]"
                  >

                    Seu e-mail

                  </label>

                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={authEmail}
                    onChange={(e) =>
                      setAuthEmail(e.target.value)
                    }
                    placeholder="Digite seu e-mail"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="min-h-14 w-full min-w-0 rounded-xl border border-stone-300 bg-white px-4 py-4 text-lg text-[#102B4E] placeholder:text-slate-500 transition-colors focus:border-[#C9A24D] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]/25 disabled:opacity-60"
                  />

                </div>

                {/* SENHA */}

                <div>

                  <label
                    htmlFor="auth-password"
                    className="mb-2 block text-lg font-semibold text-[#102B4E]"
                  >

                    Sua senha

                  </label>

                  <div className="relative">

                    <Lock
                      aria-hidden="true"
                      className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#926A24]"
                    />

                    <input
                      id="auth-password"
                      type="password"
                      required
                      minLength={8}
                      value={authPassword}
                      onChange={(e) =>
                        setAuthPassword(e.target.value)
                      }
                      autoComplete={
                        initialized
                          ? 'current-password'
                          : 'new-password'
                      }
                      placeholder="Digite sua senha"
                      className="min-h-14 w-full min-w-0 rounded-xl border border-stone-300 bg-white py-4 pl-12 pr-4 text-lg text-[#102B4E] placeholder:text-slate-500 transition-colors focus:border-[#C9A24D] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]/25 disabled:opacity-60"
                    />

                  </div>

                  {!initialized && (

                    <p className="mt-2 text-base leading-relaxed text-slate-600">

                      Utilize uma senha segura com pelo
                      menos 8 caracteres.

                    </p>

                  )}

                </div>

              </fieldset>

              {/* =================================================
                  MENSAGENS DE ERRO
              ================================================= */}

              {authError && (

                <div
                  role="alert"
                  className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4"
                >

                  <span
                    aria-hidden="true"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-red-100 text-lg font-bold text-red-700"
                  >

                    !

                  </span>

                  <div className="min-w-0">

                    <p className="text-base font-bold text-red-800">

                      Não foi possível concluir o acesso

                    </p>

                    <p className="mt-1 break-words text-base leading-relaxed text-red-700">

                      {authError}

                    </p>

                  </div>

                </div>

              )}

              {/* =================================================
                  BOTÃO DE ACESSO
              ================================================= */}

              <button
                type="submit"
                disabled={authSubmitting}
                aria-busy={authSubmitting}
                className="group inline-flex min-h-16 w-full cursor-pointer items-center justify-center gap-3 rounded-xl bg-gradient-to-b from-[#E5C16A] to-[#C4983B] px-5 py-4 text-lg font-bold text-[#102B4E] shadow-md transition-all hover:brightness-105 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#926A24] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 sm:text-xl"
              >

                {authSubmitting ? (

                  <span
                    aria-hidden="true"
                    className="h-6 w-6 shrink-0 animate-spin rounded-full border-2 border-[#102B4E]/30 border-t-[#102B4E] motion-reduce:animate-none"
                  />

                ) : (

                  <Lock className="h-6 w-6 shrink-0" />

                )}

                <span>

                  {authSubmitting
                    ? 'Aguarde um momento...'
                    : initialized
                      ? 'Entrar na Central'
                      : 'Criar acesso do Pastor'}

                </span>

                {!authSubmitting && (

                  <span
                    aria-hidden="true"
                    className="text-2xl transition-transform group-hover:translate-x-1 motion-reduce:transform-none"
                  >

                    →

                  </span>

                )}

              </button>

            </form>

            {/* =================================================
                INFORMAÇÃO DE ACESSO RESTRITO
            ================================================= */}

            <div className="mt-7 border-t border-[#E5DEC9] pt-6">

              <div className="flex items-center justify-center gap-3">

                <ShieldCheck className="h-6 w-6 shrink-0 text-[#926A24]" />

                <p className="text-sm font-medium leading-relaxed text-slate-600 sm:text-base">

                  Área reservada a usuários autorizados.

                </p>

              </div>

            </div>

          </div>

          {/* =================================================
              MENSAGEM BÍBLICA
          ================================================= */}

          <div className="mt-8 px-4 text-center">

            <BookOpen className="mx-auto mb-4 h-7 w-7 text-[#E5C16A]" />

            <p className="font-serif-church text-xl italic leading-relaxed text-white sm:text-2xl">

              “O Senhor é o meu pastor;
              nada me faltará.”

            </p>

            <p className="mt-3 text-base font-semibold text-[#E5C16A]">

              Salmos 23:1

            </p>

          </div>

          {/* =================================================
              RODAPÉ
          ================================================= */}

          <footer className="mt-8 border-t border-white/15 pt-5 text-center">

            <p className="text-sm font-medium text-slate-200">

              Central da Igreja V2.0

            </p>

            <p className="mt-2 text-sm text-slate-300">

              O Evangelho da Paz

            </p>

            <p className="mt-4 text-xs text-slate-400">

              Desenvolvido por{' '}

              <a
                href="https://lkssoltech.com.br"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#E5C16A] hover:underline"
              >

                LKS Studio

              </a>

            </p>

          </footer>

        </div>

      </div>
    );
  }

  // =========================================================================
  // AUTHENTICATED PASTOR DASHBOARD
  // =========================================================================
    return (
    <div className="min-h-screen bg-[#F8F6F0] text-[#102B4E] flex flex-col lg:flex-row">

      {/* =================================================
          NOTIFICAÇÕES DO SISTEMA
      ================================================= */}

      {toast && (

        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-4 right-4 z-50 flex items-center gap-3 rounded-xl border border-[#C9A24D]/50 bg-[#102B4E] px-5 py-4 text-base font-semibold leading-relaxed text-white shadow-xl sm:left-auto sm:right-6 sm:max-w-md"
        >

          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10">

            <span
              aria-hidden="true"
              className="text-xl font-bold text-[#E8C97A]"
            >
              i
            </span>

          </span>

          <span className="min-w-0 break-words">

            {toast}

          </span>

        </div>

      )}

      {/* =================================================
          CABEÇALHO MOBILE
      ================================================= */}

      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-white/10 bg-[#102B4E] px-4 py-4 text-white shadow-md lg:hidden">

        <div className="flex min-w-0 items-center gap-3">

          <img
            src="/assets/aistudio/logo_igreja_d51804f0.jpg"
            alt="Logotipo da igreja"
            referrerPolicy="no-referrer"
            className="h-12 w-12 shrink-0 rounded-xl border-2 border-[#C9A24D] bg-white object-contain p-1"
          />

          <div className="min-w-0">

            <p className="text-xs font-bold uppercase tracking-wide text-[#E8C97A]">

              Central da Igreja

            </p>

            <p className="truncate font-serif-church text-base font-bold">

              {user.name}

            </p>

          </div>

        </div>

        <div className="flex shrink-0 items-center gap-2">

          <button
            type="button"
            onClick={onBackToSite}
            className="min-h-12 rounded-xl border border-white/25 px-3 py-2 text-sm font-semibold text-white hover:bg-white/10"
          >

            Site

          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={
              mobileMenuOpen
                ? 'Fechar menu'
                : 'Abrir menu'
            }
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-admin-navigation"
            className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/10 text-white transition-colors hover:bg-white/20"
          >

            {mobileMenuOpen ? (

              <X className="h-7 w-7" />

            ) : (

              <Menu className="h-7 w-7" />

            )}

          </button>

        </div>

      </header>

      {/* =================================================
          MENU MOBILE
      ================================================= */}

      {mobileMenuOpen && (

        <nav
          id="mobile-admin-navigation"
          aria-label="Menu principal"
          className="sticky top-[81px] z-20 max-h-[calc(100dvh-81px)] space-y-2 overflow-y-auto border-b border-white/15 bg-[#0D2340] px-4 py-5 text-white shadow-lg lg:hidden"
        >

          <p className="mb-3 px-3 text-xs font-bold uppercase tracking-widest text-[#E8C97A]">

            Menu principal

          </p>

          {MENU_ITEMS.filter((item) => {

            if (item.id === 'dev') {
              return user.role === 'dev';
            }

            if (item.id === 'usuarios') {
              return (
                user.role === 'pastor' ||
                user.role === 'dev'
              );
            }

            return true;

          }).map((item) => {

            const Icon = item.icon;
            const active = activeTab === item.id;

            return (

              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => {

                  setActiveTab(item.id);
                  setMobileMenuOpen(false);

                  window.scrollTo({
                    top: 0,
                    behavior: 'auto',
                  });

                }}
                className={`flex min-h-14 w-full items-center gap-4 rounded-xl px-4 py-3 text-left text-base font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E5C16A] ${
                  active
                    ? 'bg-gradient-to-r from-[#E5C16A] to-[#C4983B] font-bold text-[#102B4E] shadow-sm'
                    : 'text-slate-100 hover:bg-white/10'
                }`}
              >

                <Icon
                  className={`h-6 w-6 shrink-0 ${
                    active
                      ? 'text-[#102B4E]'
                      : 'text-[#E8C97A]'
                  }`}
                />

                <span className="min-w-0 flex-1">

                  {item.label}

                </span>

                {item.id === 'oracoes' &&
                  overview &&
                  overview.prayers.pending > 0 && (

                    <span className={`rounded-lg px-2.5 py-1 text-sm font-bold tabular-nums ${
                      active
                        ? 'bg-[#102B4E] text-white'
                        : 'bg-[#E5C16A] text-[#102B4E]'
                    }`}>

                      {overview.prayers.pending}

                    </span>

                  )}

              </button>

            );

          })}

          {/* SAIR DA CONTA */}

          <div className="mt-5 border-t border-white/15 pt-4">

            <button
              type="button"
              onClick={handleLogout}
              className="flex min-h-14 w-full items-center gap-4 rounded-xl px-4 py-3 text-left text-base font-semibold text-red-300 hover:bg-white/10"
            >

              <LogOut className="h-6 w-6 shrink-0" />

              <span>Sair da Conta</span>

            </button>

          </div>

        </nav>

      )}

      {/* =================================================
          MENU LATERAL DESKTOP
      ================================================= */}

      <aside className="sticky top-0 hidden h-dvh w-76 shrink-0 flex-col overflow-y-auto border-r border-white/10 bg-[#102B4E] p-5 text-white shadow-sm lg:flex 2xl:w-80">

        {/* IDENTIDADE DA IGREJA */}

        <div className="border-b border-white/15 pb-6">

          <div className="flex items-center gap-4">

            <img
              src="/assets/aistudio/logo_igreja_d51804f0.jpg"
              alt="Brasão da igreja"
              referrerPolicy="no-referrer"
              className="h-16 w-16 shrink-0 rounded-xl border-2 border-[#C9A24D] bg-white object-contain p-1.5 shadow-sm"
            />

            <div className="min-w-0">

              <p className="text-xs font-bold uppercase tracking-wider text-[#E8C97A]">

                Central da Igreja

              </p>

              <p className="mt-1 font-serif-church text-lg font-bold leading-tight text-white">

                O Evangelho da Paz

              </p>

            </div>

          </div>

          {/* USUÁRIO CONECTADO */}

          <div className="mt-5 rounded-xl border border-white/10 bg-white/5 p-4">

            <p className="text-sm font-medium text-[#E8C97A]">

              {user.role === 'dev'
                ? 'Administrador do sistema'
                : user.role === 'pastor'
                  ? 'Área do Pastor'
                  : 'Área do Editor'}

            </p>

            <p className="mt-1 break-words font-serif-church text-lg font-bold text-white">

              {user.name}

            </p>

            <div className="mt-3 flex items-center gap-2">

              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />

              <span className="text-sm text-slate-200">

                Sessão ativa

              </span>

            </div>

          </div>

        </div>

        {/* NAVEGAÇÃO PRINCIPAL */}

        <nav
          aria-label="Menu principal"
          className="flex-1 space-y-2 py-6"
        >

          <p className="mb-4 px-3 text-xs font-bold uppercase tracking-widest text-[#E8C97A]">

            Menu principal

          </p>

          {MENU_ITEMS.filter((item) => {

            if (item.id === 'dev') {
              return user.role === 'dev';
            }

            if (item.id === 'usuarios') {
              return (
                user.role === 'pastor' ||
                user.role === 'dev'
              );
            }

            return true;

          }).map((item) => {

            const Icon = item.icon;
            const active = activeTab === item.id;

            return (

              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => {

                  setActiveTab(item.id);

                  window.scrollTo({
                    top: 0,
                    behavior: 'auto',
                  });

                }}
                className={`group flex min-h-13 w-full cursor-pointer items-center gap-3 rounded-xl px-3.5 py-3 text-left text-base font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E5C16A] ${
                  active
                    ? 'bg-gradient-to-r from-[#E5C16A] to-[#C4983B] font-bold text-[#102B4E] shadow-sm'
                    : 'text-slate-100 hover:bg-white/10 hover:text-white'
                }`}
              >

                <Icon
                  className={`h-6 w-6 shrink-0 ${
                    active
                      ? 'text-[#102B4E]'
                      : 'text-[#E8C97A]'
                  }`}
                />

                <span className="min-w-0 flex-1 leading-snug">

                  {item.label}

                </span>

                {item.id === 'oracoes' &&
                  overview &&
                  overview.prayers.pending > 0 && (

                    <span className={`shrink-0 rounded-lg px-2.5 py-1 text-sm font-bold tabular-nums ${
                      active
                        ? 'bg-[#102B4E] text-white'
                        : 'bg-[#E5C16A] text-[#102B4E]'
                    }`}>

                      {overview.prayers.pending}

                    </span>

                  )}

              </button>

            );

          })}

        </nav>

        {/* RODAPÉ DO MENU */}

        <div className="space-y-3 border-t border-white/15 pt-5">

          <button
            type="button"
            onClick={onBackToSite}
            className="flex min-h-13 w-full cursor-pointer items-center justify-center gap-3 rounded-xl border border-white/25 px-4 py-3 text-base font-semibold text-white transition-colors hover:bg-white/10"
          >

            <ArrowLeft className="h-5 w-5 shrink-0 text-[#E8C97A]" />

            <span>Ver Site Público</span>

          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="flex min-h-13 w-full cursor-pointer items-center justify-center gap-3 rounded-xl px-4 py-3 text-base font-semibold text-red-300 transition-colors hover:bg-red-500/10 hover:text-red-200"
          >

            <LogOut className="h-5 w-5 shrink-0" />

            <span>Sair da Conta</span>

          </button>

          <div className="border-t border-white/10 pt-4 text-center">

            <p className="text-xs font-medium text-slate-300">

              Central da Igreja V2.0

            </p>

            <p className="mt-1 text-xs text-slate-400">

              O Evangelho da Paz

            </p>

          </div>

        </div>

      </aside>

      {/* =================================================
          ÁREA PRINCIPAL DO SISTEMA
      ================================================= */}

      <main className="w-full min-w-0 flex-1 p-4 sm:p-6 lg:p-8 2xl:p-10">

        <div className="mx-auto w-full max-w-[1600px]">

          {/* VISÃO GERAL */}

          {activeTab === 'overview' && (

            <OverviewPanel
              overview={overview}
              onNavigateTab={(tab) => {

                setActiveTab(tab);
                setMobileMenuOpen(false);

                window.scrollTo({
                  top: 0,
                  behavior: 'auto',
                });

              }}
              user={user}
            />

          )}

          {/* PUBLICAÇÕES */}

          {(activeTab === 'palavra_do_dia' ||
            activeTab === 'estudo_biblico' ||
            activeTab === 'frase_reflexao') && (

            <PublicationsPanel
              key={activeTab}
              category={activeTab}
              publications={publications.filter(
                (p) => p.category === activeTab
              )}
              onRefresh={async () => {

                await loadAllAdminData();
                onSiteDataChanged();

              }}
              onNotify={showToast}
            />

          )}

          {/* AVISOS E LEMBRETES */}

          {activeTab === 'avisos' && (

            <NoticesPanel
              notices={notices}
              onRefresh={async () => {

                await loadAllAdminData();
                onSiteDataChanged();

              }}
              onNotify={showToast}
            />

          )}

          {/* AGENDA DE CULTOS E EVENTOS */}

          {activeTab === 'agenda' && (

            <EventsPanel
              events={events}
              onRefresh={async () => {

                await loadAllAdminData();
                onSiteDataChanged();

              }}
              onNotify={showToast}
            />

          )}

          {/* PEDIDOS DE ORAÇÃO */}

          {activeTab === 'oracoes' && (

            <PrayersPanel
              prayers={prayers}
              onRefresh={loadAllAdminData}
              onNotify={showToast}
            />

          )}

          {/* GALERIA DE FOTOS */}

          {activeTab === 'galeria' && (

            <GalleryPanel
              photos={gallery}
              albums={albums}
              onRefresh={async () => {

                await loadAllAdminData();
                onSiteDataChanged();

              }}
              onNotify={showToast}
            />

          )}

          {/* GERENCIAMENTO DE USUÁRIOS */}

          {activeTab === 'usuarios' &&
            (user.role === 'pastor' ||
              user.role === 'dev') && (

              <UsersPanel
                onNotify={showToast}
              />

            )}

          {/* CENTRAL DEV — ACESSO EXCLUSIVO */}

          {activeTab === 'dev' &&
            user.role === 'dev' && (

              <DevPanel
                onOpenUsers={() => {

                  setActiveTab('usuarios');

                  window.scrollTo({
                    top: 0,
                    behavior: 'auto',
                  });

                }}
              />

            )}

          {/* CONFIGURAÇÕES DA IGREJA */}

          {activeTab === 'configuracoes' && settings && (

            <SettingsPanel
              settings={settings}
              onRefresh={async () => {

                await loadAllAdminData();
                onSiteDataChanged();

              }}
              onNotify={showToast}
            />

          )}

        </div>

      </main>

    </div>
  );
}

// ============================================================================
// SUB-PANELS
// ============================================================================
function OverviewPanel({
  overview,
  onNavigateTab,
  user,
}: {
  overview: OverviewStats | null;
  onNavigateTab: (tab: AdminTab) => void;
  user: AdminUser;
}) {

  // =====================================================
  // AÇÕES PRINCIPAIS DA CENTRAL
  // =====================================================

  const actions = [
    {
      title: 'Palavra do Dia',
      description:
        'Compartilhe uma mensagem de fé, esperança e encorajamento com a igreja.',
      button: 'Escrever mensagem',
      icon: BookOpen,
      tab: 'palavra_do_dia' as AdminTab,
    },
    {
      title: 'Novo Aviso',
      description:
        'Comunique informações importantes aos membros da igreja.',
      button: 'Criar aviso',
      icon: Megaphone,
      tab: 'avisos' as AdminTab,
    },
    {
      title: 'Novo Evento',
      description:
        'Divulgue cultos, vigílias, campanhas e eventos especiais.',
      button: 'Cadastrar evento',
      icon: Calendar,
      tab: 'agenda' as AdminTab,
    },
    {
      title: 'Publicar Fotos',
      description:
        'Compartilhe fotografias dos cultos e momentos especiais.',
      button: 'Abrir galeria',
      icon: ImageIcon,
      tab: 'galeria' as AdminTab,
    },
    {
      title: 'Estudo Bíblico',
      description:
        'Compartilhe ensinamentos e estudos da Palavra de Deus.',
      button: 'Escrever estudo',
      icon: Layers,
      tab: 'estudo_biblico' as AdminTab,
    },
    {
      title: 'Lembretes',
      description:
        'Lembre a igreja de reuniões, horários e compromissos importantes.',
      button: 'Criar lembrete',
      icon: Calendar,
      tab: 'avisos' as AdminTab,
    },
  ];

  // =====================================================
  // RESUMO DA IGREJA
  // =====================================================

  const stats = [
    {
      label: 'Publicações',
      value: overview?.publications.published ?? '—',
      description: 'Mensagens publicadas',
      icon: BookOpen,
      tab: 'palavra_do_dia' as AdminTab,
    },
    {
      label: 'Eventos',
      value: overview?.events.total ?? '—',
      description: 'Eventos cadastrados',
      icon: Calendar,
      tab: 'agenda' as AdminTab,
    },
    {
      label: 'Avisos',
      value: overview?.notices.total ?? '—',
      description: 'Avisos cadastrados',
      icon: Megaphone,
      tab: 'avisos' as AdminTab,
    },
    {
      label: 'Fotografias',
      value: overview?.gallery.total ?? '—',
      description: 'Fotos na galeria',
      icon: ImageIcon,
      tab: 'galeria' as AdminTab,
    },
  ];

  const pendingPrayers = overview?.prayers.pending;

  // =====================================================
  // INTERFACE PRINCIPAL
  // =====================================================

  return (
    <div className="space-y-8 pb-8 sm:space-y-10">

      {/* =================================================
          CABEÇALHO DE BOAS-VINDAS
      ================================================= */}

      <section className="relative overflow-hidden rounded-2xl bg-[#102B4E] p-6 text-white shadow-sm sm:p-8 lg:p-10">

        {/* ELEMENTOS DECORATIVOS */}

        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full border border-white/10"
        />

        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-32 -right-12 h-80 w-80 rounded-full border border-[#E5C16A]/15"
        />

        <div className="relative z-10">

          <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center">

            {/* LOGO DA IGREJA */}

            <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white p-2 shadow-md sm:h-24 sm:w-24">

              <img
                src="/assets/aistudio/logo_igreja_d51804f0.jpg"
                alt="Logotipo da Igreja O Evangelho da Paz"
                className="h-full w-full object-contain"
              />

            </div>

            {/* SAUDAÇÃO */}

            <div className="min-w-0">

              <p className="mb-2 text-base font-semibold text-[#E5C16A] sm:text-lg">

                Bem-vindo à Central da Igreja

              </p>

              <h1 className="break-words font-serif-church text-3xl font-bold leading-tight text-white sm:text-4xl lg:text-5xl">

                Paz do Senhor, {user.name}!

              </h1>

              <p className="mt-3 text-lg leading-relaxed text-slate-100 sm:text-xl">

                Que Deus abençoe seu dia e seu ministério.

              </p>

            </div>

          </div>

          <div className="mt-7 border-t border-white/20 pt-5">

            <p className="max-w-3xl text-base font-medium leading-relaxed text-[#E5C16A] sm:text-lg">

              Comunidade Evangélica Pentecostal
              O Evangelho da Paz

            </p>

          </div>

        </div>

      </section>

      {/* =================================================
          AÇÕES PRINCIPAIS
      ================================================= */}

      <section className="space-y-6">

        <div>

          <h2 className="font-serif-church text-3xl font-bold text-[#102B4E] sm:text-4xl">

            O que deseja fazer hoje?

          </h2>

          <p className="mt-3 text-lg leading-relaxed text-slate-600">

            Escolha uma das opções abaixo para começar.

          </p>

        </div>

        {/* CARTÕES DE ACESSO RÁPIDO */}

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">

          {actions.map((action) => {

            const ActionIcon = action.icon;

            return (

              <button
                key={action.title}
                type="button"
                onClick={() => onNavigateTab(action.tab)}
                className="group flex min-h-[240px] w-full min-w-0 cursor-pointer flex-col items-start rounded-2xl border border-[#E5DEC9] bg-white p-6 text-left shadow-sm transition-all duration-200 hover:-translate-y-1 hover:border-[#C9A24D] hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#926A24] focus-visible:ring-offset-2 motion-reduce:transform-none motion-reduce:transition-none"
              >

                {/* ÍCONE */}

                <div className="mb-5 flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[#F5ECD6] transition-colors group-hover:bg-[#102B4E]">

                  <ActionIcon className="h-8 w-8 text-[#926A24] transition-colors group-hover:text-[#E5C16A]" />

                </div>

                {/* TÍTULO */}

                <h3 className="font-serif-church text-2xl font-bold leading-tight text-[#102B4E]">

                  {action.title}

                </h3>

                {/* DESCRIÇÃO */}

                <p className="mb-5 mt-3 text-lg leading-relaxed text-slate-600">

                  {action.description}

                </p>

                {/* AÇÃO DO CARTÃO */}

                <div className="mt-auto flex w-full items-center justify-between gap-3 border-t border-[#E5DEC9] pt-4">

                  <span className="text-base font-bold text-[#102B4E]">

                    {action.button}

                  </span>

                  <span
                    aria-hidden="true"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F5ECD6] text-xl font-bold text-[#926A24] transition-colors group-hover:bg-[#102B4E] group-hover:text-white"
                  >

                    →

                  </span>

                </div>

              </button>

            );

          })}

        </div>

      </section>

      {/* =================================================
          PEDIDOS DE ORAÇÃO
      ================================================= */}

      <section>

        <button
          type="button"
          onClick={() => onNavigateTab('oracoes')}
          className="group w-full cursor-pointer rounded-2xl border border-[#C9A24D] bg-white p-6 text-left shadow-sm transition-colors hover:bg-[#FFFCF5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#926A24] focus-visible:ring-offset-2 sm:p-8"
        >

          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">

            {/* ÍCONE */}

            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[#F5ECD6]">

              <HeartHandshake className="h-9 w-9 text-[#926A24]" />

            </div>

            {/* INFORMAÇÕES */}

            <div className="min-w-0 flex-1">

              <h2 className="font-serif-church text-2xl font-bold text-[#102B4E]">

                Pedidos de Oração

              </h2>

              <p className="mt-2 text-lg leading-relaxed text-slate-600">

                Acompanhe os pedidos recebidos e
                interceda pelos irmãos.

              </p>

              <div className="mt-3">

                {pendingPrayers === undefined ? (

                  <span className="text-base text-slate-600">

                    Quantidade de pedidos indisponível.

                  </span>

                ) : pendingPrayers > 0 ? (

                  <span className="inline-flex rounded-lg bg-[#F5ECD6] px-3 py-2 text-base font-semibold text-[#79551A]">

                    {pendingPrayers}{' '}

                    {pendingPrayers === 1
                      ? 'pedido aguardando oração'
                      : 'pedidos aguardando oração'}

                  </span>

                ) : (

                  <span className="text-base font-medium text-emerald-700">

                    Nenhum pedido pendente no momento.

                  </span>

                )}

              </div>

            </div>

            {/* BOTÃO VISUAL */}

            <span className="inline-flex min-h-12 shrink-0 items-center justify-center gap-3 rounded-xl bg-[#102B4E] px-5 py-3 text-base font-semibold text-white transition-colors group-hover:bg-[#193F70]">

              Ver pedidos

              <span aria-hidden="true" className="text-xl text-[#E5C16A]">

                →

              </span>

            </span>

          </div>

        </button>

      </section>

      {/* =================================================
          RESUMO DA IGREJA
      ================================================= */}

      <section className="space-y-5">

        <div>

          <h2 className="font-serif-church text-2xl font-bold text-[#102B4E] sm:text-3xl">

            Resumo da igreja

          </h2>

          <p className="mt-2 text-base leading-relaxed text-slate-600">

            Acompanhe as informações cadastradas na Central.

          </p>

        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">

          {stats.map((stat) => {

            const StatIcon = stat.icon;

            return (

              <button
                key={stat.label}
                type="button"
                onClick={() => onNavigateTab(stat.tab)}
                className="w-full min-w-0 cursor-pointer rounded-2xl border border-[#E5DEC9] bg-white p-5 text-left shadow-sm transition-colors hover:border-[#C9A24D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#926A24] focus-visible:ring-offset-2"
              >

                <div className="flex items-center gap-3">

                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#F5ECD6]">

                    <StatIcon className="h-5 w-5 text-[#926A24]" />

                  </div>

                  <p className="text-base font-semibold text-[#102B4E]">

                    {stat.label}

                  </p>

                </div>

                <p className="mt-4 font-serif-church text-4xl font-bold tabular-nums text-[#102B4E]">

                  {stat.value}

                </p>

                <p className="mt-2 text-base leading-relaxed text-slate-600">

                  {stat.description}

                </p>

              </button>

            );

          })}

        </div>

      </section>

      {/* =================================================
          MENSAGEM BÍBLICA
      ================================================= */}

      <section className="rounded-2xl border border-[#E5DEC9] bg-[#F5ECD6] px-6 py-8 text-center sm:px-10">

        <BookOpen className="mx-auto mb-4 h-8 w-8 text-[#926A24]" />

        <p className="font-serif-church text-xl font-medium italic leading-relaxed text-[#102B4E] sm:text-2xl">

          “Fazei tudo para a glória de Deus.”

        </p>

        <p className="mt-3 text-base font-semibold text-[#79551A]">

          1 Coríntios 10:31

        </p>

      </section>

    </div>
  );
}

function PublicationsPanel({
  category,
  publications,
  onRefresh,
  onNotify,
}: {
  category: PublicationCategory;
  publications: Publication[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  // =====================================================
  // CONFIGURAÇÃO DAS CATEGORIAS
  // =====================================================

  const categories = {
    palavra_do_dia: {
      title: 'Palavra do Dia',
      description:
        'Compartilhe uma mensagem de fé, esperança e encorajamento com toda a igreja.',
      newTitle: 'Escrever Palavra do Dia',
      newButton: 'Nova Palavra',
      placeholder: 'Ex.: Confie nos planos de Deus',
      contentPlaceholder:
        'Escreva aqui a mensagem que deseja compartilhar com os irmãos...',
      publishButton: 'Publicar Palavra do Dia',
      icon: BookOpen,
    },

    estudo_biblico: {
      title: 'Estudos Bíblicos',
      description:
        'Compartilhe ensinamentos da Palavra de Deus e ajude a igreja a crescer espiritualmente.',
      newTitle: 'Escrever novo estudo bíblico',
      newButton: 'Novo Estudo',
      placeholder: 'Ex.: O poder da oração',
      contentPlaceholder:
        'Escreva aqui o estudo bíblico, os ensinamentos e as aplicações para a vida cristã...',
      publishButton: 'Publicar estudo bíblico',
      icon: Layers,
    },

    frase_reflexao: {
      title: 'Frases e Reflexões',
      description:
        'Compartilhe pensamentos, mensagens de inspiração e reflexões cristãs.',
      newTitle: 'Escrever nova reflexão',
      newButton: 'Nova Reflexão',
      placeholder: 'Ex.: Deus está no controle',
      contentPlaceholder:
        'Escreva aqui sua frase ou reflexão para inspirar os irmãos...',
      publishButton: 'Publicar reflexão',
      icon: BookOpen,
    },
  };

  const config = categories[category];
  const CategoryIcon = config.icon;

  const getToday = () =>
    new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

  // =====================================================
  // ESTADOS
  // =====================================================

  const [editing, setEditing] =
    useState<Publication | null>(null);

  const [showForm, setShowForm] = useState(true);

  const [title, setTitle] = useState('');
  const [bibleRef, setBibleRef] = useState('');
  const [content, setContent] = useState('');
  const [imageUrl, setImageUrl] = useState('');

  const [pubDate, setPubDate] = useState(getToday);

  const [status, setStatus] =
    useState<'draft' | 'published'>('published');

  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [deleting, setDeleting] =
    useState<number | null>(null);

  const busy = uploading || saving || deleting !== null;

  const fieldClass =
    'w-full min-w-0 min-h-12 rounded-xl border border-stone-300 bg-white px-4 py-3 text-base text-[#102B4E] placeholder:text-slate-500 focus:border-[#C9A24D] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]/20';

  const labelClass =
    'mb-2 block text-base font-semibold text-[#102B4E]';

  // =====================================================
  // NOVA PUBLICAÇÃO
  // =====================================================

  const openNew = () => {
    if (busy) return;

    setEditing(null);
    setTitle('');
    setBibleRef('');
    setContent('');
    setImageUrl('');
    setPubDate(getToday());
    setStatus('published');
    setShowForm(true);
  };

  // =====================================================
  // EDITAR PUBLICAÇÃO
  // =====================================================

  const openEdit = (pub: Publication) => {
    if (busy) return;

    setEditing(pub);
    setTitle(pub.title);
    setBibleRef(pub.bible_reference);
    setContent(pub.content);
    setImageUrl(pub.image_url);
    setPubDate(pub.published_date);
    setStatus(pub.status);
    setShowForm(true);

    window.scrollTo({
      top: 0,
      behavior: 'smooth',
    });
  };

  // =====================================================
  // FECHAR FORMULÁRIO
  // =====================================================

  const closeForm = () => {
    if (busy) return;

    const hasChanges = editing
      ? title !== editing.title ||
        bibleRef !== editing.bible_reference ||
        content !== editing.content ||
        imageUrl !== editing.image_url ||
        pubDate !== editing.published_date ||
        status !== editing.status
      : Boolean(
          title.trim() ||
          bibleRef.trim() ||
          content.trim() ||
          imageUrl ||
          pubDate !== getToday() ||
          status !== 'published'
        );

    if (
      hasChanges &&
      !window.confirm(
        'Existem informações que ainda não foram salvas. Deseja fechar o formulário?'
      )
    ) {
      return;
    }

    setShowForm(false);
  };

  // =====================================================
  // ENVIAR FOTOGRAFIA
  // =====================================================

  const handleFileChange = async (
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const input = e.currentTarget;
    const file = input.files?.[0];

    if (!file || busy) return;

    setUploading(true);

    try {

      const url = await uploadImageFile(file);

      setImageUrl(url);

      onNotify('Fotografia enviada com sucesso!');

    } catch (error) {

      onNotify(
        error instanceof Error
          ? error.message
          : 'Não foi possível enviar a fotografia.'
      );

    } finally {

      setUploading(false);
      input.value = '';

    }
  };

  // =====================================================
  // SALVAR PUBLICAÇÃO
  // =====================================================

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();

    if (busy) return;

    if (!title.trim() || !content.trim()) {

      onNotify(
        'Preencha o título e a mensagem antes de publicar.'
      );

      return;
    }

    setSaving(true);

    try {

      const method = editing ? 'PUT' : 'POST';

      const url = editing
        ? `/api/admin/publications/${editing.id}`
        : '/api/admin/publications';

      const res = await adminFetch(url, {
        method,

        headers: {
          'Content-Type': 'application/json',
        },

        body: JSON.stringify({
          title: title.trim(),
          category,
          content: content.trim(),
          bible_reference: bibleRef.trim(),
          image_url: imageUrl,
          published_date: pubDate,
          status,
        }),
      });

      if (!res.ok) {

        const result = await res.json();

        onNotify(
          result.error ||
          'Não foi possível salvar a publicação.'
        );

        return;
      }

      setShowForm(false);

      await onRefresh();

      onNotify(
        editing
          ? 'Publicação atualizada com sucesso!'
          : status === 'published'
            ? 'Mensagem publicada com sucesso no site!'
            : 'Mensagem salva como rascunho!'
      );

    } catch (error) {

      onNotify(
        error instanceof Error
          ? error.message
          : 'Ocorreu um erro ao salvar a publicação.'
      );

    } finally {

      setSaving(false);

    }
  };

  // =====================================================
  // EXCLUIR PUBLICAÇÃO
  // =====================================================

  const handleDelete = async (id: number) => {
    if (busy) return;

    const publication = publications.find(
      (pub) => pub.id === id
    );

    if (!publication) {
      onNotify('Publicação não encontrada.');
      return;
    }

    const confirmed = window.confirm(
      `Deseja realmente excluir "${publication.title}"?\n\n` +
      'A mensagem será removida do site da igreja.\n\n' +
      'Esta ação não poderá ser desfeita.'
    );

    if (!confirmed) return;

    setDeleting(id);

    try {

      const res = await adminFetch(
        `/api/admin/publications/${id}`,
        {
          method: 'DELETE',
        }
      );

      if (!res.ok) {

        const result = await res.json();

        onNotify(
          result.error ||
          'Não foi possível excluir a publicação.'
        );

        return;
      }

      if (editing?.id === id) {
        setEditing(null);
        setShowForm(false);
      }

      await onRefresh();

      onNotify('Publicação excluída com sucesso!');

    } catch (error) {

      onNotify(
        error instanceof Error
          ? error.message
          : 'Ocorreu um erro ao excluir a publicação.'
      );

    } finally {

      setDeleting(null);

    }
  };

  // =====================================================
  // INTERFACE
  // =====================================================

  return (
    <div className="space-y-8 pb-8">

      {/* CABEÇALHO */}

      <section className="rounded-2xl bg-[#102B4E] p-6 text-white shadow-sm sm:p-8">

        <div className="flex flex-wrap items-center justify-between gap-5">

          <div className="flex items-start gap-4">

            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-white/10">

              <CategoryIcon className="h-8 w-8 text-[#E5C16A]" />

            </div>

            <div className="min-w-0">

              <p className="mb-1 text-base font-semibold text-[#E5C16A]">
                Central da Igreja
              </p>

              <h1 className="font-serif-church text-3xl font-bold leading-tight sm:text-4xl">

                {config.title}

              </h1>

              <p className="mt-3 max-w-2xl text-lg leading-relaxed text-slate-100">

                {config.description}

              </p>

            </div>

          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (
                showForm &&
                (title.trim() || content.trim() || imageUrl) &&
                !window.confirm(
                  'Deseja iniciar uma nova publicação? As alterações não salvas serão descartadas.'
                )
              ) {
                return;
              }

              openNew();
            }}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-[#E5C16A] to-[#C4983B] px-6 py-3 text-base font-bold text-[#102B4E] shadow-sm hover:brightness-105 disabled:opacity-50"
          >

            <Plus className="h-5 w-5" />

            {config.newButton}

          </button>

        </div>

      </section>

      {/* ORIENTAÇÃO */}

      <div className="flex items-start gap-4 rounded-xl border border-[#E5DEC9] bg-[#FFFCF5] p-5">

        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#F5ECD6]">

          <BookOpen className="h-6 w-6 text-[#926A24]" />

        </div>

        <div>

          <h2 className="text-lg font-bold text-[#102B4E]">
            Como publicar?
          </h2>

          <p className="mt-2 text-base leading-relaxed text-slate-700">
            Escreva sua mensagem, adicione uma fotografia
            se desejar e clique no botão de publicação.
            Você também pode salvar como rascunho para
            continuar escrevendo depois.
          </p>

        </div>

      </div>

      {/* FORMULÁRIO */}

      {showForm && (

        <form
          onSubmit={handleSave}
          className="space-y-6 rounded-2xl border border-[#E5DEC9] bg-white p-5 shadow-sm sm:p-8"
        >

          <div className="flex items-center justify-between gap-3 border-b border-[#E5DEC9] pb-5">

            <div>

              <h2 className="font-serif-church text-2xl font-bold text-[#102B4E] sm:text-3xl">

                {editing
                  ? 'Editar publicação'
                  : config.newTitle}

              </h2>

              <p className="mt-2 text-base leading-relaxed text-slate-600">
                Preencha as informações abaixo.
              </p>

            </div>

            <button
              type="button"
              disabled={busy}
              onClick={closeForm}
              aria-label="Fechar formulário"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-[#102B4E] hover:bg-slate-200 disabled:opacity-50"
            >

              <X className="h-6 w-6" />

            </button>

          </div>

          <fieldset
            disabled={busy}
            className="min-w-0 space-y-6"
          >

            {/* TÍTULO */}

            <div>

              <label
                htmlFor="publication-title"
                className={labelClass}
              >
                Título da mensagem *
              </label>

              <input
                id="publication-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={config.placeholder}
                className={`${fieldClass} text-lg`}
              />

            </div>

            {/* REFERÊNCIA BÍBLICA */}

            <div>

              <label
                htmlFor="publication-bible"
                className={labelClass}
              >
                Referência bíblica (opcional)
              </label>

              <input
                id="publication-bible"
                type="text"
                value={bibleRef}
                onChange={(e) => setBibleRef(e.target.value)}
                placeholder="Ex.: Salmos 37:5"
                className={fieldClass}
              />

              <p className="mt-2 text-base text-slate-600">
                Informe o livro, capítulo e versículo,
                caso sua mensagem utilize uma passagem bíblica.
              </p>

            </div>

            {/* TEXTO DA PUBLICAÇÃO */}

            <div>

              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">

                <label
                  htmlFor="publication-content"
                  className="text-lg font-bold text-[#102B4E]"
                >
                  Escreva sua mensagem *
                </label>

                <button
                  type="button"
                  onClick={() =>
                    setContent(
                      (current) =>
                        `${current}${current ? '\n\n' : ''}“Insira o versículo aqui.”`
                    )
                  }
                  className="inline-flex min-h-12 items-center gap-2 rounded-lg border border-[#E5DEC9] bg-[#F8F6F0] px-4 py-2 text-base font-semibold text-[#102B4E] hover:bg-[#F5ECD6]"
                >

                  <BookOpen className="h-5 w-5 text-[#926A24]" />

                  Inserir citação bíblica

                </button>

              </div>

              <textarea
                id="publication-content"
                required
                rows={
                  category === 'estudo_biblico'
                    ? 14
                    : category === 'frase_reflexao'
                      ? 6
                      : 10
                }
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder={config.contentPlaceholder}
                className={`${fieldClass} resize-y text-lg leading-relaxed`}
              />

              <p className="mt-2 text-base text-slate-600">
                Escreva com tranquilidade. Você pode
                separar sua mensagem em parágrafos.
              </p>

            </div>

            {/* FOTOGRAFIA */}

            <div className="space-y-4 rounded-xl border border-[#E5DEC9] bg-[#FAF8F2] p-5">

              <div className="flex items-center gap-3">

                <ImageIcon className="h-7 w-7 shrink-0 text-[#926A24]" />

                <h3 className="text-xl font-bold text-[#102B4E]">
                  Fotografia da mensagem
                </h3>

              </div>

              <p className="text-base leading-relaxed text-slate-600">
                Se desejar, escolha uma fotografia para
                acompanhar a mensagem no site da igreja.
                Esta etapa é opcional.
              </p>

              <label className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-3 rounded-xl bg-[#102B4E] px-5 py-3 text-base font-semibold text-white hover:bg-[#193F70] focus-within:ring-2 focus-within:ring-[#C9A24D] focus-within:ring-offset-2">

                <Upload className="h-5 w-5 text-[#E5C16A]" />

                {uploading
                  ? 'Enviando fotografia...'
                  : imageUrl
                    ? 'Trocar fotografia'
                    : 'Escolher fotografia'}

                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleFileChange}
                  disabled={busy}
                  className="sr-only"
                />

              </label>

              {imageUrl && (

                <div className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">

                  {!imageUrl.startsWith('storage://') && (

                    <img
                      src={imageUrl}
                      alt="Prévia da fotografia da publicação"
                      referrerPolicy="no-referrer"
                      className="max-h-64 w-full rounded-xl bg-white object-contain"
                    />

                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3">

                    <div className="flex items-center gap-2 text-base font-semibold text-emerald-800">

                      <CheckCircle2 className="h-6 w-6 shrink-0" />

                      Fotografia vinculada à mensagem

                    </div>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setImageUrl('')}
                      className="min-h-12 rounded-lg border border-red-200 bg-white px-4 py-2 text-base font-semibold text-red-700 hover:bg-red-50"
                    >

                      Remover fotografia

                    </button>

                  </div>

                </div>

              )}

              <details className="text-base text-slate-600">

                <summary className="cursor-pointer py-2 font-medium">

                  Usar endereço de uma imagem (opcional)

                </summary>

                <input
                  type="text"
                  aria-label="Endereço da imagem"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="Endereço da imagem"
                  className={`${fieldClass} mt-3`}
                />

              </details>

            </div>

            {/* DATA E STATUS */}

            <div className="space-y-5 rounded-xl border border-[#E5DEC9] p-5">

              <div className="flex items-center gap-3">

                <Calendar className="h-7 w-7 text-[#926A24]" />

                <h3 className="text-xl font-bold text-[#102B4E]">

                  Publicação no site

                </h3>

              </div>

              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">

                <div>

                  <label
                    htmlFor="publication-date"
                    className={labelClass}
                  >
                    Data da publicação
                  </label>

                  <input
                    id="publication-date"
                    type="date"
                    required
                    value={pubDate}
                    onChange={(e) => setPubDate(e.target.value)}
                    className={fieldClass}
                  />

                </div>

                <div>

                  <label
                    htmlFor="publication-status"
                    className={labelClass}
                  >
                    Como deseja salvar?
                  </label>

                  <select
                    id="publication-status"
                    value={status}
                    onChange={(e) =>
                      setStatus(
                        e.target.value as 'draft' | 'published'
                      )
                    }
                    className={fieldClass}
                  >

                    <option value="published">
                      Publicar no site da igreja
                    </option>

                    <option value="draft">
                      Salvar como rascunho
                    </option>

                  </select>

                </div>

              </div>

              <div
                className={`rounded-xl border p-4 ${
                  status === 'published'
                    ? 'border-emerald-200 bg-emerald-50'
                    : 'border-amber-200 bg-amber-50'
                }`}
              >

                <p
                  className={`text-base leading-relaxed ${
                    status === 'published'
                      ? 'text-emerald-800'
                      : 'text-amber-800'
                  }`}
                >

                  {status === 'published'
                    ? 'Ao salvar, sua mensagem ficará disponível no site da igreja.'
                    : 'Sua mensagem ficará guardada na Central. Você poderá continuar escrevendo e publicá-la quando desejar.'}

                </p>

              </div>

            </div>

          </fieldset>

          {/* BOTÕES */}

          <div className="flex flex-col-reverse gap-3 border-t border-[#E5DEC9] pt-6 sm:flex-row sm:justify-end">

            <button
              type="button"
              disabled={busy}
              onClick={closeForm}
              className="min-h-12 rounded-xl border border-stone-300 px-6 py-3 text-base font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >

              Cancelar

            </button>

            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-12 items-center justify-center gap-3 rounded-xl bg-[#102B4E] px-8 py-4 text-lg font-bold text-white shadow-sm hover:bg-[#193F70] disabled:cursor-not-allowed disabled:opacity-60"
            >

              <Save className="h-6 w-6 text-[#E5C16A]" />

              {uploading
                ? 'Aguarde a fotografia...'
                : saving
                  ? 'Salvando mensagem...'
                  : editing
                    ? 'Salvar alterações'
                    : status === 'draft'
                      ? 'Salvar rascunho'
                      : config.publishButton}

            </button>

          </div>

        </form>

      )}

      {/* PUBLICAÇÕES ANTERIORES */}

      <section className="space-y-5">

        <div className="flex flex-wrap items-center justify-between gap-4">

          <div>

            <h2 className="font-serif-church text-2xl font-bold text-[#102B4E] sm:text-3xl">

              Mensagens cadastradas

            </h2>

            <p className="mt-2 text-base text-slate-600">
              Consulte, edite ou remova suas mensagens anteriores.
            </p>

          </div>

          <div className="rounded-xl border border-[#E5DEC9] bg-white px-5 py-3">

            <span className="text-lg font-bold text-[#102B4E]">

              {publications.length}

            </span>

            <span className="ml-2 text-base text-slate-600">

              {publications.length === 1
                ? 'mensagem'
                : 'mensagens'}

            </span>

          </div>

        </div>

        {/* LISTA VAZIA */}

        {publications.length === 0 && (

          <div className="rounded-2xl border border-dashed border-[#C9A24D] bg-white p-10 text-center">

            <CategoryIcon className="mx-auto mb-4 h-12 w-12 text-[#926A24]" />

            <h3 className="text-xl font-bold text-[#102B4E]">

              Nenhuma mensagem cadastrada

            </h3>

            <p className="mt-3 text-base leading-relaxed text-slate-600">

              Comece escrevendo sua primeira mensagem
              para compartilhar com a igreja.

            </p>

            <button
              type="button"
              disabled={busy}
              onClick={() => setShowForm(true)}
              className="mt-5 inline-flex min-h-12 items-center gap-2 rounded-xl bg-[#102B4E] px-5 py-3 text-base font-semibold text-white disabled:opacity-50"
            >

              <Plus className="h-5 w-5 text-[#E5C16A]" />

              Escrever mensagem

            </button>

          </div>

        )}

        {/* LISTAGEM */}

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">

          {publications.map((pub) => (

            <article
              key={pub.id}
              className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#E5DEC9] bg-white shadow-sm"
            >

              {/* IMAGEM */}

              {pub.image_url &&
                !pub.image_url.startsWith('storage://') && (

                <img
                  src={pub.image_url}
                  alt={pub.title}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="aspect-video w-full bg-slate-100 object-cover"
                />

              )}

              <div className="flex flex-1 flex-col gap-4 p-5 sm:p-6">

                {/* STATUS E DATA */}

                <div className="flex flex-wrap items-center gap-3">

                  <span
                    className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${
                      pub.status === 'published'
                        ? 'bg-emerald-50 text-emerald-800'
                        : 'bg-amber-50 text-amber-800'
                    }`}
                  >

                    {pub.status === 'published'
                      ? 'Publicado'
                      : 'Rascunho'}

                  </span>

                  <span className="inline-flex items-center gap-2 text-base text-slate-600">

                    <Calendar className="h-4 w-4 text-[#926A24]" />

                    {pub.published_date
                      ? pub.published_date
                          .split('-')
                          .reverse()
                          .join('/')
                      : 'Sem data'}

                  </span>

                </div>

                {/* TÍTULO */}

                <h3 className="break-words font-serif-church text-2xl font-bold leading-snug text-[#102B4E]">

                  {pub.title}

                </h3>

                {/* REFERÊNCIA BÍBLICA */}

                {pub.bible_reference && (

                  <div className="flex items-center gap-3 rounded-lg bg-[#F5ECD6] p-3">

                    <BookOpen className="h-5 w-5 shrink-0 text-[#926A24]" />

                    <p className="break-words text-base font-semibold text-[#79551A]">

                      {pub.bible_reference}

                    </p>

                  </div>

                )}

                {/* CONTEÚDO */}

                <p className="line-clamp-4 whitespace-pre-wrap break-words text-base leading-relaxed text-slate-700">

                  {pub.content}

                </p>

                {/* AÇÕES */}

                <div className="mt-auto flex flex-wrap gap-3 border-t border-[#E5DEC9] pt-5">

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => openEdit(pub)}
                    className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-[#102B4E] px-4 py-3 text-base font-semibold text-[#102B4E] hover:bg-[#F8F6F0] disabled:opacity-50"
                  >

                    <Edit3 className="h-5 w-5" />

                    Editar

                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDelete(pub.id)}
                    className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-red-200 px-4 py-3 text-base font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                  >

                    <Trash2 className="h-5 w-5" />

                    {deleting === pub.id
                      ? 'Excluindo...'
                      : 'Excluir'}

                  </button>

                </div>

              </div>

            </article>

          ))}

        </div>

      </section>

    </div>
  );
}

function NoticesPanel({
  notices,
  onRefresh,
  onNotify,
}: {
  notices: Notice[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [isHighlighted, setIsHighlighted] = useState(true);

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<number | null>(null);

  const busy = saving || deleting !== null;

  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  const fieldClass =
    'w-full min-w-0 min-h-12 rounded-xl border border-stone-300 bg-white px-4 py-3 text-base text-[#102B4E] placeholder:text-slate-500 focus:border-[#C9A24D] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]/20';

  const labelClass =
    'mb-2 block text-base font-semibold text-[#102B4E]';

  // =====================================================
  // PUBLICAR AVISO
  // =====================================================

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();

    if (busy) return;

    if (!title.trim() || !content.trim()) {
      onNotify('Preencha o título e a mensagem do aviso.');
      return;
    }

    if (expiresAt && expiresAt < today) {
      onNotify('Escolha uma data de encerramento válida.');
      return;
    }

    setSaving(true);

    try {

      const res = await adminFetch('/api/admin/notices', {
        method: 'POST',

        headers: {
          'Content-Type': 'application/json',
        },

        body: JSON.stringify({
          title: title.trim(),
          content: content.trim(),
          expires_at: expiresAt,
          is_highlighted: isHighlighted,
          status: 'published',
        }),
      });

      if (!res.ok) {

        const result = await res.json();

        onNotify(
          result.error || 'Não foi possível publicar o aviso.'
        );

        return;
      }

      setTitle('');
      setContent('');
      setExpiresAt('');
      setIsHighlighted(true);

      await onRefresh();

      onNotify('Aviso publicado com sucesso no site da igreja!');

    } catch (error) {

      onNotify(
        error instanceof Error
          ? error.message
          : 'Ocorreu um erro ao publicar o aviso.'
      );

    } finally {

      setSaving(false);

    }
  };

  // =====================================================
  // EXCLUIR AVISO
  // =====================================================

  const handleDelete = async (id: number) => {
    if (busy) return;

    const notice = notices.find((n) => n.id === id);

    if (!notice) {
      onNotify('Aviso não encontrado.');
      return;
    }

    const confirmed = window.confirm(
      `Deseja realmente excluir o aviso "${notice.title}"?\n\n` +
      'Ele será removido do site da igreja.\n\n' +
      'Esta ação não poderá ser desfeita.'
    );

    if (!confirmed) return;

    setDeleting(id);

    try {

      const res = await adminFetch(
        `/api/admin/notices/${id}`,
        {
          method: 'DELETE',
        }
      );

      if (!res.ok) {

        const result = await res.json();

        onNotify(
          result.error || 'Não foi possível excluir o aviso.'
        );

        return;
      }

      await onRefresh();

      onNotify('Aviso excluído com sucesso!');

    } catch (error) {

      onNotify(
        error instanceof Error
          ? error.message
          : 'Ocorreu um erro ao excluir o aviso.'
      );

    } finally {

      setDeleting(null);

    }
  };

  // =====================================================
  // LIMPAR FORMULÁRIO
  // =====================================================

  const clearForm = () => {
    if (busy) return;

    if (
      (title.trim() || content.trim() || expiresAt) &&
      !window.confirm('Deseja limpar as informações preenchidas?')
    ) {
      return;
    }

    setTitle('');
    setContent('');
    setExpiresAt('');
    setIsHighlighted(true);
  };

  // =====================================================
  // INTERFACE
  // =====================================================

  return (
    <div className="space-y-8 pb-8">

      {/* CABEÇALHO */}

      <section className="rounded-2xl bg-[#102B4E] p-6 text-white shadow-sm sm:p-8">

        <div className="flex items-start gap-4">

          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-white/10">

            <Megaphone className="h-8 w-8 text-[#E5C16A]" />

          </div>

          <div className="min-w-0">

            <p className="mb-1 text-base font-semibold text-[#E5C16A]">
              Central da Igreja
            </p>

            <h1 className="font-serif-church text-3xl font-bold leading-tight sm:text-4xl">
              Avisos e Lembretes
            </h1>

            <p className="mt-3 max-w-2xl text-lg leading-relaxed text-slate-100">
              Compartilhe informações importantes e mantenha
              toda a igreja informada.
            </p>

          </div>

        </div>

      </section>

      {/* ORIENTAÇÃO */}

      <div className="flex items-start gap-4 rounded-xl border border-[#E5DEC9] bg-[#FFFCF5] p-5">

        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#F5ECD6]">

          <BookOpen className="h-6 w-6 text-[#926A24]" />

        </div>

        <div>

          <h2 className="text-lg font-bold text-[#102B4E]">
            Como funciona?
          </h2>

          <p className="mt-2 text-base leading-relaxed text-slate-700">
            Escreva seu aviso e clique em Publicar aviso.
            Ele ficará disponível no site da igreja até a
            data de encerramento escolhida.
          </p>

          <p className="mt-2 text-base leading-relaxed text-slate-700">
            Caso não escolha uma data, o aviso permanecerá
            disponível até ser removido.
          </p>

        </div>

      </div>

      {/* FORMULÁRIO */}

      <form
        onSubmit={handleCreate}
        className="space-y-6 rounded-2xl border border-[#E5DEC9] bg-white p-5 shadow-sm sm:p-8"
      >

        <div className="border-b border-[#E5DEC9] pb-5">

          <h2 className="font-serif-church text-2xl font-bold text-[#102B4E] sm:text-3xl">
            Escrever novo aviso
          </h2>

          <p className="mt-2 text-base leading-relaxed text-slate-600">
            Preencha as informações abaixo para comunicar
            a comunidade.
          </p>

        </div>

        <fieldset
          disabled={busy}
          className="min-w-0 space-y-6"
        >

          {/* TÍTULO */}

          <div>

            <label
              htmlFor="notice-title"
              className={labelClass}
            >
              Título do aviso *
            </label>

            <input
              id="notice-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Ensaio do grupo de louvor"
              className={fieldClass}
            />

          </div>

          {/* MENSAGEM */}

          <div>

            <label
              htmlFor="notice-content"
              className={labelClass}
            >
              Mensagem para a igreja *
            </label>

            <textarea
              id="notice-content"
              required
              rows={6}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Escreva aqui o aviso ou lembrete que deseja compartilhar com os irmãos..."
              className={`${fieldClass} resize-y leading-relaxed`}
            />

            <p className="mt-2 text-sm text-slate-600">
              Escreva de maneira clara, incluindo horários,
              datas e outras informações importantes.
            </p>

          </div>

          {/* DATA DE ENCERRAMENTO */}

          <div className="space-y-4 rounded-xl border border-[#E5DEC9] bg-[#FAF8F2] p-5">

            <div className="flex items-center gap-3">

              <Calendar className="h-7 w-7 shrink-0 text-[#926A24]" />

              <h3 className="text-xl font-bold text-[#102B4E]">
                Até quando mostrar este aviso?
              </h3>

            </div>

            <div>

              <label
                htmlFor="notice-expires"
                className={labelClass}
              >
                Data de encerramento (opcional)
              </label>

              <input
                id="notice-expires"
                type="date"
                min={today}
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className={`${fieldClass} sm:max-w-sm`}
              />

            </div>

            {expiresAt ? (

              <div className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4">

                <Calendar className="mt-0.5 h-6 w-6 shrink-0 text-emerald-800" />

                <p className="text-base leading-relaxed text-emerald-800">

                  Este aviso ficará disponível até o dia{' '}

                  <strong>
                    {expiresAt.split('-').reverse().join('/')}
                  </strong>.

                </p>

              </div>

            ) : (

              <p className="text-base leading-relaxed text-slate-700">
                Sem uma data de encerramento, o aviso
                continuará disponível até ser removido
                manualmente.
              </p>

            )}

          </div>

          {/* DESTAQUE */}

          <label className="flex cursor-pointer items-start gap-4 rounded-xl border border-[#E5DEC9] bg-[#F8F6F0] p-5">

            <input
              type="checkbox"
              checked={isHighlighted}
              onChange={(e) => setIsHighlighted(e.target.checked)}
              className="mt-1 h-6 w-6 shrink-0 accent-[#102B4E]"
            />

            <div>

              <p className="text-lg font-bold text-[#102B4E]">
                Destacar este aviso
              </p>

              <p className="mt-2 text-base leading-relaxed text-slate-600">
                Marque esta opção para dar prioridade ao
                aviso na página inicial do site.
              </p>

            </div>

          </label>

        </fieldset>

        {/* BOTÕES */}

        <div className="flex flex-col-reverse gap-3 border-t border-[#E5DEC9] pt-6 sm:flex-row sm:justify-end">

          <button
            type="button"
            disabled={busy}
            onClick={clearForm}
            className="min-h-12 rounded-xl border border-stone-300 px-6 py-3 text-base font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >

            Limpar campos

          </button>

          <button
            type="submit"
            disabled={busy}
            className="inline-flex min-h-12 items-center justify-center gap-3 rounded-xl bg-[#102B4E] px-8 py-4 text-lg font-bold text-white shadow-sm transition hover:bg-[#193F70] disabled:cursor-not-allowed disabled:opacity-60"
          >

            <Megaphone className="h-6 w-6 text-[#E5C16A]" />

            {saving
              ? 'Publicando aviso...'
              : 'Publicar aviso'}

          </button>

        </div>

      </form>

      {/* AVISOS CADASTRADOS */}

      <section className="space-y-5">

        <div className="flex flex-wrap items-center justify-between gap-3">

          <div>

            <h2 className="font-serif-church text-2xl font-bold text-[#102B4E] sm:text-3xl">
              Avisos cadastrados
            </h2>

            <p className="mt-2 text-base text-slate-600">
              Acompanhe os avisos e lembretes da igreja.
            </p>

          </div>

          <div className="rounded-xl border border-[#E5DEC9] bg-white px-5 py-3">

            <span className="text-lg font-bold text-[#102B4E]">
              {notices.length}
            </span>

            <span className="ml-2 text-base text-slate-600">
              {notices.length === 1 ? 'aviso' : 'avisos'}
            </span>

          </div>

        </div>

        {/* LISTA VAZIA */}

        {notices.length === 0 && (

          <div className="rounded-2xl border border-dashed border-[#C9A24D] bg-white p-8 text-center sm:p-12">

            <Megaphone className="mx-auto mb-4 h-12 w-12 text-[#926A24]" />

            <h3 className="text-xl font-bold text-[#102B4E]">
              Nenhum aviso cadastrado
            </h3>

            <p className="mx-auto mt-3 max-w-md text-base leading-relaxed text-slate-600">
              Utilize o formulário acima para publicar
              o primeiro aviso ou lembrete da igreja.
            </p>

          </div>

        )}

        {/* LISTAGEM */}

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">

          {notices.map((n) => {

            const expired = Boolean(
              n.expires_at && n.expires_at < today
            );

            const published = n.status === 'published';

            return (

              <article
                key={n.id}
                className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#E5DEC9] bg-white shadow-sm"
              >

                <div
                  className={`h-1.5 ${
                    expired || !published
                      ? 'bg-slate-300'
                      : n.is_highlighted
                        ? 'bg-[#C9A24D]'
                        : 'bg-[#102B4E]'
                  }`}
                />

                <div className="flex flex-1 flex-col gap-4 p-5 sm:p-6">

                  {/* STATUS */}

                  <div className="flex flex-wrap items-center gap-2">

                    <span
                      className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${
                        !published
                          ? 'bg-amber-50 text-amber-800'
                          : expired
                            ? 'bg-slate-100 text-slate-700'
                            : 'bg-emerald-50 text-emerald-800'
                      }`}
                    >

                      {!published
                        ? 'Rascunho'
                        : expired
                          ? 'Encerrado'
                          : 'Publicado'}

                    </span>

                    {Boolean(n.is_highlighted) &&
                      published &&
                      !expired && (

                      <span className="rounded-lg bg-[#F5ECD6] px-3 py-1.5 text-sm font-semibold text-[#79551A]">

                        Em destaque

                      </span>

                    )}

                  </div>

                  {/* TÍTULO */}

                  <div className="flex items-start gap-3">

                    <Megaphone className="mt-1 h-6 w-6 shrink-0 text-[#926A24]" />

                    <h3 className="min-w-0 break-words font-serif-church text-2xl font-bold leading-snug text-[#102B4E]">

                      {n.title}

                    </h3>

                  </div>

                  {/* MENSAGEM */}

                  <p className="whitespace-pre-wrap break-words text-base leading-relaxed text-slate-700 sm:text-lg">

                    {n.content}

                  </p>

                  {/* DATA */}

                  <div className="flex items-start gap-3 rounded-lg bg-[#F8F6F0] p-4">

                    <Calendar className="mt-0.5 h-5 w-5 shrink-0 text-[#926A24]" />

                    <div>

                      <p className="text-sm font-semibold text-slate-600">

                        {n.expires_at
                          ? 'Data de encerramento'
                          : 'Duração do aviso'}

                      </p>

                      <p className="mt-1 text-base font-semibold text-[#102B4E]">

                        {n.expires_at
                          ? n.expires_at.split('-').reverse().join('/')
                          : 'Sem data de encerramento'}

                      </p>

                    </div>

                  </div>

                  {/* AÇÕES */}

                  <div className="mt-auto flex justify-end border-t border-[#E5DEC9] pt-5">

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDelete(n.id)}
                      className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-red-200 px-5 py-3 text-base font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >

                      <Trash2 className="h-5 w-5" />

                      {deleting === n.id
                        ? 'Excluindo...'
                        : 'Excluir aviso'}

                    </button>

                  </div>

                </div>

              </article>

            );

          })}

        </div>

      </section>

    </div>
  );
}

function EventsPanel({
  events,
  onRefresh,
  onNotify,
}: {
  events: ChurchEvent[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [editing, setEditing] = useState<ChurchEvent | null>(null);
  const [showForm, setShowForm] = useState(true);

  const [name, setName] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [eventTime, setEventTime] = useState('');
  const [highlight, setHighlight] = useState(false);
  const [location, setLocation] = useState('Templo Sede');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [status, setStatus] = useState<'draft' | 'published'>('published');

  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<number | null>(null);

  const busy = uploading || saving || deleting !== null;

  const fieldClass =
    'w-full min-w-0 min-h-12 rounded-xl border border-stone-300 bg-white px-4 py-3 text-base text-[#102B4E] placeholder:text-slate-500 focus:border-[#C9A24D] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]/20';

  const labelClass =
    'mb-2 block text-base font-semibold text-[#102B4E]';

  // =====================================================
  // NOVO EVENTO
  // =====================================================

  const openNew = () => {
    if (busy) return;

    setEditing(null);
    setName('');
    setEventDate('');
    setEventTime('');
    setHighlight(false);
    setLocation('Templo Sede');
    setDescription('');
    setImageUrl('');
    setStatus('published');
    setShowForm(true);
  };

  // =====================================================
  // EDITAR EVENTO
  // =====================================================

  const openEdit = (ev: ChurchEvent) => {
    if (busy) return;

    setEditing(ev);
    setName(ev.name);
    setEventDate(ev.event_date);
    setEventTime(ev.event_time);
    setHighlight(Boolean(ev.is_highlighted));
    setLocation(ev.location);
    setDescription(ev.description);
    setImageUrl(ev.image_url);
    setStatus(ev.status);
    setShowForm(true);

    window.scrollTo({
      top: 0,
      behavior: 'smooth',
    });
  };

  // =====================================================
  // ENVIO DE IMAGEM
  // =====================================================

  const handleUpload = async (
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const input = e.currentTarget;
    const file = input.files?.[0];

    if (!file || busy) return;

    setUploading(true);

    try {
      const url = await uploadImageFile(file);

      setImageUrl(url);

      onNotify('Fotografia enviada com sucesso!');

    } catch (err) {

      onNotify(
        err instanceof Error
          ? err.message
          : 'Não foi possível enviar a fotografia.'
      );

    } finally {

      setUploading(false);
      input.value = '';

    }
  };

  // =====================================================
  // SALVAR EVENTO
  // =====================================================

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();

    if (busy) return;

    setSaving(true);

    try {

      const method = editing ? 'PUT' : 'POST';

      const url = editing
        ? `/api/admin/events/${editing.id}`
        : '/api/admin/events';

      const res = await adminFetch(url, {
        method,

        headers: {
          'Content-Type': 'application/json',
        },

        body: JSON.stringify({
          name,
          event_date: eventDate,
          event_time: eventTime,
          is_highlighted: highlight,
          location,
          description,
          image_url: imageUrl,
          status,
        }),
      });

      if (!res.ok) {

        const result = await res.json();

        onNotify(
          result.error || 'Não foi possível salvar o evento.'
        );

        return;
      }

      setShowForm(false);

      await onRefresh();

      onNotify(
        editing
          ? 'Evento atualizado com sucesso!'
          : status === 'published'
            ? 'Evento publicado com sucesso!'
            : 'Evento salvo como rascunho!'
      );

    } catch (error) {

      onNotify(
        error instanceof Error
          ? error.message
          : 'Erro ao salvar o evento.'
      );

    } finally {

      setSaving(false);

    }
  };

  // =====================================================
  // EXCLUIR EVENTO
  // =====================================================

  const handleDelete = async (id: number) => {
    if (busy) return;

    const event = events.find((ev) => ev.id === id);

    if (!event) {
      onNotify('Evento não encontrado.');
      return;
    }

    const confirmed = window.confirm(
      `Deseja realmente excluir o evento "${event.name}"?\n\n` +
      'Ele será removido da agenda da igreja.\n\n' +
      'Esta ação não poderá ser desfeita.'
    );

    if (!confirmed) return;

    setDeleting(id);

    try {

      const res = await adminFetch(
        `/api/admin/events/${id}`,
        {
          method: 'DELETE',
        }
      );

      if (!res.ok) {

        const result = await res.json();

        onNotify(
          result.error || 'Não foi possível excluir o evento.'
        );

        return;
      }

      if (editing?.id === id) {
        setEditing(null);
        setShowForm(false);
      }

      await onRefresh();

      onNotify('Evento excluído com sucesso!');

    } catch (error) {

      onNotify(
        error instanceof Error
          ? error.message
          : 'Erro ao excluir o evento.'
      );

    } finally {

      setDeleting(null);

    }
  };

  // =====================================================
  // INTERFACE
  // =====================================================

  return (
    <div className="space-y-8 pb-8">

      {/* CABEÇALHO */}

      <section className="rounded-2xl bg-[#102B4E] p-6 text-white shadow-sm sm:p-8">

        <div className="flex flex-wrap items-center justify-between gap-5">

          <div className="flex items-start gap-4">

            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-white/10">

              <Calendar className="h-8 w-8 text-[#E5C16A]" />

            </div>

            <div>

              <p className="mb-1 text-base font-semibold text-[#E5C16A]">
                Central da Igreja
              </p>

              <h1 className="font-serif-church text-3xl font-bold leading-tight sm:text-4xl">
                Agenda de Cultos e Eventos
              </h1>

              <p className="mt-3 max-w-2xl text-lg leading-relaxed text-slate-100">
                Divulgue cultos, vigílias, campanhas e
                momentos especiais para toda a igreja.
              </p>

            </div>

          </div>

          <button
            type="button"
            onClick={openNew}
            disabled={busy}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-[#E5C16A] to-[#C4983B] px-6 py-3 text-base font-bold text-[#102B4E] shadow-sm transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
          >

            <Plus className="h-5 w-5" />

            Novo Evento

          </button>

        </div>

      </section>

      {/* ORIENTAÇÃO */}

      <div className="rounded-xl border border-[#E5DEC9] bg-[#FFFCF5] p-5">

        <p className="text-base leading-relaxed text-[#102B4E]">

          <strong>Importante:</strong> utilize esta área para
          cadastrar eventos especiais. Os horários fixos
          dos cultos semanais podem ser alterados em
          Configurações.

        </p>

      </div>

      {/* FORMULÁRIO */}

      {showForm && (

        <form
          onSubmit={handleSave}
          className="space-y-6 rounded-2xl border border-[#E5DEC9] bg-white p-5 shadow-sm sm:p-8"
        >

          <div className="flex items-center justify-between gap-3 border-b border-[#E5DEC9] pb-5">

            <div>

              <h2 className="font-serif-church text-2xl font-bold text-[#102B4E]">

                {editing
                  ? 'Editar evento'
                  : 'Cadastrar novo evento'}

              </h2>

              <p className="mt-2 text-base text-slate-600">
                Preencha as informações abaixo.
              </p>

            </div>

            <button
              type="button"
              disabled={busy}
              aria-label="Fechar formulário"
              onClick={() => setShowForm(false)}
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-[#102B4E] hover:bg-slate-200 disabled:opacity-50"
            >

              <X className="h-6 w-6" />

            </button>

          </div>

          <fieldset
            disabled={busy}
            className="min-w-0 space-y-6"
          >

            {/* INFORMAÇÕES PRINCIPAIS */}

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">

              <div>

                <label
                  htmlFor="event-name"
                  className={labelClass}
                >
                  Nome do evento *
                </label>

                <input
                  id="event-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex.: Culto de Santa Ceia"
                  className={fieldClass}
                />

              </div>

              <div>

                <label
                  htmlFor="event-date"
                  className={labelClass}
                >
                  Data do evento
                </label>

                <input
                  id="event-date"
                  type="date"
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  className={fieldClass}
                />

              </div>

              <div>

                <label
                  htmlFor="event-time"
                  className={labelClass}
                >
                  Horário *
                </label>

                <input
                  id="event-time"
                  type="text"
                  required
                  value={eventTime}
                  onChange={(e) => setEventTime(e.target.value)}
                  placeholder="Ex.: Domingo, às 19h"
                  className={fieldClass}
                />

              </div>

              <div>

                <label
                  htmlFor="event-location"
                  className={labelClass}
                >
                  Local do evento
                </label>

                <input
                  id="event-location"
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Ex.: Templo Sede"
                  className={fieldClass}
                />

              </div>

            </div>

            {/* DESCRIÇÃO */}

            <div>

              <label
                htmlFor="event-description"
                className={labelClass}
              >
                Descrição do evento
              </label>

              <textarea
                id="event-description"
                rows={5}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Escreva aqui as informações e o convite para os membros da igreja..."
                className={`${fieldClass} resize-y leading-relaxed`}
              />

            </div>

            {/* FOTOGRAFIA */}

            <div className="space-y-4 rounded-xl border border-[#E5DEC9] bg-[#FAF8F2] p-5">

              <div className="flex items-center gap-3">

                <ImageIcon className="h-7 w-7 shrink-0 text-[#926A24]" />

                <h3 className="text-xl font-bold text-[#102B4E]">
                  Fotografia do evento
                </h3>

              </div>

              <p className="text-base leading-relaxed text-slate-600">
                Escolha uma fotografia do computador ou
                celular para ilustrar o evento no site.
              </p>

              <label className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#102B4E] px-5 py-3 text-base font-semibold text-white hover:bg-[#193F70] focus-within:ring-2 focus-within:ring-[#C9A24D] focus-within:ring-offset-2">

                <Upload className="h-5 w-5 text-[#E5C16A]" />

                {uploading
                  ? 'Enviando fotografia...'
                  : 'Escolher fotografia'}

                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleUpload}
                  disabled={busy}
                  className="sr-only"
                />

              </label>

              {imageUrl && (

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4">

                  <div className="flex items-center gap-2 text-base font-semibold text-emerald-800">

                    <CheckCircle2 className="h-6 w-6 shrink-0" />

                    Fotografia vinculada ao evento

                  </div>

                  <button
                    type="button"
                    onClick={() => setImageUrl('')}
                    disabled={busy}
                    className="min-h-12 rounded-lg border border-red-200 bg-white px-4 py-2 text-base font-semibold text-red-700 hover:bg-red-50"
                  >
                    Remover fotografia
                  </button>

                </div>

              )}

              <details className="text-sm text-slate-600">

                <summary className="cursor-pointer py-2 font-medium">
                  Usar endereço de uma imagem (opcional)
                </summary>

                <input
                  type="text"
                  aria-label="Endereço da imagem"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="Endereço da imagem"
                  className={`${fieldClass} mt-3`}
                />

              </details>

            </div>

            {/* PUBLICAÇÃO */}

            <div className="space-y-5 rounded-xl border border-[#E5DEC9] p-5">

              <h3 className="text-xl font-bold text-[#102B4E]">
                Publicação no site
              </h3>

              <div>

                <label
                  htmlFor="event-status"
                  className={labelClass}
                >
                  Como deseja salvar?
                </label>

                <select
                  id="event-status"
                  value={status}
                  onChange={(e) =>
                    setStatus(
                      e.target.value as 'draft' | 'published'
                    )
                  }
                  className={fieldClass}
                >

                  <option value="published">
                    Publicar no site da igreja
                  </option>

                  <option value="draft">
                    Salvar como rascunho
                  </option>

                </select>

                <p className="mt-2 text-base text-slate-600">

                  {status === 'published'
                    ? 'O evento será publicado na agenda, respeitando a data informada.'
                    : 'O evento ficará salvo na Central, sem aparecer na agenda pública.'}

                </p>

              </div>

              <label className="flex cursor-pointer items-start gap-4 rounded-xl bg-[#F8F6F0] p-4">

                <input
                  type="checkbox"
                  checked={highlight}
                  onChange={(e) => setHighlight(e.target.checked)}
                  className="mt-1 h-6 w-6 shrink-0 accent-[#102B4E]"
                />

                <div>

                  <p className="text-base font-bold text-[#102B4E]">
                    Destacar este evento
                  </p>

                  <p className="mt-1 text-base leading-relaxed text-slate-600">
                    Dê prioridade ao evento na página
                    inicial até a data marcada ou até
                    despublicá-lo.
                  </p>

                </div>

              </label>

            </div>

          </fieldset>

          {/* BOTÕES */}

          <div className="flex flex-col-reverse gap-3 border-t border-[#E5DEC9] pt-6 sm:flex-row sm:justify-end">

            <button
              type="button"
              disabled={busy}
              onClick={() => setShowForm(false)}
              className="min-h-12 rounded-xl border border-stone-300 px-6 py-3 text-base font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >

              Cancelar

            </button>

            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-12 items-center justify-center gap-3 rounded-xl bg-[#102B4E] px-8 py-3 text-lg font-semibold text-white shadow-sm hover:bg-[#193F70] disabled:cursor-not-allowed disabled:opacity-60"
            >

              <Save className="h-5 w-5 text-[#E5C16A]" />

              {uploading
                ? 'Aguarde a fotografia...'
                : saving
                  ? 'Salvando...'
                  : editing
                    ? 'Salvar alterações'
                    : status === 'published'
                      ? 'Publicar evento'
                      : 'Salvar rascunho'}

            </button>

          </div>

        </form>

      )}

      {/* EVENTOS CADASTRADOS */}

      <section className="space-y-5">

        <div>

          <h2 className="font-serif-church text-2xl font-bold text-[#102B4E] sm:text-3xl">
            Eventos cadastrados
          </h2>

          <p className="mt-2 text-base text-slate-600">
            {events.length} evento(s) na Central da Igreja.
          </p>

        </div>

        {events.length === 0 && (

          <div className="rounded-2xl border border-dashed border-[#C9A24D] bg-white p-10 text-center">

            <Calendar className="mx-auto mb-4 h-12 w-12 text-[#926A24]" />

            <h3 className="text-xl font-bold text-[#102B4E]">
              Nenhum evento cadastrado
            </h3>

            <p className="mt-2 text-base text-slate-600">
              Utilize o formulário para cadastrar
              o primeiro evento da igreja.
            </p>

          </div>

        )}

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">

          {events.map((ev) => (

            <article
              key={ev.id}
              className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#E5DEC9] bg-white shadow-sm"
            >

              {ev.image_url &&
                !ev.image_url.startsWith('storage://') && (

                <img
                  src={ev.image_url}
                  alt={ev.name}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="aspect-video w-full bg-slate-100 object-cover"
                />

              )}

              <div className="flex flex-1 flex-col gap-4 p-5">

                {/* STATUS */}

                <div className="flex flex-wrap items-center gap-2">

                  <span
                    className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${
                      ev.status === 'published'
                        ? 'bg-emerald-50 text-emerald-800'
                        : 'bg-amber-50 text-amber-800'
                    }`}
                  >

                    {ev.status === 'published'
                      ? 'Publicado'
                      : 'Rascunho'}

                  </span>

                  {Boolean(ev.is_highlighted) && (

                    <span className="rounded-lg bg-[#F5ECD6] px-3 py-1.5 text-sm font-semibold text-[#79551A]">
                      Em destaque
                    </span>

                  )}

                </div>

                {/* TÍTULO */}

                <h3 className="break-words font-serif-church text-2xl font-bold text-[#102B4E]">
                  {ev.name}
                </h3>

                {/* INFORMAÇÕES */}

                <div className="flex items-start gap-3">

                  <Calendar className="mt-1 h-5 w-5 shrink-0 text-[#926A24]" />

                  <div>

                    <p className="text-base font-semibold text-[#102B4E]">

                      {ev.event_date
                        ? ev.event_date.split('-').reverse().join('/')
                        : 'Data a definir'}

                    </p>

                    <p className="mt-1 text-base text-slate-700">
                      {ev.event_time}
                    </p>

                  </div>

                </div>

                <p className="text-base text-slate-700">

                  <strong>Local:</strong>{' '}

                  {ev.location || 'Templo Sede'}

                </p>

                {ev.description && (

                  <p className="line-clamp-3 break-words text-base leading-relaxed text-slate-600">
                    {ev.description}
                  </p>

                )}

                {/* AÇÕES */}

                <div className="mt-auto flex flex-wrap gap-3 border-t border-[#E5DEC9] pt-5">

                  <button
                    type="button"
                    onClick={() => openEdit(ev)}
                    disabled={busy}
                    className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-[#102B4E] px-4 py-3 text-base font-semibold text-[#102B4E] hover:bg-[#F8F6F0] disabled:opacity-50"
                  >

                    <Edit3 className="h-5 w-5" />

                    Editar

                  </button>

                  <button
                    type="button"
                    onClick={() => handleDelete(ev.id)}
                    disabled={busy}
                    className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-red-200 px-4 py-3 text-base font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                  >

                    <Trash2 className="h-5 w-5" />

                    {deleting === ev.id
                      ? 'Excluindo...'
                      : 'Excluir'}

                  </button>

                </div>

              </div>

            </article>

          ))}

        </div>

      </section>

    </div>
  );
}

function PrayersPanel({
  prayers,
  onRefresh,
  onNotify,
}: {
  prayers: PrayerRequest[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [filter, setFilter] = useState<'all' | 'pending' | 'prayed'>('all');

  const toggleStatus = async (p: PrayerRequest) => {
    const next = p.status === 'pending' ? 'prayed' : 'pending';
    const res = await adminFetch(`/api/admin/prayers/${p.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: next }),
    });
    if (!res.ok) { onNotify((await res.json()).error || 'Falha ao atualizar.'); return; }
    await onRefresh();
    onNotify(next === 'prayed' ? 'Pedido marcado como orado!' : 'Pedido retornado para pendente.');
  };

  const handleDelete = async (id: number) => {
    const res = await adminFetch(`/api/admin/prayers/${id}`, { method: 'DELETE' });
    if (!res.ok) { onNotify((await res.json()).error || 'Falha ao excluir.'); return; }
    await onRefresh();
    onNotify('Pedido removido.');
  };

  const filtered = prayers.filter((p) => filter === 'all' || p.status === filter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif-church text-2xl font-bold text-[#102B4E]">
            Pedidos de Oração (Privado)
          </h1>
          <p className="text-xs text-slate-600">
            Somente o pastor autenticado tem acesso a estes pedidos.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-[#E5DEC9] bg-white p-1">
          {[
            { id: 'all', label: 'Todos' },
            { id: 'pending', label: 'Pendentes' },
            { id: 'prayed', label: 'Orados' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id as 'all' | 'pending' | 'prayed')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                filter === tab.id ? 'bg-[#102B4E] text-white' : 'text-slate-600'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        {filtered.map((p) => (
          <div key={p.id} className="rounded-xl border border-[#E5DEC9] bg-white p-4 shadow-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs">
                <span className="font-bold text-[#102B4E]">
                  {p.is_anonymous ? 'Anônimo' : p.name || 'Sem nome informado'}
                </span>
                {p.whatsapp && !p.is_anonymous && (
                  <span className="ml-2 text-slate-500 tabular-nums">· WhatsApp: {p.whatsapp}</span>
                )}
                <span className="ml-2 text-slate-400 tabular-nums">· {p.created_at}</span>
              </div>
              <span
                className={`text-xs font-semibold ${
                  p.status === 'prayed' ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {p.status === 'prayed' ? 'Já orado' : 'Aguardando oração'}
              </span>
            </div>

            <p className="text-sm leading-relaxed text-slate-700 whitespace-pre-line">{p.request_text}</p>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => toggleStatus(p)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#102B4E] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-[#E8C97A]" />
                <span>{p.status === 'pending' ? 'Marcar como Orado' : 'Marcar como Pendente'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleDelete(p.id)}
                className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
              >
                Excluir
              </button>
            </div>
          </div>
        ))}

        {filtered.length === 0 && (
          <div className="rounded-xl border border-[#E5DEC9] bg-white p-8 text-center text-sm text-slate-500">
            Nenhum pedido de oração encontrado neste filtro.
          </div>
        )}
      </div>
    </div>
  );
}

function GalleryPanel({albums,photos,onRefresh,onNotify}:{albums:GalleryAlbum[];photos:GalleryPhoto[];onRefresh:()=>Promise<void>;onNotify:(msg:string)=>void}) {
 const [title,setTitle]=useState('');const [description,setDescription]=useState('');const [date,setDate]=useState('');const [status,setStatus]=useState<'draft'|'published'>('published');
 const [selected,setSelected]=useState<number|null>(null);const [busy,setBusy]=useState(false);const [edit,setEdit]=useState<GalleryAlbum|null>(null);
 const create=async(e:FormEvent)=>{e.preventDefault();const res=await adminFetch(edit?`/api/admin/albums/${edit.id}`:'/api/admin/albums',{method:edit?'PUT':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title,description,event_date:date,status,cover_url:edit?.cover_url||''})});if(!res.ok){onNotify((await res.json()).error||'Erro');return;}setTitle('');setDescription('');setDate('');setEdit(null);await onRefresh();onNotify('Álbum salvo!');};
 const upload=async(e:ChangeEvent<HTMLInputElement>,albumId:number)=>{const files=Array.from(e.target.files||[]);if(!files.length)return;setBusy(true);let count=0;try{for(const file of files){if(!file.type.startsWith('image/'))continue;const url=await uploadImageFile(file);const res=await adminFetch(`/api/admin/albums/${albumId}/photos`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({photos:[{title:file.name.replace(/\.[^.]+$/,''),image_url:url}]})});if(!res.ok)throw Error((await res.json()).error||'Falha ao adicionar foto');count++;}await onRefresh();onNotify(`${count} fotos adicionadas.`);}catch(err){onNotify(err instanceof Error?err.message:'Erro ao enviar fotos');}finally{setBusy(false);e.target.value='';}};
 const remove = async (id: number) => {

  const album = albums.find(a => a.id === id);

  if (!album) {
    onNotify('Álbum não encontrado.');
    return;
  }

  const message = supabaseConfig.isConfigured
    ? `Deseja excluir o álbum "${album.title}"?\n\n` +
      `Fotografias vinculadas: ${album.photos.length}.\n\n` +
      'A exclusão definitiva não poderá ser desfeita.'
    : 'Excluir este álbum? As fotos permanecerão na lista de fotos antigas.';

  if (!window.confirm(message)) return;

  try {

    const res = await adminFetch(
      `/api/admin/albums/${id}`,
      { method: 'DELETE' }
    );

    const result = await res.json();

    if (!res.ok) {
      onNotify(result.error || 'Falha ao excluir álbum.');
      return;
    }

    await onRefresh();

    onNotify('Álbum removido com sucesso.');

  } catch (error) {

    onNotify(
      error instanceof Error
        ? error.message
        : 'Erro ao excluir álbum.'
    );

  }
};
 const removePhoto=async(id:number)=>{if(!window.confirm('Remover esta foto?'))return;const res=await adminFetch(`/api/admin/gallery/${id}`,{method:'DELETE'});if(!res.ok){onNotify((await res.json()).error||'Falha ao excluir foto.');return;}await onRefresh();};
 return <div className="space-y-5"><div><h1 className="font-serif-church text-2xl font-bold text-[#102B4E]">Álbuns de Fotos</h1><p className="text-sm text-slate-600">Crie pastas por culto ou evento e envie várias fotos de uma vez. Sem comentários públicos.</p></div>
 <form onSubmit={create} className="space-y-3 rounded-xl border bg-white p-5"><h2 className="font-bold text-[#102B4E]">{edit?'Editar álbum':'Criar novo álbum'}</h2><input required value={title} onChange={e=>setTitle(e.target.value)} placeholder="Nome do álbum (ex.: Culto das Crianças)" className="w-full rounded border p-2"/><input type="date" value={date} onChange={e=>setDate(e.target.value)} className="rounded border p-2"/><textarea value={description} onChange={e=>setDescription(e.target.value)} placeholder="Descrição do evento" className="w-full rounded border p-2"/><select value={status} onChange={e=>setStatus(e.target.value as 'draft'|'published')} className="rounded border p-2"><option value="published">Publicado</option><option value="draft">Rascunho</option></select><div><button type="submit" className="rounded bg-[#102B4E] px-4 py-2 text-white">{edit?'Salvar alterações':'Criar álbum'}</button>{edit&&<button type="button" onClick={()=>{setEdit(null);setTitle('');setDescription('');setDate('')}} className="ml-3">Cancelar</button>}</div></form>
 <div className="space-y-4">{albums.map(a=><div key={a.id} className="rounded-xl border bg-white p-4"><div className="flex flex-wrap justify-between gap-3"><div><h3 className="font-serif-church text-lg font-bold text-[#102B4E]">{a.title}</h3><p className="text-sm text-slate-500">{a.event_date} · {a.photos.length} fotos · {a.status==='draft'?'Rascunho':'Publicado'}</p></div><div className="flex flex-wrap gap-2"><button onClick={()=>setSelected(selected===a.id?null:a.id)} className="rounded border px-3 py-2 text-sm">{selected===a.id?'Recolher':'Ver fotos'}</button><button onClick={()=>{setEdit(a);setTitle(a.title);setDescription(a.description);setDate(a.event_date);setStatus(a.status)}} className="rounded border px-3 py-2 text-sm">Editar</button><button onClick={()=>remove(a.id)} className="rounded border border-red-300 px-3 py-2 text-sm text-red-700">Excluir</button></div></div><label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded bg-[#C4983B] px-4 py-2 text-sm font-bold text-[#102B4E]">{busy?'Enviando fotos...':'Adicionar fotos em lote'}<input type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e=>upload(e,a.id)} className="hidden"/></label>{selected===a.id&&<div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">{a.photos.map(photo=><div key={photo.id}><img src={photo.image_url} alt={photo.title} className="aspect-square w-full rounded object-cover"/><button onClick={()=>removePhoto(photo.id)} className="text-xs text-red-700">Remover foto</button></div>)}</div>}</div>)}</div>
 {photos.some(photo=>!photo.album_id)&&<p className="text-sm text-slate-600">As fotos avulsas antigas foram preservadas e continuam acessíveis no site na seção “Fotos anteriores”.</p>}
 </div>;
}

function UsersPanel({onNotify}:{onNotify:(msg:string)=>void}) {
 const [users,setUsers]=useState<AdminUser[]>([]);const [name,setName]=useState('');const [email,setEmail]=useState('');const [password,setPassword]=useState('');
 const load=async()=>{const r=await adminFetch('/api/admin/users');if(r.ok)setUsers(await r.json());else onNotify((await r.json()).error||'Falha ao listar usuários.');};
 useEffect(()=>{void load()},[]);
 const add=async(e:FormEvent)=>{e.preventDefault();const r=await adminFetch('/api/admin/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,email,password})});if(!r.ok){onNotify((await r.json()).error||'Erro ao criar usuário');return;}setName('');setEmail('');setPassword('');await load();onNotify('Usuário criado.');};
 const del=async(id:string|number)=>{if(!window.confirm('Excluir usuário e encerrar todas as sessões dele?'))return;const r=await adminFetch(`/api/admin/users/${id}`,{method:'DELETE'});if(r.ok){await load();onNotify('Usuário excluído.');}else onNotify((await r.json()).error);};
 return <div className="space-y-5"><h1 className="font-serif-church text-2xl font-bold text-[#102B4E]">Usuários Autorizados</h1><p className="text-sm text-slate-600">Somente o pastor administrador pode criar e remover contas. Contas auxiliares podem editar conteúdo, mas não gerenciar usuários.</p><form onSubmit={add} className="space-y-3 rounded-xl border bg-white p-5"><input required minLength={3} value={name} onChange={e=>setName(e.target.value)} placeholder="Nome completo" className="w-full rounded border p-2"/><input required type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="E-mail" className="w-full rounded border p-2"/><input required type="password" minLength={10} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Senha (mínimo 10 caracteres)" className="w-full rounded border p-2"/><button className="rounded bg-[#102B4E] px-4 py-2 text-white">Criar usuário</button></form><div className="space-y-2">{users.map(u=><div key={u.id} className="flex flex-wrap items-center justify-between rounded-lg border bg-white p-3"><div><b>{u.name}</b><p className="text-sm text-slate-600">{u.email} · {u.role==='pastor'?'Administrador principal':'Editor'}</p></div>{u.role==='editor'&&<button onClick={()=>del(u.id)} className="text-sm font-bold text-red-700">Excluir usuário</button>}</div>)}</div></div>;
}

function SettingsPanel({
  settings,
  onRefresh,
  onNotify,
}: {
  settings: SiteSettings;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [form, setForm] = useState<SiteSettings>(settings);
  const [saving, setSaving] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await adminFetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (res.ok) {
        await onRefresh();
        onNotify('Configurações atualizadas no site!');
      } else { onNotify((await res.json()).error || 'Falha ao salvar.'); }
    } finally {
      setSaving(false);
    }
  };

  const updateScheduleRow = (idx: number, field: keyof ServiceScheduleItem, val: string) => {
    const next = [...form.schedule];
    next[idx] = { ...next[idx], [field]: val };
    setForm({ ...form, schedule: next });
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    const res = await adminFetch('/api/admin/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = await res.json();
    if (res.ok) {
      setCurrentPassword('');
      setNewPassword('');
      onNotify('Senha alterada com sucesso!');
    } else {
      onNotify(data.error || 'Erro ao alterar senha.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif-church text-2xl font-bold text-[#102B4E]">
          Configurações da Igreja e Contribuições
        </h1>
        <p className="text-xs text-slate-600">
          Atualize contatos, horários de culto, dados oficiais Pix e segurança da conta.
        </p>
      </div>

     
{/* Backend / Database Status Info */}
<div className="rounded-xl border border-[#C9A24D]/50 bg-white p-4 flex items-start gap-3">
  <Database
    className="h-5 w-5 text-[#C9A24D] shrink-0 mt-0.5"
    aria-hidden="true"
  />

  <div className="text-xs leading-relaxed text-slate-700">
    <p className="font-semibold text-[#102B4E]">
      {supabaseConfig.isConfigured ? 'Persistência: Supabase PostgreSQL' : 'Persistência: Banco SQLite Local'}
    </p>

    <p className="mt-0.5">
      {supabaseConfig.isConfigured ? 'Modo Cloud em homologação.' : 'Modo local de desenvolvimento.'}
    </p>
  </div>
</div>


      <form onSubmit={handleSaveSettings} className="space-y-6">
        {/* Dados Gerais */}
        <div className="rounded-xl border border-[#E5DEC9] bg-white p-5 space-y-4">
          <h2 className="font-serif-church text-lg font-bold text-[#102B4E]">
            Informações Oficiais e Contatos
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold mb-1">Nome da Igreja</label>
              <input
                type="text"
                value={form.church_name}
                onChange={(e) => setForm({ ...form, church_name: e.target.value })}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Presidentes</label>
              <input
                type="text"
                value={form.presidents}
                onChange={(e) => setForm({ ...form, presidents: e.target.value })}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">E-mail</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">WhatsApp</label>
              <input
                type="text"
                value={form.whatsapp}
                onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Endereço Completo</label>
              <input
                type="text"
                value={form.address_full}
                onChange={(e) => setForm({ ...form, address_full: e.target.value })}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
        </div>

        {/* Dízimos e Ofertas (Pix) */}
        <div className="rounded-xl border border-[#E5DEC9] bg-white p-5 space-y-4">
          <h2 className="font-serif-church text-lg font-bold text-[#102B4E]">
            Dízimos e Ofertas (Dados Pix Oficiais)
          </h2>
          <p className="text-xs text-slate-600">
            Enquanto a Chave Pix estiver vazia, o site exibirá &ldquo;Dados Pix em breve&rdquo;. Ao preencher, o QR Code oficial será gerado automaticamente.
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold mb-1">Tipo da Chave</label>
              <select
                value={form.pix_key_type}
                onChange={(e) => setForm({ ...form, pix_key_type: e.target.value })}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm bg-white"
              >
                <option value="CNPJ">CNPJ</option>
                <option value="E-mail">E-mail</option>
                <option value="Telefone">Telefone</option>
                <option value="Chave Aleatória">Chave Aleatória</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Chave Pix</label>
              <input
                type="text"
                value={form.pix_key}
                onChange={(e) => setForm({ ...form, pix_key: e.target.value })}
                placeholder="Ex.: 00.000.000/0001-00 ou e-mail"
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Nome do Favorecido</label>
              <input
                type="text"
                value={form.pix_beneficiary}
                onChange={(e) => setForm({ ...form, pix_beneficiary: e.target.value })}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Cidade do Recebedor</label>
              <input
                type="text"
                value={form.pix_city}
                onChange={(e) => setForm({ ...form, pix_city: e.target.value })}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
        </div>

        {/* Horários Oficiais */}
        <div className="rounded-xl border border-[#E5DEC9] bg-white p-5 space-y-3">
          <h2 className="font-serif-church text-lg font-bold text-[#102B4E]">
            Horários Semanais de Culto
          </h2>
          {form.schedule.map((item, idx) => (
            <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                type="text"
                value={item.day}
                onChange={(e) => updateScheduleRow(idx, 'day', e.target.value)}
                placeholder="Dia"
                className="rounded-lg border border-stone-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={item.time}
                onChange={(e) => updateScheduleRow(idx, 'time', e.target.value)}
                placeholder="Horário"
                className="rounded-lg border border-stone-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={item.title}
                onChange={(e) => updateScheduleRow(idx, 'title', e.target.value)}
                placeholder="Culto / Atividade"
                className="rounded-lg border border-stone-300 px-3 py-2 text-xs"
              />
            </div>
          ))}
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-b from-[#E5C16A] to-[#C4983B] px-6 py-2.5 text-sm font-semibold text-[#102B4E] shadow-md cursor-pointer"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? 'Salvando...' : 'Salvar Todas as Configurações'}</span>
          </button>
        </div>
      </form>

      {/* Segurança da Conta */}
      <form onSubmit={handleChangePassword} className="rounded-xl border border-[#E5DEC9] bg-white p-5 space-y-4">
        <h2 className="font-serif-church text-lg font-bold text-[#102B4E]">Alterar Senha Pastoral</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <input
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Senha atual"
            className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
          />
          <input
            type="password"
            required
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Nova senha (mín. 8 caracteres)"
            className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
          />
        </div>
        <button
          type="submit"
          className="rounded-lg bg-[#102B4E] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
        >
          Atualizar Senha
        </button>
      </form>
    </div>
  );
}
