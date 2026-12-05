// 위드PT 보안 API (Supabase Edge Function: withpt-api)
//
// 역할
//  · public.withpt_store 는 anon/authenticated 접근이 모두 막혀 있고,
//    이 함수만 service_role 키로 테이블을 읽고 쓴다.
//  · HMAC-SHA256 서명 세션 토큰을 발급/검증한다.
//  · 관리자(대표) 토큰은 전체 데이터, 회원(트레이너) 토큰은 본인 데이터만 받는다.
//
// 환경변수 (값은 Supabase Edge Function Secret 에만 둔다 — 이 파일/공개 저장소에 쓰지 않는다)
//  SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  (Supabase 기본 제공)
//  WITHPT_TOKEN_SECRET   (선택: 없으면 service_role 키에서 파생)
//  WITHPT_OWNER_PIN      (필수: 대표 PIN. 코드에 기본값을 두지 않는다)

const SB_URL = (Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
  Deno.env.get("SUPABASE_SECRET_KEY") || "";
const TOKEN_SECRET = Deno.env.get("WITHPT_TOKEN_SECRET") || (SERVICE_KEY + "::withpt-token-v1");
// 이 저장소는 공개되어 있다. 대표 PIN 은 코드에 남기지 않고 Secret 으로만 주입한다.
// Secret 이 비어 있으면 어떤 PIN 도 대표로 인정되지 않는다(아래 비교는 빈 문자열과 일치하지 않는다).
const OWNER_PIN = Deno.env.get("WITHPT_OWNER_PIN") || "";

const GEMINI_KEY = Deno.env.get("GEMINI_API_KEY") || "";
// 2026-12 기준 이 키(신규 사용자)에서 2.5 계열은 404라 3.5 계열을 쓴다. 앞에서부터 시도하고 실패하면 다음 모델로 넘어간다.
const GEMINI_MODELS = ["gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-flash-latest"];

const TABLE = "/rest/v1/withpt_store";
const ADMIN_TTL = 12 * 60 * 60; // 12시간
const MEMBER_TTL = 30 * 24 * 60 * 60; // 30일

const K = {
  members: "withpt_demo_members",
  products: "withpt_demo_products",
  bookings: "withpt_demo_bookings",
  policy: "withpt_demo_policy",
  schedule: "withpt_demo_schedule",
  monthSched: "withpt_demo_month_sched",
  schedRange: "withpt_demo_sched_range",
  notices: "withpt_demo_notices",
  lockers: "withpt_demo_lockers",
  lockerCount: "withpt_demo_locker_count",
  logs: "withpt_demo_logs_v2",
  wod: "withpt_demo_wod",
  diets: "withpt_demo_diets",
  inbody: "withpt_demo_inbody",
  trainers: "withpt_trainers",
};
const DATA_KEYS = new Set([
  K.members, K.products, K.bookings, K.policy, K.schedule, K.monthSched,
  K.schedRange, K.notices, K.lockers, K.lockerCount, K.logs, K.wod, K.diets, K.inbody,
]);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Max-Age": "86400",
};

function json(data: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", ...extra },
  });
}
const fail = (status: number, error: string) => json({ ok: false, error }, status);

// ── 바이트/문자열 도우미 ──────────────────────────────────────────────
const enc = new TextEncoder();
const dec = new TextDecoder();

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlDecode(s: string): Uint8Array {
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  const raw = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
function timingSafeEqualStr(a: string, b: string): boolean {
  const ab = enc.encode(a), bb = enc.encode(b);
  let diff = ab.length ^ bb.length;
  const n = Math.max(ab.length, bb.length);
  for (let i = 0; i < n; i++) diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  return diff === 0;
}

let keyCache: CryptoKey | null = null;
async function hmacKey(): Promise<CryptoKey> {
  if (keyCache) return keyCache;
  keyCache = await crypto.subtle.importKey(
    "raw", enc.encode(TOKEN_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"],
  );
  return keyCache;
}

type Session = { r: "admin" | "trainer" | "member"; id?: string; n?: string; exp: number; iat: number };

async function signToken(payload: Session): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(), enc.encode(body));
  return body + "." + b64url(new Uint8Array(sig));
}

async function verifyToken(token: string): Promise<Session | null> {
  if (!token || token.indexOf(".") < 0) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(), b64urlDecode(sig), enc.encode(body));
    if (!ok) return null;
    const payload = JSON.parse(dec.decode(b64urlDecode(body))) as Session;
    if (!payload || typeof payload.exp !== "number" || payload.exp < Math.floor(Date.now() / 1000)) return null;
    if (!["admin", "trainer", "member"].includes(payload.r)) return null;
    return payload;
  } catch (_e) {
    return null;
  }
}

