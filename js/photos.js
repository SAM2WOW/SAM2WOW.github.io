/*
  Photo gallery behaviour:
  - thumbnails fade in as they decode,
  - preview videos only download + play while they are on screen,
  - clicking a tile opens a lightbox that zooms out of the thumbnail
    (keyboard, swipe and drag-to-dismiss supported).
  Without JavaScript every tile is still a plain link to the original file.
*/
(() => {
  const items = [...document.querySelectorAll(".gallery-item")].map((figure) => {
    const link = figure.querySelector(".gallery-item__media");
    const thumb = link.querySelector("img, video");
    const isVideo = figure.classList.contains("gallery-item--video");
    return { figure, link, thumb, isVideo };
  });
  if (!items.length) return;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* thumbnails ------------------------------------------------------- */
  items.forEach(({ link, thumb, isVideo }) => {
    const done = () => link.classList.add("is-loaded");
    if (isVideo) {
      done(); // the poster paints straight away
    } else if (thumb.complete && thumb.naturalWidth) {
      done();
    } else {
      thumb.addEventListener("load", done, { once: true });
      thumb.addEventListener("error", done, { once: true });
    }
  });

  /* preview videos: only while visible -------------------------------- */
  const videoObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach(({ target, isIntersecting }) => {
        if (isIntersecting && !document.hidden) {
          target.play().catch(() => {});
        } else {
          target.pause();
        }
      });
    },
    { rootMargin: "120px" }
  );
  items.filter((item) => item.isVideo).forEach((item) => videoObserver.observe(item.thumb));

  /* lightbox ----------------------------------------------------------- */
  const box = document.createElement("div");
  box.className = "lightbox";
  box.hidden = true;
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", "Photo viewer");
  box.innerHTML = `
    <div class="lightbox__backdrop" data-close></div>
    <button class="lightbox__button lightbox__close" type="button" data-close aria-label="Close viewer">×</button>
    <details class="lightbox__people" hidden>
      <summary>People</summary>
      <div class="lightbox__people-list"></div>
    </details>
    <div class="lightbox__stage" data-close><div class="lightbox__frame"></div></div>
    <div class="lightbox__bar">
      <button class="lightbox__button" type="button" data-step="-1" aria-label="Previous">‹</button>
      <span class="lightbox__count" aria-live="polite"></span>
      <div class="lightbox__info"></div>
      <a class="lightbox__button lightbox__original" target="_blank" rel="noopener" aria-label="Open original file" title="Open original">↗</a>
      <button class="lightbox__button" type="button" data-step="1" aria-label="Next">›</button>
    </div>`;
  document.body.append(box);
  const frame = box.querySelector(".lightbox__frame");
  const info = box.querySelector(".lightbox__info");
  const people = box.querySelector(".lightbox__people");
  const peopleList = people.querySelector(".lightbox__people-list");
  const count = box.querySelector(".lightbox__count");
  const original = box.querySelector(".lightbox__original");
  const closeButton = box.querySelector(".lightbox__close");

  let index = -1;
  let lastFocus = null;
  let token = 0;

  const rectOf = (el) => el.getBoundingClientRect();

  /* FLIP: play the frame from one rectangle to where it now sits. */
  const flipFrom = (from, options = {}) => {
    if (reduce || !from.width) return null;
    const to = rectOf(frame);
    if (!to.width) return null;
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    return frame.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${from.width / to.width}, ${from.height / to.height})`, opacity: options.fade ? 0 : 1 },
        { transform: "none", opacity: 1 },
      ],
      { duration: options.duration || 520, easing: "cubic-bezier(0.2, 1.2, 0.3, 1)" }
    );
  };

  const fill = (item) => {
    const mine = (token += 1);
    frame.replaceChildren();
    frame.classList.remove("is-loading");
    const details = item.figure.querySelector(".gallery-tooltip");
    info.replaceChildren();
    const [camera, time, peopleLine] = details?.querySelectorAll(":scope > span") ?? [];
    [camera, time].filter(Boolean).forEach((line) => {
      const span = document.createElement("span");
      span.textContent = line.textContent;
      info.append(span);
    });
    if (people.contains(document.activeElement)) closeButton.focus({ preventScroll: true });
    people.open = false;
    people.hidden = !peopleLine || (!peopleLine.hasAttribute("data-people") && peopleLine.textContent.trim() === "People: Not tagged");
    peopleList.replaceChildren();
    if (!people.hidden) {
      const tags = peopleLine.cloneNode(true);
      tags.querySelector("b")?.remove();
      peopleList.append(tags);
    }
    count.textContent = `${index + 1} / ${items.length}`;
    original.href = item.link.href;

    if (item.isVideo) {
      const video = document.createElement("video");
      video.setAttribute("aria-label", item.link.getAttribute("aria-label")?.replace(/^Open /, "") || "Video");
      video.src = item.link.href;
      video.poster = item.thumb.poster;
      video.controls = true;
      video.loop = true;
      video.playsInline = true;
      video.autoplay = true;
      const natural = item.thumb.getBoundingClientRect();
      video.style.width = `${Math.round(Math.min(innerWidth - 40, 720))}px`;
      video.style.aspectRatio = `${natural.width} / ${natural.height}`;
      video.addEventListener("loadedmetadata", () => {
        video.style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`;
      });
      frame.append(video);
      return;
    }

    // show the thumbnail instantly, then swap in the big file when it lands
    const img = document.createElement("img");
    img.alt = item.thumb.alt;
    img.src = item.thumb.currentSrc || item.thumb.src;
    const ratio = (item.thumb.naturalWidth || 4) / (item.thumb.naturalHeight || 3);
    const maxW = Math.min(innerWidth - 40, 1500);
    const maxH = innerHeight - 190;
    const width = Math.min(maxW, maxH * ratio);
    img.style.width = `${Math.round(width)}px`;
    img.style.aspectRatio = String(ratio);
    frame.append(img);
    frame.classList.add("is-loading");
    const full = new Image();
    full.decoding = "async";
    full.src = item.link.dataset.view || item.link.href;
    const swap = () => {
      if (mine !== token) return;
      img.src = full.src;
      frame.classList.remove("is-loading");
    };
    (full.decode ? full.decode() : Promise.reject()).then(swap, () => {
      full.complete ? swap() : full.addEventListener("load", swap, { once: true });
    });
  };

  const preload = (i) => {
    const item = items[(i + items.length) % items.length];
    if (item.isVideo) return;
    new Image().src = item.link.dataset.view || item.link.href;
  };

  const open = (i) => {
    index = i;
    lastFocus = document.activeElement;
    box.hidden = false;
    document.documentElement.style.overflow = "hidden";
    fill(items[i]);
    const from = rectOf(items[i].link);
    requestAnimationFrame(() => {
      box.classList.add("is-open");
      flipFrom(from);
    });
    closeButton.focus({ preventScroll: true });
    preload(i + 1);
    preload(i - 1);
  };

  const step = (direction) => {
    if (index < 0) return;
    index = (index + direction + items.length) % items.length;
    fill(items[index]);
    if (!reduce) {
      frame.animate(
        [
          { transform: `translateX(${direction * 90}px) rotate(${direction * 4}deg) scale(0.92)`, opacity: 0 },
          { transform: "none", opacity: 1 },
        ],
        { duration: 380, easing: "cubic-bezier(0.2, 1.2, 0.3, 1)" }
      );
    }
    items[index].link.scrollIntoView({ block: "nearest" });
    preload(index + direction);
  };

  const close = () => {
    if (index < 0) return;
    const item = items[index];
    index = -1;
    token += 1;
    box.classList.remove("is-open");
    frame.querySelector("video")?.pause();
    const finish = () => {
      box.hidden = true;
      frame.replaceChildren();
      frame.style.transform = "";
      document.documentElement.style.overflow = "";
      lastFocus?.focus?.({ preventScroll: true });
    };
    const to = rectOf(item.link);
    const from = rectOf(frame);
    if (reduce || !from.width || to.bottom < 0 || to.top > innerHeight) {
      finish();
      return;
    }
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    frame
      .animate(
        [
          { transform: getComputedStyle(frame).transform === "none" ? "none" : getComputedStyle(frame).transform, opacity: 1 },
          { transform: `translate(${dx}px, ${dy}px) scale(${to.width / from.width}, ${to.height / from.height})`, opacity: 0.4 },
        ],
        { duration: 300, easing: "cubic-bezier(0.5, 0, 0.3, 1)", fill: "forwards" }
      )
      .finished.then((animation) => {
        finish();
        animation.cancel();
      }, finish);
  };

  items.forEach((item, i) => {
    item.link.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button) return; // let people open originals in a tab
      event.preventDefault();
      open(i);
    });
  });

  box.addEventListener("click", (event) => {
    const stepper = event.target.closest("[data-step]");
    if (stepper) step(Number(stepper.dataset.step));
    else if (event.target.matches("[data-close]") && performance.now() - dragEndedAt > 250) close();
  });

  addEventListener("keydown", (event) => {
    if (index < 0) return;
    if (event.key === "Escape") close();
    else if (event.key === "ArrowRight") step(1);
    else if (event.key === "ArrowLeft") step(-1);
    else if (event.key === "Tab") {
      // keep focus inside the dialog
      const focusable = [...box.querySelectorAll("button, summary, details[open] a[href], .lightbox__original[href], video[controls]")]
        .filter((el) => el.offsetParent !== null);
      const first = focusable[0];
      const lastEl = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        lastEl.focus();
      } else if (!event.shiftKey && document.activeElement === lastEl) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  /* swipe left/right to browse, drag down to dismiss */
  const stageEl = box.querySelector(".lightbox__stage");
  let swipe = null;
  let dragEndedAt = 0;
  stageEl.addEventListener("pointerdown", (event) => {
    if (event.target.closest("video")) return;
    swipe = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, dy: 0 };
  });
  stageEl.addEventListener("pointermove", (event) => {
    if (!swipe || swipe.id !== event.pointerId) return;
    swipe.dx = event.clientX - swipe.x;
    swipe.dy = event.clientY - swipe.y;
    if (Math.abs(swipe.dx) + Math.abs(swipe.dy) < 6) return;
    const vertical = Math.abs(swipe.dy) > Math.abs(swipe.dx);
    frame.style.transform = vertical
      ? `translateY(${swipe.dy}px) scale(${Math.max(0.6, 1 - Math.abs(swipe.dy) / 900)})`
      : `translateX(${swipe.dx}px) rotate(${swipe.dx / 40}deg)`;
  });
  const endSwipe = (event) => {
    if (!swipe || swipe.id !== event.pointerId) return;
    const { dx, dy } = swipe;
    swipe = null;
    const moved = Math.abs(dx) + Math.abs(dy) > 6;
    if (Math.abs(dy) > 110 && Math.abs(dy) > Math.abs(dx)) {
      close();
    } else if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy)) {
      frame.style.transform = "";
      step(dx < 0 ? 1 : -1);
    } else if (moved) {
      const from = frame.style.transform;
      frame.style.transform = "";
      if (!reduce) frame.animate([{ transform: from }, { transform: "none" }], { duration: 320, easing: "cubic-bezier(0.2, 1.3, 0.3, 1)" });
    }
    if (moved) dragEndedAt = performance.now(); // a drag is not a click on the backdrop
  };
  stageEl.addEventListener("pointerup", endSwipe);
  stageEl.addEventListener("pointercancel", endSwipe);
})();
