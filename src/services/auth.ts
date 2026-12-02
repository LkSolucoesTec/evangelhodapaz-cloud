
import { supabase } from '../lib/supabase';
import type { AdminUser, AdminRole } from '../types/church';

// =====================================================
// CENTRAL DA IGREJA V2.0 CLOUD
// SERVICO DE AUTENTICACAO
// =====================================================

function getClient() {
  if (!supabase) {
    throw new Error('Supabase ainda não configurado.');
  }

  return supabase;
}

// =====================================================
// TRATAMENTO DE ERROS
// =====================================================

export function translateAuthError(error: unknown): string {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' &&
          error !== null &&
          'message' in error
        ? String(error.message)
        : String(error);

  const normalized = message.toLowerCase();

  if (normalized.includes('invalid login credentials')) {
    return 'E-mail ou senha incorretos.';
  }

  if (normalized.includes('email not confirmed')) {
    return 'Confirme seu e-mail antes de entrar.';
  }

  if (
    normalized.includes('rate limit') ||
    normalized.includes('too many requests')
  ) {
    return 'Muitas tentativas. Aguarde alguns minutos.';
  }

  if (
    normalized.includes('failed to fetch') ||
    normalized.includes('network')
  ) {
    return 'Falha de conexão. Verifique sua internet.';
  }

  if (normalized.includes('same password')) {
    return 'A nova senha deve ser diferente da atual.';
  }

  if (normalized.includes('weak password')) {
    return 'Escolha uma senha mais forte.';
  }

  return message || 'Ocorreu um erro inesperado.';
}

// =====================================================
// VERIFICACAO DE CARGO
// =====================================================

function isValidRole(role: unknown): role is AdminRole {
  return (
    role === 'dev' ||
    role === 'pastor' ||
    role === 'editor'
  );
}

// =====================================================
// CARREGAR PERFIL ADMINISTRATIVO
// =====================================================

export async function getCurrentAdmin(): Promise<AdminUser | null> {
  const client = getClient();

  const { data: sessionData, error: sessionError } =
    await client.auth.getSession();

  if (sessionError) {
    throw new Error(translateAuthError(sessionError));
  }

  if (!sessionData.session) {
    return null;
  }

  const { data: authData, error: authError } =
    await client.auth.getUser();

  if (authError) {
    throw new Error(translateAuthError(authError));
  }

  if (!authData.user) {
    return null;
  }

  const { data: profile, error: profileError } =
    await client
      .from('admin_profiles')
      .select('id, name, role, is_active')
      .eq('id', authData.user.id)
      .maybeSingle();

  if (profileError) {
    throw new Error(
      'Não foi possível consultar o perfil administrativo.'
    );
  }

  if (!profile) {
    await client.auth.signOut({ scope: 'local' });

    throw new Error(
      'Esta conta não possui acesso à Central da Igreja.'
    );
  }

  if (!profile.is_active) {
    await client.auth.signOut({ scope: 'local' });

    throw new Error(
      'Sua conta está desativada. Entre em contato com a administração.'
    );
  }

  if (!isValidRole(profile.role)) {
    await client.auth.signOut({ scope: 'local' });

    throw new Error('Perfil administrativo inválido.');
  }

  return {
    id: profile.id,
    name: profile.name,
    email: authData.user.email ?? '',
    role: profile.role,
    is_active: profile.is_active,
  };
}

// =====================================================
// LOGIN
// =====================================================

export async function loginAdmin(
  email: string,
  password: string
): Promise<AdminUser> {
  const client = getClient();

  const normalizedEmail = email.trim().toLowerCase();

  if (!normalizedEmail || !password) {
    throw new Error('Informe seu e-mail e sua senha.');
  }

  const { error } = await client.auth.signInWithPassword({
    email: normalizedEmail,
    password,
  });

  if (error) {
    throw new Error(translateAuthError(error));
  }

  try {
    const admin = await getCurrentAdmin();

    if (!admin) {
      throw new Error('Não foi possível carregar seu perfil.');
    }

    return admin;
  } catch (error) {
    await client.auth.signOut({ scope: 'local' });
    throw error;
  }
}

