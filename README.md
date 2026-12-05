# 위드PT 그룹수업 앱

위드PT(고양시 향동동 그룹PT) 회원용·관리자용 웹앱입니다.

- **회원용** https://withpt-gym.github.io/withpt-app/
- **관리자용** https://withpt-gym.github.io/withpt-app/?admin
- **개발 인수인계 문서** [CLAUDE.md](CLAUDE.md) ← 코드를 고치기 전에 먼저 읽으세요.
- **백엔드** `supabase/functions/withpt-api` (Supabase Edge Function) · **DB** `supabase/sql/`

빌드 과정이 없습니다. `index.html`과 자산을 `main` 브랜치에 올리면 GitHub Pages로 바로 배포됩니다.

> 이 저장소는 공개입니다. API 키·비밀번호·토큰을 커밋하지 마세요. 비밀값은 Supabase Edge Function Secret으로만 설정합니다.
