/*
  Post to the blog from any phone, even one without JavaScript.

  A Cloudflare Worker: it shows a plain page in the style of /wap/blog, takes the
  form, and saves the post and its photos to GitHub in one commit. GitHub Pages
  does the rest. How to set it up: README.md, next to this file.

  Settings it needs (Cloudflare > the Worker > Settings > Variables and Secrets)
    GITHUB_TOKEN  secret  fine-grained token: this repository, Contents read/write
    KEYS          secret  one password per phone: asha=...  lumia=...  android=...
    TIMEZONE      text    for the date on posts, like Asia/Tokyo
*/
const REPO = "SAM2WOW/SAM2WOW.github.io";
const BRANCH = "master";
const SITE = "arxu.gay";
const SHORTEST_KEY = 12;
const MOST_PHOTOS = 3;
const BIGGEST_PHOTO = 4 * 1024 * 1024;
const FAVOURITES = "heart smile laugh cry angry love shock sleepy sparkles star sun rain moon night game music note headphones camera coffee ramen mango wolf paw tulip train".split(" ");

/* emoji:start (written by _blog/emoji.py) */
const EMOJI = {"sun":"☀","cloud":"☁","rain":"☔","snow":"⛄","bolt":"⚡","rainbow":"🌈","moon":"🌙","night":"🌃","typhoon":"🌀","star":"⭐","sparkles":"✨","heart":"❤","hearts":"💕","beating":"💗","broken":"💔","smile":"😊","laugh":"😂","cry":"😭","angry":"😠","love":"😍","shock":"😱","cool":"😎","plead":"🥺","blank":"😐","dizzy":"😵","kiss":"😘","wink":"😉","sweat":"😅","sleepy":"😴","wolf":"🐺","cat":"🐱","dog":"🐶","paw":"🐾","penguin":"🐧","chick":"🐥","bunny":"🐰","bear":"🐻","fish":"🐟","dragon":"🐉","blossom":"🌸","sunflower":"🌻","tulip":"🌷","clover":"🍀","maple":"🍁","tree":"🎄","coffee":"☕","beer":"🍺","cocktail":"🍸","cake":"🍰","onigiri":"🍙","sushi":"🍣","ramen":"🍜","burger":"🍔","pizza":"🍕","mango":"🥭","apple":"🍎","cherry":"🍒","strawberry":"🍓","icecream":"🍦","candy":"🍬","boba":"🧋","meal":"🍴","game":"🎮","tv":"📺","keitai":"📱","phone":"☎","pc":"💻","camera":"📷","note":"🎵","notes":"🎶","headphones":"🎧","mic":"🎤","cd":"💿","book":"📖","pencil":"✏","mail":"✉","loveletter":"💌","clock":"⏰","gift":"🎁","ribbon":"🎀","crown":"👑","trophy":"🏆","film":"🎬","bulb":"💡","bomb":"💣","money":"💰","bath":"♨","bed":"🛏","shirt":"👕","bag":"👜","train":"🚃","car":"🚗","plane":"✈","house":"🏠","building":"🏢","exclaim":"❗","question":"❓","anger":"💢","drops":"💦","dash":"💨","boom":"💥","fire":"🔥","zzz":"💤","check":"✅","cross":"❌","hundred":"💯","ok":"🆗","right":"➡","pride":"🏳‍🌈","flag":"🚩","peace":"✌","thumb":"👍","hand":"👋","eyes":"👀","skull":"💀","ghost":"👻","poop":"💩","party":"🎉","balloon":"🎈","new":"🆕"};
/* emoji:end */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const secure = url.protocol === "https:";
    const page = (body, options) => show(body, { secure, ...options });
    try {
      const phones = readKeys(env);
      if (!env.GITHUB_TOKEN || !phones.size) {
        return page(note(`Not set up yet: ${env.GITHUB_TOKEN ? `KEYS needs a password of at least ${SHORTEST_KEY} characters, like asha=...` : "GITHUB_TOKEN is missing"}.`), { status: 500 });
      }
      if (url.pathname === "/emoji") return page(emojiList(secure));
      if (url.pathname === "/out") return page(login("Logged out."), { cookie: "" });
      if (url.pathname !== "/") return page(note("Nothing here.") + back(), { status: 404 });

      if (request.method !== "POST") {
        const key = (/(?:^|;\s*)key=([^;]+)/.exec(request.headers.get("cookie") || "") || [])[1];
        return page((await phoneFor(key, phones)) ? compose({ key }, secure) : login());
      }

      const form = await request.formData();
      const field = (name) => String(form.get(name) || "").replace(/\r\n?/g, "\n").trim();

      if (form.has("word")) {
        const key = await keyFor(field("word"), phones);
        if (key) return page(compose({ key }, secure), { cookie: key });
        await new Promise((done) => setTimeout(done, 1500));
        return page(login("Wrong password."), { status: 403 });
      }

      // the key has to come from the form itself, so no other site can post here
      const key = field("key");
      if (!(await phoneFor(key, phones))) return page(login("Log in again."), { status: 403 });
      if (field("do") === "undo") return page(await undo(env, field("post"), field("photos"), key));

      const draft = { key, title: field("title"), text: field("text"), emoji: field("emoji"), tags: field("tags") };
      try {
        return page(await publish(env, request, form, draft, secure));
      } catch (error) {
        return page(compose(draft, secure, explain(error)), { status: error instanceof Sorry ? 400 : 502 });
      }
    } catch (error) {
      return page(note(explain(error)) + back(), { status: 500 });
    }
  },
};

