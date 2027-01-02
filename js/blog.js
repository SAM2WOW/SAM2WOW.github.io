/*
  The blog: pixel emoji, the calendar, and a boop.
  Type normal emoji in a post. Every one that is drawn in _blog/emoji.txt is
  swapped for its 12 x 12 version, and any other gets squeezed to 12 x 12 here.
*/
(function () {
  "use strict";
  var calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* pixel emoji ---------------------------------------------------------- */

  var EMOJI = /(?:\p{RI}\p{RI}|[★☆♪♫]|(?![©®™])\p{Extended_Pictographic}(?:\uFE0F|\p{EMod})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{EMod})?)*)\uFE0F?/gu;
  var squeezed = {};

  function squeeze(emoji) {
    if (squeezed[emoji]) return squeezed[emoji];
    var big = document.createElement("canvas");
    big.width = big.height = 96;
    var pen = big.getContext("2d");
    pen.font = "76px 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif";
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    pen.fillText(emoji, 48, 52);
    var small = document.createElement("canvas");
    small.width = small.height = 12;
    var ink = small.getContext("2d");
    ink.imageSmoothingQuality = "high";
    ink.drawImage(big, 0, 0, 12, 12);
    var dots = ink.getImageData(0, 0, 12, 12);
    for (var i = 0; i < dots.data.length; i += 4) {
      for (var c = 0; c < 3; c++) dots.data[i + c] = Math.round(dots.data[i + c] / 51) * 51;
      dots.data[i + 3] = dots.data[i + 3] > 110 ? 255 : 0;
    }
    ink.putImageData(dots, 0, 0);
    return (squeezed[emoji] = small.toDataURL());
  }

  function pixel(emoji) {
    var key = emoji.replace(/\uFE0F/g, "");
    var at = PX.lookup[key];
    if (at === undefined) at = PX.lookup[key.replace(/\p{EMod}/gu, "")];
    if (at === undefined) at = PX.lookup[key.split("\u200D")[0]];
    var box = document.createElement("span");
    box.className = "px";
    box.textContent = emoji; // still there to copy and to be read out
    if (at === undefined) {
      box.style.backgroundImage = "url(" + squeeze(emoji) + ")";
      box.style.backgroundSize = "100% 100%";
    } else {
      box.dataset.px = PX.names[at];
      box.style.setProperty("--x", at % PX.cols);
      box.style.setProperty("--y", Math.floor(at / PX.cols));
    }
    return box;
  }

  function swap(root) {
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        return /^(SCRIPT|STYLE|CODE|PRE)$/.test(node.parentNode.nodeName) || node.parentNode.className === "px" ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      },
    });
    var texts = [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    texts.forEach(function (node) {
      var text = node.data;
      var last = 0;
      var made = null;
      text.replace(EMOJI, function (emoji) {
        var at = arguments[arguments.length - 2];
        made = made || document.createDocumentFragment();
        made.append(text.slice(last, at), pixel(emoji));
        last = at + emoji.length;
      });
      if (!made) return;
      made.append(text.slice(last));
      node.replaceWith(made);
    });
  }

  swap(document.body);

  /* calendar ------------------------------------------------------------- */

  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var cal = document.querySelector("[data-cal]");
  var posts = JSON.parse(document.querySelector("[data-posts]").textContent);
  var days = {};
  posts.forEach(function (post) {
    (days[post[0]] = days[post[0]] || []).push(post);
  });
  var two = function (n) {
    return (n < 10 ? "0" : "") + n;
  };
  var now = new Date();
  var today = now.getFullYear() + "-" + two(now.getMonth() + 1) + "-" + two(now.getDate());
  // a post opens on its own month, everything else on the newest one
  var here = posts.find(function (post) {
    return post[1] === location.pathname.replace(/\/$/, "");
  });
  var start = ((here || posts[0] || [today])[0]).split("-");
  var year = +start[0];
  var month = start[1] - 1;
  var first = posts.length ? posts[posts.length - 1][0].slice(0, 7) : today.slice(0, 7);

  function make(name, text, className) {
    var node = document.createElement(name);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function turn(by, label, arrow, off) {
    var button = make("button", arrow);
    button.type = "button";
    button.setAttribute("aria-label", label);
    button.disabled = off;
    button.addEventListener("click", function () {
      var next = new Date(year, month + by, 1);
      year = next.getFullYear();
      month = next.getMonth();
      draw();
      cal.querySelectorAll("button")[by < 0 ? 0 : 1].focus();
    });
    return button;
  }

  function draw() {
    var shown = year + "-" + two(month + 1);
    var turner = make("div", undefined, "turner");
    turner.append(
      turn(-1, "Month before", "«", shown <= first),
      make("span", MONTHS[month] + " " + year),
      turn(1, "Month after", "»", shown >= today.slice(0, 7))
    );
    var table = make("table", undefined, "cal");
    var row = table.createTHead().insertRow();
    "SMTWTFS".split("").forEach(function (letter) {
      row.append(make("th", letter));
    });
    var body = table.createTBody();
    var lead = new Date(year, month, 1).getDay();
    var total = new Date(year, month + 1, 0).getDate();
    for (var n = 1 - lead; n <= total; n++) {
      if ((n + lead - 1) % 7 === 0) row = body.insertRow();
      var cell = row.insertCell();
      if (n < 1) continue;
      var date = shown + "-" + two(n);
      var found = days[date];
      if (date === today) cell.className = "today";
      if (!found) {
        cell.textContent = n;
        continue;
      }
      var link = make("a", n);
      link.href = found[found.length - 1][1];
      link.title = found
        .map(function (post) {
          return post[2];
        })
        .join(", ");
      cell.append(link);
    }
    cal.replaceChildren(cal.firstElementChild, table, turner);
    cal.hidden = false;
  }
  draw();

  /* boop ----------------------------------------------------------------- */

  var star = document.querySelector("[data-star]");
  var TREATS = ["💕", "⭐", "🎵", "🥭", "✨", "🌸"];
  var boops = 0;
  star.addEventListener("click", function () {
    var art = star.firstElementChild;
    if (calm) return;
    art.animate(
      [
        { transform: "none", easing: "cubic-bezier(0.3, 0, 0.6, 1)" },
        { transform: "scale(1.1, 0.84)", offset: 0.12, easing: "cubic-bezier(0.1, 0.7, 0.4, 1)" },
        { transform: "translateY(-15%) scale(0.95, 1.07) rotate(" + (boops % 2 ? 4 : -4) + "deg)", offset: 0.42, easing: "cubic-bezier(0.6, 0, 0.9, 0.5)" },
        { transform: "scale(1.09, 0.88)", offset: 0.7, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" },
        { transform: "scale(0.98, 1.03)", offset: 0.86 },
        { transform: "none" },
      ],
      { duration: 620 }
    );
    for (var i = 0; i < 7; i++) {
      var bit = pixel(TREATS[(boops + i) % TREATS.length]);
      bit.classList.add("bit");
      star.append(bit);
      var angle = -Math.PI * (0.08 + (0.84 * i) / 6);
      var far = 92 + 34 * Math.random();
      var x = Math.cos(angle) * far;
      var y = Math.sin(angle) * far;
      bit
        .animate(
          [
            { transform: "translate(-50%, -50%) scale(0.2)", opacity: 1, easing: "cubic-bezier(0.1, 0.8, 0.3, 1)" },
            { transform: "translate(calc(-50% + " + x + "px), calc(-50% + " + y + "px)) scale(1)", opacity: 1, offset: 0.55, easing: "cubic-bezier(0.5, 0, 0.9, 0.6)" },
            { transform: "translate(calc(-50% + " + x * 1.1 + "px), calc(-50% + " + (y + 46) + "px)) scale(0.9)", opacity: 0 },
          ],
          { duration: 900, delay: 110, fill: "both" }
        )
        .finished.then(bit.remove.bind(bit));
    }
    boops++;
  });
})();