// =====================================================
// LOGOUT
// =====================================================

export async function logoutAdmin(): Promise<void> {
  const client = getClient();

  const { error } = await client.auth.signOut({
    scope: 'local',
  });

  if (error) {
    throw new Error(translateAuthError(error));
  }
}

// =====================================================
// RECUPERACAO DE SENHA
// =====================================================

export async function requestPasswordReset(
  email: string
): Promise<void> {
  const client = getClient();

  const normalizedEmail = email.trim().toLowerCase();

  if (!normalizedEmail) {
    throw new Error('Informe seu e-mail.');
  }

  const { error } = await client.auth.resetPasswordForEmail(
    normalizedEmail,
    {
      redirectTo: `${window.location.origin}/admin/reset-password`,
    }
  );

  if (error) {
    throw new Error(translateAuthError(error));
  }
}

// =====================================================
// VALIDACAO DE NOVA SENHA
// =====================================================

function validatePassword(password: string): void {
  if (password.length < 10) {
    throw new Error(
      'A nova senha deve possuir pelo menos 10 caracteres.'
    );
  }
}

// =====================================================
// ALTERACAO DE SENHA
// =====================================================

export async function changeAdminPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const client = getClient();

  validatePassword(newPassword);

  if (!currentPassword) {
    throw new Error('Informe sua senha atual.');
  }

  if (currentPassword === newPassword) {
    throw new Error(
      'A nova senha deve ser diferente da atual.'
    );
  }

  const admin = await getCurrentAdmin();

  if (!admin) {
    throw new Error('Sessão expirada. Entre novamente.');
  }

  const { error: loginError } =
    await client.auth.signInWithPassword({
      email: admin.email,
      password: currentPassword,
    });

  if (loginError) {
    throw new Error(
      translateAuthError(loginError)
    );
  }

  const { error: updateError } =
    await client.auth.updateUser({
      password: newPassword,
    });

  if (updateError) {
    throw new Error(translateAuthError(updateError));
  }
}

// =====================================================
// NOVA SENHA APOS RECUPERACAO
// =====================================================

export async function completePasswordReset(
  newPassword: string
): Promise<void> {
  const client = getClient();

  validatePassword(newPassword);

  const admin = await getCurrentAdmin();

  if (!admin) {
    throw new Error(
      'Sessão de recuperação inválida ou expirada.'
    );
  }

  const { error } = await client.auth.updateUser({
    password: newPassword,
  });

  if (error) {
    throw new Error(translateAuthError(error));
  }

  await logoutAdmin();
}

// =====================================================
// PERMISSOES ADMINISTRATIVAS
// =====================================================

export function getAdminPermissions(
  user: AdminUser | null
) {
  const active =
    Boolean(user) && user?.is_active !== false;

  const isDev = active && user?.role === 'dev';
  const isPastor = active && user?.role === 'pastor';
  const isEditor = active && user?.role === 'editor';

  const isAdmin = isDev || isPastor || isEditor;
  const isManager = isDev || isPastor;

  return {
    isAdmin,
    isDev,
    isPastor,
    isEditor,

    canManagePublications: isAdmin,
    canManageEvents: isAdmin,
    canManageNotices: isAdmin,
    canManageGallery: isAdmin,
    canManagePrayers: isAdmin,
    canManageSettings: isAdmin,

    canManagePix: isManager,
    canManageEditors: isManager,
    canExportData: isManager,

    canManagePastors: isDev,
    canAccessDevPanel: isDev,
    canViewTechnicalLogs: isDev,
    canRunDiagnostics: isDev,
    canAccessMaintenance: isDev,
  };
}

// =====================================================
// IDENTIFICACAO VISUAL DOS CARGOS
// =====================================================

export function getRoleLabel(role: AdminRole): string {
  switch (role) {
    case 'dev':
      return 'Desenvolvedor';

    case 'pastor':
      return 'Administrador Pastoral';

    case 'editor':
      return 'Editor';

    default:
      return 'Usuário';
  }
}
