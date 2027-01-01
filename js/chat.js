/*
  The Chat page: an imageboard thread with two posters, you and Arx, in 1996.

  The answers come from assets/chat/arx.aiml through js/aiml.js. This file is the
  board: posts, quotes, greentext, file previews, and the odd reflex the brain
  can't have by itself (post numbers that end in doubles, someone saying nothing).
  Everything stays in the browser.
*/
import { Brain } from "./aiml.js?v=20270101-12";

const VERSION = "20270101-12";
const ARX = (window.ARX = window.ARX || {});
const $ = (selector) => document.querySelector(selector);
const thread = $("[data-thread]");
const form = $("[data-form]");
const status = $("[data-status]");
const field = form.elements.comment;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const TITLE = document.title;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pick = (list) => list[(Math.random() * list.length) | 0];

/* ---------------------------------------------------------------------- */
/* Small pieces                                                             */
/* ---------------------------------------------------------------------- */

// h("span.green", { title }, ...children)
const h = (tag, props = {}, ...children) => {
  const [name, ...classes] = tag.split(".");
  const node = document.createElement(name);
  if (classes.length) node.className = classes.join(" ");
  for (const key in props) {
    if (key === "style") node.style.cssText = props[key];
    else if (key in node) node[key] = props[key];
    else node.setAttribute(key, props[key]);
  }
  node.append(...children.filter((child) => child !== null && child !== undefined));
  return node;
};

// it's today, but in 1996
const YEAR = 1996;
const stamp = (time) => {
  const date = new Date(time);
  date.setFullYear(YEAR);
  const two = (n) => String(n).padStart(2, "0");
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][date.getDay()];
  return `${two(date.getMonth() + 1)}/${two(date.getDate())}/${two(YEAR % 100)}(${day})${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
};

const bytes = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(2)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/* ---------------------------------------------------------------------- */
/* The thread                                                               */
/* ---------------------------------------------------------------------- */

const SAVE = "arxThread";
let posts = [];
let lastNo = 0;
let unread = 0;

// numbers skip a little, as if the board had other threads
const nextNo = () => (lastNo += 1 + ((Math.random() * 7) | 0));
const byNo = (no) => posts.find((post) => post.no === +no);

const save = () => {
  try {
    sessionStorage.setItem(SAVE, JSON.stringify({ posts: posts.map(({ node, ...post }) => post), vars: brain?.vars, that: brain?.that }));
  } catch {}
};

// one line of a comment → text, quote links and spoilers
const inline = (line) =>
  line.split(/(>>\d+|\[spoiler\].*?\[\/spoiler\]|\bfindahelpline\.com|\barxu\.gay(?:\/\w+)?)/gi).map((part) => {
    if (/^>>\d+$/.test(part)) {
      const target = byNo(part.slice(2));
      return h("a.quote", { href: `#p${part.slice(2)}` }, part + (target?.mine ? " (You)" : target === posts[0] ? " (OP)" : ""));
    }
    if (/^\[spoiler\]/i.test(part)) return h("s.spoiler", { style: "text-decoration:none" }, part.slice(9, -10));
    if (/^findahelpline/i.test(part)) return h("a", { href: "https://findahelpline.com", target: "_blank", rel: "noopener" }, part);
    if (/^arxu\.gay/i.test(part)) return h("a", { href: part.slice(8) || "/" }, part);
    return part;
  });

const comment = (text) =>
  text.split("\n").flatMap((line, i) => {
    const body = inline(line);
    return [i ? h("br") : null, ...(/^>(?!>\d)/.test(line) ? [h("span.green", {}, ...body)] : body)];
  });

const fileBlock = (file) => {
  if (file.gone) return h("div.post__file", {}, h("i", {}, "File deleted."));
  const img = h("img", { src: file.src, alt: file.alt || "", decoding: "async" });
  if (calm.matches && /\.gif$/i.test(file.name) && !file.mine) {
    // hold the GIF on its first frame
    img.addEventListener("load", () => {
      const still = h("canvas", { width: img.naturalWidth, height: img.naturalHeight });
      still.getContext("2d").drawImage(img, 0, 0);
      img.src = still.toDataURL();
    }, { once: true });
  }
  const thumb = h("button.post__thumb", { type: "button", "aria-expanded": "false", "aria-label": `Enlarge ${file.name}`, style: `--ratio:${file.w}/${file.h}` }, img);
  if (!file.mine) thumb.classList.add("is-pixel");
  thumb.addEventListener("click", () => thumb.setAttribute("aria-expanded", String(thumb.getAttribute("aria-expanded") !== "true")));
  const scale = file.mine ? Math.min(1, 250 / Math.max(file.w, file.h)) : 240 / file.w;
  return h(
    "div.post__file",
    { style: `--w:${Math.round(file.w * scale)}px` },
    h("div.post__filename", {}, `File: ${file.name} (${bytes(file.size)}, ${file.w}x${file.h})`),
    thumb
  );
};

