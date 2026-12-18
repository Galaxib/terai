// Builds a Tauri v2 static updater manifest (latest.json) for the NSIS installer.
//
// Usage:
//   node scripts/make-update-manifest.mjs \
//     --installer path/to/TerAI_0.1.1_x64-setup.exe \
//     --version 0.1.1 \
//     --url https://github.com/<owner>/<repo>/releases/download/v0.1.1 \
//     --notes "What's new..." \
//     --out latest.json
//
// The installer must be signed (a `.sig` file next to it, produced by `tauri build`
// with TAURI_SIGNING_PRIVATE_KEY set and `bundle.createUpdaterArtifacts: true`).
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

function arg(name, fallback = '') {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
}

const installerArg = arg('installer');
if (!installerArg) {
  console.error(
    'Usage: node scripts/make-update-manifest.mjs --installer <setup.exe> --version <x.y.z> --url <base-url> [--notes <text>] [--out latest.json]',
  );
  process.exit(1);
}
const installer = resolve(installerArg);
const version = arg('version');
if (!version) {
  console.error('--version is required');
  process.exit(1);
}
const baseUrl = arg('url').replace(/\/+$/, '');
if (!baseUrl) {
  console.error('--url is required (base URL where the installer is hosted)');
  process.exit(1);
}
const notes = arg('notes', '');
const out = resolve(arg('out', 'latest.json'));
const signature = readFileSync(`${installer}.sig`, 'utf8').trim();
const manifest = {
  version,
  notes,
  pub_date: new Date().toISOString(),
  platforms: {
    'windows-x86_64': {
      signature,
      url: `${baseUrl}/${encodeURIComponent(basename(installer))}`,
    },
  },
};
writeFileSync(out, JSON.stringify(manifest, null, 2) + '\n');
console.log('wrote', out);
console.log('  version :', version);
console.log('  artifact:', manifest.platforms['windows-x86_64'].url);
