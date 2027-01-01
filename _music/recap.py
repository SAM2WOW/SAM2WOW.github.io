# /// script
# requires-python = ">=3.10"
# dependencies = ["ytmusicapi>=1.12", "yt-dlp[default]"]
# ///
"""Put your year recap on the Music page.

    uv run _music/recap.py                          find your YouTube Music Recap playlist
    uv run _music/recap.py "https://music.youtube.com/playlist?list=LRYR..."
    uv run _music/recap.py ~/Downloads/takeout-....zip

Add --publish to commit it to the live site instead of saving it locally, and
--year for another year.

The Recap playlist has your top songs in order, but no play counts. Without a
link it is looked up with the YouTube sign-in in your browser, like update.py.

For play counts, use a Google Takeout export: at takeout.google.com choose only
"YouTube and YouTube Music", then only "history", and set the history format to
JSON (it is HTML by default).
"""

import argparse
import json
import re
import sys
import zipfile
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from common import BROWSERS, cover, save, signed_in_client, song

TOP_SONGS = 10
TOP_ARTISTS = 6


def read_entries(source):
    """Find the watch history by its content; its file name is translated."""
    if source.is_dir():
        files = ((p.name, p.read_bytes()) for p in source.rglob("*.json"))
    elif source.suffix == ".zip":
        archive = zipfile.ZipFile(source)
        files = ((n, archive.read(n)) for n in archive.namelist() if n.endswith(".json"))
    else:
        files = [(source.name, source.read_bytes())]
    for _, raw in files:
        try:
            data = json.loads(raw)
        except ValueError:
            continue
        if isinstance(data, list) and any(isinstance(e, dict) and e.get("header") == "YouTube Music" for e in data):
            return data
    raise SystemExit("No YouTube Music history found in there. Check that the export's history format was JSON, not HTML.")


def plays_in(entries, year):
    """Every YouTube Music play of that year as (video id, artist channel, artist name)."""
    for entry in entries:
        if entry.get("header") != "YouTube Music" or not entry.get("time"):
            continue
        if datetime.fromisoformat(entry["time"].replace("Z", "+00:00")).astimezone().year != year:
            continue
        video = parse_qs(urlsplit(entry.get("titleUrl", "")).query).get("v", [""])[0]
        by = (entry.get("subtitles") or [{}])[0]
        if video:
            yield video, re.sub(r" - Topic$", "", by.get("name", ""))


# Where YouTube Music may show a Recap: its own page, then the home page and the library.
RECAP_PAGES = ["FEmusic_listening_review", "FEmusic_home", "FEmusic_library_landing", "FEmusic_liked_playlists"]


def words_on(node):
    """The text a page shows, for saying what was there when no Recap was."""
    if isinstance(node, list):
        for child in node:
            yield from words_on(child)
    elif isinstance(node, dict):
        runs = node.get("runs")
        if isinstance(runs, list):
            yield "".join(run.get("text", "") for run in runs if isinstance(run, dict)).strip()
        elif isinstance(node.get("simpleText"), str):
            yield node["simpleText"].strip()
        for key, child in node.items():
            if key not in ("runs", "responseContext", "menu"):
                yield from words_on(child)


def find_recap(client, year):
    """The id of the yearly Recap playlist, and what was seen on the way.

    YouTube gives all yearly Recaps an LRYR id, so look for those in the raw
    pages: the Recap cards have a layout of their own that ytmusicapi skips.
    """
    seen, titles = [], {}
    for page in RECAP_PAGES:
        try:
            reply = client._send_request("browse", {"browseId": page})
        except Exception as error:
            seen.append(f"{page}: {type(error).__name__}: {error}")
            continue
        for playlist in dict.fromkeys(re.findall(r"LRYR[\w-]+", json.dumps(reply))):
            if playlist not in titles:
                try:
                    titles[playlist] = client.get_playlist(playlist, limit=1).get("title") or ""
                except Exception as error:
                    titles[playlist] = f"could not be opened ({type(error).__name__})"
            if str(year) in titles[playlist]:
                return playlist, seen
        words = [w for w in dict.fromkeys(words_on(reply)) if w]
        if page == RECAP_PAGES[0]:
            seen.append(f"The Recap page says: {' / '.join(words)[:400] or '(nothing)'}")
        else:
            about = [w for w in words if "recap" in w.casefold() or "回顾" in w or "回顧" in w]
            seen.append(f"{page}: {' / '.join(about)[:200] or 'no mention of a Recap'}")
    if titles:
        seen.append("Other yearly Recaps found: " + ", ".join(titles.values()))
    return None, seen


