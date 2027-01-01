#!/usr/bin/env python3
"""
Headless local ecosystem sync & vector job drainer for Curio.
Executed by LaunchAgent (/usr/bin/python3 -I, stdlib only, zero external deps).
Authenticates with X-Curio-Sync-Secret and reports health via heartbeat.sh.
Never logs secrets or cookies.
"""

import json
import os
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

CURIO_BASE_URL = os.environ.get("CURIO_BASE_URL", "http://127.0.0.1:3000/curio").rstrip("/")
SYNC_SECRET_PATH = Path(
    os.environ.get(
        "CURIO_SYNC_SECRET_PATH",
        str(Path.home() / "dockermounts/curio/.sync-secret"),
    )
)
LETTERBOXD_ENV_PATH = Path(
    os.environ.get(
        "LETTERBOXD_ENV_PATH",
        str(Path.home() / "Utilities/secrets/letterboxd.env"),
    )
)
HEARTBEAT_SCRIPT = Path.home() / "Git/mini/Utilities/homepage/heartbeat.sh"
HEARTBEAT_NAME = "curio-goodreads-sync"


def load_env_file(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.is_file():
        return values
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        val = val.strip().strip('"').strip("'")
        values[key.strip()] = val
    return values


def resolve_sync_secret() -> str:
    env_secret = os.environ.get("CURIO_SYNC_SECRET", "").strip()
    if env_secret:
        return env_secret
    if SYNC_SECRET_PATH.is_file():
        return SYNC_SECRET_PATH.read_text(encoding="utf-8").strip()
    return ""


def emit_heartbeat(status: str, message: str = "") -> None:
    if HEARTBEAT_SCRIPT.is_file() and os.access(HEARTBEAT_SCRIPT, os.X_OK):
        cmd = [str(HEARTBEAT_SCRIPT), HEARTBEAT_NAME, status]
        if message:
            cmd.append(message[:160])
        try:
            subprocess.run(
                cmd,
                check=False,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=10,
            )
        except Exception:
            pass


def post_sync(
    endpoint: str,
    payload: dict,
    sync_secret: str,
    timeout_s: int = 60,
) -> tuple[int, dict]:
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    req = urllib.request.Request(
        f"{CURIO_BASE_URL}{endpoint}",
        data=json.dumps(payload).encode("utf-8"),
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            "X-Curio-Sync-Secret": sync_secret,
        },
    )
    try:
        with opener.open(req, timeout=timeout_s) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return resp.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as err:
        raw_err = err.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(raw_err)
        except Exception:
            parsed = {"error": raw_err[:200]}
        return err.code, parsed


def main() -> int:
    ts = datetime.now(timezone.utc).isoformat()
    sync_secret = resolve_sync_secret()
    if not sync_secret:
        print(
            f"[{ts}] Sync secret not initialized at {SYNC_SECRET_PATH}; skipping.",
            file=sys.stderr,
        )
        emit_heartbeat("fail", "missing sync secret")
        return 1

    lb_env = load_env_file(LETTERBOXD_ENV_PATH)
    lb_payload: dict[str, str] = {}
    if lb_env.get("LETTERBOXD_USERNAME"):
        lb_payload["username"] = lb_env["LETTERBOXD_USERNAME"]

    steps: list[tuple[str, str, dict, int, bool]] = [
        ("closet", "/api/v1/sync/closet", {}, 45, False),
        ("purchase-hub", "/api/v1/sync/purchase-hub", {}, 60, False),
        ("chef", "/api/v1/sync/chef", {}, 45, True),  # Chef container may sleep when idle
        ("letterboxd", "/api/v1/cinema/letterboxd-sync", lb_payload, 45, False),
        ("instagram-topics", "/api/v1/sync/instagram/organize", {}, 60, False),
        ("jobs-drain", "/api/v1/system/jobs/drain", {"drainAll": True, "maxJobs": 256}, 120, False),
    ]

    failures: list[str] = []
    summaries: list[str] = []

    for label, endpoint, payload, timeout_s, soft_offline_ok in steps:
        try:
            code, body = post_sync(endpoint, payload, sync_secret, timeout_s=timeout_s)
            if code == 200:
                if label == "jobs-drain":
                    done = body.get("completed", 0)
                    rem = body.get("remainingQueued", 0)
                    summaries.append(f"drain={done}(rem={rem})")
                else:
                    created = body.get("created", body.get("createdSaves", body.get("ensured", 0)))
                    updated = body.get("updated", body.get("updatedSaves", 0))
                    summaries.append(f"{label}=+{created}/~{updated}")
                print(f"[{ts}] {label}: ok")
            elif soft_offline_ok and code == 503:
                print(f"[{ts}] {label}: sleeping/unavailable (HTTP 503), continuing.")
            else:
                err_msg = str(body.get("error", "unknown"))[:120]
                print(f"[{ts}] {label}: HTTP {code} ({err_msg})", file=sys.stderr)
                failures.append(f"{label}:{code}")
        except Exception as exc:
            if soft_offline_ok:
                print(f"[{ts}] {label}: offline ({exc}), continuing.")
            else:
                print(f"[{ts}] {label}: error ({exc})", file=sys.stderr)
                failures.append(label)

    summary_str = ", ".join(summaries)
    if failures:
        emit_heartbeat("fail", f"failed: {','.join(failures)} | {summary_str}")
        return 1

    emit_heartbeat("ok", summary_str)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
