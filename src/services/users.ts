
import { supabase } from '../lib/supabase';
import type {
  AdminUser,
  AdminRole,
} from '../types/church';

// =====================================================
// CENTRAL DA IGREJA V2.0 CLOUD
// SERVICO DE GERENCIAMENTO DE USUARIOS
// =====================================================

export interface ManagedUser extends AdminUser {
  id: string;
  is_active: boolean;
  created_at?: string;
}

export interface CreateUserInput {
  name: string;
  email: string;
  password: string;
  role: Exclude<AdminRole, 'dev'>;
}

// =====================================================
// COMUNICACAO COM EDGE FUNCTION
// =====================================================

async function invokeManageUsers<T>(
  body: Record<string, unknown>
): Promise<T> {
  if (!supabase) {
    throw new Error(
      'Supabase ainda não configurado.'
    );
  }

  const {
    data: sessionData,
    error: sessionError,
  } = await supabase.auth.getSession();

  if (sessionError || !sessionData.session) {
    throw new Error(
      'Sessão expirada. Entre novamente.'
    );
  }

  const { data, error } =
    await supabase.functions.invoke(
      'manage-users',
      {
        body,
        headers: {
          Authorization:
            `Bearer ${sessionData.session.access_token}`,
        },
      }
    );

  if (error) {
    let message = error.message;

    if (error.context instanceof Response) {
      try {
        const result = await error.context.json();

        if (typeof result.error === 'string') {
          message = result.error;
        }
      } catch {
        // Mantem a mensagem original.
      }
    }

    throw new Error(message);
  }

  if (data?.error) {
    throw new Error(data.error);
  }

  return data as T;
}

// =====================================================
// LISTAR USUARIOS
// =====================================================

export async function listManagedUsers():
  Promise<ManagedUser[]> {

  const result = await invokeManageUsers<{
    ok: boolean;
    users: ManagedUser[];
  }>({
    action: 'list',
  });

  return result.users ?? [];
}

// =====================================================
// CRIAR USUARIO
// =====================================================

export async function createManagedUser(
  input: CreateUserInput
): Promise<ManagedUser> {

  const result = await invokeManageUsers<{
    ok: boolean;
    user: ManagedUser;
  }>({
    action: 'create',
    name: input.name,
    email: input.email,
    password: input.password,
    role: input.role,
  });

  return result.user;
}

// =====================================================
// ATIVAR OU DESATIVAR USUARIO
// =====================================================

export async function setManagedUserActive(
  userId: string,
  isActive: boolean
): Promise<void> {

  await invokeManageUsers({
    action: 'set-active',
    userId,
    isActive,
  });
}

// =====================================================
// EXCLUIR USUARIO
// =====================================================

export async function deleteManagedUser(
  userId: string
): Promise<void> {

  await invokeManageUsers({
    action: 'delete',
    userId,
  });
}
