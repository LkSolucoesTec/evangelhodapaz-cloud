# Central da Igreja — primeira homologação Windows

Este pacote é código para gerar um instalador, não um EXE pronto. O site Vercel continua intacto. Não faça push deste pacote antes dos testes.

## Gerar no Windows x64
Extraia em uma pasta nova. Feche o servidor anterior. No PowerShell dentro da pasta:

```powershell
node -v
npm ci
npm install --prefix desktop
node scripts/build-desktop.mjs
```
Use Node 22.23 ou 24 LTS para compilar. A primeira compilação precisa de internet para baixar Electron e NSIS. O aplicativo instalado inclui seu runtime.

O resultado esperado é `release\Central-da-Igreja-Setup-1.0.0.exe`. O instalador não está assinado; não distribua ao cliente nesta etapa. Se houver bloqueio do Windows, não desative a proteção; envie o erro para análise.

## Testar sem tocar no banco anterior
Após instalar, feche a Central se estiver aberta. Localize o executável instalado (propriedades do atalho). No PowerShell:

```powershell
$env:CENTRAL_TEST_MODE='1'
& 'CAMINHO_DO_EXECUTAVEL_INSTALADO'
Remove-Item Env:CENTRAL_TEST_MODE
```
Substitua o caminho pelo real. O primeiro início nesse modo cria `%APPDATA%\CentralDaIgreja-Teste`, separado do banco original. Iniciar pelo atalho normalmente usa `%APPDATA%\CentralDaIgreja` e pode abrir o banco existente; não faça isso antes do backup. O teste não sincroniza com o site online. Não instale com abertura automática se o instalador oferecer essa opção.

Teste cadastro inicial, login, estudo com foto, Palavra do Dia, evento, álbum, fechamento e reabertura no mesmo modo. Depois teste backup. O backup atual é do banco; uploads precisam de cópia à parte. Ainda não há restauração integrada nem publicação automática.

## Vercel
Mantenha `npx vite build --mode static`, `dist`, `VITE_STATIC_SITE=true`. Não execute exportação no CI. Nenhuma credencial ou banco está incluído.
