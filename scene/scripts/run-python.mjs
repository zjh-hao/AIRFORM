// Preserve existing npm and node scripts/... commands for scene developers.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function runPython(script, args) {
  const venv = fileURLToPath(new URL(process.platform === 'win32'
    ? '../../.venv/Scripts/python.exe' : '../../.venv/bin/python', import.meta.url));
  const python = process.env.AIRFORM_PYTHON || (existsSync(venv) ? venv : 'python');
  const result = spawnSync(python, ['-B', '-X', 'utf8', fileURLToPath(new URL(script, import.meta.url)), ...args],
    { stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
