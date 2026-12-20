// Shared local HTTP server and headless-Chrome harness for dev-only checks.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FRONTEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(FRONTEND, 'dist');
const HTML = path.join(FRONTEND, 'index.html');
const SCRIPT_TAG = '<script type="module" src="./app.js"></script>';

const MIME_TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

export async function runHeadlessCheck({
  inject,
  resultId,
  budgetMs = 20000,
  windowSize,
}) {
  const rawHtml = fs.readFileSync(HTML, 'utf8');
  if (!rawHtml.includes(SCRIPT_TAG)) {
    throw new Error(`index.html missing ${SCRIPT_TAG}`);
  }
  const html = rawHtml.replace(SCRIPT_TAG, `${inject}${SCRIPT_TAG}`);

  const server = http.createServer((req, res) => {
    const url = (req.url || '/').split('?')[0];
    if (url === '/' || url === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(html);
      return;
    }
    const candidate = path.join(DIST, url.replace(/^\//, ''));
    if (!candidate.startsWith(DIST) || !fs.existsSync(candidate)) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(candidate)] || 'application/octet-stream' });
    fs.createReadStream(candidate).pipe(res);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  const chrome = process.env.CHROME_BIN || 'google-chrome';
  const args = [
    '--headless=new', '--disable-gpu', '--no-first-run',
    ...(windowSize ? [`--window-size=${windowSize}`] : []),
    `--virtual-time-budget=${budgetMs}`, '--dump-dom', `http://127.0.0.1:${port}/`,
  ];

  const child = spawn(chrome, args, { stdio: ['ignore', 'pipe', 'ignore'] });
  child.on('error', (err) => {
    console.error(`failed to launch ${chrome}: ${err.message}`);
    server.close();
    process.exit(1);
  });

  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.on('close', () => {
    server.close();
    const re = new RegExp(`<pre id="${resultId}">([^<]*)</pre>`);
    const match = output.match(re);
    console.log(match ? match[1] : `no result; tail: ${JSON.stringify(output.slice(-500))}`);
    process.exit(match && match[1].includes('ALL PASS') && !match[1].includes('=> FAIL') ? 0 : 1);
  });
}
