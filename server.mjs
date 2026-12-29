#!/usr/bin/env node
/*
 * 钢铁前线 · 零依赖本地静态服务器
 * 用法：npm start  或  PORT=8080 npm start
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT) || 4173;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function resolveSafePath(urlPathname) {
  let pathname;
  try {
    pathname = decodeURIComponent(urlPathname);
  } catch (error) {
    return null;
  }

  if (pathname === '/' || pathname === '') pathname = '/index.html';

  const relative = pathname.replace(/^[/\\]+/, '');
  const target = path.resolve(ROOT, relative);
  const rootWithSep = ROOT.endsWith(path.sep) ? ROOT : ROOT + path.sep;

  if (target !== ROOT && !target.startsWith(rootWithSep)) return null;
  return target;
}

function sendText(res, statusCode, message) {
  const body = message + '\n';
  res.writeHead(statusCode, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    sendText(res, 405, '405 Method Not Allowed');
    return;
  }

  let pathname;
  try {
    pathname = new URL(req.url, 'http://localhost').pathname;
  } catch (error) {
    sendText(res, 400, '400 Bad Request');
    return;
  }

  const filePath = resolveSafePath(pathname);
  if (!filePath) {
    sendText(res, 400, '400 Bad Request');
    return;
  }

  fs.stat(filePath, (statError, stats) => {
    if (statError) {
      sendText(res, 404, '404 Not Found');
      return;
    }

    let finalPath = filePath;
    if (stats.isDirectory()) {
      finalPath = path.join(filePath, 'index.html');
    }

    fs.stat(finalPath, (finalStatError, finalStats) => {
      if (finalStatError || !finalStats.isFile()) {
        sendText(res, 404, '404 Not Found');
        return;
      }

      const ext = path.extname(finalPath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': finalStats.size,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      });

      if (req.method === 'HEAD') {
        res.end();
        return;
      }

      const stream = fs.createReadStream(finalPath);
      stream.on('error', () => {
        if (!res.headersSent) sendText(res, 500, '500 Internal Server Error');
        else res.destroy();
      });
      stream.pipe(res);
    });
  });
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`端口 ${PORT} 已被占用，请换一个端口：PORT=8080 npm start`);
  } else {
    console.error('服务器启动失败：', error.message);
  }
  process.exitCode = 1;
});

server.listen(PORT, HOST, () => {
  console.log(`\n  钢铁前线 · 坦克守卫战 已启动`);
  console.log(`  本地地址：http://${HOST}:${PORT}`);
  console.log(`  按 Ctrl+C 停止服务器\n`);
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
