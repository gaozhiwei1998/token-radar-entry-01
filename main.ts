// Token launch radar entry point (Node 22, standard library only).
//
// Reads the sealed snapshot (default /input/snapshot.json, override with
// --input <file|dir>), scores the pre-token protocols with lib/model.ts,
// and emits everything the grader expects into the output directory:
//   board.json    ranked rows for the board gate
//   data.js       the same radar payload for the static dashboard
//   dashboard/    copied page assets (index.html, app.css, app.js)
//   screenshots/  three renders of that page
//   dossier.json  vendored summary the judge reads, written last
// Outside the grader, MAKEFUN_OUTPUT_DIR (or --output) replaces /output.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));

// Gate caps mirrored from the competition reference so a bad hand-in
// fails here, on this machine, instead of in front of the scorer.
const DOSSIER_CAPS = {
  text_max_bytes: 65_536,
  screenshots: { max: 4, max_bytes: 524_288 },
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
};
const SAFE_IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function flagValue(name: string, fallback: string): string {
  const argv = process.argv.slice(2);
  const eq = argv.find((a) => a.startsWith(`--${name}=`));
  if (eq) return eq.slice(name.length + 3);
  const at = argv.indexOf(`--${name}`);
  return at >= 0 && argv[at + 1] ? argv[at + 1]! : fallback;
}

function fail(message: string, code = 1): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(code);
}

// Resolve the snapshot: a directory means snapshot.json inside it.
const inputArg = flagValue('input', '/input');
const snapshotPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(snapshotPath)) {
  fail(`no snapshot at ${snapshotPath}; pass --input <snapshot.json|directory>`, 2);
}
const outDir = flagValue('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const problem = boardIssue(board, snapshot);
if (problem) fail(`model produced a board the gate refuses: ${problem}`);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outDir, 'data.js'), dataScript(radar));

// Copy one flat directory of regular files, skipping dotfiles.
function copyFlat(fromDir: string, toDir: string): string[] {
  if (!existsSync(fromDir)) return [];
  mkdirSync(toDir, { recursive: true });
  const names: string[] = [];
  for (const name of readdirSync(fromDir).sort()) {
    if (name.startsWith('.')) continue;
    const src = join(fromDir, name);
    if (!statSync(src).isFile()) continue;
    copyFileSync(src, join(toDir, name));
    names.push(name);
  }
  return names;
}

const pageFiles = copyFlat(join(repoRoot, 'dashboard'), join(outDir, 'dashboard'));
const shots = copyFlat(join(repoRoot, 'screenshots'), join(outDir, 'screenshots'));
if (pageFiles.length === 0) fail('dashboard/ is empty; the page assets are part of the hand-in');
if (shots.length < 3) fail(`screenshots/ holds ${shots.length} image(s); three are required`);
for (const name of shots) {
  if (!SAFE_IMAGE_NAME.test(name)) fail(`screenshots/${name}: unsafe image name`);
}

// Dossier goes last: the scorer rebuilds it from the output tree and
// compares bytes, so nothing may change after this write.
writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, DOSSIER_CAPS));

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} watchlisted, ` +
    `${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: wrote board.json, data.js, dashboard (${pageFiles.length} files), ` +
    `screenshots (${shots.length} images) and dossier.json under ${outDir}\n`,
);
