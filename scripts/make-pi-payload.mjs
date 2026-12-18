// Assembles src-tauri/pi-payload from the pi installation on this machine so the
// TerAI installer can install pi on machines that don't have it yet.
// The generated agent/ and node/ folders are gitignored; scripts/ is source.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const project = resolve(here, '..');
const payload = join(project, 'src-tauri', 'pi-payload');

const home = process.env.USERPROFILE || process.env.HOME;
const local = process.env.LOCALAPPDATA;
if (!home || !local) {
  console.error('USERPROFILE / LOCALAPPDATA not set');
  process.exit(1);
}

const agentDir = join(home, '.pi', 'agent');
const installRoot = join(agentDir, 'install');
const versionFile = join(installRoot, 'current-version');
if (!existsSync(versionFile)) {
  console.error('pi installation not found at', agentDir);
  process.exit(1);
}
const version = readFileSync(versionFile, 'utf8').trim();
const releaseDir = join(installRoot, 'releases', version);
const cli = join(releaseDir, 'node_modules', '@earendil-works', 'pi-coding-agent', 'dist', 'bundle', 'cli.js');
const nodeExe = join(local, 'pi-node', 'current', 'node.exe');
const binDir = join(agentDir, 'bin');
for (const [label, p] of [
  ['release', releaseDir],
  ['cli.js', cli],
  ['node.exe', nodeExe],
  ['bin', binDir],
]) {
  if (!existsSync(p)) {
    console.error(`missing ${label}: ${p}`);
    process.exit(1);
  }
}

const force = process.argv.includes('--force');
const targetAgent = join(payload, 'agent');
const targetNode = join(payload, 'node', 'node.exe');
if (!force && existsSync(join(targetAgent, 'install', 'releases', version, 'node_modules')) && existsSync(targetNode)) {
  console.log(`pi-payload already populated (pi ${version}); use --force to rebuild.`);
  process.exit(0);
}

for (const d of [targetAgent, join(payload, 'node')]) {
  rmSync(d, { recursive: true, force: true });
}
mkdirSync(join(targetAgent, 'install', 'releases'), { recursive: true });
mkdirSync(join(payload, 'node'), { recursive: true });
mkdirSync(join(payload, 'scripts'), { recursive: true });

console.log('copying pi bin launchers...');
cpSync(binDir, join(targetAgent, 'bin'), {
  recursive: true,
  filter: (src) => !/!(fd|rg)\.exe$/i.test(src) ? true : true,
});
console.log('copying pi release', version, '(this is ~120 MB)...');
cpSync(releaseDir, join(targetAgent, 'install', 'releases', version), { recursive: true });
writeFileSync(join(targetAgent, 'install', 'current-version'), version + '\n');
// Placeholder marker; setup-pi.ps1 rewrites entrypoint.path to the target profile.
writeFileSync(
  join(targetAgent, 'install', 'managed-install.json'),
  JSON.stringify(
    {
      kind: 'pi-managed-install',
      schemaVersion: 1,
      layout: 'releases-v1',
      entrypoint: { type: 'script', path: '%USERPROFILE%\\.pi\\agent\\bin\\pi.cmd' },
    },
    null,
    2,
  ) + '\n',
);
console.log('copying bundled node runtime...');
cpSync(nodeExe, targetNode);
console.log(`pi-payload ready: pi ${version} → ${payload}`);
