// Abre a demonstração num Chromium sem tela, com as fontes locais e sem rede externa. Exporta abrir() para os roteiros de print e vídeo.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';


const FONTES = '/home/user/navegador/node_modules/geist/dist/fonts';
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.csv': 'text/csv', '.ofx': 'text/plain',
  '.xlsx': 'application/octet-stream', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml' };
const CSS_FONTES = `@font-face{font-family:Geist;src:url(/__fontes/geist-sans/Geist-Variable.woff2) format('woff2');font-weight:100 900}
@font-face{font-family:'Geist Mono';src:url(/__fontes/geist-mono/GeistMono-Variable.woff2) format('woff2');font-weight:100 900}`;

export async function abrir({ largura = 1280, altura = 720, escala = 1, celular = false, tema = 'light', raiz = '/home/user/conc', arquivo = 'index.html' } = {}) {
  const RAIZ = raiz;
  const servidor = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const f = u.startsWith('/__fontes/') ? path.join(FONTES, u.slice(10)) : path.join(RAIZ, u === '/' ? 'index.html' : u);
    if (!f.startsWith(RAIZ) && !f.startsWith(FONTES)) { res.writeHead(403); return res.end(); }
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TIPOS[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const porta = servidor.address().port;
  const navegador = await puppeteer.launch({ executablePath: await chromium.executablePath(), headless: true,
    args: [...chromium.args.filter((a) => !a.startsWith('--single-process')), '--no-proxy-server', '--font-render-hinting=none'] });
  const pagina = await navegador.newPage();
  await pagina.setViewport({ width: largura, height: altura, deviceScaleFactor: escala, isMobile: celular, hasTouch: celular });
  await pagina.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: tema }]);
  await pagina.setRequestInterception(true);
  pagina.on('request', (req) => {
    const u = req.url();
    if (u.startsWith('https://fonts.googleapis.com/')) return req.respond({ status: 200, contentType: 'text/css', body: CSS_FONTES });
    if (!u.startsWith(`http://127.0.0.1:${porta}/`) && !u.startsWith('data:') && !u.startsWith('blob:')) return req.abort();
    req.continue();
  });
  pagina.on('pageerror', (e) => console.error('erro na página:', e.message));
  await pagina.goto(`http://127.0.0.1:${porta}/${arquivo}`, { waitUntil: 'networkidle0' });
  const fechar = async () => { await navegador.close(); servidor.close(); };
  return { pagina, fechar, porta };
}

if (process.argv[1] && process.argv[1].endsWith('abrir.mjs')) {
  const { pagina, fechar } = await abrir({ largura: 390, altura: 844, escala: 2, celular: true });
  await pagina.screenshot({ path: '/home/user/navegador/teste-celular.png' });
  await fechar();
  console.log('ok');
}
