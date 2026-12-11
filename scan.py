"""Finds finished videos in the project and lists them in data/board.json.

A video is any folder holding thumbnails/thumbnail-youtube-1280x720.png and an .mp4.
Folders inside australiaindepth/ belong to Straya In Depth, the rest to Explained By CEO.
Titles and captions come from the folder's post-copy.md. Ticks and to-dos are kept.
"""
import re
from pathlib import Path

from collect import HERE, load, save

PROJECT = HERE.parent
THUMB = Path("thumbnails/thumbnail-youtube-1280x720.png")
SKIP = {"dashboard", "tools", "brand", "marketing", "story-ideas"}
PLATFORM_WORDS = ["youtube", "shorts", "tiktok", "instagram", "facebook"]
LABEL = re.compile(r"^\*\*([^*]+?):?\*\*:?\s*(?:\([^)]*\))?\s*(.*)$")


def kit(path):
    """Splits post-copy.md into [{heading, platform, fields: [{label, text}]}]."""
    if not path.exists():
        return []
    sections = []
    for block in re.split(r"^## ", path.read_text(encoding="utf-8"), flags=re.M)[1:]:
        heading, _, body = block.partition("\n")
        heading = heading.strip()
        low = heading.lower()
        is_platform = any(word in low for word in PLATFORM_WORDS)
        fields = [{"label": "Caption" if is_platform else "Notes", "lines": []}]
        for line in body.splitlines():
            stripped = line.strip()
            if stripped == "---" or re.fullmatch(r"\*\(.*\)\*", stripped):
                continue
            found = LABEL.match(stripped)
            if found:
                label = re.sub(r"\s*\(.*\)\s*$", "", found.group(1)).strip().rstrip(":")
                fields.append({"label": label, "lines": [found.group(2)] if found.group(2) else []})
            else:
                fields[-1]["lines"].append(line)
        clean = [{"label": f["label"], "text": "\n".join(f["lines"]).strip()} for f in fields]
        clean = [f for f in clean if f["text"]]
        if clean:
            sections.append({"heading": heading, "platform": is_platform, "fields": clean})
    return sections


def length(folder):
    """Video length as m:ss, read from the end of the last subtitle."""
    for srt in sorted((folder / "captions").glob("*.srt")):
        times = re.findall(r"--> (\d\d):(\d\d):(\d\d)", srt.read_text(encoding="utf-8"))
        if times:
            hours, minutes, seconds = map(int, times[-1])
            return "%d:%02d" % (hours * 60 + minutes, seconds)
    return ""


def thumbnail(folder, video_id):
    target = HERE / "media" / (video_id + ".webp")
    source = folder / THUMB
    if not target.exists() or target.stat().st_mtime < source.stat().st_mtime:
        try:
            from PIL import Image
        except ImportError:
            return ""
        target.parent.mkdir(exist_ok=True)
        Image.open(source).convert("RGB").resize((480, 270), Image.LANCZOS).save(target, quality=86)
    return "media/" + target.name


def find():
    places = [(PROJECT, "ebc"), (PROJECT / "australiaindepth", "straya")]
    for base, brand in places:
        if not base.is_dir():
            continue
        for folder in sorted(base.iterdir()):
            if folder.is_dir() and folder.name not in SKIP and (folder / THUMB).exists() and any(folder.glob("*.mp4")):
                yield folder, brand


def run():
    board = load("board.json", {"videos": [], "posted": {}, "tasks": [], "deadlines": {}})
    videos = []
    for folder, brand in find():
        video_id = brand + "-" + re.sub(r"[^a-z0-9]+", "-", folder.name.lower())
        sections = kit(folder / "post-copy.md")
        title = next((f["text"].splitlines()[0] for s in sections if s["heading"].lower().startswith("youtube")
                      for f in s["fields"] if f["label"].lower().startswith("title")), "")
        videos.append({
            "id": video_id,
            "brand": brand,
            "title": title or folder.name.replace("-", " ").capitalize() + " video",
            "length": length(folder),
            "thumb": thumbnail(folder, video_id),
            "folder": folder.relative_to(PROJECT).as_posix(),
            "made": max(p.stat().st_mtime for p in folder.glob("*.mp4")),
            "kit": sections,
        })
    deadlines = board.get("deadlines", {})
    videos.sort(key=lambda v: (deadlines.get(v["id"], {}).get("date", "9999"), -v["made"]))
    board["videos"] = videos
    save("board.json", board)
    return board


if __name__ == "__main__":
    for video in run()["videos"]:
        print(video["brand"], video["length"], video["title"], "|", ", ".join(s["heading"] for s in video["kit"]))
