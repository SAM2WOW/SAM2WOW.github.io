const get = (id) => document.getElementById(id);
const drafts = new Map();
const library = get("items");
const nameInput = get("name");
const websiteInput = get("website");
const saveButton = get("save");
let items = [];
let visible = [];
let selected = null;
let revision = "";
let saving = false;

const normalize = (value) => value.toLocaleLowerCase();
const tagsFor = (item) => drafts.get(item.id) ?? item.tags;
const knownTags = () => items.flatMap(tagsFor);

function readItem(figure) {
  const link = figure.querySelector(".gallery-item__media");
  const caption = figure.querySelector(".gallery-tooltip");
  const [camera, time, people] = caption.querySelectorAll(":scope > span");
  const image = link.querySelector("img");
  const source = link.getAttribute("href");
  const label = people.textContent.replace(/^People:\s*/, "");
  const savedTags = people.dataset.people ? JSON.parse(people.dataset.people) : label === "Not tagged" ? [] : label.split(", ");
  return {
    id: caption.id,
    camera: camera.textContent.replace(/^Camera:\s*/, ""),
    time: time?.textContent ?? "",
    filename: source.split("/").at(-1),
    source,
    view: link.dataset.view || source,
    thumbnail: image?.getAttribute("src") ?? link.querySelector("video").getAttribute("poster"),
    title: image?.alt ?? link.getAttribute("aria-label")?.replace(/^Open /, "") ?? "Video",
    isVideo: !image,
    tags: savedTags.map((tag) => typeof tag === "string" ? { name: tag, url: "" } : tag),
  };
}

function renderList() {
  const query = normalize(get("search").value.trim());
  const camera = get("camera").value;
  const untagged = get("untagged").checked;
  visible = items.filter((item) => {
    const fields = [item.title, item.filename, item.camera, ...tagsFor(item).flatMap(({ name, url }) => [name, url])];
    return (!camera || item.camera === camera) && (!untagged || !item.tags.length)
      && fields.some((field) => normalize(field).includes(query));
  });

  library.replaceChildren(...visible.map((item) => {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "tile";
    tile.dataset.id = item.id;
    const image = document.createElement("img");
    image.src = item.thumbnail;
    image.alt = "";
    image.loading = "lazy";
    const title = document.createElement("span");
    title.className = "tile-title";
    title.textContent = item.title;
    const status = document.createElement("span");
    status.className = "tile-status";
    const count = tagsFor(item).length;
    status.textContent = count === 0 ? "Untagged" : count === 1 ? "1 person" : `${count} people`;
    tile.append(image, title, status);
    return tile;
  }));
  get("results").textContent = visible.length ? `${visible.length} of ${items.length} items` : "No matching items.";
  selectItem(visible.includes(selected) ? selected : visible[0] ?? null);
}

function selectItem(item) {
  const changed = item !== selected;
  selected = item;
  library.querySelectorAll(".tile").forEach((tile) => {
    tile.setAttribute("aria-pressed", String(tile.dataset.id === item?.id));
  });
  get("selection").hidden = !item;
  if (!item) {
    get("preview").replaceChildren();
    return;
  }
  const index = visible.indexOf(item);
  get("previous").disabled = index === 0;
  get("next").disabled = index === visible.length - 1;
  if (changed) {
    const media = document.createElement(item.isVideo ? "video" : "img");
    if (item.isVideo) {
      media.controls = true;
      media.playsInline = true;
      media.preload = "metadata";
      media.poster = item.thumbnail;
      media.setAttribute("aria-label", item.title);
    } else {
      media.alt = item.title;
    }
    media.src = item.isVideo ? item.source : item.view;
    get("preview").replaceChildren(media);
    get("item-title").textContent = item.title;
    get("item-meta").textContent = [item.camera, item.time, item.filename].filter(Boolean).join(" · ");
    nameInput.value = "";
    nameInput.setCustomValidity("");
    websiteInput.value = "";
    websiteInput.setCustomValidity("");
  }
  renderTags();
}

function renderTags() {
  const tags = tagsFor(selected);
  get("tags").replaceChildren(...tags.map(({ name, url }, index) => {
    const chip = document.createElement("li");
    if (url) {
      const link = document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = name;
      chip.append(link);
    } else {
      chip.append(name);
    }
    const remove = document.createElement("button");
    remove.type = "button";
    remove.setAttribute("aria-label", `Remove ${name}`);
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      setTags(tags.filter((_, position) => position !== index));
      nameInput.focus();
    });
    chip.append(remove);
    return chip;
  }));
  const known = new Set(knownTags().map((tag) => tag.name).filter((name) => !tags.some((tag) => tag.name === name)));
  get("known-names").replaceChildren(...[...known].sort().map((name) => new Option(name)));
}