const draw = (post) => {
  const op = post === posts[0];
  const number = h("button.post__no", { type: "button", title: "Reply to this post" }, String(post.no));
  number.addEventListener("click", () => {
    const at = field.selectionStart ?? field.value.length;
    field.setRangeText(`>>${post.no}\n`, at, field.selectionEnd ?? at, "end");
    field.focus();
  });
  const info = h(
    "div.post__info",
    {},
    op ? h("span.post__subject", {}, "text me ") : null,
    h("span.post__name", {}, post.name),
    post.trip ? h("span.post__trip", {}, ` ${post.trip}`) : null,
    post.mine ? h("span.post__you", {}, " (You)") : null,
    post.mine ? null : h("img.post__flag", { src: "/assets/emoji/mango.png", alt: "", title: "Mangoland", style: "margin-left:4px" }),
    ` ${stamp(post.time)} No.`,
    number,
    h("span.post__back")
  );
  const text = h("blockquote.post__text", {}, ...comment(post.text));
  if (post.banned) text.append(h("br"), h("br"), h("span.banned", {}, "(USER WAS BONKED FOR THIS POST)"));
  const body = [info, post.file ? fileBlock(post.file) : null, text];
  if (op) body.unshift(body.splice(1, 1)[0]); // the first post wears its picture on the outside
  post.node = h(`article.post.post--${op ? "op" : "reply"}${post.file ? ".has-file" : ""}`, { id: `p${post.no}` }, ...body.filter(Boolean));
  thread.append(post.node);
  for (const [, no] of post.text.matchAll(/>>(\d+)/g)) byNo(no)?.node.querySelector(".post__back").append(h("a.quote", { href: `#p${post.no}` }, `>>${post.no}`));
};

const atBottom = () => innerHeight + scrollY > document.documentElement.scrollHeight - 220;

const add = (post) => {
  const follow = post.mine || atBottom();
  post = { no: nextNo(), time: Date.now(), name: "Anonymous", text: "", ...post };
  posts.push(post);
  draw(post);
  save();
  stats();
  if (follow) scrollTo({ top: document.documentElement.scrollHeight, behavior: calm.matches ? "auto" : "smooth" });
  if (document.hidden && !post.mine) document.title = `(${++unread}) ${TITLE}`;
  return post;
};

const stats = () => {
  const people = posts.some((post) => post.mine) ? 2 : 1;
  $("[data-stats]").textContent = `${posts.length - 1} / ${posts.filter((post) => post.file).length} / ${people}`;
};

document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  unread = 0;
  document.title = TITLE;
});

// hovering a quote lights up the post, or brings a copy of it over
let peek = null;
const unpeek = () => {
  peek?.remove();
  peek = null;
  thread.querySelector(".is-lit")?.classList.remove("is-lit");
};
const onQuote = (event) => {
  const link = event.target.closest?.(".quote");
  unpeek();
  const target = link && byNo(link.hash.slice(2));
  if (!target) return;
  const box = target.node.getBoundingClientRect();
  if (box.top > 0 && box.bottom < innerHeight) return target.node.classList.add("is-lit");
  peek = target.node.cloneNode(true);
  peek.removeAttribute("id");
  peek.className = "post post--reply peek";
  document.body.append(peek);
  const at = link.getBoundingClientRect();
  peek.style.left = `${Math.min(at.right + 6, Math.max(6, innerWidth - peek.offsetWidth - 10))}px`;
  peek.style.top = `${Math.max(6, Math.min(at.top - 20, innerHeight - peek.offsetHeight - 10))}px`;
};
thread.addEventListener("pointerover", onQuote);
thread.addEventListener("pointerleave", unpeek);
addEventListener("scroll", unpeek, { passive: true });

/* ---------------------------------------------------------------------- */
/* Pictures                                                                 */
/* ---------------------------------------------------------------------- */