class Sorry extends Error {}

function explain(error) {
  if (error instanceof Sorry) return error.message;
  console.error(error);
  return error.status === 401 || error.status === 403 || error.status === 404
    ? "GitHub said no. The token may have run out, or can't write to the repository."
    : `That didn't work (${error.message}). Try again.`;
}

/* phones and their passwords ---------------------------------------------- */

function readKeys(env) {
  const phones = new Map();
  for (const [, phone, word] of String(env.KEYS || "").matchAll(/([a-z0-9-]+)=(\S+)/gi)) {
    if (word.length >= SHORTEST_KEY) phones.set(phone.toLowerCase(), word);
  }
  return phones;
}

// what the phone keeps instead of the password; changing the password ends it
async function seal(phone, word) {
  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", bytes.encode(word), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return `${phone}.${hex(await crypto.subtle.sign("HMAC", key, bytes.encode(`arx-post ${phone}`)))}`;
}

function same(a, b) {
  let off = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) off |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1));
  return off === 0;
}

async function keyFor(word, phones) {
  let found = null;
  for (const [phone, right] of phones) if (same(word, right)) found = phone;
  return found && seal(found, phones.get(found));
}

async function phoneFor(key, phones) {
  const phone = String(key || "").split(".")[0];
  return phones.has(phone) && same(key, await seal(phone, phones.get(phone))) ? phone : null;
}

/* posting ------------------------------------------------------------------ */

