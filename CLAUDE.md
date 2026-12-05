# 위드PT 그룹수업 앱 — 개발 인수인계 문서

> 이 문서는 Claude(Claude Code / claude.ai)가 이 저장소를 **읽자마자 전체 구조를 이해하고 바로 수정·배포**할 수 있도록 쓴 것입니다.
> 사람이 보는 문서라기보다 **작업 지침서**입니다. 코드를 고치기 전에 해당 절을 먼저 읽으세요.

---

## 0. 30초 요약

| 항목 | 내용 |
|---|---|
| 무엇 | 고양시 향동동 그룹PT 체육관 **위드PT**의 회원용·관리자용 **단일 파일 웹앱** |
| 누가 | 대표 박주용 님이 직접 운영. 회원은 휴대폰으로 예약·운동일지·식단·인바디를 기록 |
| 화면 | `index.html` **한 파일**(약 11,800줄, HTML+CSS+JS 인라인) + 데이터 파일 `foods-kr.js` + 이미지·OCR 자산 |
| 배포 | **GitHub Pages** (`main` 브랜치 루트) → `https://withpt-gym.github.io/withpt-app/` |
| 백엔드 | **Supabase** Edge Function `withpt-api` (Deno/TypeScript) + 테이블 `public.withpt_store` 1개 |
| 빌드 | **없음.** 번들러·npm·프레임워크 없음. 파일을 그대로 올리면 배포 끝 |
| 디자인 | 에르메스 오렌지 라이트 테마 — 배경 `#F7F7F5`, 포인트 `#F37021` (그라데이션 `#F37021 → #E05E12`), 카드 흰색, 모바일 480px 기준 |

**가장 중요한 두 가지 규칙**

1. **저장소는 Public(공개)입니다. API 키·비밀번호·토큰·service_role 키를 절대 코드/문서/커밋에 넣지 마세요.** 비밀값은 전부 Supabase Edge Function Secret 또는 서버 환경변수로만 존재합니다. (7장 참고)
2. **GitHub Pages가 계속 동작해야 합니다.** 서버 사이드 렌더링·빌드 산출물·npm 의존성을 추가하면 배포가 깨집니다. 정적 파일 구조를 유지하세요.

---

## 1. 디렉터리 구조

```
withpt-app/
├── index.html                # 앱 전체 (회원 화면 + 관리자 화면 + 클라우드 데이터 계층)
├── foods-kr.js               # 식약처 식품영양성분 DB 15,473종 (window.WITHPT_FOODS)
├── ocr/                      # 인바디 결과지 OCR용 Tesseract.js 자산 (인바디 탭에서만 지연 로드)
│   ├── tesseract.min.js      #   라이브러리
│   ├── worker.min.js         #   워커
│   ├── tesseract-core-simd.wasm.js  # WASM 코어(내장 base64)
│   ├── kor.traineddata.gz    #   한국어 언어자료 (웹에서 워커가 직접 받음)
│   └── lang-kor.js           #   같은 자료의 base64 (미니앱용)
├── *_up.jpg / *_down.jpg     # 운동 29종목 × 2컷 (동작 위/아래) — 파일명 = 종목 key
├── squat_color_up.png …      # 3D 해부도용 컬러 이미지(주동근 빨강·협력근 파랑) 3종목
├── supabase/
│   ├── functions/withpt-api/index.ts   # 백엔드 API (Deno Edge Function)
│   ├── sql/00_schema.sql               # 테이블·트리거 정의 (초기화용, 멱등)
│   ├── sql/01_lock_store.sql           # anon/authenticated 접근 차단 (RLS·권한 회수)
│   └── config.toml                     # Supabase CLI 설정 (verify_jwt=false)
├── mini-app/                 # 피클 미니앱 전용 중계 서버(Flask) — 웹 배포와 무관
│   ├── app.py                #   /api/withpt/* → Edge Function 그대로 중계 (키 없음)
│   └── README.md             #   미니앱 환경 제약(192KB 응답·업로드 확장자)
└── CLAUDE.md                 # 이 문서
```

- 이미지 파일 이름은 `index.html` 안 `EXDB` 배열의 `key`와 1:1로 맞춰져 있습니다. 종목을 추가하면 `key_up.jpg`, `key_down.jpg` 두 장이 필요합니다.
- `foods-kr.js`는 1.4MB, `ocr/`는 약 7MB입니다. 둘 다 **첫 화면 로딩에는 필요 없지만** `<script src="foods-kr.js">`로 즉시 불러옵니다(식단 계산이 첫 탭에서 바로 필요하기 때문). `ocr/`는 인바디 탭에서 사진 인식을 처음 실행할 때(=`ibLoadOcrLib()`) 지연 로드합니다.

---

## 2. 실행과 배포

### 2-1. 로컬에서 열기 (빌드 없음)

```bash
cd withpt-app
python3 -m http.server 8080      # http://localhost:8080
```

- `file://`로 직접 열면 `fetch`·localStorage 스코프 문제로 클라우드 동기화가 어긋날 수 있으니 **반드시 http 서버**로 열 것.
- 관리자 화면: `http://localhost:8080/?admin` → PIN 입력.

