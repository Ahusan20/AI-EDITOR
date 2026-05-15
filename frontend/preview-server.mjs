import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const port = Number(process.env.PORT || 3000);
const buildDir = path.resolve(__dirname, process.env.NEXT_DIST_DIR || '.next');
const appDir = path.join(buildDir, 'server', 'app');
const staticDir = path.join(buildDir, 'static');

const mimeTypes = {
  '.body': 'image/x-icon',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.rsc': 'text/x-component',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function safeJoin(root, requestPath) {
  const decoded = decodeURIComponent(requestPath).replace(/^\/+/, '');
  const resolved = path.resolve(root, decoded);

  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
    return null;
  }

  return resolved;
}

function sendFile(res, filePath) {
  if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }

  const ext = path.extname(filePath);
  res.writeHead(200, {
    'Cache-Control': 'no-store',
    'Content-Type': mimeTypes[ext] || 'application/octet-stream',
  });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://localhost:${port}`);

  if (url.pathname === '/') {
    sendFile(res, path.join(appDir, 'index.html'));
    return;
  }

  if (url.pathname === '/favicon.ico') {
    sendFile(res, path.join(appDir, 'favicon.ico.body'));
    return;
  }

  if (url.pathname.startsWith('/_next/static/')) {
    const assetPath = url.pathname.replace('/_next/static/', '');
    sendFile(res, safeJoin(staticDir, assetPath));
    return;
  }

  res.writeHead(302, { Location: '/' });
  res.end();
});

server.listen(port, () => {
  console.log(`Preview server running at http://localhost:${port}`);
  console.log(`Serving ${buildDir}`);
});
