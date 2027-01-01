"""Shared pieces of the Music page tools."""

import base64
import json
import re
import subprocess
import urllib.request
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent
DATA = SITE / "assets" / "music"
REPO = "SAM2WOW/SAM2WOW.github.io"
BROWSERS = ["chrome", "safari", "firefox", "edge", "brave"]


def signed_in_client(browser, account):
    from yt_dlp.cookies import extract_cookies_from_browser
    from ytmusicapi import YTMusic

    jar = extract_cookies_from_browser(browser)
    cookies = {c.name: c.value for c in jar if c.domain in (".youtube.com", "music.youtube.com")}
    if "__Secure-3PAPISID" not in cookies:
        raise SystemExit(f"{browser} is not signed in to YouTube. Open music.youtube.com there, sign in, and try again.")
    return YTMusic({
        "cookie": "; ".join(f"{k}={v}" for k, v in cookies.items()),
        "x-goog-authuser": str(account),
        "authorization": "SAPISIDHASH",  # marks this as browser sign-in; the library fills in the real value
        "origin": "https://music.youtube.com",
        "content-type": "application/json",
    })


def cover(thumbnails):
    """Google serves covers at any size, so keep only the part before the size."""
    if not thumbnails:
        return ""
    url = max(thumbnails, key=lambda t: t.get("width") or 0)["url"]
    if "googleusercontent" in url:
        return re.sub(r"=w\d+-h\d+.*$", "", url)
    # A plain YouTube video: its listed still is tiny, so look for a bigger one.
    video = re.search(r"i\.ytimg\.com/vi/([\w-]+)/", url)
    if not video:
        return url
    for size in ("maxresdefault", "hq720"):
        still = f"https://i.ytimg.com/vi/{video[1]}/{size}.jpg"
        try:
            with urllib.request.urlopen(urllib.request.Request(still, method="HEAD"), timeout=10):
                return still
        except OSError:
            continue
    return f"https://i.ytimg.com/vi/{video[1]}/hqdefault.jpg"


VIDEO_NOTE = r"(?:official\s*)?(?:music\s*|lyrics?\s*)?(?:video|mv|m/v|audio|visuali[sz]er)"


def tidy(title, artists):
    """'Artist - Song (Official Music Video)' -> 'Song', as on a real album."""
    name = re.sub(rf"\s*[(\[【]\s*{VIDEO_NOTE}\s*[)\]】]", "", title, flags=re.I)
    name = re.sub(r"\s*official\s*(?:music\s*|lyrics?\s*)?(?:video|mv|m/v|audio)\s*$", "", name, flags=re.I)
    for artist in artists:
        name = re.sub(rf"^{re.escape(artist)}\s*[-–—:]\s*", "", name, flags=re.I)
    # "Song (Artist in Japanese - Song)" says the song twice
    twice = re.match(r"(.+?)\s*[(（](.+)[)）]$", name)
    if twice and twice[1].lower() in twice[2].lower():
        name = twice[1]
    return name.strip() or title


def song(track):
    """One ytmusicapi track -> what the page needs, or None if it is unusable."""
    if not track.get("videoId") or not track.get("title"):
        return None
    # For plain videos the view count arrives dressed up as one more artist.
    artists = [
        a["name"]
        for a in track.get("artists") or []
        if a.get("name") and (a.get("id") or not re.fullmatch(r"[\d.,]+\s*[KMB]?\s+(?:views?|plays?)", a["name"], re.I))
    ]
    return {
        "id": track["videoId"],
        "title": tidy(track["title"], artists),
        "artist": ", ".join(artists),
        "art": cover(track.get("thumbnails") or track.get("thumbnail")),
    }


def save(name, data, publish):
    text = json.dumps(data, ensure_ascii=False, indent=1) + "\n"
    if not publish:
        DATA.mkdir(parents=True, exist_ok=True)
        (DATA / name).write_text(text, encoding="utf-8")
        print(f"Wrote assets/music/{name}")
        return
    # Commit this one file through GitHub, so a scheduled run never touches
    # whatever is checked out or half edited in the local folder.
    target = f"repos/{REPO}/contents/assets/music/{name}"
    found = subprocess.run(["gh", "api", target, "--jq", ".sha"], capture_output=True, text=True)
    body = {"message": f"Update {name} from YouTube Music", "content": base64.b64encode(text.encode()).decode()}
    if found.returncode == 0:
        body["sha"] = found.stdout.strip()
    elif "404" not in found.stderr:
        raise SystemExit(f"Could not reach GitHub: {found.stderr.strip()}")
    sent = subprocess.run(["gh", "api", "-X", "PUT", target, "--input", "-"], input=json.dumps(body), capture_output=True, text=True)
    if sent.returncode:
        raise SystemExit(f"Could not publish: {sent.stderr.strip()}")
    print(f"Published assets/music/{name}")