### 2-2. GitHub Pages 배포 (프론트엔드)

저장소: `https://github.com/withpt-gym/withpt-app` (**Public**)
Pages 설정: `main` 브랜치 / 루트(`/`) / legacy build. 별도 빌드 단계 없음.

```bash
git add -A
git commit -m "…"          # 커밋 메시지는 한국어로 짧게
git push origin main
```

- 푸시 후 Pages 반영까지 **30~90초** 걸립니다.
- 배포 확인(가장 확실한 방법 — 로컬 파일과 라이브 파일의 해시 비교):

```bash
md5sum index.html
curl -s https://withpt-gym.github.io/withpt-app/ | md5sum
```

두 해시가 같고, 자산도 200이면 배포 완료:

```bash
for f in foods-kr.js ocr/tesseract.min.js; do
  curl -s -o /dev/null -w "$f %{http_code} %{size_download}\n" "https://withpt-gym.github.io/withpt-app/$f"
done
```

> **주의:** `gh` CLI 토큰이 만료되어(`GH_TOKEN invalid`) `git push`가 502로 실패하는 경우가 있었습니다. 그때는 GitHub 웹 업로드(`https://github.com/withpt-gym/withpt-app/upload/main`)로 올렸고, 그 결과 로컬 이력과 원격이 갈라졌습니다. **푸시가 실패하면 먼저 `git fetch origin && git status`로 원격과 비교**하고, 강제 푸시(`--force`)로 남의 커밋을 지우지 마세요.

### 2-3. Supabase Edge Function 배포 (`withpt-api`)

프로젝트: `withpt-app` / ref `smufzhtclhakfoyafjnr` / Seoul `ap-northeast-2`
함수 URL: `https://smufzhtclhakfoyafjnr.supabase.co/functions/v1/withpt-api` (health: `GET …/withpt-api`)

**방법 A — Supabase CLI (권장)**

```bash
supabase login                      # 계정: with-pt@naver.com (GitHub withpt-gym 연동 로그인)
supabase link --project-ref smufzhtclhakfoyafjnr
supabase functions deploy withpt-api --no-verify-jwt
```

`supabase/config.toml`에 `[functions.withpt-api] verify_jwt = false`가 들어 있어 **JWT 검증은 끄고 함수 안에서 자체 HMAC 토큰으로 인증**합니다(회원 토큰이 Supabase JWT가 아니라 자체 서명 토큰이기 때문). 이 설정을 켜면 앱 전체가 401이 됩니다.

**방법 B — Management API (대시보드 없이)**

```bash
# metadata: {"name":"withpt-api","entrypoint_path":"index.ts","verify_jwt":false,"ezbr_sha256":"","files":[]}
curl -X POST "https://api.supabase.com/v1/projects/smufzhtclhakfoyafjnr/functions/deploy?slug=withpt-api" \
  -H "Authorization: Bearer <SUPABASE_PERSONAL_ACCESS_TOKEN>" \
  -F "metadata=@metadata.json;type=application/json" \
  -F "file=@supabase/functions/withpt-api/index.ts;type=application/typescript;filename=index.ts"
```

배포 후 반드시 확인:

```bash
curl -s https://smufzhtclhakfoyafjnr.supabase.co/functions/v1/withpt-api
# {"ok":true,"service":"withpt-api","version":1,...}
```

### 2-4. SQL 적용

Supabase 대시보드 SQL Editor에 `supabase/sql/*.sql`을 순서대로 붙여 실행하거나, Management API를 씁니다.

```bash
curl -X POST "https://api.supabase.com/v1/projects/smufzhtclhakfoyafjnr/database/query" \
  -H "Authorization: Bearer <SUPABASE_PERSONAL_ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  --data "$(python3 -c 'import json,sys;print(json.dumps({"query":open("supabase/sql/00_schema.sql").read()}))')"
```

- `00_schema.sql` — 테이블·트리거 생성(멱등). 새 프로젝트를 처음 세팅할 때.
- `01_lock_store.sql` — **운영 프로젝트에는 반드시 적용되어 있어야** 합니다. 이게 없으면 anon 키만으로 DB 전체를 읽고 쓸 수 있습니다.

---

## 3. 비밀값 / 환경변수 (값은 여기에 없다)

저장소가 공개이므로 **이름과 설정 위치만** 기록합니다. 값은 Supabase 대시보드 → Project Settings → Edge Functions → Secrets 에서만 확인/설정하세요.