function bearerOf(req: Request): string {
  const h = req.headers.get("authorization") || "";
  return h.toLowerCase().startsWith("bearer ") ? h.slice(7).trim() : "";
}

// ── Supabase REST(with service_role) ────────────────────────────────
function sbHeaders(extra: Record<string, string> = {}) {
  return {
    apikey: SERVICE_KEY,
    Authorization: "Bearer " + SERVICE_KEY,
    "Content-Type": "application/json",
    ...extra,
  };
}

type Row = { key: string; value: unknown; updated_at?: string; updated_by?: string | null };

async function sbSelect(keys?: string[]): Promise<Row[]> {
  const params = new URLSearchParams({ select: "key,value,updated_at,updated_by", order: "key.asc" });
  if (keys && keys.length) {
    params.set("key", "in.(" + keys.map((k) => '"' + k.replace(/"/g, "") + '"').join(",") + ")");
  }
  const r = await fetch(SB_URL + TABLE + "?" + params.toString(), { headers: sbHeaders() });
  if (!r.ok) throw new Error("supabase select " + r.status + ": " + (await r.text()).slice(0, 200));
  return (await r.json()) as Row[];
}

async function sbUpsert(rows: Row[]): Promise<Row[]> {
  const r = await fetch(SB_URL + TABLE + "?on_conflict=key", {
    method: "POST",
    headers: sbHeaders({ Prefer: "resolution=merge-duplicates,return=representation" }),
    body: JSON.stringify(rows),
  });
  if (!r.ok) throw new Error("supabase upsert " + r.status + ": " + (await r.text()).slice(0, 200));
  return (await r.json()) as Row[];
}

async function sbDelete(key: string): Promise<void> {
  const r = await fetch(SB_URL + TABLE + "?key=eq." + encodeURIComponent(key), {
    method: "DELETE",
    headers: sbHeaders(),
  });
  if (!r.ok) throw new Error("supabase delete " + r.status + ": " + (await r.text()).slice(0, 200));
}

// ── 로그인 시도 제한(인스턴스 메모리 기준) ──────────────────────────
const attempts = new Map<string, { n: number; ts: number }>();
const WINDOW = 10 * 60 * 1000;
const MAX_FAILS = 10;
function tooMany(ip: string): boolean {
  const a = attempts.get(ip);
  if (!a) return false;
  if (Date.now() - a.ts > WINDOW) { attempts.delete(ip); return false; }
  return a.n >= MAX_FAILS;
}
function noteFail(ip: string) {
  const a = attempts.get(ip);
  if (!a || Date.now() - a.ts > WINDOW) attempts.set(ip, { n: 1, ts: Date.now() });
  else a.n += 1;
}
function clearFail(ip: string) { attempts.delete(ip); }

const clientIp = (req: Request) =>
  req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("cf-connecting-ip") || "unknown";

// ── 회원 데이터 필터/병합 도우미 ────────────────────────────────────
const digits = (v: unknown) => String(v == null ? "" : v).replace(/[^0-9]/g, "");
const normName = (v: unknown) => String(v == null ? "" : v).replace(/\s+/g, "").toLowerCase();

/** 회원에게 보이는 알림인지(전체 공지 ''·ALL + 본인 이름/ID) */
function noticeForMe(n: unknown, myName: string, memberId: string): boolean {
  if (!n || typeof n !== "object") return false;
  const to = (n as Record<string, unknown>).member == null ? "" : String((n as Record<string, unknown>).member);
  return to === "" || to === "ALL" || to === myName || to === memberId;
}

/** ID 목록을 중복 없이 합치고 오래된 것부터 잘라 최근 N개만 남긴다 */
function mergeIds(prev: unknown, next: string[], cap = 2000): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of [...asArray(prev).map((x) => String(x)), ...next]) {
    if (!v || v === "null" || v === "undefined" || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out.length > cap ? out.slice(out.length - cap) : out;
}

type Member = Record<string, unknown> & { id: string; name?: string; phone?: string; memberPin?: string };

function asArray(v: unknown): unknown[] { return Array.isArray(v) ? v : []; }

/** 회원별 배열 저장 형식: { "<memberId>": [...] }. 예전의 평면 배열은 주인을 알 수 없으므로 비워 둔다. */
function byOwner(v: unknown): Record<string, unknown[]> {
  if (v && typeof v === "object" && !Array.isArray(v)) {
    const out: Record<string, unknown[]> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) out[k] = asArray(val);
    return out;
  }
  return {};
}

function findMember(members: unknown, memberId: string): Member | null {
  const m = asArray(members).find((x) => x && typeof x === "object" && (x as Member).id === memberId);
  return (m as Member) || null;
}

/** 다른 회원이 마지막으로 쓴 흔적(api:member:<id>)은 본인 것이 아니면 가린다. */
function maskUpdater(v: string | null | undefined, memberId: string): string | null {
  if (!v) return null;
  const m = /^api:member:(.*)$/.exec(String(v));
  if (m && m[1] !== memberId) return "api:member";
  return String(v);
}

function publicMember(m: Member): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...m };
  delete copy.memberPin;
  delete copy.memberPinSetAt;
  return copy;
}

