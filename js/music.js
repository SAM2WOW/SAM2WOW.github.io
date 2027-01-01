/*
  The Music page: fills the hub from the files that _music/update.py and
  _music/recap.py write, pans it sideways, and plays songs through YouTube.
*/

const $ = (name) => document.querySelector(`[data-${name}]`);
const root = document.documentElement;
const hub = $("hub");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const phone = matchMedia("(max-width: 760px), (max-aspect-ratio: 1)");
const ARX = (window.ARX = window.ARX || {});

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/* Data -------------------------------------------------------------------- */

const readJson = async (url) => {
  const response = await fetch(url, { cache: "no-cache" });
  return response.ok ? response.json() : null;
};

// /music.html?sample shows invented plays while working on the page. The file
// lives in _music/, which GitHub Pages does not publish.
const load = async () => {
  if (new URLSearchParams(location.search).has("sample")) {
    const sample = await readJson("/_music/sample.json");
    if (sample) return [sample.recent, sample.liked, sample.recap];
  }
  return Promise.all(["recent", "liked", "recap"].map((name) => readJson(`/assets/music/${name}.json`).catch(() => null)));
};

/* Covers ------------------------------------------------------------------- */

const coverUrl = (art, size) => (/googleusercontent/.test(art) ? `${art}=w${size}-h${size}-l90-rj` : art);

// Cover, else the video's own thumbnail, else onMissing.
const cover = ({ art, id }, size, onMissing = () => {}) => {
  const image = new Image();
  const sources = [art && coverUrl(art, size), id && `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`].filter(Boolean);
  const attempt = () => {
    const source = sources.shift();
    if (source) image.src = source;
    else {
      image.remove();
      onMissing();
    }
  };
  image.alt = "";
  image.decoding = "async";
  image.referrerPolicy = "no-referrer";
  image.addEventListener("error", attempt);
  attempt();
  return image;
};

/* Last played --------------------------------------------------------------- */

let shown = null;
const nowArt = $("now-art");

// As large as the name allows: its longest word fits the width and all of it
// fits the height. CJK letters are about twice as wide and can break anywhere.
const fit = (title) => {
  const wide = (text) => [...text].reduce((sum, letter) => sum + (letter > "\u2e7f" ? 1.9 : 1), 0) * 0.53;
  const longest = Math.max(...title.split(/[\s\u2e80-\uffff]+/).map(wide), 1);
  const [width, area] = phone.matches ? [62, 620] : [36, 300]; // in vw
  return `${Math.min(width / longest, Math.sqrt(area / wide(title))).toFixed(2)}vw`;
};

const show = (song, animate = false) => {
  shown = song;
  const words = $("now-words");
  const title = $("now-title");
  const link = el("a", "", song.title);
  link.href = `https://music.youtube.com/watch?v=${encodeURIComponent(song.id)}`;
  link.target = "_blank";
  link.rel = "noopener";
  title.replaceChildren(link);
  title.style.setProperty("--fit", fit(song.title));
  $("now-artist").textContent = song.artist;
  $("now-play").hidden = false;
  if (song.art) {
    nowArt.src = coverUrl(song.art, 1080);
    nowArt.hidden = false;
  } else nowArt.hidden = true;
  if (animate && !calm.matches) {
    // title first, artist a beat behind
    [...words.children].forEach((line, i) =>
      line.animate([{ opacity: 0, translate: "120px 0" }, { opacity: 1, translate: "0 0" }], {
        duration: 600,
        delay: i * 70,
        easing: "cubic-bezier(0.1, 0.9, 0.2, 1)",
        fill: "backwards",
      })
    );
    nowArt.animate([{ opacity: 0 }, { opacity: 0.85 }], { duration: 500, easing: "ease-out" });
  }
};

/* Tiles -------------------------------------------------------------------- */

const FLATS = ["var(--pink)", "var(--deep)", "#c40068"];

const words = (song, className) => {
  const box = el("span", className);
  box.append(el("b", "", song.title), el("i", "", song.artist));
  return box;
};

