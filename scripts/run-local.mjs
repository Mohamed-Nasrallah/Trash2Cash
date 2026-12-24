import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { setTimeout } from 'node:timers/promises';

const root = new URL('../', import.meta.url);
const frontendUrl = 'http://localhost:5173';
const healthUrl = 'http://localhost:5002/api/health';
const checking = process.argv.includes('--check');
const children = [];
let failure;

function launch(name, directory, args, env = process.env) {
  const child = spawn(process.execPath, args, {
    cwd: fileURLToPath(new URL(directory, root)),
    env,
    stdio: 'inherit'
  });
  children.push(child);
  child.on('error', error => { failure = new Error(name + ': ' + error.message); });
  child.on('exit', code => { failure ??= new Error(name + ' exited (code ' + code + ').'); });
}

async function isReady(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1500), redirect: 'error' });
    if (!response.ok) return false;
    if (url === healthUrl) {
      const data = await response.json();
      return data.status === 'ok' && data.service === 'Trash2Cash API';
    }
    const html = await response.text();
    return html.includes('<title>Trash2Cash') && html.includes('javascript/app.js');
  } catch {
    return false;
  }
}

async function needsLaunch(url) {
  const port = Number(new URL(url).port);
  const probe = createServer().listen(port, 'localhost');
  try {
    await once(probe, 'listening');
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    if (await isReady(url)) return false;
    throw new Error('Port ' + port + ' is busy and Trash2Cash could not be verified. Check the running application.');
  }
  await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
  return true;
}

async function waitUntilReady(url) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (failure) throw failure;
    if (await isReady(url) && !failure) return;
    await setTimeout(250);
  }
  throw new Error('Timed out waiting for ' + url);
}

const stopped = Promise.race(['SIGINT', 'SIGTERM'].map(signal => once(process, signal)));
try {
  const [startApi, startWeb] = await Promise.all([needsLaunch(healthUrl), needsLaunch(frontendUrl)]);
  if (startApi) {
    launch('Backend', 'backend/', ['src/server.js'], {
      ...process.env,
      PORT: '5002',
      HOST: 'localhost'
    });
  }
  if (startWeb) launch('Frontend', 'backend/', ['web.js']);
  const ready = Promise.all([
    waitUntilReady(healthUrl),
    waitUntilReady(frontendUrl)
  ]).then(() => true);
  if (await Promise.race([ready, stopped.then(() => false)])) {
    console.log('Trash2Cash is ready at ' + frontendUrl + '.');
    if (!checking) {
      spawn('rundll32.exe', ['url.dll,FileProtocolHandler', frontendUrl], { stdio: 'ignore' })
        .on('error', error => console.error('Open ' + frontendUrl + ': ' + error.message));
    }
    if (!checking && children.length) {
      console.log('Press Ctrl+C to stop.');
      await Promise.race([stopped, ...children.map(child => once(child, 'exit'))]);
      if (failure) throw failure;
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  for (const child of children) child.kill();
}
