"""Sends the public files to GitHub, which then rebuilds the web page.

GitHub also saves numbers each morning, so both sets are combined first and nothing is lost.
"""
import json
import os
import subprocess

import collect

HERE = collect.HERE


def git(*args):
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0"}
    done = subprocess.run(["git", *args], cwd=HERE, env=env, capture_output=True, text=True, encoding="utf-8", timeout=150)
    if done.returncode:
        raise RuntimeError(args[0])
    return done.stdout.strip()


def ready():
    try:
        return (HERE / ".git").exists() and bool(git("remote"))
    except (RuntimeError, OSError, subprocess.TimeoutExpired):
        return False


def combine(local, online):
    rows = {}
    for row in online.get("snapshots", []) + local.get("snapshots", []):  # this computer's numbers win
        key = (row["date"], row["account"])
        rows[key] = {**rows.get(key, {}), **row}
    checked = max(local.get("checked", ""), online.get("checked", ""))
    return {"snapshots": [rows[k] for k in sorted(rows)], "checked": checked}


def run():
    git("fetch", "origin", "main")
    online = json.loads(git("show", "origin/main:data/stats.json"))
    collect.save("stats.json", combine(collect.load("stats.json", {}), online))
    git("reset", "--soft", "origin/main")  # keeps every file here as it is
    git("add", "-A")
    if not git("status", "--porcelain"):
        return {"sent": False}
    git("commit", "-m", "Update dashboard")
    git("push", "origin", "HEAD:main")
    return {"sent": True}