const tile = (song, kind, size, onPlay) => {
  const button = el("button", `tile tile--${kind}`);
  const door = el("span", "door");
  button.type = "button";
  button.dataset.door = "";
  button.setAttribute("aria-label", `Play ${song.title} by ${song.artist}`);
  const body = el("span", "tile__body");
  const front = el("span", "tile__front");
  front.dataset.letter = [...song.title][0];
  front.append(cover(song, size, () => front.classList.add("is-blank")));
  body.append(front);
  if (kind === "wide" || kind === "best") front.append(words(song, "tile__label"));
  else body.append(kind === "pixel" ? el("span", "tile__back") : words(song, "tile__back"));
  door.append(body);
  button.append(door);
  button.addEventListener("click", onPlay);
  return button;
};

// Each block is 2 columns by 3 rows: [kind, column, row]
const BLOCKS = [
  [["large", 1, 1], ["wide", 1, 3]],
  [["small", 1, 1], ["small", 2, 1], ["wide", 1, 2], ["small", 1, 3], ["small", 2, 3]],
  [["wide", 1, 1], ["large", 1, 2]],
  [["small", 1, 1], ["small", 2, 1], ["small", 1, 2], ["small", 2, 2], ["wide", 1, 3]],
];

// The newest song already fills the first screen, so the wall starts after it.
const fillRecent = (songs) => {
  const cells = BLOCKS.flatMap((block, b) => block.map(([kind, c, r]) => ({ kind, b, c, r })));
  const shownSongs = songs.slice(1, cells.length + 1);
  $("tiles").replaceChildren(
    ...shownSongs.map((song, i) => {
      const { kind, b, c, r } = cells[i];
      const node = tile(song, kind, kind === "large" ? 720 : 360, () => play(songs, i + 1));
      for (const [key, value] of Object.entries({ "--b": b, "--c": c, "--r": r, "--flat": FLATS[i % 3] })) node.style.setProperty(key, value);
      return node;
    })
  );
  $("recent").hidden = false;
};

// Liked songs are the pixels of a heart, newest first. One of them is always
// turned over to its play sign, and its name stands beside the heart.
const HEART = [".xx.xx.", "xxxxxxx", "xxxxxxx", ".xxxxx.", "..xxx..", "...x..."];

const fillLiked = (songs) => {
  const heart = $("heart");
  const label = $("liked-name");
  const cells = HEART.flatMap((row, r) => [...row].flatMap((pixel, c) => (pixel === "x" ? [{ r: r + 1, c: c + 1 }] : [])));
  let named = -1;
  const nodes = cells.map(({ r, c }, i) => {
    const song = songs[i];
    let node;
    if (song) {
      node = tile(song, "pixel", 300, () => play(songs, i));
      for (const type of ["pointerenter", "focus"]) node.addEventListener(type, () => name(i));
    } else {
      // too few likes yet: the heart is still whole
      node = el("span", "tile tile--pixel");
      node.dataset.door = "";
      node.append(el("span", "door"));
    }
    for (const [key, value] of Object.entries({ "--c": c, "--r": r, "--flat": FLATS[(r + c) % 3] })) node.style.setProperty(key, value);
    return node;
  });
  const name = (i) => {
    if (i === named) return;
    nodes[named]?.classList.remove("is-flipped");
    nodes[i].classList.add("is-flipped");
    const first = named < 0;
    named = i;
    [songs[i].title, songs[i].artist].forEach((text, line) => {
      label.children[line].textContent = text;
      if (first || calm.matches) return;
      label.children[line].animate([{ opacity: 0, translate: "48px 0" }, { opacity: 1, translate: "0 0" }], {
        duration: 450,
        delay: line * 60,
        easing: "cubic-bezier(0.1, 0.9, 0.2, 1)",
        fill: "backwards",
      });
    });
  };
  heart.replaceChildren(...nodes);
  name(0);
  $("liked").hidden = false;

  const filled = Math.min(songs.length, cells.length);
  if (calm.matches || filled < 2) return;
  setInterval(() => {
    const box = heart.getBoundingClientRect();
    if (document.hidden || box.right < 0 || box.left > innerWidth || heart.matches(":hover, :focus-within")) return;
    name((named + 1 + ((Math.random() * (filled - 1)) | 0)) % filled);
  }, 3600);
};

