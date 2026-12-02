import { spawn } from 'node:child_process';
import { once } from 'node:events';

// Both children inherit the shell environment; only the server loads the secret env file.
const api = spawn(process.execPath, ['--watch', '--env-file-if-exists=.env.local', 'server/index.mjs'], { stdio: 'inherit' });
const web = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--strictPort'], {
  stdio: 'inherit', env: { ...process.env, VITE_AGENT_MODE: 'live' },
});
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  api.kill('SIGTERM'); web.kill('SIGTERM');
  process.exitCode = code;
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
for (const child of [api, web]) {
  child.on('error', () => stop(1));
  child.on('exit', (code) => stop(code ?? 1));
}
await Promise.allSettled([once(api, 'exit'), once(web, 'exit')]);