def from_playlist(client, playlist, year):
    found = client.get_playlist(playlist, limit=None)
    named = re.search(r"20\d\d", found.get("title") or "")
    tracks = [(song(t), (t.get("artists") or [{}])[0]) for t in found["tracks"]]
    tracks = [(item, lead) for item, lead in tracks if item]
    if not tracks:
        raise SystemExit("That playlist has no songs in it.")
    # No counts here, so an artist ranks by how many of the top songs are theirs,
    # and between equals by their highest song.
    tally, first = Counter(), {}
    for _, lead in tracks:
        if lead.get("name"):
            tally[lead["name"]] += 1
            first.setdefault(lead["name"], lead.get("id"))

    def portrait(name):
        try:
            return {"name": name, "art": cover(client.get_artist(first[name])["thumbnails"])}
        except Exception:
            return {"name": name, "art": ""}

    with ThreadPoolExecutor(6) as pool:
        artists = list(pool.map(portrait, [name for name, _ in tally.most_common(TOP_ARTISTS)]))
    return {"year": int(named[0]) if named else year, "songs": [item for item, _ in tracks[:TOP_SONGS]], "artists": artists}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("source", nargs="?", help="a Recap playlist link, or a Takeout zip, folder or history JSON")
    parser.add_argument("--year", type=int, default=2026)
    parser.add_argument("--publish", action="store_true", help="commit to the live site instead of saving locally")
    parser.add_argument("--browser", default="chrome", choices=BROWSERS)
    parser.add_argument("--account", type=int, default=0, help="which signed-in Google account, counting from 0")
    args = parser.parse_args()

    if args.source and not args.source.startswith(("http", "LRYR")):
        recap = from_takeout(Path(args.source).expanduser(), args.year)
    else:
        from ytmusicapi import YTMusic
        from ytmusicapi.exceptions import YTMusicError

        try:
            if args.source:
                client = YTMusic()
                playlist = parse_qs(urlsplit(args.source).query).get("list", [args.source])[0]
            else:
                client = signed_in_client(args.browser, args.account)
                playlist, seen = find_recap(client, args.year)
                if not playlist:
                    raise SystemExit("\n".join([
                        f"No {args.year} Recap playlist on your Recap page, home page or library.", *(f"  {line}" for line in seen),
                        "Open your Recap in YouTube Music, copy the link of its playlist, and run this again with the link.",
                    ]))
            recap = from_playlist(client, playlist, args.year)
        except (YTMusicError, KeyError) as error:
            raise SystemExit(f"YouTube Music did not return that playlist ({error or 'signed out'}).")

    plays = f": {recap['plays']} plays of {recap['different']} songs" if "plays" in recap else ""
    print(f"{recap['year']}{plays}")
    for place, item in enumerate(recap["songs"], 1):
        print(f"{place:>3}. {item['title']} by {item['artist']}" + (f" ({item['plays']})" if "plays" in item else ""))
    save("recap.json", recap, args.publish)


def from_takeout(source, year):
    plays = list(plays_in(read_entries(source), year))
    if not plays:
        raise SystemExit(f"That export has no YouTube Music plays in {year}.")

    from ytmusicapi import YTMusic

    client = YTMusic()
    by_video = Counter(video for video, _ in plays)

    def look_up(video):
        try:
            tracks = client.get_watch_playlist(video, limit=1)["tracks"]
            track = next((t for t in tracks if t.get("videoId") == video), None)
            return video, track and song(track), track and (track.get("artists") or [{}])[0].get("id")
        except Exception:  # removed or private since; it just cannot be shown
            return video, None, None

    # A song and its music video are separate ids, so look up more than we
    # need and add together the ones with the same title and artist.
    with ThreadPoolExecutor(6) as pool:
        found = list(pool.map(look_up, [v for v, _ in by_video.most_common(TOP_SONGS * 4)]))
    merged, channel = {}, {}
    for video, item, artist_id in found:
        if not item:
            continue
        lead = item["artist"].split(", ")[0]
        if artist_id:
            channel.setdefault(lead.casefold(), artist_id)
        key = (item["title"].casefold(), lead.casefold())
        if key in merged:
            merged[key]["plays"] += by_video[video]
        else:
            merged[key] = {**item, "plays": by_video[video]}
    songs = sorted(merged.values(), key=lambda s: -s["plays"])[:TOP_SONGS]

    names = defaultdict(Counter)
    for _, name in plays:
        if name:
            names[name.casefold()][name] += 1
    ranked = sorted(names.items(), key=lambda kv: -kv[1].total())

    def portrait(entry):
        key, spellings = entry
        name = spellings.most_common(1)[0][0]
        try:
            artist_id = channel.get(key)
            if not artist_id:
                hit = client.search(name, filter="artists", limit=1)[0]
                artist_id = hit["browseId"] if hit.get("artist", "").casefold() == key else None
            art = cover(client.get_artist(artist_id)["thumbnails"]) if artist_id else ""
        except Exception:
            art = ""
        return {"name": name, "plays": spellings.total(), "art": art}

    with ThreadPoolExecutor(6) as pool:
        artists = list(pool.map(portrait, ranked[:TOP_ARTISTS]))

    return {
        "year": year, "plays": len(plays), "different": len(by_video), "artistCount": len(names),
        "songs": songs, "artists": artists,
    }


if __name__ == "__main__":
    sys.exit(main())