const hinged = (text) => {
  const box = el("span");
  box.dataset.door = "";
  box.append(el("span", "hinge", text));
  return box;
};

const fillYear = (recap) => {
  const [first, ...rest] = recap.songs;
  const songs = recap.songs;
  $("year").dataset.name = recap.year;
  $("year-number").setAttribute("aria-label", recap.year);
  $("year-number").replaceChildren(...[...String(recap.year)].map((digit) => hinged(digit)));
  $("year-facts").replaceChildren(
    ...[[recap.plays, "plays"], [recap.different, "songs"], [recap.artistCount, "artists"]].filter(([count]) => count).map(([count, name]) => {
      const fact = hinged(name);
      fact.firstChild.prepend(el("b", "", count.toLocaleString("en-US")));
      return fact;
    })
  );
  const best = el("div", "best");
  const bestTile = tile(first, "best", 900, () => play(songs, 0));
  if (first.plays) bestTile.querySelector("i").textContent = `${first.artist}, ${first.plays} plays`;
  best.append(bestTile);
  $("year-best").replaceChildren(best);
  $("year-rest").replaceChildren(
    ...rest.map((song, i) => {
      const item = el("li");
      item.dataset.door = "";
      const line = el("button", "line hinge");
      line.type = "button";
      line.setAttribute("aria-label", `Play number ${i + 2}, ${song.title} by ${song.artist}${song.plays ? `, ${song.plays} plays` : ""}`);
      const text = el("span");
      text.append(el("b", "", song.title), el("i", "", song.artist));
      line.append(el("span", "line__place", i + 2), cover(song, 180), text, el("span", "line__plays", song.plays ?? ""));
      line.addEventListener("click", () => play(songs, i + 1));
      item.append(line);
      return item;
    })
  );
  $("year").hidden = false;

  if (!recap.artists?.length) return;
  $("faces").replaceChildren(
    ...recap.artists.map((artist) => {
      const face = el("a", "face");
      const door = el("span", "door");
      const card = el("span", "face__card");
      face.dataset.door = "";
      face.href = `https://music.youtube.com/search?q=${encodeURIComponent(artist.name)}`;
      face.target = "_blank";
      face.rel = "noopener";
      if (artist.art) card.append(cover(artist, 540));
      card.append(el("b", "", artist.name));
      door.append(card);
      face.append(door);
      return face;
    })
  );
  $("artists").hidden = false;
};

// Live tiles: now and then one turns over to say what it is.
const liveTiles = () => {
  if (calm.matches) return;
  let last = null;
  setInterval(() => {
    if (document.hidden) return;
    last?.classList.remove("is-flipped");
    const inView = [...document.querySelectorAll(".tiles .tile:not(.tile--wide)")].filter((node) => {
      const box = node.getBoundingClientRect();
      return node !== last && box.right > 0 && box.left < innerWidth && box.top < innerHeight && box.bottom > 0;
    });
    last = inView[(Math.random() * inView.length) | 0] || null;
    last?.classList.add("is-flipped");
  }, 3200);
};

// A pressed tile leans toward the finger.
document.addEventListener("pointerdown", (event) => {
  const node = event.target.closest?.(".tile");
  if (!node || calm.matches) return;
  const box = node.getBoundingClientRect();
  const lean = 14 * Math.min(1, 200 / box.width);
  node.style.setProperty("--ty", `${(((event.clientX - box.left) / box.width) * 2 - 1) * lean}deg`);
  node.style.setProperty("--tx", `${(1 - ((event.clientY - box.top) / box.height) * 2) * lean}deg`);
  node.classList.add("is-pressed");
  const release = () => {
    node.classList.remove("is-pressed");
    node.style.removeProperty("--tx");
    node.style.removeProperty("--ty");
    for (const type of ["pointerup", "pointercancel"]) removeEventListener(type, release);
  };
  for (const type of ["pointerup", "pointercancel"]) addEventListener(type, release);
});

