
import { useEffect, useState } from 'react';

import {
  ShieldCheck,
  Database,
  Server,
  Activity,
  RefreshCw,
  Users,
  BookOpen,
  Calendar,
  Image as ImageIcon,
  AlertCircle,
  CheckCircle2,
  Globe,
  Code2,
  HardDrive,
} from 'lucide-react';

import { supabaseConfig } from '../lib/supabase';
import { getCurrentAdmin } from '../services/auth';

interface Diagnostics {
  environment: string;
  database: string;
  version: string;
  checkedAt: string;
  counts: {
    users: number;
    publications: number;
    events: number;
    photos: number;
  } | null;
}

interface DevPanelProps {
  onOpenUsers: () => void;
}

export function DevPanel({
  onOpenUsers,
}: DevPanelProps) {

  const [data, setData] =
    useState<Diagnostics | null>(null);

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState('');

  const isCloud = supabaseConfig.isConfigured;

  async function loadDiagnostics() {

    setLoading(true);
    setError('');
    setData(null);

    try {

      // AMBIENTE CLOUD
      if (isCloud) {

        const admin = await getCurrentAdmin();

        if (!admin || admin.role !== 'dev') {
          throw new Error(
            'Acesso exclusivo do desenvolvedor.'
          );
        }

        setData({
          environment: 'Cloud',
          database: 'Supabase — autenticação e perfil verificados',
          version: 'V2.0 Cloud',
          checkedAt: new Date().toISOString(),
          counts: null,
        });

        return;
      }

      // AMBIENTE LOCAL
      const response = await fetch(
        '/api/admin/dev/diagnostics',
        {
          credentials: 'same-origin',
          cache: 'no-store',
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error ||
          'Não foi possível consultar o sistema.'
        );
      }

      setData(result);

    } catch (err) {

      setError(
        err instanceof Error
          ? err.message
          : 'Falha no diagnóstico do sistema.'
      );

    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDiagnostics();
  }, []);

  const cards = [
    {
      title: 'Ambiente',
      value: isCloud ? 'Cloud' : 'Local',
      icon: Server,
      description: isCloud
        ? 'Ambiente em nuvem'
        : 'Servidor Node.js',
    },
    {
      title: 'Banco de dados',
      value: isCloud ? 'Supabase' : 'SQLite',
      icon: Database,
      description: data?.database || 'Aguardando diagnóstico',
    },
    {
      title: 'Versão',
      value: data?.version || 'V2.0 Cloud',
      icon: Code2,
      description: 'Central da Igreja',
    },
    {
      title: 'Segurança',
      value: 'DEV',
      icon: ShieldCheck,
      description: 'Área administrativa restrita',
    },
  ];

  const stats = [
    {
      label: 'Usuários',
      value: data?.counts?.users,
      icon: Users,
    },
    {
      label: 'Publicações',
      value: data?.counts?.publications,
      icon: BookOpen,
    },
    {
      label: 'Eventos',
      value: data?.counts?.events,
      icon: Calendar,
    },
    {
      label: 'Imagens',
      value: data?.counts?.photos,
      icon: ImageIcon,
    },
  ];

  return (

    <section className="space-y-6">

      {/* CABEÇALHO */}

      <div className="relative overflow-hidden rounded-2xl bg-[#102B4E] p-6 sm:p-8 text-white shadow-lg">

        <div className="absolute -right-12 -top-12 h-48 w-48 rounded-full bg-[#397EAE]/20 blur-2xl" />

        <div className="relative flex flex-wrap items-center justify-between gap-5">

          <div>

            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[#C9A24D]/40 bg-white/10 px-3 py-1 text-xs font-semibold text-[#E5C16A]">

              <ShieldCheck className="h-4 w-4" />

              ACESSO EXCLUSIVO DEV

            </div>

            <h1 className="font-serif-church text-3xl font-bold">
              Central DEV
            </h1>

            <p className="mt-2 max-w-lg text-sm leading-relaxed text-sky-100">
              Administração técnica, diagnóstico e
              monitoramento da Central da Igreja.
            </p>

          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadDiagnostics()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#E5C16A] px-4 py-3 text-xs font-bold text-[#102B4E] transition hover:brightness-110 disabled:opacity-50"
          >

            <RefreshCw
              className={`h-4 w-4 ${
                loading ? 'animate-spin' : ''
              }`}
            />

            Atualizar diagnóstico

          </button>

        </div>

      </div>

      {/* STATUS */}

      <div className="rounded-xl border border-stone-200 bg-white p-4">

        {loading ? (

          <div className="flex items-center gap-3 text-sm text-slate-600">

            <RefreshCw className="h-5 w-5 animate-spin" />

            Verificando serviços...

          </div>

        ) : error ? (

          <div className="flex items-center gap-3 text-sm text-red-700">

            <AlertCircle className="h-5 w-5 shrink-0" />

            {error}

          </div>

        ) : data ? (

          <div className="flex items-center gap-3">

            <CheckCircle2 className="h-6 w-6 text-emerald-600" />

            <div>

              <p className="text-sm font-bold text-emerald-700">
                Diagnóstico concluído
              </p>

              <p className="text-xs text-slate-500">
                Última verificação:{' '}
                {new Date(data.checkedAt)
                  .toLocaleString('pt-BR')}
              </p>

            </div>

          </div>

        ) : null}

      </div>

      {/* INFORMAÇÕES TÉCNICAS */}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">

        {cards.map((card) => {

          const Icon = card.icon;

          return (

            <article
              key={card.title}
              className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm"
            >

              <Icon className="mb-4 h-6 w-6 text-[#397EAE]" />

              <p className="text-xs font-medium text-slate-500">
                {card.title}
              </p>

              <h3 className="mt-1 text-lg font-bold text-[#102B4E]">
                {card.value}
              </h3>

              <p className="mt-2 text-xs text-slate-500">
                {card.description}
              </p>

            </article>

          );

        })}

      </div>

      {/* ESTATÍSTICAS */}

      <div className="rounded-2xl border border-stone-200 bg-white p-5">

        <h2 className="mb-5 flex items-center gap-2 text-lg font-bold text-[#102B4E]">

          <Activity className="h-5 w-5 text-[#397EAE]" />

          Registros do sistema

        </h2>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">

          {stats.map((stat) => {

            const Icon = stat.icon;

            return (

              <div
                key={stat.label}
                className="rounded-xl bg-[#F8F6F0] p-4"
              >

                <Icon className="mb-2 h-5 w-5 text-[#397EAE]" />

                <p className="text-2xl font-bold text-[#102B4E]">
                  {stat.value ?? '—'}
                </p>

                <p className="text-xs text-slate-500">
                  {stat.label}
                </p>

              </div>

            );

          })}

        </div>

      </div>

      {/* FERRAMENTAS */}

      <div className="grid gap-4 md:grid-cols-2">

        <button
          type="button"
          onClick={onOpenUsers}
          className="rounded-xl border border-stone-200 bg-white p-5 text-left transition hover:border-[#C9A24D] hover:shadow-md"
        >

          <Users className="mb-3 h-7 w-7 text-[#397EAE]" />

          <h3 className="font-bold text-[#102B4E]">
            Gerenciamento de usuários
          </h3>

          <p className="mt-2 text-sm text-slate-500">
            Consultar e administrar acessos cadastrados.
          </p>

        </button>

        <div className="rounded-xl border border-stone-200 bg-white p-5">

          <Globe className="mb-3 h-7 w-7 text-[#397EAE]" />

          <h3 className="font-bold text-[#102B4E]">
            Integração Supabase
          </h3>

          <p className="mt-2 text-sm text-slate-500">
            {isCloud
              ? 'Modo Cloud habilitado.'
              : 'Aguardando configuração do ambiente Cloud.'}
          </p>

        </div>

        <div className="rounded-xl border border-stone-200 bg-white p-5">

          <HardDrive className="mb-3 h-7 w-7 text-[#397EAE]" />

          <h3 className="font-bold text-[#102B4E]">
            Backup e armazenamento
          </h3>

          <p className="mt-2 text-sm text-slate-500">
            Ferramentas avançadas previstas para a próxima atualização.
          </p>

        </div>

      </div>

      <p className="text-center text-xs text-slate-400">
        Central da Igreja V2.0 Cloud · Administração técnica
        · LKS Studio
      </p>

    </section>

  );
}