| 이름 | 필수 | 쓰임 | 없으면 |
|---|---|---|---|
| `SUPABASE_URL` | 자동 | 프로젝트 URL | — (Supabase가 자동 주입) |
| `SUPABASE_SERVICE_ROLE_KEY` | 자동 | REST로 `withpt_store` 읽기/쓰기 | 앱 전체 500 `서버 키가 설정되지 않았습니다` |
| `WITHPT_TOKEN_SECRET` | 권장 | 세션 토큰 HMAC-SHA256 서명 키 | 자동으로 `SERVICE_ROLE_KEY + "::withpt-token-v1"`에서 파생 (동작하지만 키 교체가 어려움) |
| `WITHPT_OWNER_PIN` | **필수** | 대표(관리자) 로그인 PIN | 대표 로그인 불가 (`PIN이 맞지 않습니다`). **코드에 기본값을 두지 않았습니다** |
| `GEMINI_API_KEY` | 선택 | AI 식단 사진 분석(Gemini Vision) | 사진 분석만 500, 나머지 기능 정상 |
| `WITHPT_OWNER_PIN` 외 트레이너 PIN | — | `withpt_store`의 `withpt_trainers` 키 `[{name, pin}]` (DB 값, 환경변수 아님) | 트레이너 로그인 불가 |

**절대 하지 말 것**

- `index.html`에 키를 넣지 않는다. (예전 anon 키 방식은 2026-12-03에 폐기 — 프론트에는 어떤 키도 없음)
- `SUPABASE_SERVICE_ROLE_KEY`를 코드 기본값으로 넣지 않는다. 이 키는 RLS를 전부 우회한다.
- PIN·토큰을 코드/문서/커밋 메시지/이슈에 적지 않는다.
- 비밀값을 담은 `.env`, `notes/` 파일을 커밋하지 않는다(`.gitignore`에 있음).

Google Gemini 키 발급: Google Cloud 프로젝트 `withpt-diet-ai` → API 및 서비스 → 사용자 인증 정보 → API 키. 발급 후 위 Secret에 넣고 함수를 재배포하면 바로 적용됩니다.
모델 주의: 이 키는 2026-12 기준 `gemini-2.5-*`가 404이고 `gemini-3.5-flash` 계열이 동작합니다. 코드는 `gemini-3.5-flash → gemini-3.5-flash-lite → gemini-flash-latest` 순으로 폴백합니다.

---

## 4. 백엔드 — Edge Function `withpt-api`

파일: `supabase/functions/withpt-api/index.ts` (Deno, 외부 의존성 0, 약 750줄)

### 4-1. 역할

- `public.withpt_store`는 **anon/authenticated 접근이 전면 차단**되어 있고, 이 함수만 `service_role`로 읽고 씁니다.
- 자체 **HMAC-SHA256 서명 세션 토큰**을 발급·검증합니다(쿠키 없음, `Authorization: Bearer <token>`).
- 토큰 안의 역할(`r`)에 따라 응답 데이터를 다르게 만듭니다: `admin` = 전체, `trainer` = 읽기 전용, `member` = 본인 데이터만.

### 4-2. 엔드포인트

| 메서드 | 경로 | 인증 | 요청 | 응답 |
|---|---|---|---|---|
| GET | `/` , `/health` | 없음 | — | `{ok:true, service:"withpt-api", version:1, time}` |
| POST | `/login-admin` | PIN | `{pin}` | `{ok, role:"admin"\|"trainer", name, token, exp}` |
| POST | `/login-member` | 이름+휴대폰+PIN | `{name, phone, pin}` | `{ok, role:"member", memberId, name, token, exp}` |
| GET | `/state` | Bearer | `?keys=a,b` · `?meta=1` | `{ok, role, rows:[{key,value,updated_at,updated_by}]}` (`meta=1`이면 키별 `updated_at`만) |
| POST | `/action` | Bearer | 아래 actions | `{ok, ...}` |
| POST | `/analyze-diet` | Bearer | `{image:"data:image/jpeg;base64,…", mimeType?, hint?}` | `{ok, model, items:[{name,grams,cooking,kcal,carb,protein,fat,sugar,confidence}], plateNote, ms}` |

> 저장은 별도 `/save` 가 아니라 **`/action` + `action:"upsert-rows"`** 입니다. 예전 문서·메모에 `/save` 로 적힌 것이 있다면 이 엔드포인트를 뜻합니다.

**`/action` 종류**

| action | 권한 | 내용 |
|---|---|---|
| `upsert-rows` | admin | `{rows:[{key,value,updated_by}]}` 전체 덮어쓰기(upsert) |
| `upsert-rows` | member | 본인 몫만 병합: 예약/일지/식단/인바디는 해당 회원 키만 교체, 회원 행은 허용 필드(`email`, `contractStatus`, `contractSigned`, `contractSignedAt`, `contractDate`, `signatureData`)만, 계약서는 `sent → signed` 전이만 허용 |
| `delete-row` | admin | `{key}` 행 삭제 |
| `change-pin` | member | `{pin}` 숫자 4~8자리 → `memberPin` 갱신 |
| `dismiss-notice` | member | `{ids:[]}` 또는 `{all:true}` / `{allRead:true}` → 회원 행의 `dismissedNoticeIds`에 기록 |
| `read-notices` | member | `{ids:[]}` 또는 `{all:true}` → `readNoticeIds` |

### 4-3. 토큰

