# Revisão V2 Cloud — 26/11/2026

- Adaptador explícito adminFetch para mutações de publicações, eventos, avisos, orações, álbuns, configurações e senha; fallback local preservado.
- Listagem e exclusão Cloud de usuários; criação bloqueada até fluxo de convite. Ativação/desativação disponível no adaptador, ainda sem interface.
- Corrigido SQL local de edição de publicação (parâmetro inexistente).
- Tratamento de respostas de erro em várias operações; menu de usuários oculto para editor.
- Exclusão Cloud de álbum não vazio bloqueada pela FK; interface informa que deve estar vazio.
- Configuração básica de rotas e cabeçalhos Cloudflare; permissões de sequences.
- Flag VITE_CLOUD_ENABLED=false impede ativação acidental.
- Upload Cloud e fotos de álbum bloqueados até solução de mídia privada/publicação.
- Sem alterações nos assets e no layout principal.