/**
 * 회원 토큰으로 볼 수 있는 데이터만 골라 돌려준다.
 * `wanted` 는 이번 요청이 실제로 요청한 키 집합(null 이면 전체).
 * ★ 요청하지 않은 키는 절대 빈 값으로 내보내지 않는다. 예전에는 모든 키를
 *   `[]`/`{}`(updated_at=null)로 채워 보냈고, 앱의 5초 폴링이 그것을 진짜 값으로
 *   덮어써서 회원 명단·알림·일지가 날아가 로그아웃되는 버그가 있었다.
 */
function stateForMember(rows: Row[], memberId: string, myName: string, wanted?: Set<string> | null): Row[] {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const out: Row[] = [];
  const push = (key: string, value: unknown) => {
    const src = byKey.get(key);
    if (!src) return; // 서버에 값이 없거나 이번 요청에 포함되지 않은 키
    if (wanted && !wanted.has(key)) return;
    out.push({ key, value, updated_at: src.updated_at, updated_by: maskUpdater(src.updated_by, memberId) });
  };

  const me = findMember(byKey.get(K.members)?.value, memberId);
  push(K.members, me ? [publicMember(me)] : []);

  for (const key of [K.products, K.policy, K.schedule, K.monthSched, K.schedRange, K.wod, K.lockerCount]) {
    if (byKey.has(key)) out.push(byKey.get(key)!);
  }

  // 예약: 본인 예약 목록 + 수업별 예약 인원수만
  const bookingsMap = byOwner(byKey.get(K.bookings)?.value);
  const counts: Record<string, number> = {};
  for (const list of Object.values(bookingsMap)) {
    for (const id of list) {
      const slot = String(id);
      counts[slot] = (counts[slot] || 0) + 1;
    }
  }
  push(K.bookings, { own: bookingsMap[memberId] || [], counts });

  // 공지: 공용(전체) + 본인 이름/ID 앞으로 온 알림만.
  // 본인이 지운 알림(dismissedNoticeIds)은 빼고, 본인이 읽은 알림(readNoticeIds)은 읽음으로 표시한다.
  const dismissed = new Set(asArray(me?.dismissedNoticeIds).map((v) => String(v)));
  const readSet = new Set(asArray(me?.readNoticeIds).map((v) => String(v)));
  const notices = asArray(byKey.get(K.notices)?.value)
    .filter((n) => {
      if (!n || typeof n !== "object") return false;
      const t = n as Record<string, unknown>;
      const to = t.member == null ? "" : String(t.member);
      return to === "" || to === "ALL" || to === myName || to === memberId;
    })
    .filter((n) => !dismissed.has(String((n as Record<string, unknown>).id)))
    .map((n) => (readSet.has(String((n as Record<string, unknown>).id)) ? { ...(n as Record<string, unknown>), read: true } : n));
  push(K.notices, notices);

  // 운동일지·식단·인바디: 본인 것만
  push(K.logs, byOwner(byKey.get(K.logs)?.value)[memberId] || []);
  push(K.diets, byOwner(byKey.get(K.diets)?.value)[memberId] || []);
  push(K.inbody, byOwner(byKey.get(K.inbody)?.value)[memberId] || []);

  // 락커: 본인 배정만
  const lockersRaw = byKey.get(K.lockers)?.value;
  const myLockers: Record<string, unknown> = {};
  if (lockersRaw && typeof lockersRaw === "object" && !Array.isArray(lockersRaw)) {
    for (const [num, info] of Object.entries(lockersRaw as Record<string, unknown>)) {
      const holder = info && typeof info === "object" ? String((info as Record<string, unknown>).member ?? "") : "";
      if (holder && (holder === myName || holder === memberId)) myLockers[num] = info;
    }
  }
  push(K.lockers, myLockers);
  return out;
}