function setTags(tags) {
  if (saving) return;
  const same = tags.length === selected.tags.length
    && tags.every((tag, index) => tag.name === selected.tags[index].name && tag.url === selected.tags[index].url);
  if (same) drafts.delete(selected.id);
  else drafts.set(selected.id, tags);
  renderList();
  saveButton.disabled = !drafts.size;
  get("save-status").textContent = drafts.size ? "Unsaved tag changes" : "";
}

function websiteUrl(value) {
  const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(value) ? value : `https://${value}`);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || /[\s\\]/.test(value)) {
    throw new Error("Enter an HTTP or HTTPS website link.");
  }
  return url;
}

get("tag-form").addEventListener("submit", (event) => {
  event.preventDefault();
  let name = nameInput.value.trim().replace(/\s+/g, " ");
  const website = websiteInput.value.trim();
  let url = "";
  try {
    if (website) {
      url = websiteUrl(website).href;
    } else if (/^https?:\/\//i.test(name)) {
      const parsed = websiteUrl(name);
      url = parsed.href;
      name = parsed.host + (parsed.pathname === "/" ? "" : parsed.pathname);
    } else {
      const saved = knownTags().find((tag) => tag.url && normalize(tag.name) === normalize(name));
      url = saved?.url ?? (/^@[a-z\d_]{1,15}$/i.test(name) ? `https://x.com/${name.slice(1)}` : "");
    }
  } catch {
    const input = website ? websiteInput : nameInput;
    input.setCustomValidity("Enter an HTTP or HTTPS website link.");
    input.reportValidity();
    return;
  }
  const tags = tagsFor(selected);
  if (!name || tags.some((tag) => normalize(tag.name) === normalize(name))) {
    nameInput.setCustomValidity(name ? "This person is already tagged." : "Enter a name.");
    nameInput.reportValidity();
    return;
  }
  setTags([...tags, { name, url }]);
  nameInput.value = "";
  websiteInput.value = "";
  nameInput.focus();
});
nameInput.addEventListener("input", () => nameInput.setCustomValidity(""));
websiteInput.addEventListener("input", () => websiteInput.setCustomValidity(""));

library.addEventListener("click", (event) => {
  const tile = event.target.closest(".tile");
  if (tile) selectItem(visible.find((item) => item.id === tile.dataset.id));
});
get("previous").addEventListener("click", () => selectItem(visible[visible.indexOf(selected) - 1]));
get("next").addEventListener("click", () => selectItem(visible[visible.indexOf(selected) + 1]));
get("search").addEventListener("input", renderList);
get("camera").addEventListener("change", renderList);
get("untagged").addEventListener("change", renderList);

saveButton.addEventListener("click", async () => {
  if (saving || !drafts.size) return;
  saving = true;
  saveButton.disabled = true;
  get("tag-form").inert = true;
  get("tags").inert = true;
  const status = get("save-status");
  status.textContent = "Saving…";
  try {
    const response = await fetch("/tags", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revision, changes: Object.fromEntries(drafts) }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    revision = result.revision;
    for (const item of items) item.tags = tagsFor(item);
    drafts.clear();
    renderList();
    status.textContent = "Saved to photos.html";
  } catch (error) {
    status.textContent = error.message || "Could not save tags.";
  } finally {
    saving = false;
    saveButton.disabled = !drafts.size;
    get("tag-form").inert = false;
    get("tags").inert = false;
  }
});

addEventListener("beforeunload", (event) => {
  if (drafts.size) event.preventDefault();
});

async function load() {
  try {
    const response = await fetch("/gallery");
    const gallery = await response.json();
    revision = gallery.revision;
    const source = new DOMParser().parseFromString(gallery.html, "text/html");
    items = [...source.querySelectorAll(".gallery-item")].map(readItem);
    const cameras = [...new Set(items.map((item) => item.camera))];
    get("camera").append(...cameras.map((camera) => new Option(camera, camera)));
    renderList();
  } catch {
    get("results").textContent = "Could not load photos.html.";
  }
}

load();