const SIZES = { aaaa: 43253, blep: 30253, dance: 43708, eepy: 39576, gone: 19406, hehehe: 27576, hi: 18510, hmm: 33563, hug: 37499, mad: 32123, sad: 28925, sideeye: 18299, smug: 47485, spin: 46582, stare: 57555, waat: 13855, yippee: 32544 };
const FACES = ["stare", "mad", "smug", "waat"];
const gifFile = (name) => ({ name: `${name.toUpperCase()}.GIF`, src: `/assets/chat/${name}.gif`, w: 120, h: 120, size: SIZES[name], alt: `ARX: ${name}` });

let heads = null;
const loadHeads = () =>
  (heads ||= new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = "/assets/chat/heads.png";
  }));

// Advice Dog, 2006, but it's a wolf
const advice = async (face, top, bottom) => {
  const sheet = await loadHeads();
  const S = 300;
  const canvas = h("canvas", { width: S, height: S });
  const pen = canvas.getContext("2d");
  const colours = ["#ffe24a", "#ffb01f", "#ff8a3c", "#ff6fa8", "#37c8ff", "#1687f0"];
  for (let i = 0; i < 12; i++) {
    pen.fillStyle = colours[i % colours.length];
    pen.beginPath();
    pen.moveTo(S / 2, S / 2);
    pen.arc(S / 2, S / 2, S, (i * Math.PI) / 6, ((i + 1.02) * Math.PI) / 6);
    pen.fill();
  }
  pen.imageSmoothingEnabled = false;
  pen.drawImage(sheet, FACES.indexOf(face) * 120, 0, 120, 120, 30, 60, 240, 240);
  pen.textAlign = "center";
  pen.lineJoin = "round";
  pen.fillStyle = "#fff";
  pen.strokeStyle = "#000";
  const write = (text, y, down) => {
    text = text.toUpperCase();
    let size = 46;
    let lines;
    const font = () => (pen.font = `${size}px Impact, "Haettenschweiler", "Arial Narrow Bold", "Roboto Condensed", sans-serif`);
    for (; size > 14; size -= 2) {
      font();
      lines = [""];
      for (const word of text.split(" ")) {
        const longer = `${lines.at(-1)} ${word}`.trim();
        if (pen.measureText(longer).width < S - 16 || !lines.at(-1)) lines[lines.length - 1] = longer;
        else lines.push(word);
      }
      if (lines.length < 3 && lines.every((line) => pen.measureText(line).width < S - 16)) break;
    }
    font();
    pen.lineWidth = size / 7;
    lines.slice(0, 3).forEach((line, i, all) => {
      const at = down ? y + size * (i + 0.9) : y - size * (all.length - 1 - i);
      pen.strokeText(line, S / 2, at);
      pen.fillText(line, S / 2, at);
    });
  };
  write(top, 6, true);
  write(bottom, S - 12, false);
  const src = canvas.toDataURL("image/png");
  return { name: `MEME${100 + ((Math.random() * 900) | 0)}.PNG`, src, w: S, h: S, size: src.length * 0.75, alt: `${top} / ${bottom}` };
};

const picture = (name) => {
  if (!name) return null;
  const [kind, ...rest] = name.split("|");
  return kind === "meme" ? advice(...rest).catch(() => null) : gifFile(name);
};

/* ---------------------------------------------------------------------- */
/* Arx answers                                                              */
/* ---------------------------------------------------------------------- */

let brain = null;
let lastSaid = "";
let answering = Promise.resolve();
let idleTimer = 0;
let pokes = 0;

// reflexes: things about the post itself rather than the words in it
const reflex = ({ raw, words, sage, file, no }) => {
  const tail = String(no).match(/(\d)\1+$/)?.[0].length || 0;
  if (tail >= 4) return "XQUADS";
  if (tail === 3) return "XTRIPS";
  if (sage) return "XSAGE";
  if (!words) return file ? "XIMAGE" : /\d/.test(raw) ? "XNUMBER" : "XEMOTE";
  if (words === lastSaid && words.length > 3) return "XREPEAT";
  if (/^[\d\s.,]+$/.test(words) && !/^(42|67|69|420|92)$/.test(words)) return "XNUMBER";
  if (/\d\s*[-+*x×/÷]\s*\d/.test(raw)) return "XMATH";
  if (words.length > 420) return "XLONG";
  if (/^\S{7,}$/.test(words) && /[a-z]/i.test(words) && !/[aeiouy]/i.test(words)) return "XKEYSMASH";
  if (/^([asdfghjkl]{6,}|[qwertyuiop]{8,})$/i.test(words)) return "XKEYSMASH";
  return "";
};

