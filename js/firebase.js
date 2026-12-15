/* Firebase 연결. 다른 파일은 여기서 db와 Firestore 함수를 가져다 써요.
   - SDK는 VEGA와 같이 gstatic에서 모듈로 받아요 (빌드 과정 없음)
   - 받아 둔 데이터를 기기에 저장해서(오프라인 캐시) 빠르게 열고 읽기 횟수를 줄여요
   - 개발용: 주소에 ?emu=127.0.0.1:8080 을 붙이면 에뮬레이터에 연결해요 */
const V = new URL(import.meta.url).searchParams.get('v') || '0';
const { firebaseConfig, FIREBASE_SDK } = await import(`../firebase-config.js?v=${V}`);

export const configured = !!firebaseConfig.projectId;

const base = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK}`;
const [{ initializeApp }, fs] = await Promise.all([
  import(`${base}/firebase-app.js`),
  import(`${base}/firebase-firestore.js`)
]);
export const F = fs;   // doc, getDoc, onSnapshot, writeBatch, serverTimestamp … 를 F.xxx 로 써요

export let db = null;
if (configured) {
  const app = initializeApp(firebaseConfig);
  const emu = new URLSearchParams(location.search).get('emu');
  if (emu) {
    db = fs.getFirestore(app);
    const [h, p] = emu.split(':');
    fs.connectFirestoreEmulator(db, h, +p);
  } else {
    try { db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) }); }
    catch (e) { db = fs.getFirestore(app); }
  }
}

/* 앱스 스크립트가 docChanges를 Firestore에 쓸 때 쓰는 값 (공개돼도 괜찮은 값이에요) */
export const projectId = firebaseConfig.projectId;
export const apiKey = firebaseConfig.apiKey;
