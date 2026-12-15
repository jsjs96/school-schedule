// 시험 공용 도우미: 정적 파일 서버 + Firebase SDK를 npm 파일로 바꿔 주기 + 에뮬레이터 데이터 넣기
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, extname } from 'node:path';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SDK = fileURLToPath(new URL('./node_modules/firebase/', import.meta.url));
export const EMU = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
export const PROJECT = 'demo-bonggang';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

export async function startServer() {
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path === '/firebase-config.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' });
      return res.end(`export const firebaseConfig = { apiKey: "demo", projectId: "${PROJECT}", appId: "demo" }; export const FIREBASE_SDK = "10.9.0";`);
    }
    const file = join(ROOT, path === '/' ? 'index.html' : path);
    if (!file.startsWith(ROOT) || !existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

/* 새 페이지: 외부 글꼴은 비우고, gstatic SDK는 npm 파일로 줘요. 페이지 오류를 모아요. */
export async function newPage(ctxOrBrowser) {
  const page = await ctxOrBrowser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, body: '' }));
  await page.route(/www\.gstatic\.com\/firebasejs\/10\.9\.0\/(firebase-[a-z]+\.js)$/, r => {
    const name = r.request().url().split('/').pop();
    r.fulfill({ status: 200, contentType: 'text/javascript', body: readFileSync(join(SDK, name)) });
  });
  return { page, errors };
}

export async function clearEmulator() {
  await fetch(`http://${EMU}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
}

/* 시험 데이터 넣기·확인용 db. 앱처럼 로그인 없는 손님으로 접속해요(규칙이 그대로 적용돼요). */
let env;
export async function adminDb() {
  if (!env) {
    const [host, port] = EMU.split(':');
    env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { host, port: +port, rules: readFileSync(join(ROOT, 'firestore.rules'), 'utf8') } });
  }
  return env.unauthenticatedContext().firestore();
}
export async function closeAdmin() { await env?.cleanup(); env = null; }