- 서명: `base64url(JSON(payload)) + "." + base64url(HMAC-SHA256(...))`
- payload: `{r:"admin"|"trainer"|"member", id?, n?, iat, exp}`
- 유효기간: 관리자·트레이너 **12시간**, 회원 **30일**
- 만료·위조 시 401 → 프론트는 저장된 데이터 키를 지우고 로그인 화면으로 돌립니다.

### 4-4. 보호 장치 (수정 시 유지할 것)

- 로그인 실패 **IP당 10회/10분** → 429. (인스턴스 메모리 기준이라 서버리스 재시작 시 초기화됨)
- 회원 로그인 실패 메시지는 계정 존재 여부를 구분하지 않음(열거 방지).
- `analyze-diet`는 사용자당 **1시간 40회** 제한, 이미지 6MB 상한.
- 회원 응답에는 `memberPin`이 절대 포함되지 않음(`publicMember`).
- 회원 `/state` 응답은 **요청한 키만** 담습니다. 요청하지 않은 키를 빈 값으로 내보내면 5초 폴링이 그 빈 값으로 덮어써 데이터가 사라지는 버그가 재발합니다(과거 실제 발생).
- 다른 회원의 `updated_by`(`api:member:<id>`)는 `api:member`로 가립니다(`maskUpdater`).

### 4-5. 식단 사진 분석 흐름

1. 프론트가 사진을 dataURL로 만들어 `POST /analyze-diet`
2. 함수가 `DIET_PROMPT` + `DIET_SCHEMA`(JSON 스키마 강제)로 Gemini Vision 호출
3. 모델 폴백 3단계, 실패 시 502
4. 프론트가 결과의 음식 이름을 `foods-kr.js`(식약처 DB)에서 **정확 일치**로 찾으면 그 100g 공식 수치로 교체(`src:"db"`, 초록 배지), 못 찾으면 AI 추정(`src:"ai"`, 주황 배지)
5. 그램 수정 시 `per100` 비율로 즉시 재계산 후 `/action`으로 저장

---

## 5. 데이터베이스 — `public.withpt_store`

키-값 저장소 한 테이블입니다. 앱 상태 14종을 **각각 한 행**으로 저장합니다.

```sql
create table public.withpt_store (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);
-- 트리거: update 시 updated_at = now()
-- RLS 활성 + 정책 0개(기본 거부) · service_role만 권한 보유 · realtime publication에서 제외
```

| key | 내용 | 형식 |
|---|---|---|
| `withpt_demo_members` | 회원 명단 + 계약서 + `memberPin` | `[{id,name,phone,…}]` |
| `withpt_demo_products` | 이용권 상품 | `[{…}]` |
| `withpt_demo_bookings` | 수업 예약 | `{memberId: [slotId,…]}` |
| `withpt_demo_policy` | 예약 정책 | `{resHours, canHours, maxConcurrent, maxWeekly, advanceDays}` |
| `withpt_demo_schedule` | 기본 주간 시간표 | `[{id,h,…}]` |
| `withpt_demo_month_sched` | 월간 시간표(날짜별) | `{…}` |
| `withpt_demo_sched_range` | 시간표 적용 기간 | `{start,end}` |
| `withpt_demo_notices` | 공지·알림 | `[{id,member,title,body,date,…}]` (`member:""`=전체) |
| `withpt_demo_lockers` | 락커 배정 | `{lockerNo: {member, …}}` |
| `withpt_demo_locker_count` | 락커 개수 | `number` (4~200) |
| `withpt_demo_logs_v2` | 운동일지 | `{memberId: [record,…]}` |
| `withpt_demo_wod` | 요일별 루틴 | `{mon:[{key,sets,…}], …}` |
| `withpt_demo_diets` | 식단 기록 | `{memberId: [record,…]}` |
| `withpt_demo_inbody` | 인바디 측정 | `{memberId: [record,…]}` |
| `withpt_trainers` | 트레이너 PIN(선택) | `[{name, pin}]` |

**중요한 저장 규칙**

- 예약·일지·식단·인바디는 **회원별 맵**(`{memberId: [...]}`)입니다. 예전의 평면 배열은 주인을 알 수 없으므로 회원 화면에서 빈 값으로 보이고, 관리자 화면에서는 그대로 보존됩니다. 마이그레이션할 때 이 규칙을 지키세요.
- 회원이 볼 때 `bookings`는 `{own:[…], counts:{slotId:n}}` 형태로 변환되어 내려옵니다(다른 회원 목록은 숨기고 인원수만 공유).
- 식단 기록은 `kcalN·carbN·protN·fatN·sugarN` 수치 필드를 함께 저장합니다(당류 누적 계산용). 옛 기록은 `cal`/`prot` 문자열에서 숫자를 파싱해 호환합니다.
- 기기에만 남는 값: `withpt_auth`(세션), `withpt_logged_in_member_id`, `withpt_device_id`.

백업/복구 예:

```bash
# 전체 덤프 (service_role 키 필요 — 로컬에서만, 절대 커밋 금지)
curl -s "https://smufzhtclhakfoyafjnr.supabase.co/rest/v1/withpt_store?select=key,value" \
  -H "apikey: <SERVICE_ROLE_KEY>" -H "Authorization: Bearer <SERVICE_ROLE_KEY>" > backup.json
```

