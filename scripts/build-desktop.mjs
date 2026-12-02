
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);

process.chdir(root);

if (process.platform !== 'win32') {
  throw Error('Execute no Windows para gerar o instalador de teste.');
}

const stage = path.join(root, '.desktop-stage');

fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(stage, { recursive: true });

const env = {
  ...process.env,
  VITE_STATIC_SITE: '',
  NODE_ENV: 'production'
};

const vite = path.join(
  root, 'node_modules', 'vite', 'bin', 'vite.js'
);

const run = (args, environment = process.env) => {
  const r = spawnSync(process.execPath, args, {
    stdio: 'inherit',
    env: environment,
    cwd: root
  });

  if (r.status !== 0) {
    throw Error('Falha: ' + args.join(' '));
  }
};

// Compilação da interface administrativa
run([
  vite,
  'build',
  '--mode',
  'central',
  '--outDir',
  path.join(stage, 'dist')
], env);

// Preservação dos assets
const assets = path.join(root, 'src', 'assets');

if (fs.existsSync(assets)) {
  fs.cpSync(
    assets,
    path.join(stage, 'dist', 'src', 'assets'),
    { recursive: true }
  );
}

// Remover dados públicos do pacote administrativo
fs.rmSync(
  path.join(stage, 'dist', 'site-data.json'),
  { force: true }
);

fs.rmSync(
  path.join(stage, 'dist', 'uploads'),
  { recursive: true, force: true }
);

// Compilação do servidor local
await build({
  entryPoints: ['server.ts'],
  outfile: path.join(stage, 'server.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  external: ['vite'],
  define: {
    'process.env.NODE_ENV': '"production"'
  },
  logLevel: 'info'
});

// Processo principal do Electron
fs.copyFileSync(
  'desktop/main.cjs',
  path.join(stage, 'main.cjs')
);

// Configuração do instalador Windows
const desktopPackage = {
  name: 'central-da-igreja-desktop',
  version: '1.0.0',
  description: 'Central da Igreja - teste local',
  author: 'Central da Igreja',
  main: 'main.cjs',

  build: {
    appId: 'br.centraldaigreja.evangelhodapaz',
    productName: 'Central da Igreja',
    electronVersion: '40.0.0',

    directories: {
      output: path.join(root, 'release')
    },

    files: [
      'main.cjs',
      'server.cjs',
      'dist/**/*'
    ],

    win: {
      signAndEditExecutable: false,
      target: [
        {
          target: 'nsis',
          arch: ['x64']
        }
      ]
    },

    nsis: {
      oneClick: false,
      perMachine: false,
      allowToChangeInstallationDirectory: true,
      createDesktopShortcut: true,
      createStartMenuShortcut: true,
      deleteAppDataOnUninstall: false,
      artifactName: 'Central-da-Igreja-Setup-${version}.${ext}'
    }
  }
};

fs.writeFileSync(
  path.join(stage, 'package.json'),
  JSON.stringify(desktopPackage, null, 2)
);

// Gerar o instalador
run([
  path.join(
    root,
    'desktop',
    'node_modules',
    'electron-builder',
    'out',
    'cli',
    'cli.js'
  ),
  '--projectDir',
  stage,
  '--win',
  'nsis',
  '--x64'
], {
  ...process.env,
  CSC_IDENTITY_AUTO_DISCOVERY: 'false'
});

console.log('');
console.log('========================================');
console.log(' INSTALADOR GERADO COM SUCESSO!');
console.log(' Verifique a pasta release.');
console.log('========================================');