/* Player -------------------------------------------------------------------- */

const panel = $("player");
const playButton = $("now-play");
let queue = [];
let at = 0;
let misses = 0;
let player = null; // promise of the YouTube player, made on the first play

const setPlaying = (on) => {
  ARX.playing = on;
  root.classList.toggle("is-sounding", on);
  playButton.classList.toggle("is-playing", on);
  playButton.setAttribute("aria-label", on ? "Pause" : "Play");
};

const makePlayer = () =>
  new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => {
      const made = new YT.Player($("player-video"), {
        host: "https://www.youtube-nocookie.com",
        playerVars: { autoplay: 1, playsinline: 1, rel: 0 },
        events: {
          onReady: () => resolve(made),
          onStateChange: ({ data }) => {
            if (data === YT.PlayerState.PLAYING) misses = 0;
            setPlaying(data === YT.PlayerState.PLAYING || data === YT.PlayerState.BUFFERING);
            if (data === YT.PlayerState.ENDED) next();
          },
          // some songs may not be embedded: move on to one that can
          onError: () => (++misses < queue.length ? next() : stop()),
        },
      });
    };
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.onerror = reject;
    document.head.append(script);
  });

const playCurrent = async () => {
  const song = queue[at];
  if (song !== shown) show(song, true);
  panel.hidden = false;
  root.classList.add("is-playing-video");
  player ||= makePlayer();
  try {
    (await player).loadVideoById(song.id);
  } catch {
    // YouTube is blocked here, so hand over to its own page instead
    player = null;
    stop();
    open(`https://music.youtube.com/watch?v=${encodeURIComponent(song.id)}`, "_blank", "noopener");
  }
};

const play = (songs, index) => {
  queue = songs;
  at = index;
  misses = 0;
  playCurrent();
};

const next = () => {
  at = (at + 1) % queue.length;
  playCurrent();
};

const stop = async () => {
  panel.hidden = true;
  root.classList.remove("is-playing-video");
  setPlaying(false);
  (await player)?.stopVideo();
};

$("player-close").addEventListener("click", stop);

/* Panning ------------------------------------------------------------------- */

let goal = 0;
let moving = false;
let pace = 0.17; // share of the remaining way covered per frame

const end = () => hub.scrollWidth - hub.clientWidth;

const glide = () => {
  if (!moving) return;
  const gap = goal - hub.scrollLeft;
  if (Math.abs(gap) < 1) {
    moving = false;
    return;
  }
  // whole pixels only, or scrollLeft rounds the last steps away
  hub.scrollLeft += Math.sign(gap) * Math.max(1, Math.abs(gap) * pace);
  requestAnimationFrame(glide);
};

const panTo = (x, speed = 0.17) => {
  goal = Math.max(0, Math.min(end(), x));
  pace = speed;
  if (calm.matches) hub.scrollLeft = goal;
  else if (!moving) {
    moving = true;
    requestAnimationFrame(glide);
  }
};

// As on the Windows 8 start screen, an ordinary mouse wheel pans sideways.
hub.addEventListener(
  "wheel",
  (event) => {
    if (phone.matches || event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) {
      moving = false;
      return;
    }
    event.preventDefault();
    const step = event.deltaMode === 1 ? event.deltaY * 32 : event.deltaY;
    panTo((moving ? goal : hub.scrollLeft) + step * 1.4);
  },
  { passive: false }
);

addEventListener("keydown", (event) => {
  const way = { ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1 }[event.key];
  if (!way || event.metaKey || event.ctrlKey || event.altKey) return;
  event.preventDefault();
  if (phone.matches) return hub.scrollBy({ left: way * hub.clientWidth, behavior: "smooth" });
  panTo((moving ? goal : hub.scrollLeft) + way * hub.clientWidth * (event.key.startsWith("Page") ? 0.8 : 0.3));
});

