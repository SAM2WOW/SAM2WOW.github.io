#!/usr/bin/env python3
"""Look at the blog on your own computer before you push.

    python3 _blog/preview.py          then open http://localhost:4175/blog/

Save a post and refresh. GitHub builds the real thing with Jekyll; this knows
just enough of Jekyll's language for the files in _layouts and _includes.
"""
import html
import json
import re
import sys
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOKEN = re.compile(r"({%-?.*?-?%}|{{-?.*?-?}})", re.S)
WORD = re.compile(r"""("[^"]*"|'[^']*'|\([^)]*\)|[^\s,:|]+)""")


# front matter ------------------------------------------------------------

def value_of(text):
    text = text.strip()
    if text[:1] in '"[':
        try:
            return json.loads(text)
        except ValueError:
            pass
    if text[:1] in "\"'" and text[-1:] == text[:1] and len(text) > 1:
        return text[1:-1]
    if text[:1] == "[" and text[-1:] == "]":
        return [str(value_of(part)) for part in text[1:-1].split(",") if part.strip()]
    if re.fullmatch(r"-?\d+", text):
        return int(text)
    if re.fullmatch(r"-?\d+\.\d+", text):
        return float(text)
    return {"true": True, "false": False, "null": None, "": None}.get(text, text)


def split(path):
    text = path.read_text("utf-8")
    match = re.match(r"---\s*\n(.*?)\n?---\s*\n", text, re.S)
    if not match:
        return {}, text
    data = {}
    for line in match[1].splitlines():
        if ":" in line and not line.startswith("#"):
            key, _, rest = line.partition(":")
            data[key.strip()] = value_of(rest)
            if rest.strip()[:1] not in "\"'" and (": " in rest or re.match(r"\s*[\]{}#&*!|>%@`]|\s*- ", rest)):
                print(f"{path.name}: put quotes around {rest.strip()!r}, or GitHub won't build it")
    return data, text[match.end():]


# markdown ----------------------------------------------------------------

def inline(text):
    kept = []

    def keep(found):
        kept.append(found)
        return f"\0{len(kept) - 1}\0"

    text = re.sub(r"`([^`]+)`", lambda m: keep(f"<code>{html.escape(m[1])}</code>"), text)
    text = re.sub(r"<[^>]+>", lambda m: keep(m[0]), text)
    text = text.replace("<", "&lt;")
    text = re.sub(r"!\[([^\]]*)\]\(([^)\s]+)\)", lambda m: keep(f'<img src="{m[2]}" alt="{html.escape(m[1])}" />'), text)
    text = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", lambda m: keep(f'<a href="{m[2]}">') + m[1] + "</a>", text)
    text = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", text)
    text = re.sub(r"(?<!\w)\*(.+?)\*(?!\w)|(?<!\w)_(.+?)_(?!\w)", lambda m: f"<em>{m[1] or m[2]}</em>", text)
    text = re.sub(r"~~(.+?)~~", r"<del>\1</del>", text)
    return re.sub("\0(\\d+)\0", lambda m: kept[int(m[1])], text)


def markdown(text):
    out = []
    for block in re.split(r"\n\s*\n", text.strip()):
        lines = block.strip("\n").splitlines()
        head = re.match(r"(#{1,6})\s+(.*)", lines[0]) if lines else None
        if not lines:
            continue
        if re.match(r"<(?!a |b>|i>|em|strong|img|span)", lines[0]):
            out.append(block)
        elif head and len(lines) == 1:
            out.append(f"<h{len(head[1])}>{inline(head[2])}</h{len(head[1])}>")
        elif re.fullmatch(r"(\*\s*){3,}|(-\s*){3,}", lines[0]):
            out.append("<hr />")
        elif all(re.match(r"[-*+]\s", line) for line in lines):
            out.append("<ul>" + "".join(f"<li>{inline(line[2:])}</li>" for line in lines) + "</ul>")
        elif all(re.match(r"\d+\.\s", line) for line in lines):
            out.append("<ol>" + "".join(f"<li>{inline(line.split(' ', 1)[1])}</li>" for line in lines) + "</ol>")
        elif all(line.startswith(">") for line in lines):
            out.append("<blockquote>" + markdown("\n".join(line[1:].lstrip() for line in lines)) + "</blockquote>")
        else:
            out.append("<p>" + "<br />\n".join(inline(line.strip()) for line in lines) + "</p>")
    return "\n\n".join(out)


# liquid ------------------------------------------------------------------

