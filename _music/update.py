# /// script
# requires-python = ">=3.10"
# dependencies = ["ytmusicapi>=1.12", "yt-dlp[default]"]
# ///
"""Put your recently played and liked YouTube Music songs on the Music page.

    uv run _music/update.py                 fetch once, save locally to look at
    uv run _music/update.py --publish       fetch once, commit to the live site
    uv run _music/update.py --weekly        do that by itself every Monday
    uv run _music/update.py --stop          stop the weekly run

It uses the YouTube sign-in already in your browser (Chrome unless you pass
--browser safari / firefox / edge / brave). The sign-in is read fresh on each run,
sent only to music.youtube.com, and never written to disk or to the site.
"""

import argparse
import os
import plistlib
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

from common import BROWSERS, save, signed_in_client, song

LABEL = "gay.arxu.music"
PLIST = Path.home() / "Library" / "LaunchAgents" / f"{LABEL}.plist"
LOG = Path.home() / "Library" / "Logs" / "arxu-music.log"
KEEP = 40


def newest(tracks):
    """Newest first, each song once, only what can still be played."""
    songs = {}
    for track in tracks:
        if len(songs) == KEEP:
            break
        if track.get("videoId") in songs or track.get("isAvailable") is False:
            continue
        item = song(track)
        if item:
            songs[item["id"]] = item
    return list(songs.values())


def liked_songs(client):
    """Your likes, or None when they cannot be read: then the page keeps the old ones."""
    try:
        return newest(client.get_liked_songs(KEEP)["tracks"])
    except Exception as error:
        print(f"Skipped your liked songs, YouTube Music did not return them ({type(error).__name__}: {str(error)[:120]})")
        return None


def schedule(browser, account):
    uv, gh = shutil.which("uv"), shutil.which("gh")
    if not uv or not gh:
        raise SystemExit("The weekly run needs both uv and gh installed.")
    PLIST.parent.mkdir(parents=True, exist_ok=True)
    PLIST.write_bytes(plistlib.dumps({
        "Label": LABEL,
        "ProgramArguments": [uv, "run", str(Path(__file__).resolve()), "--publish", "--browser", browser, "--account", str(account)],
        "EnvironmentVariables": {"PATH": os.pathsep.join(dict.fromkeys([str(Path(uv).parent), str(Path(gh).parent), "/usr/bin", "/bin"]))},
        # Monday 10:00. If the Mac is asleep then, macOS runs it on wake.
        "StartCalendarInterval": {"Weekday": 1, "Hour": 10, "Minute": 0},
        "StandardOutPath": str(LOG),
        "StandardErrorPath": str(LOG),
    }))
    domain = f"gui/{os.getuid()}"
    subprocess.run(["launchctl", "bootout", f"{domain}/{LABEL}"], capture_output=True)
    subprocess.run(["launchctl", "bootstrap", domain, str(PLIST)], check=True)
    print(f"The Music page now updates every Monday at 10:00. Log: {LOG}")


def stop():
    subprocess.run(["launchctl", "bootout", f"gui/{os.getuid()}/{LABEL}"], capture_output=True)
    PLIST.unlink(missing_ok=True)
    print("Stopped the weekly update.")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--browser", default="chrome", choices=BROWSERS)
    parser.add_argument("--account", type=int, default=0, help="which signed-in Google account, counting from 0")
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--publish", action="store_true", help="commit to the live site instead of saving locally")
    action.add_argument("--weekly", action="store_true", help="publish now, then every Monday")
    action.add_argument("--stop", action="store_true", help="stop the weekly run")
    args = parser.parse_args()
    if args.stop:
        return stop()

    from ytmusicapi.exceptions import YTMusicError

    client = signed_in_client(args.browser, args.account)
    try:
        songs = newest(client.get_history())
    except (YTMusicError, KeyError) as error:
        raise SystemExit(f"YouTube Music did not return your history ({error or 'signed out'}). "
                         f"Open music.youtube.com/history in {args.browser}, check it shows songs, and try again.")
    if not songs:
        raise SystemExit("Your YouTube Music history is empty, so nothing was changed.")
    liked = liked_songs(client)
    updated = datetime.now(timezone.utc).isoformat(timespec="seconds")
    print(f"{len(songs)} recent songs, latest: {songs[0]['title']} by {songs[0]['artist']}")
    save("recent.json", {"updated": updated, "songs": songs}, args.publish or args.weekly)
    if liked:
        print(f"{len(liked)} liked songs, latest: {liked[0]['title']} by {liked[0]['artist']}")
        save("liked.json", {"updated": updated, "songs": liked}, args.publish or args.weekly)
    if args.weekly:
        schedule(args.browser, args.account)


if __name__ == "__main__":
    sys.exit(main())
