"""Collects public numbers for every account and adds today's snapshot to data/stats.json.

Runs two ways: from the dashboard's "Check numbers" button, and daily on GitHub Actions.
Uses only Python's standard library. Keys are optional and come from the environment or
from keys.env (which is never uploaded):

  YOUTUBE_API_KEY   subscriber and view totals (without it: video count from the public feed)
  META_TOKEN        Facebook Page and Instagram followers

Anything it can't read is left alone, so numbers typed in by hand are never wiped.
"""
import datetime
import json
import os
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"


def load(name, default):
    path = DATA / name
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def save(name, value):
    path = DATA / name
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, path)


def keys():
    found = {}
    path = HERE / "keys.env"
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                name, value = line.split("=", 1)
                if value.strip():
                    found[name.strip()] = value.strip()
    for name in ("YOUTUBE_API_KEY", "META_TOKEN"):
        if os.environ.get(name):
            found[name] = os.environ[name]
    return found


def fetch(url, headers=None):
    request = urllib.request.Request(url, headers={"User-Agent": "channel-dashboard/1.0", **(headers or {})})
    with urllib.request.urlopen(request, timeout=20) as response:
        return response.read()


def today():
    return datetime.date.today().isoformat()


def record(stats, account_id, by, **numbers):
    """Adds or updates today's row for one account. Unknown (None) values never overwrite."""
    numbers = {k: v for k, v in numbers.items() if v is not None}
    if not numbers:
        return
    for row in stats["snapshots"]:
        if row["account"] == account_id and row["date"] == today():
            row.update(numbers, by=by)
            return
    stats["snapshots"].append({"date": today(), "account": account_id, **numbers, "by": by})


def youtube(account, key):
    channel = urllib.parse.quote(account["channelId"])
    if key:
        url = ("https://www.googleapis.com/youtube/v3/channels?part=statistics&id=" + channel
               + "&key=" + urllib.parse.quote(key))
        items = json.loads(fetch(url)).get("items") or []
        if items:
            s = items[0]["statistics"]
            return {
                "followers": None if s.get("hiddenSubscriberCount") else int(s.get("subscriberCount", 0)),
                "videos": int(s.get("videoCount", 0)),
                "views": int(s.get("viewCount", 0)),
            }
    feed = ET.fromstring(fetch("https://www.youtube.com/feeds/videos.xml?channel_id=" + channel))
    return {"videos": len(feed.findall("{http://www.w3.org/2005/Atom}entry"))}


def meta(accounts, token):
    """Returns {account id: numbers} for Facebook Pages and their linked Instagram accounts."""
    fields = "name,username,followers_count,instagram_business_account{username,followers_count,media_count}"
    url = "https://graph.facebook.com/me/accounts?" + urllib.parse.urlencode({"fields": fields, "limit": 50})
    pages = json.loads(fetch(url, {"Authorization": "Bearer " + token})).get("data", [])
    out = {}
    for account in accounts:
        handle = account["handle"].lower()
        for page in pages:
            insta = page.get("instagram_business_account") or {}
            if account["platform"] == "facebook" and (page.get("username") or "").lower() == handle:
                out[account["id"]] = {"followers": page.get("followers_count")}
            if account["platform"] == "instagram" and (insta.get("username") or "").lower() == handle:
                out[account["id"]] = {"followers": insta.get("followers_count"), "videos": insta.get("media_count")}
    return out


def reason(error):
    """A short explanation that never includes the URL, because the URL can contain a key."""
    if isinstance(error, urllib.error.HTTPError):
        return "the site answered with error %d" % error.code
    if isinstance(error, (urllib.error.URLError, TimeoutError)):
        return "no connection"
    return type(error).__name__


def run():
    config, stats, found = load("config.json", {"accounts": []}), load("stats.json", {"snapshots": []}), keys()
    notes, updated = [], 0

    for account in config["accounts"]:
        if account["platform"] == "youtube" and account.get("channelId"):
            try:
                record(stats, account["id"], "auto", **youtube(account, found.get("YOUTUBE_API_KEY")))
                updated += 1
            except Exception as error:
                notes.append("YouTube (%s): %s" % (account["handle"], reason(error)))

    if found.get("META_TOKEN"):
        try:
            for account_id, numbers in meta(config["accounts"], found["META_TOKEN"]).items():
                record(stats, account_id, "auto", **numbers)
                updated += 1
        except Exception as error:
            notes.append("Facebook and Instagram: " + reason(error))

    stats["snapshots"].sort(key=lambda r: (r["date"], r["account"]))
    stats["checked"] = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
    save("stats.json", stats)
    return {"updated": updated, "notes": notes, "missingKeys": [k for k in ("YOUTUBE_API_KEY", "META_TOKEN") if k not in found]}


if __name__ == "__main__":
    result = run()
    print("Accounts updated:", result["updated"])
    for note in result["notes"]:
        print("Problem:", note)