def look_up(name, scope):
    if name[0] in "\"'":
        return name[1:-1]
    if re.fullmatch(r"-?\d+(\.\d+)?", name):
        return float(name) if "." in name else int(name)
    if name in ("true", "false", "nil", "empty"):
        return {"true": True, "false": False, "nil": None, "empty": ""}[name]
    here = scope
    for part in re.findall(r"[^.\[\]]+", name):
        if here is None:
            return None
        if isinstance(here, (list, tuple)) and part.isdigit():
            here = here[int(part)] if int(part) < len(here) else None
            continue
        if part == "size":
            here = len(here)
        else:
            here = here.get(part) if isinstance(here, dict) else None
    return here


def slugify(text):
    return re.sub(r"[\W_]+", "-", str(text or "").lower()).strip("-")


FILTERS = {
    "escape": lambda v: html.escape(str(v or "")),
    "xml_escape": lambda v: html.escape(str(v or "")),
    "downcase": lambda v: str(v or "").lower(),
    "jsonify": lambda v: json.dumps(v, ensure_ascii=False),
    "size": lambda v: len(v or ""),
    "default": lambda v, other: other if v in (None, False, "") else v,
    "replace": lambda v, what, by: str(v or "").replace(what, str(by)),
    "remove": lambda v, what: str(v or "").replace(what, ""),
    "modulo": lambda v, by: int(v) % by,
    "split": lambda v, by: str(v or "").split(by),
    "last": lambda v: v[-1] if v else None,
    "date": lambda v, shape: v.strftime(shape) if v else "",
    "sort": lambda v: sorted(v.items()) if isinstance(v, dict) else sorted(v),
    "slugify": slugify,
}


def work_out(text, scope):
    first, *filters = re.split(r"\|(?=(?:[^\"']*[\"'][^\"']*[\"'])*[^\"']*$)", text)
    value = look_up(first.strip(), scope)
    for each in filters:
        name, *given = WORD.findall(each)
        value = FILTERS[name](value, *[look_up(g, scope) for g in given])
    return value


def holds(text, scope):
    if " or " in text:
        return any(holds(part, scope) for part in text.split(" or "))
    if " and " in text:
        return all(holds(part, scope) for part in text.split(" and "))
    parts = re.match(r"(.+?)\s*(==|!=|<=|>=|<|>|contains)\s*(.+)", text)
    if not parts:
        return work_out(text, scope) not in (None, False)
    a, b = look_up(parts[1].strip(), scope), look_up(parts[3].strip(), scope)
    if parts[2] in ("==", "!="):
        return (a == b) == (parts[2] == "==")
    if parts[2] == "contains":
        return b in (a or "")
    if a is None or b is None:
        return False
    return {"<": a < b, ">": a > b, "<=": a <= b, ">=": a >= b}[parts[2]]


def render(text, scope):
    tokens = TOKEN.split(text)

    def skip(at, enders):
        depth = 0
        while at < len(tokens):
            tag = re.match(r"{%-?\s*(\w+)", tokens[at])
            if tag:
                if depth == 0 and tag[1] in enders:
                    return at
                depth += tag[1] in ("if", "unless", "for", "capture", "comment")
                depth -= tag[1] in ("endif", "endunless", "endfor", "endcapture", "endcomment")
            at += 1
        sys.exit(f"missing {enders}")

    def run(at, end):
        out = []
        while at < end:
            token = tokens[at]
            if token.startswith("{{"):
                value = work_out(token.strip("{}-").strip(), scope)
                out.append("" if value is None else str(value))
            elif token.startswith("{%"):
                name, _, rest = token.strip("{}%- \n").partition(" ")
                rest = rest.strip()
                if name == "assign":
                    key, _, what = rest.partition("=")
                    scope[key.strip()] = work_out(what.strip(), scope)
                elif name in ("capture", "comment"):
                    stop = skip(at + 1, (f"end{name}",))
                    if name == "capture":
                        scope[rest] = run(at + 1, stop)
                    at = stop
                elif name == "include":
                    file, *given = rest.split(None, 1)
                    pairs = re.findall(r"(\w+)=(\S+)", given[0]) if given else []
                    scope["include"], outer = {k: look_up(v, scope) for k, v in pairs}, scope.get("include")
                    out.append(render((ROOT / "_includes" / file).read_text("utf-8"), scope))
                    scope["include"] = outer
                elif name in ("if", "unless"):
                    stop, done = at, False
                    while True:
                        start, test = stop, rest if stop == at else None
                        word, _, more = tokens[start].strip("{}%- \n").partition(" ")
                        if word == "elsif":
                            test = more.strip()
                        stop = skip(start + 1, ("elsif", "else", "endif", "endunless"))
                        good = word == "else" or holds(test, scope) != (word == "unless")
                        if good and not done:
                            out.append(run(start + 1, stop))
                            done = True
                        if re.match(r"{%-?\s*end", tokens[stop]):
                            break
                    at = stop
                elif name == "for":
                    stop = skip(at + 1, ("endfor",))
                    each, source = re.match(r"(\w+)\s+in\s+(\([^)]*\)|\S+)", rest).groups()
                    limit, offset = (re.search(rf"\b{word}:\s*(\d+)", rest) for word in ("limit", "offset"))
                    if source[0] == "(":
                        low, high = source[1:-1].split("..")
                        items = range(look_up(low, scope), look_up(high, scope) + 1)
                    else:
                        items = look_up(source, scope) or []
                    items = list(items)[int(offset[1]) if offset else 0 :][: int(limit[1]) if limit else None]
                    for n, item in enumerate(items):
                        scope[each] = item
                        scope["forloop"] = {"first": n == 0, "last": n == len(items) - 1, "index": n + 1}
                        out.append(run(at + 1, stop))
                    at = stop
                else:
                    sys.exit(f"preview does not know {{% {name} %}}")
            else:
                out.append(token)
            at += 1
        return "".join(out)

    return run(0, len(tokens))


