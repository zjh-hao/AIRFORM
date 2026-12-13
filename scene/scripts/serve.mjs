import { runPython } from './run-python.mjs';
const args = process.argv.slice(2);
runPython('preview.py', args.includes('--open') ? args : ['--no-open', ...args]);