---

## 6. 프론트엔드 구조 (`index.html`)

### 6-1. 큰 그림

```
<head>  CSS 변수(--bg #F7F7F5, --accent #F37021 …) + 전체 스타일 (약 1~1,600줄)
<body>
  헤더(로고 · 사용법 버튼 ❓ · 모드 전환 · 알림 🔔)
  ├─ 회원 화면 (기본)
  │   ├─ tab-book   수업예약 (내 정보 카드·예약 정책·날짜 스트립·시간표)
  │   ├─ tab-log    운동일지 (오늘의 루틴·기록 입력·이전 기록·성장 추이)
  │   ├─ tab-diet   AI식단 (날짜별 일기·사진 분석·목표·달력 기준 1주일(월~일)/한 달(1일~말일) 성공 리포트)
  │   ├─ tab-video  운동영상 (부위 필터 → 29종목 → 3D 모션 시트)
  │   └─ tab-inbody 인바디 (사진 OCR·직접 입력·변화 그래프·코칭)
  ├─ admin-panel   관리자 화면 (?admin, 서브탭 6개)
  │   asec-sched 수업 / asec-wod 루틴 / asec-prod 상품 / asec-mem 회원 / asec-lock 락커 / asec-push 공지
  └─ 모달류: #guide-modal(사용법) #notice-modal #contract-modal #admin-contract-modal #bf-modal(3D 모션)
<script src="foods-kr.js">
<script> 클라우드 데이터 계층 (window.WithptCloud) — 앱 코드보다 먼저 실행 </script>
<script> 앱 본체 (로그인 게이트 → 탭 렌더링 → 이벤트) </script>
```

### 6-2. 클라우드 데이터 계층 (이 앱의 핵심 트릭)

앱 본체는 원래 `localStorage`만 쓰도록 짜여 있습니다. 클라우드 동기화는 **`Storage.prototype.getItem/setItem/removeItem`을 가로채서** 구현했습니다.

- `setItem(key, value)` → 로컬에 쓰고, 400ms 디바운스 후 `/action upsert-rows`로 서버에 푸시
- `getItem` → 로컬(서버에서 받아 캐시한 값)을 그대로 반환
- 5초 폴링: `/state?meta=1`로 키별 `updated_at`만 받아 → 바뀐 키만 `/state?keys=…`로 가져와 반영
- `visibilitychange`(탭 복귀) 시 즉시 폴링
- 로그인 전/오프라인이면 로컬만 사용, 로그인 후 첫 동기화 때 로컬에만 있던 값을 업로드
- 회원은 쓰기 가능 키가 제한됨(`MEMBER_WRITABLE`: members·bookings·logs·diets·inbody)
- 401을 받으면 `onAuthLost()` → 저장 키를 지우고 로그인 화면
- **실행 환경 두 가지**: 웹(GitHub Pages)은 `window.WITHPT_CLOUD.url`로 직접 호출하고, 피클 미니앱은 `window.initialData.withptCloud`가 있으면 `api/withpt/*`(=`mini-app/app.py` 중계)로 호출합니다. 코드 안에서는 `MODE = … ? 'backend' : 'direct'`, `API = MODE === 'backend' ? 'api/withpt' : CFG.url`로 갈라집니다. 새 요청을 추가할 때도 이 `API` 변수를 쓰면 두 환경 모두 동작합니다.

> 이 구조 때문에 **화면 코드는 `localStorage`만 다루면 되고**, 동기화는 신경 쓰지 않아도 됩니다. 반대로 `localStorage`를 직접 우회(`window.localStorage` 저장 대신 변수만 사용)하면 클라우드에 저장되지 않습니다.

### 6-3. 로그인 게이트

