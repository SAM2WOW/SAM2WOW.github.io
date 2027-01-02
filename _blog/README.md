# How to post

From a phone: open the posting page (see `_worker/README.md`). By hand:

Add one file to `_posts`, named with the date and a short name:
`2027-01-31-hello.md`. Push it (or use "Add file" on github.com) and it's live
a minute or so later.

```
---
title: what it's called
emoji: 🎮
tags: [game, maimai]
---

Write here. Enter makes a new line, an empty line makes a new paragraph.
```

Only `title` is needed. `emoji` is what sits on the timeline; without one the
entry gets a little shape. `tags` can be anything, in brackets, or left out.
A title with a colon in it needs quotes: `title: "day 1: rain"`.

## Inside a post

- Emoji: type normal ones. They turn into 12x12 pixel emoji by themselves.
- Picture (JPG or PNG, old phones can't show WebP): put it in `assets/blog`, then `![what it shows](/assets/blog/file.jpg)`
- `**highlighter**`, `[link](https://...)`, `- list`, `> quote`, `## heading`, `---`
- YouTube: paste the embed code.

## Look before you push

```
python3 _blog/preview.py
```

Then open http://localhost:4175/blog/ and refresh after saving.

## More pixel emoji

Draw it in `_blog/emoji.txt`, then run `python3 _blog/emoji.py`.