/** 회원이 저장한 값을 전체 데이터에 안전하게 합친다(본인 몫만 교체). */
function mergeMemberWrite(key: string, incoming: unknown, current: unknown, memberId: string): { changed: boolean; value: unknown; error?: string } {
  if (key === K.bookings || key === K.logs || key === K.diets || key === K.inbody) {
    const own = asArray(incoming).slice(0, 2000);
    const map = byOwner(current);
    map[memberId] = own;
    return { changed: true, value: map };
  }
  if (key === K.members) {
    const list = asArray(current);
    const prev = list.find((m) => m && typeof m === "object" && (m as Member).id === memberId) as Member | undefined;
    if (!prev) return { changed: false, value: current, error: "등록된 회원을 찾을 수 없습니다" };
    const mine = asArray(incoming).find((m) => m && typeof m === "object" && (m as Member).id === memberId) as Member | undefined;
    if (!mine) return { changed: false, value: current, error: "본인 정보가 없습니다" };

    // 회원이 직접 바꿀 수 있는 항목만 옮긴다 (memberPin 은 change-pin 전용)
    const allowed = ["email", "contractStatus", "contractSigned", "contractSignedAt", "contractDate", "signatureData"];
    const patch: Record<string, unknown> = {};
    for (const f of allowed) if (f in (mine as Record<string, unknown>)) patch[f] = (mine as Record<string, unknown>)[f];

    const prevStatus = String(prev.contractStatus || "");
    const nextStatus = patch.contractStatus === undefined ? prevStatus : String(patch.contractStatus);
    // 발송된(sent) 계약서에 서명(signed)하는 것만 허용, 그 밖의 상태 변경은 무시
    if (nextStatus !== prevStatus) {
      const allowedTransition = prevStatus === "sent" && nextStatus === "signed";
      if (!allowedTransition) delete patch.contractStatus;
    }
    if (patch.contractStatus === "signed" && prevStatus !== "sent") delete patch.signatureData;

    const merged = { ...prev, ...patch };
    const value = list.map((m) => (m && typeof m === "object" && (m as Member).id === memberId ? merged : m));
    return { changed: true, value };
  }
  return { changed: false, value: current, error: "회원은 이 항목을 수정할 수 없습니다: " + key };
}

// ── 식단 사진 AI 분석 (Gemini Vision) ───────────────────────────────
//  사진에서 음식별 이름·조리 상태·현실적 중량(g)과 kcal·탄·단·지·당을 뽑는다.
//  정확도 원칙: 소스·드레싱·양념에 숨은 당류와 지방을 빼지 말고, 1인분 접시 크기를 기준으로
//  한국 음식 DB에 흔히 있는 그램수를 쓰게 한다. 값은 항상 "그 음식 그램수 기준"으로 낸다.
const DIET_SCHEMA = {
  type: "OBJECT",
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          grams: { type: "NUMBER" },
          cooking: { type: "STRING" },
          kcal: { type: "NUMBER" },
          carb: { type: "NUMBER" },
          protein: { type: "NUMBER" },
          fat: { type: "NUMBER" },
          sugar: { type: "NUMBER" },
          confidence: { type: "NUMBER" },
        },
        required: ["name", "grams", "kcal", "carb", "protein", "fat", "sugar"],
      },
    },
    plate_note: { type: "STRING" },
  },
  required: ["items"],
};