// A mouse can also grab the page and throw it. Fingers already can.
hub.addEventListener("dragstart", (event) => event.preventDefault());
hub.addEventListener("pointerdown", (event) => {
  if (event.pointerType !== "mouse" || event.button || phone.matches) return;
  const from = event.clientX;
  const start = hub.scrollLeft;
  let last = from;
  let when = event.timeStamp;
  let speed = 0;
  let dragging = false;
  const move = (now) => {
    if (!dragging && Math.abs(now.clientX - from) < 7) return;
    if (!dragging) {
      dragging = true;
      moving = false;
      hub.classList.add("is-dragged");
    }
    hub.scrollLeft = start - (now.clientX - from);
    const span = Math.max(1, now.timeStamp - when);
    speed += ((last - now.clientX) / span - speed) * 0.5;
    last = now.clientX;
    when = now.timeStamp;
  };
  const drop = (now) => {
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", drop);
    removeEventListener("pointercancel", drop);
    if (!dragging) return;
    hub.classList.remove("is-dragged");
    // the click that ends a drag must not play the song under it
    const swallow = (click) => {
      click.stopPropagation();
      click.preventDefault();
    };
    addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => removeEventListener("click", swallow, { capture: true }), 0);
    if (now.timeStamp - when < 80) panTo(hub.scrollLeft + speed * 320, 0.1);
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", drop);
  addEventListener("pointercancel", drop);
});

/* Sections ------------------------------------------------------------------ */

const pivot = $("pivot");
const onward = $("onward");
let sections = [];

const goTo = (section) => {
  const x = section.offsetLeft;
  if (phone.matches) hub.scrollTo({ left: x, behavior: calm.matches ? "auto" : "smooth" });
  else panTo(x, 0.11);
};

const fillPivot = () => {
  sections = [...hub.children].filter((section) => !section.hidden);
  if (sections.length < 2) return;
  pivot.replaceChildren(
    ...sections.map((section) => {
      const tab = el("button", "", section.dataset.name);
      tab.type = "button";
      tab.addEventListener("click", () => goTo(section));
      return tab;
    })
  );
  onward.hidden = false;
};

const current = () => {
  if (hub.scrollLeft >= end() - 4) return sections.length - 1;
  const line = hub.scrollLeft + hub.clientWidth * 0.4;
  return Math.max(0, sections.findLastIndex((section) => section.offsetLeft <= line));
};

let marked = -1;
const mark = () => {
  if (sections.length < 2) return;
  onward.hidden = hub.scrollLeft >= end() - 4;
  const here = current();
  if (here === marked) return;
  marked = here;
  [...pivot.children].forEach((tab, i) => (i === here ? tab.setAttribute("aria-current", "true") : tab.removeAttribute("aria-current")));
  // on a phone the names are wider than the screen and move along
  const tab = pivot.children[here];
  pivot.scrollTo({ left: tab.offsetLeft - (pivot.clientWidth - tab.offsetWidth) / 2, behavior: calm.matches ? "auto" : "smooth" });
};

onward.addEventListener("click", () => {
  const from = (moving ? goal : hub.scrollLeft) + 8;
  const next = sections.find((section) => section.offsetLeft > from);
  if (next) goTo(next);
  else panTo(end(), 0.11);
});

// The cover trails the pan and ARX, who is closest, runs ahead of it.
const arxStage = $("hero-stage");
let painted = -1;
const parallax = () => {
  const x = Math.min(hub.scrollLeft, innerWidth);
  if (x === painted || calm.matches) return;
  painted = x;
  nowArt.style.transform = `translateX(${x * 0.35}px)`;
  arxStage.style.transform = `translateX(${x * -0.07}px)`;
};

