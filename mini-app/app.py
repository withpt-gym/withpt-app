"""위드PT 그룹수업 — 피클 미니앱용 보안 API 중계 서버.

피클 미니앱 화면은 바깥 네트워크로 직접 나갈 수 없어서,
이 백엔드가 Supabase Edge Function(withpt-api)을 그대로 중계한다.

* DB(public.withpt_store)는 anon/authenticated 접근이 모두 차단되어 있고,
  service_role 키는 Edge Function 안에만 있다. 이 파일에는 어떤 비밀 키도 없다.
* 로그인(/api/withpt/login-member, /api/withpt/login-admin)과 데이터(/api/withpt/state,
  /api/withpt/action) 요청을 그대로 함수로 넘기고, 응답도 그대로 돌려준다.
  세션 토큰은 브라우저(앱 화면)가 보관하고 매 요청에 Authorization 헤더로 실어 보낸다.
"""

import requests
from flask import Flask, Response, jsonify, request

FUNCTION_URL = "https://smufzhtclhakfoyafjnr.supabase.co/functions/v1/withpt-api"
TIMEOUT = 40

app = Flask(__name__)


@app.get("/api/load")
def load():
    """앱이 처음 열릴 때 부르는 경로. 화면은 이 값을 보고 중계 모드로 동작한다."""
    return jsonify(withptCloud=True, api=FUNCTION_URL)


@app.route("/api/withpt/<path:sub>", methods=["GET", "POST", "OPTIONS"])
def proxy(sub):
    if request.method == "OPTIONS":
        return Response("", 204)

    headers = {}
    auth = request.headers.get("Authorization")
    if auth:
        headers["Authorization"] = auth
    content_type = request.headers.get("Content-Type")
    if content_type:
        headers["Content-Type"] = content_type

    data = None
    if request.method == "POST":
        data = request.get_data()

    try:
        r = requests.request(
            request.method,
            FUNCTION_URL + "/" + sub,
            headers=headers,
            params=request.args,
            data=data,
            timeout=TIMEOUT,
        )
    except requests.RequestException as e:
        return jsonify(ok=False, error="상담 서버 연결 실패: {}".format(e.__class__.__name__)), 504

    return Response(
        r.content,
        status=r.status_code,
        content_type=r.headers.get("Content-Type", "application/json"),
    )


@app.route("/api/withpt/<path:sub>", methods=["DELETE", "PUT", "PATCH"])
def proxy_unsupported(sub):
    return jsonify(ok=False, error="지원하지 않는 메서드입니다."), 405