const DIET_PROMPT = [
  "너는 한국 식단 영양 분석 전문가다. 사진 한 장에 담긴 음식을 모두 찾아 영양성분을 계산한다.",
  "",
  "규칙",
  "1. 사진에 보이는 음식 하나하나를 따로 항목으로 만든다. 같은 접시라도 밥·국·반찬·소스는 각각 나눈다.",
  "2. grams는 접시·그릇 크기, 숟가락·젓가락, 손과 비교해 실제 먹은 양을 그램으로 추정한다. 조리 전 생것이 아니라 사진에 보이는 조리된 상태 그대로의 무게다.",
  "3. cooking에는 조리 상태를 적는다(예: 구이, 튀김, 삶음, 볶음, 찜, 생것, 소스 포함).",
  "4. kcal·carb·protein·fat·sugar는 모두 그 항목의 grams 전체에 대한 값이다(100g당 값이 아니다).",
  "5. 소스·드레싱·양념·시럽에 들어 있는 당류와 지방을 반드시 포함한다. 겉에 안 보여도 소스가 뿌려져 있으면 넣는다.",
  "6. 한국 음식과 외식 메뉴는 실제 조리법 기준으로 계산한다. 예: 파스타(삶은 면+소스)는 완성 요리 100g당 탄수화물 약 20~30g, 튀김은 기름 흡수 포함.",
  "7. 탄수화물·단백질·지방 1g은 각각 4·4·9kcal로 계산해 kcal과 어긋나지 않게 맞춘다.",
  "8. 이름은 한국어로 짧게 쓴다(예: 현미밥, 된장찌개, 닭가슴살구이, 제로콜라).",
  "9. confidence는 0~1 사이(사진에서 그 음식과 양을 얼마나 확신하는지).",
  "10. 음식이 전혀 없으면 items를 빈 배열로 둔다.",
  "",
  "접시에 여러 음식이 있으면 빠뜨리지 말고, 국물만 남은 그릇도 국물 양을 추정해 넣는다.",
].join("\n");

function numOr0(v: unknown): number {
  const n = Number(v);
  return isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : 0;
}

async function callGemini(model: string, payload: unknown): Promise<Record<string, unknown>> {
  const url = "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent?key=" + GEMINI_KEY;
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const text = await r.text();
  if (!r.ok) throw new Error("gemini " + r.status + ": " + text.slice(0, 300));
  try { return JSON.parse(text) as Record<string, unknown>; } catch (_e) { throw new Error("gemini 응답을 해석하지 못했습니다"); }
}

function geminiJsonText(res: Record<string, unknown>): string {
  const cands = (res.candidates as Array<Record<string, unknown>>) || [];
  const parts = (((cands[0] || {}).content || {}) as Record<string, unknown>).parts as Array<Record<string, unknown>> || [];
  return parts.map((p) => String(p.text || "")).join("");
}

// 사진 분석 요청 제한(인스턴스 메모리) — 한 사람이 연속으로 눌러 API 할당량을 태우지 않게
const analyzeHits = new Map<string, number[]>();
function analyzeAllowed(who: string): boolean {
  const now = Date.now();
  const arr = (analyzeHits.get(who) || []).filter((t) => now - t < 60 * 60 * 1000);
  arr.push(now);
  analyzeHits.set(who, arr);
  return arr.length <= 40;
}

async function handleAnalyzeDiet(req: Request, session: Session): Promise<Response> {
  if (!GEMINI_KEY) return fail(500, "사진 분석 키가 설정되지 않았습니다. (GEMINI_API_KEY)");
  const who = session.r + ":" + String(session.id || session.n || "");
  if (!analyzeAllowed(who)) return fail(429, "사진 분석을 너무 많이 요청했어요. 잠시 후 다시 시도해 주세요.");

  const body = await req.json().catch(() => ({} as Record<string, unknown>));
  let image = String((body as Record<string, unknown>)?.image || "");
  let mime = String((body as Record<string, unknown>)?.mimeType || "image/jpeg");
  const hint = String((body as Record<string, unknown>)?.hint || "").slice(0, 200);
  const m = /^data:([^;]+);base64,(.*)$/.exec(image);
  if (m) { mime = m[1]; image = m[2]; }
  image = image.replace(/\s+/g, "");
  if (!image || image.length < 100) return fail(400, "사진이 없습니다.");
  if (image.length > 6_000_000) return fail(413, "사진이 너무 큽니다. 다시 찍어 주세요.");

  const payload = {
    contents: [{
      role: "user",
      parts: [
        { text: DIET_PROMPT + (hint ? "\n\n참고: " + hint : "") },
        { inline_data: { mime_type: mime, data: image } },
      ],
    }],
    generationConfig: {
      temperature: 0.15,
      topP: 0.9,
      maxOutputTokens: 2048,
      responseMimeType: "application/json",
      responseSchema: DIET_SCHEMA,
    },
  };

  const started = Date.now();
  let lastErr = "";
  for (const model of GEMINI_MODELS) {
    try {
      const res = await callGemini(model, payload);
      let text = geminiJsonText(res).trim();
      text = text.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const rawItems = Array.isArray(parsed.items) ? parsed.items as Array<Record<string, unknown>> : [];
      const items = rawItems.map((it) => {
        const grams = Math.max(1, Math.min(3000, numOr0(it.grams) || 100));
        return {
          name: String(it.name || "").trim().slice(0, 40) || "음식",
          grams: Math.round(grams),
          cooking: String(it.cooking || "").trim().slice(0, 20),
          kcal: Math.round(numOr0(it.kcal)),
          carb: numOr0(it.carb),
          protein: numOr0(it.protein),
          fat: numOr0(it.fat),
          sugar: numOr0(it.sugar),
          confidence: Math.max(0, Math.min(1, Number(it.confidence) || 0)),
        };
      }).filter((it) => it.name && it.kcal >= 0);
      return json({
        ok: true,
        model,
        items,
        plateNote: String(parsed.plate_note || "").slice(0, 300),
        ms: Date.now() - started,
      });
    } catch (e) {
      lastErr = (e as Error).message || String(e);
    }
  }
  return fail(502, "사진 분석에 실패했어요: " + lastErr);
}

