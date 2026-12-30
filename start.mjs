import { promptfooDir as pf, port } from './config.mjs';
import { spawn } from 'node:child_process';
async function online(port) {
  try {
    return (await fetch('http://127.0.0.1:' + port + '/', { signal: AbortSignal.timeout(1800) })).ok;
  } catch {
    return false;
  }
}
if (pf && !(await online(15500))) {
  const p = spawn(process.execPath, ['launch.mjs', 'view'], { cwd: pf, stdio: 'inherit' });
  process.once('exit', () => p.kill());
}
if (!(await online(port))) await import('./server.mjs');
else console.log('评测台已启动 http://127.0.0.1:' + port);