# the site ----------------------------------------------------------------

def posts():
    found = []
    for path in sorted((ROOT / "_posts").glob("*.md")):
        match = re.match(r"(\d{4})-(\d\d)-(\d\d)-(.+)", path.stem)
        if not match:
            print(f"skipped {path.name}: the name has to start with a date, like 2027-01-31-hello.md")
            continue
        data, text = split(path)
        year, month, day, slug = match.groups()
        data = {"layout": "post", "title": slug.replace("-", " "), **data}
        data["date"] = datetime(int(year), int(month), int(day), tzinfo=timezone.utc)
        data["url"] = f"/blog/{year}/{month}/{slug}"
        data["content"] = markdown(text)
        tags = data.get("tags") or []
        data["tags"] = tags.split() if isinstance(tags, str) else tags
        if any("," in tag for tag in data["tags"]):
            print(f"{path.name}: write tags in brackets, like tags: [game, maimai]")
        found.append(data)
    found.sort(key=lambda post: post["date"])
    for older, newer in zip(found, found[1:]):
        newer["previous"], older["next"] = older, newer
    return found[::-1]


def page(address):
    """The finished page for an address, or None when it isn't the blog's."""
    every = posts()
    site = {"posts": every, "tags": {}, "data": {"emoji": json.loads((ROOT / "_data/emoji.json").read_text("utf-8"))}}
    for post in every:
        for tag in post["tags"]:
            site["tags"].setdefault(tag, []).append(post)
    data = next((post for post in every if post["url"] == address), None)
    if data:
        content = data["content"]
    else:
        home = ROOT / ("wap/blog" if address.startswith("/wap/") else "blog")
        name = address.removeprefix("/wap").removeprefix("/blog").strip("/") or "index"
        path = next((p for p in (home / name, home / f"{name}.html") if p.is_file()), None)
        if not path or home.resolve() not in path.resolve().parents:
            return None
        data, text = split(path)
        data["url"] = address
        content = render(text, {"site": site, "page": data})
    layout = data.get("layout")
    while layout:
        above, text = split(ROOT / "_layouts" / f"{layout}.html")
        content = render(text, {"site": site, "page": data, "content": content})
        layout = above.get("layout")
    return content


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args):
        super().__init__(*args, directory=str(ROOT))

    def do_GET(self):
        address = self.path.split("?")[0].split("#")[0]
        if address == "/blog":
            self.send_response(301)
            self.send_header("Location", "/blog/")
            return self.end_headers()
        made = page(address) if address.startswith(("/blog/", "/wap/blog/")) else None
        if made is None:
            if "." not in address.rsplit("/", 1)[-1] and (ROOT / f"{address.strip('/')}.html").is_file():
                self.path = f"{address}.html"
            return super().do_GET()
        body = made.encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/rss+xml" if address.endswith(".xml") else "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 4175
    print(f"http://localhost:{port}/blog/")
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