// ── 요청 처리 ───────────────────────────────────────────────────────
async function handleLoginAdmin(req: Request): Promise<Response> {
  const ip = clientIp(req);
  if (tooMany(ip)) return fail(429, "로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.");
  const body = await req.json().catch(() => ({}));
  const pin = digits(body?.pin);
  if (!pin) return fail(400, "PIN을 입력해 주세요.");

  if (pin === digits(OWNER_PIN)) {
    clearFail(ip);
    const now = Math.floor(Date.now() / 1000);
    const token = await signToken({ r: "admin", n: "대표", iat: now, exp: now + ADMIN_TTL });
    return json({ ok: true, role: "admin", name: "대표", token, exp: now + ADMIN_TTL });
  }

  // 트레이너 PIN: withpt_trainers = [{ name, pin }]
  try {
    const rows = await sbSelect([K.trainers]);
    const list = asArray(rows[0]?.value);
    const trainer = list.find((t) => t && typeof t === "object" && digits((t as Record<string, unknown>).pin) === pin) as
      | Record<string, unknown>
      | undefined;
    if (trainer && pin) {
      clearFail(ip);
      const now = Math.floor(Date.now() / 1000);
      const name = String(trainer.name || "트레이너");
      const token = await signToken({ r: "trainer", n: name, iat: now, exp: now + ADMIN_TTL });
      return json({ ok: true, role: "trainer", name, token, exp: now + ADMIN_TTL });
    }
  } catch (_e) {
    // 트레이너 목록을 못 읽어도 대표 PIN 검증에는 영향 없음
  }
  noteFail(ip);
  return fail(401, "PIN이 맞지 않습니다.");
}

async function handleLoginMember(req: Request): Promise<Response> {
  const ip = clientIp(req);
  if (tooMany(ip)) return fail(429, "로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.");
  const body = await req.json().catch(() => ({}));
  const name = normName(body?.name);
  const phone = digits(body?.phone);
  const pin = digits(body?.pin);
  if (!name || phone.length < 4) return fail(400, "이름과 휴대폰 번호를 입력해 주세요.");
  if (!pin) return fail(400, "비밀번호를 입력해 주세요.");

  let members: unknown;
  try {
    members = (await sbSelect([K.members]))[0]?.value;
  } catch (e) {
    return fail(502, "회원 정보를 읽지 못했습니다: " + (e as Error).message);
  }
  const found = asArray(members).find((m) =>
    m && typeof m === "object" &&
    normName((m as Member).name) === name && digits((m as Member).phone) === phone
  ) as Member | undefined;

  // 계정 존재 여부를 응답으로 구분해 주지 않는다(열거 방지). 실패는 모두 같은 401.
  if (!found) {
    noteFail(ip);
    return fail(401, "이름·휴대폰 번호 또는 비밀번호가 맞지 않습니다.");
  }
  const expected = found.memberPin ? digits(found.memberPin) : digits(found.phone).slice(-4);
  if (!expected || !timingSafeEqualStr(pin, expected)) {
    noteFail(ip);
    return fail(401, "이름·휴대폰 번호 또는 비밀번호가 맞지 않습니다.");
  }
  clearFail(ip);
  const now = Math.floor(Date.now() / 1000);
  const token = await signToken({
    r: "member",
    id: String(found.id),
    n: String(found.name || ""),
    iat: now,
    exp: now + MEMBER_TTL,
  });
  return json({ ok: true, role: "member", memberId: found.id, name: found.name, token, exp: now + MEMBER_TTL });
}