- 회원: 이름 + 휴대폰 번호(숫자만 비교) + 비밀번호. 초기 비밀번호는 **휴대폰 번호 뒤 4자리**(`memberPin`이 없을 때). 등록되지 않은 번호는 차단.
- 관리자: `?admin`으로 진입 → PIN 게이트(`#pin-input`, **4~8자리 허용 · `maxlength="8"`**). PIN은 **화면에 없고 서버에서만 검증**합니다. 웹 배포(`IS_WEB_DEPLOY`)에서는 헤더의 모드 전환 버튼을 숨기고 `?admin`으로만 관리자에 들어갑니다(미니앱에서는 모드 버튼 노출).
- 세션은 `withpt_auth`에 저장, 회원 30일·관리자 12시간 유지.
- **새로고침에 로그인이 풀리지 않게 하는 장치** (2026-12-05 대표 제보 "새로고침하면 로그인 화면으로 넘어갔다가 돌아옴"):
  - `<head>`의 작은 인라인 스크립트가 본문을 그리기 전에 `withpt_auth`를 읽어 `html`에 `withpt-booting` + `withpt-has-auth`/`withpt-no-auth`(+`withpt-role-admin`) 클래스를 붙입니다. CSS가 그 클래스로 로그인 화면·회원 본문·탭바를 첫 프레임부터 감추므로, 서버 응답을 기다리는 동안 로그인 화면이 깜빡이지 않습니다. 앱 초기화가 끝나면(`applyMemberSession()` 뒤) `withpt-booting`을 빼고, 8초 안전장치도 있습니다.
  - `window.WithptCloud`가 만들어질 때 `auth = readAuth()`로 저장 세션을 즉시 되살립니다(그 전에는 `start()` 전까지 `auth()`가 null이었음). `WithptCloud.isReady()`로 "서버 명단을 받았는지"를 알 수 있습니다.
  - `?admin` 진입 시 **유효한 admin/trainer 세션이 있으면 PIN 게이트를 다시 열지 않습니다**(세션 없음·만료·회원 세션일 때만 PIN).
  - `loadState()`는 응답을 **한 개도 못 받았으면**(연결 실패) 기기 캐시를 지우지 않고 오류로 끝냅니다. 회원 캐시 정리(`KEYS` 삭제)는 서버에서 행을 실제로 받았을 때(`rows.length > 0`)만 합니다. 로그아웃 판정도 서버가 `withpt_demo_members` 행을 실제로 보냈을 때(`WithptCloud.hasKey`)만 합니다 — 그래서 비행기 모드·서버 장애 새로고침에도 로그인이 유지됩니다.
  - `applyMemberSession()`은 서버 명단을 받기 전(`isReady()` false)에는 `LOGIN_KEY`를 지우지 않고 세션의 이름으로 화면을 유지하며, 명단을 받은 뒤에도 `members`가 비어 있지 않으면서 본인이 정말 빠져 있을 때만 로그아웃합니다(새 기기에서 첫 로드 때 로그아웃되던 원인).
  - 검사: `tests/withpt_v2/auth_persist.py` (새로고침·당겨서 새로고침·?admin 재진입·만료·트레이너·미니앱 중계 모드를 프레임 단위로 확인)

### 6-4. 주요 함수 지도

| 영역 | 함수/상수 (검색용 문자열) |
|---|---|
| 운동 종목 DB | `const EXDB = [` (29종목: key·부위·도구·metric·주동근·협력근·자세·팁·이미지) |
| 예약 정책 | `POLICY_KEY`, `policy.resHours/canHours/maxConcurrent/maxWeekly/advanceDays` |
| 증량 판정 | `OVERLOAD_CRIT`, `evaluateOverload(...)` 근처 `// ── 위드PT 증량 판정 기준 ──` |
| 루틴 | `WOD_KEY`, `wodStore`, `WOD_DEFAULT_SPEC` |
| 식단 | `FOOD_DB`(내장 단위 DB) → `mergeKrFoods()` → `dietDbExact()`, `dietItemMacros()`, `renderDietDayPanel()` |
| 식단 목표 | `dietTargetInfo()`, `{loss, recomp, bulk}` (감량/리컴포지션/증량) |
| 식단 성공 리포트 | `dietPeriodRange()`, `dietPeriodStats()`, `dietVerdictOf()`, `dietPaceHtml()`, `renderDietReport()` (오늘·1주일·한 달 판정·평균·페이스) |
| 식단 리포트 기간 | `dietPeriodRange()` — 1주일 = 기준일이 속한 달력 한 주(월~일) / 한 달 = `dietReportMonth`(없으면 기준일의 달)의 1일~말일 / 오늘 이후는 `future`(예정)로 집계 제외 |
| 인바디 | `inbodyListOf()`, `inbodySaveRecord()`, `runInbodyOcr()` (`// ── 결과지/앱 캡처 숫자 인식 ──`) |
| OCR 언어자료 | `ibOcrUrl()`, `window.__withptOcrSeed()` |
| 공지/알림 | `notices`, `dismiss-notice`, `read-notices` |
| 계약서 | `contractStatus`, `signatureData`, `openContractModal()` |
| 사용법 모달 | `#guide-modal`, `#guide-body` |

### 6-5. 인바디 OCR (v3) 동작

`📊 인바디` 탭의 `📷 결과지/인바디앱 캡처 올리기` 한 장으로 체중·골격근량·체지방률·기초대사량을 읽습니다. 순서:

1. `ibLoadOcrLib()` — `ocr/tesseract.min.js` 지연 로드 (사진 인식을 처음 누를 때만)
2. 전처리 — 어두운 사진(인바디앱 다크모드 캡처, 평균 밝기 < 118)은 오츠 이진화 후 **극성 반전**, 밝은 결과지는 회색조·대비 강조
3. 언어자료 — 웹은 `ocr/kor.traineddata.gz`를 워커가 직접 받고, 미니앱은 `ocr/lang-kor.js`(base64)를 IndexedDB(`keyval-store`/`keyval`, 키 `./kor.traineddata`)에 심어 캐시에서 읽게 함 (`window.__withptOcrSeed()`)
4. 판독 — **막대 그래프 끝 지점 기준 값** 읽기, 라벨 변형(“세중” 등)·천단위 표기(1,642) 보정, 여러 번 읽어 **다수결 투표**
5. 실패 시 — 흑백으로 한 번 더 시도하고, 그래도 안 되면 **직접 입력 안내**. **자동 저장하지 않습니다** (사용자가 확인·수정 후 저장)