// the brain's answer to a whole post, sentence by sentence
const think = (said) => {
  const lines = said.raw.split("\n");
  const green = lines.filter((line) => /^\s*>(?!>\d)/.test(line));
  const plain = lines.filter((line) => !green.includes(line)).join("\n").replace(/>>\d+/g, "");
  // someone who isn't okay gets a straight answer before any joke
  const whole = brain.respond(said.raw.replace(/>/g, " "));
  if (whole?.serious) return whole;

  const code = reflex(said);
  if (code) return brain.respond(code);
  if (green.length && !plain.trim()) return brain.respond("XGREEN");

  const answers = plain
    .split(/[.!?。!?\n]+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean)
    .slice(0, 6)
    .map((sentence) => brain.respond(sentence))
    .filter((answer) => answer?.posts.length);
  const known = answers.filter((answer) => !answer.fallback);
  if (known.length) {
    const [first, second] = known.length > 1 && known[0].pattern.startsWith("HI") ? known.slice(1).concat(known[0]) : known;
    if (second && second.pattern !== first.pattern && !first.posts[1] && Math.random() < 0.6) first.posts.push(...second.posts.slice(0, 1));
    return first;
  }
  if (/[\u3040-\u30ff]/.test(plain)) return brain.respond("XJAPANESE");
  if (/[\u3400-\u9fff]/.test(plain)) return brain.respond("XCHINESE");
  if (/https?:\/\//i.test(plain)) return brain.respond("XLINK");
  if (plain.length > 9 && plain === plain.toUpperCase() && /[A-Z]{4}/.test(plain)) return brain.respond("XCAPS");
  return answers[0] || brain.respond("XEMOTE");
};

const say = async (answer, to) => {
  if (!answer?.posts.length) return;
  let first = true;
  for (const part of answer.posts) {
    ARX.act?.("type");
    const file = picture(part.image);
    const seconds = Math.min(4, Math.max(1, Math.round(0.7 + part.text.length / 38 + Math.random())));
    for (let left = seconds; left > 0; left--) {
      status.textContent = `Updating in ${left}…`;
      await wait(900);
    }
    status.textContent = "Updating…";
    await wait(220);
    add({ name: "Arx", trip: "!!92MANGO", text: (first && to ? `>>${to.no}\n` : "") + part.text, file: await file });
    first = false;
  }
  const last = [...answer.posts].reverse().find((post) => post.text);
  brain.remember(last?.text || "");
  save();
  if (answer.acts.includes("bonk") && to) bonk(to);
  ARX.act?.(answer.acts[0] || pick(["tilt", "ponder", "tilt"]));
  status.textContent = `${answer.posts.length} new post${answer.posts.length > 1 ? "s" : ""}`;
};

const bonk = (post) => {
  post.banned = true;
  post.node.querySelector(".post__text").append(h("br"), h("br"), h("span.banned", {}, "(USER WAS BONKED FOR THIS POST)"));
  save();
};

// left alone, Arx bumps the thread (three times, then gives up)
const waitForYou = () => {
  clearTimeout(idleTimer);
  if (pokes >= 3 || !posts.some((post) => post.mine)) return;
  idleTimer = setTimeout(() => {
    if (document.hidden || field.value.trim()) return waitForYou();
    pokes++;
    answering = answering.then(() => say(brain.respond("XIDLE"))).then(waitForYou);
  }, 50000 + pokes * 40000);
};

/* ---------------------------------------------------------------------- */
/* You post                                                                 */
/* ---------------------------------------------------------------------- */

const readFile = async (file) => {
  const src = URL.createObjectURL(file);
  const img = new Image();
  img.src = src;
  await img.decode();
  return { name: file.name, src, w: img.naturalWidth, h: img.naturalHeight, size: file.size, mine: true };
};

// "name#password" → "name !a1B2c3", as tripcodes do (not a real hash)
const tripcode = (name) => {
  const [shown, secret] = name.split("#");
  if (!secret) return { name: shown.trim() || "Anonymous" };
  let n = 7;
  for (const letter of secret) n = (n * 31 + letter.charCodeAt(0)) >>> 0;
  return { name: shown.trim() || "Anonymous", trip: `!${btoa(String(n * 7919)).replace(/[=+/]/g, "").slice(0, 8)}` };
};

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!brain) return;
  const raw = field.value.trim();
  const upload = form.elements.file.files[0];
  if (!raw && !upload) return field.focus();
  const file = upload ? await readFile(upload).catch(() => null) : null;
  if (!raw && !file) {
    status.textContent = "Error: that's not an image";
    return;
  }
  field.value = "";
  form.elements.file.value = "";
  const sage = /sage/i.test(form.elements.options.value);
  const post = add({ ...tripcode(form.elements.name.value), text: raw, file, mine: true });
  pokes = 0;
  clearTimeout(idleTimer);
  const words = raw.replace(/>>\d+/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().toLowerCase();
  answering = answering
    .then(() => {
      const answer = think({ raw, words, sage, file, no: post.no });
      lastSaid = words;
      if (/^.*(\d)\1$/.test(post.no) && !/(\d)\1\1$/.test(post.no) && !answer?.serious && Math.random() < 0.7) answer?.posts.push(...brain.respond("XDUBS").posts);
      return say(answer, post);
    })
    .catch((error) => console.warn("[arx] no answer:", error))
    .then(waitForYou);
});