async function handleState(req: Request, session: Session): Promise<Response> {
  const url = new URL(req.url);
  const keysParam = url.searchParams.get("keys");
  const keys = keysParam ? keysParam.split(",").map((s) => s.trim()).filter((k) => DATA_KEYS.has(k)) : undefined;

  // 회원이 알림을 요청할 때는 본인 알림 지우기/읽음 상태(dismissedNoticeIds·readNoticeIds)를 확인해야 하므로
  // members 행을 함께 읽는다. (응답에는 요청한 키만 담는다 — 아래 wanted)
  let selectKeys = keys;
  if (session.r === "member" && (!keys || keys.includes(K.notices))) {
    selectKeys = keys ? Array.from(new Set([...keys, K.members])) : undefined;
  }

  let rows: Row[];
  try {
    rows = await sbSelect(selectKeys);
  } catch (e) {
    return fail(502, (e as Error).message);
  }

  if (session.r === "admin" || session.r === "trainer") {
    if (url.searchParams.get("meta") === "1") {
      return json({ ok: true, role: session.r, meta: rows.map((r) => ({ key: r.key, updated_at: r.updated_at, updated_by: r.updated_by })) });
    }
    return json({ ok: true, role: session.r, name: session.n || "", rows });
  }

  const memberId = String(session.id || "");
  const myName = String(session.n || "");
  const filtered = stateForMember(rows, memberId, myName, keys ? new Set(keys) : null);
  if (url.searchParams.get("meta") === "1") {
    return json({ ok: true, role: "member", meta: filtered.map((r) => ({ key: r.key, updated_at: r.updated_at, updated_by: r.updated_by })) });
  }
  return json({ ok: true, role: "member", memberId, name: myName, rows: filtered });
}

