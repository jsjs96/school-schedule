# 봉강초 교무일정

봉강초등학교 교직원이 학교 일정을 함께 입력·수정·공유하는 웹앱이에요.

- 화면: 정적 파일(빌드 없음) + PWA, GitHub Pages로 배포해요.
- 데이터: Firebase Firestore (무료 Spark 요금제)
- 데이터 구조: [docs/data-model.md](docs/data-model.md)
- 보안 규칙: [firestore.rules](firestore.rules)

## 고쳐 올릴 때

`index.html` 맨 위의 `window.APP_V` 숫자를 하나 올려 주세요. 모든 파일이 새 숫자로 다시 받아져요.

## 시험 (개발용)

```bash
cd tests && npm install
npm run test:unit      # 계산 함수
npm run test:rules     # Firestore 에뮬레이터 + 브라우저 (자바 필요)
```
