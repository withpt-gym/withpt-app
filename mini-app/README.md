# 피클 미니앱용 중계 서버 (`app.py`)

이 폴더는 **피클(Pickle) 앱 안의 미니앱**으로 배포할 때만 쓰는 파일입니다. GitHub Pages 웹 배포와는 무관합니다.

## 왜 필요한가

- 피클 미니앱 화면은 바깥 네트워크로 직접 나갈 수 없습니다.
- 그래서 같은 폴더의 `app.py`가 `https://smufzhtclhakfoyafjnr.supabase.co/functions/v1/withpt-api` 로 요청을 그대로 중계합니다.
- 화면은 `window.initialData.withptCloud`가 있으면 `api/withpt/*`(이 중계)로, 없으면(웹) 함수 URL로 직접 요청합니다. 판단은 `index.html`의 클라우드 계층 `MODE` 변수가 합니다.

## 비밀값

이 파일에는 어떤 키도 없습니다. `service_role` 키는 Supabase Edge Function 안에만 있고, 이 중계는 Authorization 헤더(회원/관리자 세션 토큰)를 그대로 전달할 뿐입니다.

## 미니앱 환경의 제약 (화면 코드를 고칠 때 주의)

| 제약 | 영향 |
|---|---|
| 응답 크기 192KB 제한 | 1.1MB인 `ocr/kor.traineddata.gz`를 중계할 수 없음 → `ocr/lang-kor.js`(base64)를 불러와 IndexedDB 캐시(`keyval-store`/`keyval`)에 넣고 Tesseract가 캐시에서 읽게 함 (`window.__withptOcrSeed()`) |
| 업로드 허용 확장자: css·gif·jpg·js·m4a·mp3·png·svg·ttf·webp·woff | `.gz`를 올릴 수 없어 위와 같은 우회가 필요 |
| 외부 네트워크 차단 | `fetch` 직접 호출 금지, 반드시 `api/withpt/*` 경유 |

## 실행

```bash
pip install flask requests
python app.py     # GET /api/load → {"withptCloud": true, "api": "<함수 URL>"}
                  # GET/POST /api/withpt/<경로> → 함수로 그대로 전달
```