숫자 판독 로직은 `// ── 결과지/앱 캡처 숫자 인식 (Tesseract.js, 같은 폴더 자산) ──` 주석 아래에 모여 있습니다.

---

## 7. 도메인 규칙 (대표가 직접 정한 기준 — 임의로 바꾸지 말 것)

### 7-1. 운동일지·증량 판정

- 위드PT 수업 방식: **4세트** — 1·2세트는 15회 가능한 무게, 3·4세트는 10회 가능한 무게.
- **증량 판정**: 4세트 이상에서 `1·2세트 15회 이상` **그리고** `3세트부터 10회 이상`을 채우면 그 무게를 "소화"한 것으로 봄 → **같은 무게로 2회 연속** 소화하면 `🔥 증량 타이밍이에요!` 신호만 표시.
- **구체적 중량은 추천하지 않습니다.** 실제 올릴 무게는 코치가 현장에서 정합니다. (앱은 신호만)
- **푸쉬업은 `칸`** 단위(스미스머신·스텝박스 높이, 칸이 낮을수록 어렵다). 크런치·리버스크런치·레그레이즈·점프스쿼트는 `맨몸`.
- 새 종목 기본 표기: `1·2세트 15회 · 3·4세트 10회`.

### 7-2. 예약 정책 (관리자 화면에서 변경 가능)

- 기본값: 예약 마감 `1시간 전`, 취소 마감 `2시간 전`, 동시 예약 `3회`, 주간 `3회`, 오픈 `7일 앞`.
- 마감이 지나면 카드가 `예약불가`로 잠기고, 클릭 시점에 다시 검증합니다(60초 자동 갱신).
- 마감 후 취소는 회원이 못 하며, 관리자가 대신 취소합니다.

### 7-3. 식단

- 계산 기준: 식약처·농촌진흥청 국가표준식품성분표. **조리 전/후를 구분**합니다(예: 파스타 100g = 건면 탄수 77g vs 삶은 면 27g vs 완성 요리 그 이하).
- 목표 열량: `TDEE −450`(감량) / `−200`(리컴포지션) / `+300`(증량), 단 BMR×1.05 아래로는 내리지 않음. 단백질 `체중×1.8g`(감량·증량) / `2.0g`(리컴포지션), 지방 = 목표 열량의 25%, 나머지 탄수.
- 당류 상한: 감량 25g / 리컴포지션 35g / 증량 45g.
- **리포트 기간(달력 기준)**: 1주일 = 기준일이 속한 달력 한 주(**월요일~일요일 7칸**, 예: 2026-12-05 토요일 → `11.30(월)~12.06(일)`; 일요일은 오늘 이후면 예정으로 집계 제외), 한 달 = **1일~말일 전체**를 일~토 7열 달력 그리드로(월 앞 빈 칸·마지막 주 빈 칸 포함), 오늘 = 하루. 한 달 보기는 `◀ 이전 달 · 이번 달 · 다음 달 ▶`(`dietReportMonth`)로 넘기고, 기준일(`dietSelDate`)을 바꾸면 그 달로 따라온다. 헤더는 `11.30 ~ 12.06 · 이번 주` / `2026년 12월 (12.01 ~ 12.31) · 한 달` 형식.
- **성공 판정(오늘·1주일·한 달)**: 감량 = 열량 ≤ 목표×1.10 + 당류 상한 이하(단백질 60% 미만은 아쉬움) / 리컴포지션 = 목표×0.85~1.15 + 단백질 80% 이상 + 당류 상한 이하 / 증량 = 목표×0.90 이상(1.25배 초과는 초과) + 단백질 90% 이상 + 당류 상한 이하. **미기록일과 오늘 진행 중인 기록(성공 조건 미달), 오늘 이후 예정일(`future`)은 성공률·미기록 계산에서 빼고 `오늘까지 지난 날 중 기록한 날`만 센다.** 산식: `counted`(집계일) = 지난 날의 기록일 − 오늘 진행 중, `missing(미기록)` = 지난 날 − 기록일, `future(예정)` = 기간 중 오늘 이후. 페이스·기간 누적 열량도 `counted` 날만으로 계산한다. 페이스는 7,700kcal ≒ 1kg 기준.
- **칭찬스티커 (2026-12-05 추가)**: 목표를 성공한 날(오늘 포함)마다 1주일·한 달 달력의 요일·날짜 칸에 오렌지·골드 도장 스티커(`.rp-stamp`, `dietStampHtml()` SVG)가 살짝 기울어 붙는다. **진행 중·아쉬움·초과·미기록·예정 칸에는 붙지 않는다.** 리포트에는 기간에 모은 개수(`.rp-sticker-total`, `st.success` 기준)를 보여 주고, 범례는 `🌟 목표 성공`으로 표시한다. 오늘 보기에서 목표를 채우면 `.rp-day-praise` 큰 스티커가 함께 뜬다. 오늘 기록이 성공 조건을 채우면 `isLive`가 아니므로 오늘 칸에도 즉시 붙는다.
- 일반/제로 음료를 구분해 계산합니다(콜라 27g vs 제로콜라 0g).

