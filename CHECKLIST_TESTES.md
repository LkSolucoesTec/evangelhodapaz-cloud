# Homologação

## Local
1. Use uma cópia separada. Preserve o banco original e faça backup com aplicativo fechado.
2. npm ci; npm run lint; npm run build; npm run dev.
3. Teste login/logout, criar/editar/excluir publicações, eventos e avisos, álbuns, upload WebP, pedidos de oração, configurações, senha e usuários.
4. Compare site e painel com versão estável.

## Cloud — não ativar em produção ainda
- Configurar projeto de teste, executar migrations em ordem e validar RLS com anon, editor, pastor e dev.
- Criar contas iniciais pelo dashboard; desativar cadastro público.
- Implementar convite/confirmação, recuperação de senha, UI de gestão DEV, ativação de usuários.
- Implementar ciclo de mídia privada/publicada, URLs assinadas e limpeza de órfãos; migração de imagens e dados.
- Validar sessões concorrentes/logout, paginação pública, permissões Pix e erros.
- Implementar PWA e Central DEV; testar em dispositivos reais.
- Só então ativar VITE_CLOUD_ENABLED=true em ambiente de teste e executar homologação completa.
- Publicar após aprovação.

## Validação desta revisão
Parser TypeScript: arquivos alterados PastorAdmin.tsx, adminApi.ts e server.ts sem erros sintáticos.
npm ci offline falhou por dependência ausente no cache (yargs-parser); lint/build e testes funcionais não executados. Deno indisponível.