field.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  form.requestSubmit();
});

/* ---------------------------------------------------------------------- */
/* Start                                                                    */
/* ---------------------------------------------------------------------- */

const OPENING = ">be me\n>mango wolf\n>finally get internet\n>know nobody on here\n>phone line is mine for one hour\n\ntalk to me!!";

const open = () => {
  thread.replaceChildren();
  posts = [];
  lastNo = 9200 + ((Math.random() * 700) | 0); // a young board
  add({ name: "Arx", trip: "!!92MANGO", text: OPENING, file: gifFile("hi") });
  scrollTo(0, 0);
};

const restore = () => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SAVE));
    if (!saved?.posts?.length) return false;
    for (const post of saved.posts) {
      if (post.file?.mine) post.file = { gone: true }; // an upload only lives as long as the page
      posts.push(post);
      draw(post);
      post.node.classList.add("is-old");
    }
    lastNo = posts.at(-1).no;
    brain.vars = saved.vars || {};
    brain.that = saved.that || "";
    return true;
  } catch {
    return false;
  }
};

const label = () => {
  $("[data-thread-no]").textContent = posts[0].no;
  stats();
};

$("[data-new]").addEventListener("click", () => {
  brain.vars = { ...brain.vars, name: "" };
  brain.that = lastSaid = "";
  pokes = 0;
  clearTimeout(idleTimer);
  open();
  label();
  field.focus({ preventScroll: true });
});

// banners: a new one each visit, click for the next
const BANNERS = ["welcome", "nodogs", "space"];
let banner = (Math.random() * BANNERS.length) | 0;
const showBanner = () => ($("[data-banner] img").src = `/assets/chat/banner-${BANNERS[banner]}.gif`);
$("[data-banner]").addEventListener("click", () => {
  banner = (banner + 1) % BANNERS.length;
  showBanner();
});
showBanner();

const stylePick = $("[data-style-pick]");
const paint = () => $('meta[name="theme-color"]').setAttribute("content", getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());
stylePick.value = document.documentElement.dataset.style || "yotsuba-b";
paint();
stylePick.addEventListener("change", () => {
  document.documentElement.dataset.style = stylePick.value;
  paint();
  try {
    localStorage.setItem("arxBoard", stylePick.value);
  } catch {}
});

try {
  const response = await fetch(`/assets/chat/arx.aiml?v=${VERSION}`);
  if (!response.ok) throw new Error(`brain ${response.status}`);
  brain = new Brain(await response.text());
  if (!restore()) open();
  label();
  if (matchMedia("(hover: hover)").matches) field.focus({ preventScroll: true });
} catch (error) {
  console.warn("[arx] brain not loaded:", error);
  status.textContent = "Arx's brain didn't load. Try refreshing.";
}

// what's on the Music page right now, in case someone asks
fetch("/assets/music/recent.json")
  .then((response) => response.json())
  .then(({ songs: [song] }) => brain && Object.assign(brain.vars, { song: song.title.toLowerCase(), artist: song.artist.toLowerCase() }))
  .catch(() => {});

import(`./mascot.js?v=${VERSION}`).catch((error) => console.warn("[arx] 3D mascot unavailable:", error));