async function handleAction(req: Request, session: Session): Promise<Response> {
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || "");

  if (action === "change-pin") {
    if (session.r !== "member") return fail(403, "회원만 비밀번호를 바꿀 수 있습니다.");
    const raw = String(body?.pin ?? "").trim();
    if (!/^\d{4,8}$/.test(raw)) return fail(400, "비밀번호는 숫자 4~8자리로 정해 주세요.");
    const rows = await sbSelect([K.members]);
    const members = asArray(rows[0]?.value).map((m) => (m && (m as Member).id === session.id ? { ...(m as Member), memberPin: raw, memberPinSetAt: new Date().toISOString() } : m));
    if (!members.some((m) => m && (m as Member).id === session.id)) return fail(404, "회원 정보를 찾을 수 없습니다.");
    const saved = await sbUpsert([{ key: K.members, value: members, updated_by: "api:member" }]);
    // 회원 응답에는 다른 회원 정보가 담긴 원본 행을 돌려주지 않는다.
    return json({ ok: true, changed: ["memberPin"], updated_at: saved[0]?.updated_at });
  }

  // ── 알림 지우기 / 읽음 표시 (회원 본인 몫만 members 행에 기록) ─────────────
  //  공용 공지 원본(notices 행)은 건드리지 않는다. 회원별 dismissedNoticeIds / readNoticeIds 에만 남긴다.
  if (action === "dismiss-notice" || action === "read-notices") {
    if (session.r !== "member") return fail(403, "회원만 알림을 지울 수 있습니다.");
    const memberId = String(session.id || "");
    const rows = await sbSelect([K.members, K.notices]);
    const list = asArray(rows.find((r) => r.key === K.members)?.value);
    const me = list.find((m) => m && typeof m === "object" && (m as Member).id === memberId) as Member | undefined;
    if (!me) return fail(404, "회원 정보를 찾을 수 없습니다.");
    const myName = String(me.name || session.n || "");
    const notices = asArray(rows.find((r) => r.key === K.notices)?.value);

    const wanted = asArray(body?.ids).map((v) => String(v)).filter((v) => v && v !== "null" && v !== "undefined").slice(0, 500);
    const whole = body?.all === true || body?.allRead === true;
    const ids = new Set<string>(wanted);
    if (whole) {
      for (const n of notices) {
        if (!noticeForMe(n, myName, memberId)) continue;
        const t = n as Record<string, unknown>;
        // 읽은 알림 전체 지우기는 '읽은' 알림만 대상으로 한다.
        if (action === "dismiss-notice" && body?.allRead === true && t.read !== true) continue;
        ids.add(String(t.id));
      }
    }
    if (!ids.size) return fail(400, "처리할 알림이 없습니다.");

    const field = action === "dismiss-notice" ? "dismissedNoticeIds" : "readNoticeIds";
    const merged = mergeIds((me as Record<string, unknown>)[field], Array.from(ids));
    const value = list.map((m) =>
      m && typeof m === "object" && (m as Member).id === memberId ? { ...(m as Member), [field]: merged } : m
    );
    const saved = await sbUpsert([{ key: K.members, value, updated_by: "api:member:" + memberId }]);
    return json({ ok: true, action, ids: Array.from(ids), updated_at: saved[0]?.updated_at });
  }

  if (action === "upsert-rows") {
    const incoming = asArray(body?.rows) as Row[];
    if (!incoming.length) return fail(400, "저장할 항목이 없습니다.");

    if (session.r === "admin") {
      const clean: Row[] = [];
      for (const r of incoming) {
        if (!r || !DATA_KEYS.has(String(r.key))) continue;
        clean.push({
          key: String(r.key),
          value: r.value === undefined ? null : r.value,
          updated_by: String(r.updated_by || "api:admin").slice(0, 100),
        });
      }
      if (!clean.length) return fail(400, "저장할 수 있는 항목이 없습니다.");
      const saved = await sbUpsert(clean);
      return json({ ok: true, role: "admin", rows: saved });
    }

    if (session.r === "member") {
      const current = await sbSelect(incoming.map((r) => String(r.key)));
      const curMap = new Map(current.map((r) => [r.key, r]));
      const toSave: Row[] = [];
      const rejected: string[] = [];
      for (const r of incoming) {
        const key = String(r.key || "");
        if (!DATA_KEYS.has(key)) { rejected.push(key); continue; }
        const merged = mergeMemberWrite(key, r.value, curMap.get(key)?.value, String(session.id));
        if (merged.error) { rejected.push(key); continue; }
        if (merged.changed) toSave.push({ key, value: merged.value, updated_by: "api:member:" + (session.id || "") });
      }
      if (rejected.length && !toSave.length) return fail(403, "회원은 이 항목을 수정할 수 없습니다: " + rejected.join(", "));
      const saved = toSave.length ? await sbUpsert(toSave) : [];
      // 회원 응답에는 본인 데이터만 담는다(원본 행에는 다른 회원 정보가 들어 있다).
      // 저장한 키의 메타만 돌려준다(요청하지 않은 키를 빈 값으로 내보내지 않기 위해).
      const mineRows = stateForMember(saved, String(session.id), String(session.n || ""), new Set(saved.map((r) => r.key)))
        .map((r) => ({ key: r.key, updated_at: r.updated_at, updated_by: r.updated_by }));
      return json({ ok: true, role: "member", rows: mineRows, rejected });
    }

    return fail(403, "트레이너는 데이터를 수정할 수 없습니다.");
  }

  if (action === "delete-row") {
    if (session.r !== "admin") return fail(403, "관리자만 삭제할 수 있습니다.");
    const key = String(body?.key || "");
    if (!DATA_KEYS.has(key)) return fail(400, "삭제할 수 없는 항목입니다.");
    await sbDelete(key);
    return json({ ok: true, deleted: key });
  }

  return fail(400, "알 수 없는 action 입니다: " + action);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/withpt-api/, "").replace(/\/+$/, "") || "/";

  try {
    if (!SERVICE_KEY) return fail(500, "서버 키가 설정되지 않았습니다.");

    if (req.method === "GET" && (path === "/" || path === "/health")) {
      return json({ ok: true, service: "withpt-api", version: 1, time: new Date().toISOString() });
    }
    if (req.method === "POST" && path === "/login-admin") return await handleLoginAdmin(req);
    if (req.method === "POST" && path === "/login-member") return await handleLoginMember(req);
    if (req.method === "POST" && path === "/analyze-diet") {
      const session = await verifyToken(bearerOf(req));
      if (!session) return fail(401, "로그인이 필요합니다. 다시 로그인해 주세요.");
      return await handleAnalyzeDiet(req, session);
    }

    if (path === "/state" || path === "/action") {
      const token = bearerOf(req) || (req.method === "POST" ? String((await req.clone().json().catch(() => ({})))?.token || "") : "");
      const session = await verifyToken(token);
      if (!session) return fail(401, "세션이 만료되었거나 올바르지 않습니다. 다시 로그인해 주세요.");
      if (path === "/state") {
        if (req.method !== "GET") return fail(405, "GET만 지원합니다.");
        return await handleState(req, session);
      }
      if (req.method !== "POST") return fail(405, "POST만 지원합니다.");
      return await handleAction(req, session);
    }

    return fail(404, "없는 경로입니다: " + path);
  } catch (e) {
    return fail(500, "서버 오류: " + (e as Error).message);
  }
});