### 7-4. 화면·문구

- 사용자에게 보이는 말투는 **친근한 한국어 존댓말**(“~해요/해 주세요”). 딱딱한 admin 용어 금지.
- 이모지를 섹션 제목에 씁니다(📅 🏋️ 🥗 🎬 📊 🔔 🔑 🔥).
- **기능을 추가/변경하면 `❓ 사용법` 모달(`#guide-modal`)의 해당 절도 같은 커밋에서 함께 고칩니다.** 이건 대표가 명시적으로 요구한 규칙입니다.
- 회원 화면에는 관리자 진입점이 보이면 안 됩니다. 웹은 `?admin` 쿼리로만, 미니앱은 모드 전환 버튼으로 들어가며, PIN 검증은 항상 서버(`/login-admin`)에서 합니다.

---

## 8. 코드 규칙

- **단일 파일 유지.** `index.html`에 CSS·JS를 인라인으로 넣는 현재 구조를 유지하세요. 파일 분리는 Pages 캐시·미니앱 배포를 복잡하게 만듭니다.
- **바닐라 JS(ES5 스타일 함수 선언)** 위주입니다. 프레임워크·번들러 도입 금지.
- 사용자 입력을 HTML에 넣을 때는 반드시 `escHtml()`을 거칩니다(XSS 방지). 새로 렌더링 코드를 쓸 때 특히 주의.
- 확인이 필요한 동작(예약 취소·삭제·계약 서명)은 **모달로 한 번 더 확인**합니다. `confirm()`은 미니앱 경고를 띄워 금지.
- 날짜는 `YYYY-MM-DD` 문자열로 다루고, 표시용 포맷 함수를 재사용하세요.
- 숫자 입력은 모바일에서 `inputmode="numeric"`을 사용합니다.
- 색은 CSS 변수(`var(--accent)`)를 우선 사용하고, 새 색을 만들지 마세요.
- 커밋 메시지는 한국어, `기능: 내용` 형식(예: `AI식단: 사진 분석 추가`).

---

## 9. 알려진 한계와 다음 작업 후보

| 항목 | 상태 |
|---|---|
| 실시간 반영 | Supabase Realtime은 보안상 publication에서 제거됨 → **5초 폴링**으로 대체. 즉시성이 필요하면 폴링 주기 조정 또는 Realtime 재도입(권한 설계 필요) |
| 인증 수준 | 회원 로그인은 이름+휴대폰+PIN. 비밀번호 분실 시 관리자가 재설정해야 함(현재 UI 없음) |
| 데모 데이터 | 샘플 회원(`김회원`·`이수진`·`박민준`)·락커가 기본값으로 남아 있음. 실운영 전 관리자 화면에서 정리 권장 |
| 결제·자동 발송 | 계약서 자동 메일/카카오 알림톡, PG 결제는 미연동 |
| 미니앱 배포 | 피클 미니앱은 `mini-app/app.py`(Flask 중계)로 배포. GitHub Pages만으로는 재현되지 않음 — 미니앱 환경 제약은 `mini-app/README.md` 참고 |
| iOS 홈 화면 앱 | 사파리와 저장소가 분리되어, 배포 후 홈 화면 앱은 한 번 새로고침해야 최신이 됨 |
| 인바디 OCR | Tesseract.js 한국어. 흐린 사진은 실패할 수 있어 **자동 저장하지 않고** 직접 입력을 안내 |
| 이미지 용량 | 운동 이미지·OCR 자산이 약 12MB. Pages 트래픽은 문제없지만 모바일 첫 로딩은 이미지 지연 로딩(`loading="lazy"`) 유지 |

---

## 10. 작업 체크리스트

기능을 하나 고칠 때마다:

1. `index.html` 수정 (해당 탭 함수 + `#guide-modal` 문구 동시 수정)
2. 로컬 `python3 -m http.server`로 회원/관리자 화면 확인
3. 백엔드를 건드렸으면 `supabase functions deploy withpt-api --no-verify-jwt` 후 health·로그인 확인
4. `git add -A && git commit -m "…" && git push origin main`
5. 30~90초 뒤 `md5sum index.html` vs `curl -s https://withpt-gym.github.io/withpt-app/ | md5sum` 비교
6. 실기기(아이폰 홈 화면 앱)에서 새로고침 후 확인

배포 전 자체 점검:

- [ ] 공개 저장소에 키·PIN·토큰이 없는가
- [ ] `fetch` 경로가 `window.WITHPT_CLOUD.url` 기준인가 (하드코딩 금지)
- [ ] 회원 화면에 관리자 UI가 노출되지 않는가
- [ ] 새로 저장하는 값이 회원별 맵 규칙을 지키는가
- [ ] `escHtml` 없이 사용자 값을 HTML에 넣지 않았는가
- [ ] 사용법 모달이 최신인가
