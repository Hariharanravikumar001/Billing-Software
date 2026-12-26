import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const root = process.cwd();
const apiDir = path.join(root, 'apps', 'api');
const sharedDir = path.join(root, 'packages', 'shared');
const stageDir = path.join(apiDir, 'deploy');

fs.rmSync(stageDir, { recursive: true, force: true });
fs.mkdirSync(stageDir, { recursive: true });

// Copy compiled API and config
fs.cpSync(path.join(apiDir, 'dist'), path.join(stageDir, 'dist'), { recursive: true });
fs.copyFileSync(path.join(apiDir, 'app-config.json'), path.join(stageDir, 'app-config.json'));

// Write standalone production package.json (without file: symlink!)
const apiPkg = JSON.parse(fs.readFileSync(path.join(apiDir, 'package.json'), 'utf8'));
const prodDeps = { ...apiPkg.dependencies };
delete prodDeps['@retail/shared'];

fs.writeFileSync(
  path.join(stageDir, 'package.json'),
  JSON.stringify(
    {
      name: apiPkg.name,
      version: apiPkg.version,
      private: true,
      main: './dist/server.js',
      scripts: { start: 'node dist/server.js' },
      dependencies: prodDeps,
    },
    null,
    2,
  ),
);

console.log('Installing standalone production dependencies in apps/api/deploy...');
execSync('npm install --omit=dev --no-workspaces', { cwd: stageDir, stdio: 'inherit' });

// Copy @retail/shared as a REAL directory inside node_modules/@retail/shared (never a Windows symlink!)
const targetShared = path.join(stageDir, 'node_modules', '@retail', 'shared');
fs.rmSync(targetShared, { recursive: true, force: true });
fs.mkdirSync(targetShared, { recursive: true });
fs.cpSync(path.join(sharedDir, 'dist'), path.join(targetShared, 'dist'), { recursive: true });
fs.writeFileSync(
  path.join(targetShared, 'package.json'),
  JSON.stringify({ name: '@retail/shared', version: '0.1.0', main: './dist/index.js', types: './dist/index.d.ts' }, null, 2),
);
console.log('AppSail staging complete (real directory copy, zero symlinks):', stageDir);