async function publish(env, request, form, draft, secure) {
  const photos = [];
  const files = form.getAll("photo").filter((file) => typeof file === "object" && file.size);
  if (files.length > MOST_PHOTOS) throw new Sorry(`${MOST_PHOTOS} photos at most.`);
  const turns = String(form.get("turns") || "").split(" ");
  for (const [i, file] of files.entries()) {
    if (file.size > BIGGEST_PHOTO) throw new Sorry("That photo is too big. Under 4 MB, please.");
    photos.push(clean(new Uint8Array(await file.arrayBuffer()), Number(turns[i]) || 0));
  }

  const decode = (text) => text.replace(/:([a-z]+):/g, (code, name) => EMOJI[name] || code);
  const text = decode(draft.text);
  if (!text && !photos.length) throw new Sorry("Write something, or pick a photo.");

  const now = new Date();
  const zone = env.TIMEZONE || (request.cf && request.cf.timezone) || "UTC";
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const title = decode(draft.title) || firstWords(text) || new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "long" }).format(now).toLowerCase();

  // the same post sent twice gets the same name, so it is only saved once
  const mark = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode([draft.title, draft.text, ...photos.map((photo) => photo.bytes.length)].join("\n")))).slice(0, 5);
  const words = draft.title.toLowerCase().replace(/:[a-z]+:/g, "").normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40).replace(/-$/, "");
  const name = words ? `${words}-${mark}` : mark;
  const path = `_posts/${day}-${name}.md`;

  const tags = [...new Set(draft.tags.split(/[,\s、，#]+/).filter(Boolean))].slice(0, 8);
  const head = [`title: ${yaml(title)}`];
  if (EMOJI[draft.emoji]) head.push(`emoji: ${yaml(EMOJI[draft.emoji])}`);
  if (tags.length) head.push(`tags: [${tags.map(yaml).join(", ")}]`);
  const pictures = photos.map((photo, i) => `assets/blog/photos/${day}-${name}-${i + 1}.${photo.kind}`);
  const body = [text.replace(/\{\{/g, "{&#123;").replace(/\{%/g, "{&#37;"), ...pictures.map((picture) => `![photo](/${picture})`)].filter(Boolean).join("\n\n");

  const there = await github(env, "GET", `/contents/${path}?ref=${BRANCH}`).catch((error) => {
    if (error.status !== 404) throw error;
  });
  if (!there) {
    await commit(env, `Blog: ${title}`, [
      { path, text: `---\n${head.join("\n")}\n---\n\n${body}\n` },
      ...photos.map((photo, i) => ({ path: pictures[i], bytes: photo.bytes })),
    ]);
  }

  const [year, month] = day.split("-");
  return `<div class="form"><h2>${safe(title)}</h2>
<p>Posted! It shows up in a minute or two.</p>
<p><a href="${base(secure)}/wap/blog/#${name}">See it</a><br />
<a href="${base(secure)}/blog/${year}/${month}/${name}?full=1">See it on the full site</a><br />
<a href="/">Write another</a></p>
<form method="post" action="/"><p>
<input type="hidden" name="do" value="undo" /><input type="hidden" name="key" value="${safe(draft.key)}" />
<input type="hidden" name="post" value="${path}" /><input type="hidden" name="photos" value="${photos.map((photo) => photo.kind).join(" ")}" />
<input class="button quiet" type="submit" value="Take it back" /></p></form>
</div>`;
}

async function undo(env, path, kinds) {
  const name = /^_posts\/(\d{4}-\d\d-\d\d-(?:[a-z0-9-]+-)?[0-9a-f]{5})\.md$/.exec(path);
  if (!name || !/^((jpg|png|gif)( |$)){0,3}$/.test(kinds)) throw new Sorry("Can't take that one back from here.");
  const pictures = kinds.split(" ").filter(Boolean).map((kind, i) => `assets/blog/photos/${name[1]}-${i + 1}.${kind}`);
  await commit(env, `Blog: take back ${name[1]}`, [path, ...pictures].map((gone) => ({ path: gone })));
  return note("Gone. If it was already up, it disappears in a minute or two.") + back();
}

const yaml = (text) => JSON.stringify(text.replace(/\s+/g, " "));

function firstWords(text) {
  const line = text.split("\n")[0].replace(/^[#>*\-\s]+/, "").trim();
  const letters = [...line];
  return letters.length <= 40 ? line : letters.slice(0, 38).join("").replace(/\s+\S*$/, "") + "...";
}

/* GitHub: everything in one commit, so the site builds once ----------------- */

async function github(env, method, path, body) {
  const answer = await fetch(`https://api.github.com/repos/${REPO}${path}`, {
    method,
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      "user-agent": "arx-post",
      "x-github-api-version": "2022-11-28",
    },
    body: body && JSON.stringify(body),
  });
  if (answer.ok) return answer.json();
  throw Object.assign(new Error(`GitHub ${answer.status}`), { status: answer.status });
}

async function commit(env, message, files) {
  const tree = [];
  for (const file of files) {
    const entry = { path: file.path, mode: "100644", type: "blob" };
    if (file.text !== undefined) entry.content = file.text;
    else entry.sha = file.bytes ? (await github(env, "POST", "/git/blobs", { content: base64(file.bytes), encoding: "base64" })).sha : null;
    tree.push(entry);
  }
  for (let go = 1; ; go++) {
    const parent = (await github(env, "GET", `/git/ref/heads/${BRANCH}`)).object.sha;
    const base = (await github(env, "GET", `/git/commits/${parent}`)).tree.sha;
    const made = await github(env, "POST", "/git/trees", { base_tree: base, tree });
    const next = await github(env, "POST", "/git/commits", { message, tree: made.sha, parents: [parent] });
    try {
      return await github(env, "PATCH", `/git/refs/heads/${BRANCH}`, { sha: next.sha });
    } catch (error) {
      if (go === 3 || error.status !== 422) throw error; // something else was pushed in between
    }
  }
}

/* photos: take out where and when they were taken, keep which way is up ------ */

function clean(bytes, turn) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return { kind: "jpg", bytes: cleanJpeg(bytes, turn) };
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return { kind: "png", bytes: cleanPng(bytes) };
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return { kind: "gif", bytes };
  throw new Sorry("Photos have to be JPG, PNG or GIF.");
}

function cleanJpeg(bytes, turn) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const starts = (at, text) => [...text].every((letter, i) => bytes[at + i] === letter.charCodeAt(0));
  const keep = [];
  let at = 2;
  let end = bytes.length;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) throw new Sorry("That photo looks broken.");
    const marker = bytes[at + 1];
    if (marker === 0xff) { at++; continue; }
    if (marker === 0xd9) break;
    const next = at + 2 + view.getUint16(at + 2);
    if (marker === 0xe1 && starts(at + 4, "Exif")) turn = turn || readTurn(view, at + 10, next);
    const label = marker === 0xe0 || marker === 0xee || (marker === 0xe2 && starts(at + 4, "ICC_PROFILE"));
    if (label || !((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe)) keep.push(bytes.subarray(at, next));
    at = next;
    if (marker !== 0xda) continue;
    // the picture itself, up to the next real marker
    const from = at;
    while ((at = bytes.indexOf(0xff, at)) >= 0 && (bytes[at + 1] === 0 || (bytes[at + 1] >= 0xd0 && bytes[at + 1] <= 0xd7))) at += 2;
    if (at < 0) at = end;
    keep.push(bytes.subarray(from, at));
  }
  const up = turn > 1 && turn < 9 ? [Uint8Array.of(0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, turn, 0, 0, 0, 0, 0, 0)] : [];
  return join([Uint8Array.of(0xff, 0xd8), ...up, ...keep, Uint8Array.of(0xff, 0xd9)]);
}

function readTurn(view, tiff, end) {
  try {
    const little = view.getUint16(tiff) === 0x4949;
    const list = tiff + view.getUint32(tiff + 4, little);
    for (let i = 0, n = view.getUint16(list, little); i < n && list + 14 + i * 12 <= end; i++) {
      if (view.getUint16(list + 2 + i * 12, little) === 0x112) return view.getUint16(list + 10 + i * 12, little);
    }
  } catch {}
  return 0;
}

function cleanPng(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const keep = [bytes.subarray(0, 8)];
  for (let at = 8; at + 12 <= bytes.length; ) {
    const next = at + 12 + view.getUint32(at);
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (!/^(eXIf|tEXt|zTXt|iTXt|tIME)$/.test(name)) keep.push(bytes.subarray(at, next));
    if (name === "IEND") break;
    at = next;
  }
  return join(keep);
}

function join(parts) {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

function base64(bytes) {
  if (bytes.toBase64) return bytes.toBase64();
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

const hex = (buffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/* pages: XHTML a 2011 phone can read ---------------------------------------- */

const safe = (text) => String(text || "").replace(/[&<>"]/g, (letter) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[letter]);
const base = (secure) => `${secure ? "https" : "http"}://${SITE}`;
const note = (text) => `<p class="notice">${safe(text)}</p>`;
const back = () => `<div class="form"><a href="/">Back</a></div>`;
const picture = (name, secure) => `<img class="px" src="${base(secure)}/assets/blog/px/${name}.png" width="12" height="12" alt="${name}" />`;

function login(message) {
  return `${message ? note(message) : ""}<form class="form" method="post" action="/">
<p><strong>Password</strong><br /><input class="wide box" type="password" name="word" /></p>
<p><input class="button" type="submit" value="Log in" /></p></form>`;
}

function compose(draft, secure, message) {
  const known = FAVOURITES.filter((name) => EMOJI[name]);
  const pick = (name) => `<label class="pick"><input type="radio" name="emoji" value="${name}"${draft.emoji === name ? ' checked="checked"' : ""} />${picture(name, secure)}</label>`;
  return `${message ? note(message) : ""}<form class="form" id="post" method="post" action="/" enctype="multipart/form-data" accept-charset="utf-8">
<p><strong>Title</strong><br /><input class="wide box" type="text" name="title" maxlength="120" value="${safe(draft.title)}" /></p>
<p><strong>Text</strong><br /><textarea class="wide box" name="text" rows="7" cols="24">${safe(draft.text)}</textarea><br />
<span class="small">:heart: :sun: :mango: <a href="/emoji">all emoji</a></span></p>
<p><strong>Photos</strong><br />${'<input class="wide" type="file" name="photo" accept="image/*" /><br />'.repeat(MOST_PHOTOS)}</p>
<p><strong>Emoji</strong><br /><label class="pick"><input type="radio" name="emoji" value=""${known.includes(draft.emoji) ? "" : ' checked="checked"'} />none</label> ${known.map(pick).join(" ")}</p>
<p><strong>Tags</strong><br /><input class="wide box" type="text" name="tags" value="${safe(draft.tags)}" /></p>
<p><input type="hidden" name="key" value="${safe(draft.key)}" /><input class="button" id="send" type="submit" value="Post" /></p>
<div class="foot"><a href="/out">log out</a></div>
</form>
<script type="text/javascript">${SHRINK}</script>`;
}

function emojiList(secure) {
  return `<div class="form">${Object.keys(EMOJI).map((name) => `${picture(name, secure)} :${name}:`).join("<br />\n")}</div>${back()}`;
}

function show(body, { secure, status = 200, cookie }) {
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "x-robots-tag": "noindex",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
  });
  if (cookie !== undefined) headers.set("set-cookie", `key=${cookie}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${cookie ? 31536000 : 0}${secure ? "; Secure" : ""}`);
  return new Response(
    `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" lang="en" xml:lang="en"><head>
<meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="HandheldFriendly" content="true" /><meta name="MobileOptimized" content="320" />
<title>Arx Blog - new post</title>
<link rel="stylesheet" type="text/css" href="${base(secure)}/wap/blog.css?v=1" />
</head><body><div id="page">
<table class="tabs" cellspacing="0" cellpadding="0"><tr>
<td><a href="${base(secure)}/wap/">home</a></td>
<td><a href="${base(secure)}/wap/blog/">blog</a></td>
<td><a class="on" href="/">new post</a></td>
</tr></table>
<div class="strip"><img src="${base(secure)}/wap/assets/tiny-pink.png" width="54" height="58" alt="" />New post</div>
${body}
</div></body></html>`,
    { status, headers },
  );
}

/*
  Phones that can (the Lumia, Android) shrink photos before sending. The others
  send them as they are. Plain 2011 JavaScript, and nothing breaks without it.
*/
const SHRINK = `
(function () {
  var form = document.getElementById("post"), test = document.createElement("canvas");
  if (/Opera Mini/.test(navigator.userAgent) || !form.addEventListener || !window.FileReader || !window.FormData || !window.URL || !test.getContext || !(test.toBlob || test.msToBlob)) return;
  var upright = !!(window.CSS && CSS.supports && CSS.supports("image-orientation", "none"));
  var busy = false;

  function turnOf(file, done) {
    if (upright) return done(0);
    var reader = new FileReader();
    reader.onerror = function () { done(0); };
    reader.onload = function () {
      try {
        var v = new DataView(reader.result), at = 2;
        while (at < v.byteLength - 12 && v.getUint8(at) === 255) {
          if (v.getUint8(at + 1) === 225 && v.getUint32(at + 4) === 1165519206) {
            var t = at + 10, le = v.getUint16(t) === 18761, l = t + v.getUint32(t + 4, le), n = v.getUint16(l, le);
            for (var i = 0; i < n; i++) if (v.getUint16(l + 2 + i * 12, le) === 274) return done(v.getUint16(l + 10 + i * 12, le));
            return done(0);
          }
          at += 2 + v.getUint16(at + 2);
        }
      } catch (e) {}
      done(0);
    };
    reader.readAsArrayBuffer(file.slice(0, 131072));
  }

  function shrink(file, done) {
    var url = URL.createObjectURL(file), image = new Image();
    image.onerror = function () { done(file, 0); };
    image.onload = function () {
      var scale = Math.min(1, 1200 / Math.max(image.width, image.height)), canvas = document.createElement("canvas");
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      var pen = canvas.getContext("2d");
      pen.fillStyle = "#fff";
      pen.fillRect(0, 0, canvas.width, canvas.height);
      pen.drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      turnOf(file, function (turn) {
        if (canvas.toBlob) canvas.toBlob(function (blob) { done(blob || file, turn); }, "image/jpeg", 0.86);
        else done(jpeg(canvas) || file, turn);
      });
    };
    image.src = url;
  }

  function jpeg(canvas) {
    var text = atob(canvas.toDataURL("image/jpeg", 0.86).split(",")[1]), bytes = new Uint8Array(text.length);
    for (var i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    return new Blob([bytes], { type: "image/jpeg" });
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    var send = document.getElementById("send"), data = new FormData(), files = [], turns = [], i;
    send.value = "Posting...";
    for (i = 0; i < form.elements.length; i++) {
      var box = form.elements[i];
      if (box.type === "file") { if (box.files[0]) files.push(box.files[0]); }
      else if (box.name && (box.type !== "radio" || box.checked)) data.append(box.name, box.value);
    }
    (function next() {
      if (files.length) {
        var file = files.shift();
        if (file.type === "image/gif") { data.append("photo", file, "photo.gif"); turns.push(0); return next(); }
        return shrink(file, function (blob, turn) { data.append("photo", blob, "photo.jpg"); turns.push(turn); next(); });
      }
      data.append("turns", turns.join(" "));
      var call = new XMLHttpRequest();
      call.open("POST", "/");
      call.onerror = function () { busy = false; send.value = "Post"; alert("No connection. Try again."); };
      call.onload = function () { document.open(); document.write(call.responseText); document.close(); window.scrollTo(0, 0); };
      call.send(data);
    })();
  }, false);
})();
`;
