/* 봉강초 교무일정 — 서비스 워커 (설치형 웹앱, 빠른 열기, 인터넷이 끊겨도 화면 열기)
   - index.html 이 sw.js?v=버전 으로 등록해요. CACHE 이름에 그 버전이 들어가요.
     index.html 의 APP_V 만 올리면 새 캐시를 만들고 옛 캐시는 지워요.
   - 첫 화면(index.html)은 인터넷 먼저(새 버전을 바로 받게), 안 되면 저장해 둔 것.
     GitHub Pages는 브라우저가 10분 동안 옛 index.html을 쓰게 하므로, 늘 서버에 바뀌었는지 물어봐요(no-cache).
   - ?v= 가 붙은 파일, Firebase SDK, 글꼴은 저장해 둔 것 먼저(주소가 바뀌지 않으면 내용도 같아요).
   - 일정 데이터(Firestore)는 여기서 건드리지 않아요. Firebase가 기기에 따로 저장해요. */
const V = new URL(self.location.href).searchParams.get('v') || '0';
const CACHE = `bonggang-v${V}`;

// 처음 설치할 때 미리 받아 둘 파일. 새 js 파일을 만들면 여기에도 넣어 주세요(안 넣어도 한 번 열면 저장돼요).
const JS = ['app', 'schema', 'firebase', 'auth', 'ui', 'store', 'week', 'calendar', 'cards', 'form', 'events', 'lists', 'admin', 'admin-data', 'admin-school', 'rooms', 'bookings', 'timetable', 'mysubject', 'timetable-data', 'docsync', 'weekly', 'briefing', 'search', 'alerts', 'prefs'];
const CORE = [
  './', './index.html', './manifest.webmanifest',
  `./css/app.css?v=${V}`, `./firebase-config.js?v=${V}`,
  ...JS.map(n => `./js/${n}.js?v=${V}`),
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './icons/favicon-32.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // 하나가 실패해도 나머지는 저장해요
    await Promise.all(CORE.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('bonggang-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

const isSdk = (u) => u.hostname === 'www.gstatic.com' && u.pathname.startsWith('/firebasejs/');
const isFont = (u) => u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com';

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  const same = u.origin === self.location.origin;
  if (same && u.searchParams.has('check')) return;      // 새 버전 확인(app.js)은 저장하지 않고 그대로 인터넷으로

  if (req.mode === 'navigate' || (same && /\/(index\.html)?$/.test(u.pathname))) {
    if (same && u.pathname.endsWith('/setup.html')) return;             // 초기 설정은 늘 인터넷으로
    e.respondWith(networkFirst(req));
    return;
  }
  if ((same && (u.searchParams.has('v') || u.pathname.includes('/icons/') || u.pathname.endsWith('.webmanifest'))) || isSdk(u) || isFont(u)) {
    e.respondWith(cacheFirst(req));
  }
  // 나머지(Firestore 등)는 그대로 인터넷으로
});

async function networkFirst(req) {
  const c = await caches.open(CACHE);
  try {
    let res = await fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' });
    if (res.redirected) res = await fetch(req);           // 옮겨진 주소는 브라우저가 직접 따라가게
    if (res.ok) c.put('./index.html', res.clone());
    return res;
  } catch (x) {
    return (await c.match('./index.html')) || (await c.match('./')) || Response.error();
  }
}

async function cacheFirst(req) {
  const c = await caches.open(CACHE);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') c.put(req, res.clone()).catch(() => {});
  return res;
}
