# Preparação Supabase (ambiente de teste)

Não ativar a flag Cloud antes de concluir os itens de CHECKLIST_TESTES.md.
Crie projeto separado; execute migrations 001–004 em ordem no SQL Editor de projeto vazio.
Crie contas Auth confirmadas de DEV e pastor pelo dashboard, e insira perfis com UUID correspondente, nome, role e is_active=true em admin_profiles. Desative cadastro público.
Configure .env.local com URL e chave publicável (nunca service role). Mantenha VITE_CLOUD_ENABLED=false até a revisão dos módulos pendentes.
Deploy da função manage-users e configuração de e-mails dependem de validação Deno e teste real.
Migração SQLite e Storage ainda não implementada.
