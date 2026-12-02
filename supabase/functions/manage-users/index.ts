
import { createClient } from 'npm:@supabase/supabase-js@2';

// =====================================================
// CENTRAL DA IGREJA V2.0 CLOUD
// EDGE FUNCTION - GERENCIAMENTO DE USUARIOS
// =====================================================

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function response(
  data: unknown,
  status = 200
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

function failure(message: string, status = 400) {
  return response({ error: message }, status);
}

type AdminRole = 'dev' | 'pastor' | 'editor';

interface AdminProfile {
  id: string;
  name: string;
  role: AdminRole;
  is_active: boolean;
  created_at: string;
}

// =====================================================
// REGRAS DE AUTORIZACAO
// =====================================================

function canManage(
  callerRole: AdminRole,
  targetRole: AdminRole
): boolean {
  // Contas DEV nunca sao alteradas pelo painel.
  if (targetRole === 'dev') {
    return false;
  }

  if (callerRole === 'dev') {
    return (
      targetRole === 'pastor' ||
      targetRole === 'editor'
    );
  }

  return (
    callerRole === 'pastor' &&
    targetRole === 'editor'
  );
}

function validUUID(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      .test(value)
  );
}

// =====================================================
// SERVIDOR EDGE
// =====================================================

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', {
      headers: corsHeaders,
    });
  }

  if (req.method !== 'POST') {
    return failure('Método não permitido.', 405);
  }

  try {
    // Credenciais disponíveis somente no servidor.
    const url = Deno.env.get('SUPABASE_URL');

    const anonKey = Deno.env.get(
      'SUPABASE_ANON_KEY'
    );

    const serviceRoleKey = Deno.env.get(
      'SUPABASE_SERVICE_ROLE_KEY'
    );

    if (!url || !anonKey || !serviceRoleKey) {
      return failure(
        'Servidor não configurado.',
        500
      );
    }

    // =================================================
    // VALIDAR IDENTIDADE DO SOLICITANTE
    // =================================================

    const authorization = req.headers.get(
      'Authorization'
    );

    if (!authorization?.startsWith('Bearer ')) {
      return failure('Acesso não autorizado.', 401);
    }

    const token = authorization.slice(7);

    const authClient = createClient(url, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const {
      data: authData,
      error: authError,
    } = await authClient.auth.getUser(token);

    if (authError || !authData.user) {
      return failure(
        'Sessão inválida ou expirada.',
        401
      );
    }

    // Cliente privilegiado exclusivamente no servidor.
    const adminClient = createClient(
      url,
      serviceRoleKey,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      }
    );

    const {
      data: caller,
      error: callerError,
    } = await adminClient
      .from('admin_profiles')
      .select('id, name, role, is_active')
      .eq('id', authData.user.id)
      .maybeSingle();

    if (
      callerError ||
      !caller ||
      !caller.is_active
    ) {
      return failure(
        'Perfil administrativo não autorizado.',
        403
      );
    }

    if (
      caller.role !== 'dev' &&
      caller.role !== 'pastor'
    ) {
      return failure(
        'Você não possui esta permissão.',
        403
      );
    }

    const callerRole = caller.role as AdminRole;

    // =================================================
    // RECEBER OPERACAO
    // =================================================

    let body;

    try {
      body = await req.json();
    } catch {
      return failure('Requisição inválida.');
    }

    if (!body || typeof body !== 'object') {
      return failure('Dados inválidos.');
    }

    const action = body.action;

    // =================================================
    // LISTAR USUARIOS
    // =================================================

    if (action === 'list') {
      let query = adminClient
        .from('admin_profiles')
        .select(
          'id, name, role, is_active, created_at'
        )
        .order('created_at', {
          ascending: false,
        });

      if (callerRole === 'pastor') {
        query = query.eq('role', 'editor');
      }

      const {
        data: profiles,
        error: profilesError,
      } = await query;

      if (profilesError) {
        throw profilesError;
      }

      const users = [];

      for (const profile of (
        profiles ?? []
      ) as AdminProfile[]) {
        const {
          data: userData,
          error: userError,
        } = await adminClient.auth.admin
          .getUserById(profile.id);

        if (userError) {
          throw userError;
        }

        users.push({
          ...profile,
          email: userData.user?.email ?? '',
        });
      }

      return response({
        ok: true,
        users,
      });
    }

    // =================================================
    // CRIAR USUARIO
    // =================================================

    if (action === 'create') {
      const name =
        typeof body.name === 'string'
          ? body.name.trim()
          : '';

      const email =
        typeof body.email === 'string'
          ? body.email.trim().toLowerCase()
          : '';

      const password =
        typeof body.password === 'string'
          ? body.password
          : '';

      const role = body.role ?? 'editor';

      if (!canManage(callerRole, role)) {
        return failure(
          'Você não pode criar este tipo de conta.',
          403
        );
      }

      if (name.length < 3 || name.length > 120) {
        return failure('Informe um nome válido.');
      }

      if (
        email.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      ) {
        return failure('Informe um e-mail válido.');
      }

      if (
        password.length < 10 ||
        password.length > 128
      ) {
        return failure(
          'A senha deve possuir entre 10 e 128 caracteres.'
        );
      }

      const {
        data: created,
        error: createError,
      } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: false,
        user_metadata: {
          name,
        },
      });

      if (createError || !created.user) {
        return failure(
          'Não foi possível criar a conta. Verifique o e-mail informado.',
          400
        );
      }

      const userId = created.user.id;

      const {
        error: profileError,
      } = await adminClient
        .from('admin_profiles')
        .insert({
          id: userId,
          name,
          role,
          is_active: true,
        });

      if (profileError) {
        // Compensacao: evita conta sem perfil.
        const { error: rollbackError } =
          await adminClient.auth.admin
            .deleteUser(userId);

        if (rollbackError) {
          console.error(
            'Falha ao remover conta sem perfil:',
            userId
          );
        }

        return failure(
          'Não foi possível criar o perfil administrativo.',
          500
        );
      }

      return response({
        ok: true,
        user: {
          id: userId,
          name,
          email,
          role,
          is_active: true,
        },
      }, 201);
    }

    // =================================================
    // VALIDAR USUARIO ALVO
    // =================================================

    if (
      action !== 'set-active' &&
      action !== 'delete'
    ) {
      return failure('Operação desconhecida.');
    }

    const userId = body.userId;

    if (!validUUID(userId)) {
      return failure('Identificador inválido.');
    }

    if (userId === caller.id) {
      return failure(
        'Você não pode modificar sua própria conta por esta operação.',
        403
      );
    }

    const {
      data: target,
      error: targetError,
    } = await adminClient
      .from('admin_profiles')
      .select('id, role, is_active')
      .eq('id', userId)
      .maybeSingle();

    if (targetError) {
      throw targetError;
    }

    if (!target) {
      return failure(
        'Usuário não encontrado.',
        404
      );
    }

    if (!canManage(callerRole, target.role)) {
      return failure(
        'Você não pode gerenciar esta conta.',
        403
      );
    }

    // =================================================
    // ATIVAR OU DESATIVAR
    // =================================================

    if (action === 'set-active') {
      if (typeof body.isActive !== 'boolean') {
        return failure('Status inválido.');
      }

      const {
        data: updated,
        error: updateError,
      } = await adminClient
        .from('admin_profiles')
        .update({
          is_active: body.isActive,
        })
        .eq('id', userId)
        .eq('role', target.role)
        .select('id')
        .maybeSingle();

      if (updateError) {
        throw updateError;
      }

      if (!updated) {
        return failure(
          'O perfil foi alterado. Atualize a lista.',
          409
        );
      }

      return response({
        ok: true,
        is_active: body.isActive,
      });
    }

    // =================================================
    // EXCLUIR USUARIO
    // =================================================

    if (action === 'delete') {
      const {
        error: deleteError,
      } = await adminClient.auth.admin
        .deleteUser(userId);

      if (deleteError) {
        throw deleteError;
      }

      // O perfil e removido automaticamente
      // pelo ON DELETE CASCADE.

      return response({
        ok: true,
      });
    }

    return failure('Operação desconhecida.');

  } catch (error) {
    console.error(
      'Erro interno em manage-users:',
      error instanceof Error
        ? error.name
        : 'UnknownError'
    );

    return failure(
      'Ocorreu um erro interno. Tente novamente.',
      500
    );
  }
});