let queued = false;
hub.addEventListener(
  "scroll",
  () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      parallax();
      mark();
    });
  },
  { passive: true }
);

// Tiles turn over as they come in, in a wave from the side they enter by, and
// lie face down again once they are out of sight.
const doors = new IntersectionObserver(
  (entries) => {
    const opening = [];
    for (const entry of entries) {
      const { target: node, boundingClientRect: box, rootBounds: view } = entry;
      if (entry.intersectionRatio >= 0.18) {
        if (!node.classList.contains("is-open")) opening.push(entry);
      } else if (!entry.isIntersecting) {
        const aside = box.right <= view.left || box.left >= view.right;
        if (!aside && box.top < view.top) continue; // scrolled past upwards on a phone
        node.classList.remove("is-open");
        node.classList.toggle("from-left", box.right <= view.left);
        node.classList.toggle("from-below", !aside);
      }
    }
    if (!opening.length) return;
    const back = opening[0].target.classList.contains("from-left");
    const edge = back ? Math.max(...opening.map((entry) => entry.boundingClientRect.right)) : Math.min(...opening.map((entry) => entry.boundingClientRect.left));
    const top = Math.min(...opening.map((entry) => entry.boundingClientRect.top));
    for (const { target: node, boundingClientRect: box } of opening) {
      const across = Math.abs((back ? box.right : box.left) - edge);
      node.style.setProperty("--wait", `${Math.round(Math.min(420, across * 0.24) + (box.top - top) * 0.16)}ms`);
      node.classList.add("is-open");
    }
  },
  { root: hub, threshold: [0, 0.18] }
);

// Nobody has panned yet: let the page slide a little by itself and come back.
const hint = () => {
  if (calm.matches || sections.length < 2 || sessionStorage.getItem("arxMusicPanned")) return;
  let touched = false;
  const stop = () => (touched = true);
  for (const type of ["pointerdown", "wheel", "keydown", "touchstart"]) addEventListener(type, stop, { once: true, passive: true });
  setTimeout(() => {
    if (touched || hub.scrollLeft > 4 || document.hidden) return;
    hub.style.scrollSnapType = "none";
    panTo(phone.matches ? 90 : 190, 0.07);
    setTimeout(() => {
      if (!touched) panTo(0, 0.07);
      setTimeout(() => hub.style.removeProperty("scroll-snap-type"), 1100);
    }, 950);
  }, 2600);
  hub.addEventListener("scroll", () => touched && sessionStorage.setItem("arxMusicPanned", "1"), { passive: true });
};

/* Leaving ------------------------------------------------------------------- */

$("back").addEventListener("click", (event) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
  event.preventDefault();
  root.classList.add("is-going");
  setTimeout(() => (location.href = "/"), calm.matches ? 0 : 200);
});
addEventListener("pageshow", () => root.classList.remove("is-going"));

/* Start ---------------------------------------------------------------------- */

const [recent, liked, recap] = await load();
const latest = recent?.songs?.[0] || recap?.songs?.[0];
if (latest) {
  const list = recent?.songs?.length ? recent.songs : recap.songs;
  show(latest);
  playButton.addEventListener("click", async () => {
    if (panel.hidden || !player) {
      const index = list.indexOf(shown);
      return index < 0 ? play(queue, at) : play(list, index);
    }
    const ready = await player;
    if (ARX.playing) ready.pauseVideo();
    else ready.playVideo();
  });
} else {
  $("now-title").textContent = "nothing playing yet";
  $("now-title").style.setProperty("--fit", fit("nothing playing yet"));
}
if (recent?.songs?.length > 1) fillRecent(recent.songs);
if (liked?.songs?.length) fillLiked(liked.songs);
if (recap?.songs?.length) fillYear(recap);
fillPivot();
mark();
$("now").classList.add("is-in");
document.querySelectorAll("[data-door]").forEach((node) => doors.observe(node));
hint();
liveTiles();

import("/js/mascot.js?v=20270101-12").catch((error) => console.warn("[arx] 3D mascot unavailable:", error));
