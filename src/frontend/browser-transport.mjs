import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const frontend = join(repo, 'src', 'frontend', 'dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
export async function browserTransport(data = 'browser-host') {
  const dll = process.env.ATLAS_BROWSER_HOST || join(repo, 'tests', 'SystemAtlas.BrowserHost', 'bin', 'Debug', 'net10.0', 'SystemAtlas.BrowserHost.dll');
  const host = spawn('dotnet', [dll, join(repo, 'src', 'backend', 'SystemAtlas.Api'), join(repo, '.data', data)], { cwd: repo, stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  const pending = new Map();
  let sequence = 0;
  const ready = new Promise((resolve, reject) => {
    host.on('error', reject);
    host.on('exit', code => {
      const error = new Error('Browser test host exited with code ' + code);
      reject(error);
      for (const callback of pending.values()) callback.reject(error);
      pending.clear();
    });
    createInterface({ input: host.stdout }).on('line', line => {
      if (line === 'ready') { resolve(); return; }
      try {
        const response = JSON.parse(line);
        pending.get(response.id)?.resolve(response);
        pending.delete(response.id);
      } catch {
        console.error(line);
      }
    });
  });
  await ready;
  function call(method, path, body) {
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      host.stdin.write(JSON.stringify({ id, method, path, body }) + '\n', error => {
        if (error) { pending.delete(id); reject(error); }
      });
    });
  }
  return {
    async route(context) {
      await context.route('http://127.0.0.1:5173/**', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.pathname.startsWith('/api/')) {
          const response = await call(request.method(), url.pathname + url.search, request.postData());
          await route.fulfill({ status: response.status, contentType: response.contentType ?? undefined,
            body: response.status === 204 ? undefined : response.body });
          return;
        }
        const path = resolve(frontend, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
        if (!path.startsWith(frontend + '\\') && !path.startsWith(frontend + '/')) { await route.abort(); return; }
        try {
          await route.fulfill({ status: 200, contentType: types[extname(path)] ?? 'application/octet-stream', body: await readFile(path) });
        } catch {
          await route.fulfill({ status: 404, body: '' });
        }
      });
    },
    async request(method, path, options) {
      const url = new URL(path, 'http://127.0.0.1:5173');
      const response = await call(method, url.pathname + url.search, options?.data === undefined ? null : JSON.stringify(options.data));
      return { status: () => response.status, json: async () => JSON.parse(response.body) };
    },
    close() { host.stdin.end(); },
  };
}

