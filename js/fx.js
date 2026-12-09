/*
  Motion + glass layer shared by every page.

  - WebGL background: the wallpaper rendered as slow liquid, with every glass
    surface on the page (window frames, marquees, dock) passed in as a lens
    that refracts it in real time.
  - Flying icons and glass bubbles, sparkle particles, pointer ripples.
  - Window behaviour: reveal on scroll, pointer tilt, titlebar dragging,
    working caption buttons.

  One requestAnimationFrame loop drives everything and stops when the tab is
  hidden. Coarse-pointer devices get a lighter version of each effect.
*/
(() => {
  const root = document.documentElement;
  const ARX = (window.ARX = window.ARX || {});
  ARX.level = 0; // 0..1 audio level, written by the media player

  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const isSmall = () => innerWidth < 760;
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const VERSION = "20261208-11";

  const pointer = { x: innerWidth / 2, y: innerHeight / 2, sx: 0.5, sy: 0.5, seen: false };
  let scrollY = window.scrollY;
  let scrollKick = 0;

  /* ------------------------------------------------------------------ */
  /* Sparkle particles (2D canvas, only drawn while particles exist)     */
  /* ------------------------------------------------------------------ */

  const sparks = [];
  const sparkCanvas = document.createElement("canvas");
  sparkCanvas.className = "fx-sparks";
  sparkCanvas.setAttribute("aria-hidden", "true");
  const sparkCtx = sparkCanvas.getContext("2d");
  const SPARK_COLORS = ["#ffffff", "#ffffff", "#bdf4ff", "#5fd4ff", "#c8ff9a", "#fff6b0"];
  let sparkDpr = 1;
  let sparksDirty = false;

  const sizeSparks = () => {
    sparkDpr = Math.min(devicePixelRatio || 1, 2);
    sparkCanvas.width = Math.round(innerWidth * sparkDpr);
    sparkCanvas.height = Math.round(Math.max(innerHeight, sparkCanvas.clientHeight || 0) * sparkDpr);
  };

  const burst = (x, y, count = 14, power = 1) => {
    if (reduce) return;
    for (let i = 0; i < count && sparks.length < 220; i += 1) {
      const angle = rand(0, Math.PI * 2);
      const speed = rand(60, 360) * power;
      sparks.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 80 * power,
        life: 0,
        max: rand(0.45, 1.1),
        size: rand(3, 9) * (0.7 + power * 0.3),
        rot: rand(0, 6),
        vr: rand(-8, 8),
        color: SPARK_COLORS[(Math.random() * SPARK_COLORS.length) | 0],
        ring: Math.random() < 0.18,
      });
    }
  };
  ARX.burst = burst;

  const drawSparks = (dt) => {
    if (!sparks.length) {
      if (sparksDirty) {
        sparkCtx.clearRect(0, 0, sparkCanvas.width, sparkCanvas.height);
        sparksDirty = false;
      }
      return;
    }
    sparksDirty = true;
    const ctx = sparkCtx;
    ctx.setTransform(sparkDpr, 0, 0, sparkDpr, 0, 0);
    ctx.clearRect(0, 0, sparkCanvas.width, sparkCanvas.height);
    for (let i = sparks.length - 1; i >= 0; i -= 1) {
      const p = sparks[i];
      p.life += dt;
      if (p.life >= p.max) {
        sparks.splice(i, 1);
        continue;
      }
      p.vy += 520 * dt;
      p.vx *= 1 - 1.6 * dt;
      p.vy *= 1 - 1.2 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      const k = 1 - p.life / p.max;
      const s = p.size * (0.3 + k);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = Math.min(1, k * 1.6);
      if (p.ring) {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, s, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        // four-point star
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.quadraticCurveTo(s * 0.18, -s * 0.18, s, 0);
        ctx.quadraticCurveTo(s * 0.18, s * 0.18, 0, s);
        ctx.quadraticCurveTo(-s * 0.18, s * 0.18, -s, 0);
        ctx.quadraticCurveTo(-s * 0.18, -s * 0.18, 0, -s);
        ctx.fill();
      }
      ctx.restore();
    }
  };

  /* ------------------------------------------------------------------ */
  /* WebGL liquid-glass background                                        */
  /* ------------------------------------------------------------------ */

  const MAX_RECTS = 10;
  const MAX_RIPPLES = 6;
  const ripples = [];
  let rippleIndex = 0;
  const ripple = (x, y) => {
    ripples[rippleIndex % MAX_RIPPLES] = { x, y, t: performance.now() / 1000 };
    rippleIndex += 1;
  };
  ARX.ripple = ripple;

  const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uTex;
uniform vec2 uRes;
uniform vec2 uImg;
uniform float uTime;
uniform vec2 uPar;
uniform float uLevel;
uniform float uDpr;
uniform vec4 uRect[${MAX_RECTS}];
uniform float uRad[${MAX_RECTS}];
uniform int uCount;
uniform vec3 uRip[${MAX_RIPPLES}];

float sdR(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  float t = uTime;
  float cover = max(uRes.x / uImg.x, uRes.y / uImg.y) * 1.12;

  // slow liquid drift, pushed harder by the music
  vec2 off = vec2(
    sin(p.y / (90.0 * uDpr) + t * 0.7) + 0.5 * sin(p.y / (37.0 * uDpr) - t * 0.45),
    cos(p.x / (110.0 * uDpr) + t * 0.6) + 0.5 * cos(p.x / (43.0 * uDpr) + t * 0.4)
  ) * (3.0 + uLevel * 12.0) * uDpr;

  // click / tap ripples
  float glint = 0.0;
  for (int i = 0; i < ${MAX_RIPPLES}; i++) {
    vec3 r = uRip[i];
    float age = t - r.z;
    if (age < 0.0 || age > 2.4) continue;
    vec2 d = p - r.xy;
    float l = length(d) + 0.001;
    float front = age * 620.0 * uDpr;
    float w = sin((l - front) / (16.0 * uDpr)) * exp(-age * 2.2) * smoothstep(90.0 * uDpr, 0.0, abs(l - front));
    off += d / l * w * 18.0 * uDpr;
    glint += w * 0.14;
  }

  // glass panes: bevel refraction towards each pane's edge
  float glass = 0.0;
  float rim = 0.0;
  float shade = 0.0;
  vec2 refr = vec2(0.0);
  for (int i = 0; i < ${MAX_RECTS}; i++) {
    if (i >= uCount) break;
    vec4 R = uRect[i];
    vec2 h = R.zw * 0.5;
    vec2 q = p - (R.xy + h);
    float d = sdR(q, h, uRad[i]);
    if (d < 0.0) {
      float bez = min(26.0 * uDpr, min(h.x, h.y));
      float e = smoothstep(-bez, 0.0, d);
      vec2 n = vec2(sdR(q + vec2(1.0, 0.0), h, uRad[i]) - d, sdR(q + vec2(0.0, 1.0), h, uRad[i]) - d);
      refr -= n * e * e * bez * 1.5;
      glass = 1.0;
      rim = max(rim, smoothstep(-3.0 * uDpr, -0.5 * uDpr, d));
    } else {
      shade = max(shade, smoothstep(30.0 * uDpr, 0.0, d) * 0.3);
    }
  }

  vec2 wob = glass * vec2(sin(p.y / (14.0 * uDpr) + t * 1.6), cos(p.x / (17.0 * uDpr) - t * 1.3)) * 2.4 * uDpr;
  vec2 texel = 1.0 / (uImg * cover);
  vec2 uv = (p + off + refr + wob - 0.5 * uRes) * texel + 0.5 + uPar;
  vec3 c;
  if (glass > 0.5) {
    vec2 ca = (refr * 0.05 + vec2(2.0 * uDpr, 0.0)) * texel;
    vec3 s = vec3(texture2D(uTex, uv + ca).r, texture2D(uTex, uv).g, texture2D(uTex, uv - ca).b);
    vec2 b = texel * 6.0 * uDpr;
    vec3 bl = (texture2D(uTex, uv + b).rgb + texture2D(uTex, uv - b).rgb
      + texture2D(uTex, uv + vec2(b.x, -b.y)).rgb + texture2D(uTex, uv + vec2(-b.x, b.y)).rgb) * 0.25;
    c = mix(s, bl, 0.5);
    c = mix(c, vec3(0.62, 0.84, 1.0), 0.14) * 1.14;
    float streak = sin((p.x + p.y * 0.6) / (150.0 * uDpr) - t * 0.9) * 0.5 + 0.5;
    c += pow(streak, 8.0) * 0.12;
    c += rim * 0.3;
  } else {
    c = texture2D(uTex, uv).rgb;
    c = mix(c, vec3(0.02, 0.1, 0.17), mix(0.16, 0.36, p.y / uRes.y));
    c *= 1.0 - shade;
  }
  c += glint;
  c *= 1.0 + uLevel * 0.14;
  gl_FragColor = vec4(c, 1.0);
}`;

  const VERT = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";

  const glassEls = [];
  const visibleGlass = new Set();
  let glState = null;

  const initGL = () => {
    const canvas = document.createElement("canvas");
    canvas.className = "fx-bg";
    canvas.setAttribute("aria-hidden", "true");
    const gl = canvas.getContext("webgl", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: "low-power",
    });
    if (!gl) return;

    const compile = (type, source) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
    };
    const vs = compile(gl.VERTEX_SHADER, VERT);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return;
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const attrib = gl.getAttribLocation(program, "a");
    gl.enableVertexAttribArray(attrib);
    gl.vertexAttribPointer(attrib, 2, gl.FLOAT, false, 0, 0);

    const u = {};
    ["uRes", "uImg", "uTime", "uPar", "uLevel", "uDpr", "uRect", "uRad", "uCount", "uRip"].forEach((name) => {
      u[name] = gl.getUniformLocation(program, name);
    });

    const state = {
      canvas,
      gl,
      u,
      scale: 1,
      ready: false,
      slow: 0,
      rects: new Float32Array(MAX_RECTS * 4),
      rads: new Float32Array(MAX_RECTS),
      rips: new Float32Array(MAX_RIPPLES * 3),
      ratio: 1,
    };

    state.resize = () => {
      const dpr = Math.min(devicePixelRatio || 1, 1.5) * state.scale;
      const width = Math.max(2, Math.round(canvas.clientWidth * dpr));
      const height = Math.max(2, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        gl.viewport(0, 0, width, height);
      }
      state.ratio = width / Math.max(1, canvas.clientWidth);
    };

    const image = new Image();
    image.decoding = "async";
    image.src = "/assets/arx-y2k-background.jpg";
    image.onload = () => {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.uniform2f(u.uImg, image.naturalWidth, image.naturalHeight);
      state.resize();
      state.ready = true;
      requestAnimationFrame(() => canvas.classList.add("is-on"));
    };

    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      state.ready = false;
      canvas.classList.remove("is-on");
    });

    document.body.prepend(canvas);
    glState = state;
  };

  const drawGL = (time, dt) => {
    const state = glState;
    if (!state || !state.ready) return;
    const { gl, u, canvas } = state;

    // adaptive resolution: if frames are slow, render fewer pixels
    if (dt > 0.03) state.slow += 1;
    else state.slow = Math.max(0, state.slow - 0.25);
    if (state.slow > 40 && state.scale > 0.5) {
      state.scale = Math.max(0.5, state.scale - 0.25);
      state.slow = 0;
      state.resize();
    }

    const ratio = state.ratio;
    let count = 0;
    for (const item of visibleGlass) {
      if (count >= MAX_RECTS) break;
      if (item.el.classList.contains("fx-r") && !item.el.classList.contains("is-in")) continue;
      if (item.bubble && (root.classList.contains("intro-pending") || root.classList.contains("arx-flying"))) continue;
      const rect = item.el.getBoundingClientRect();
      if (rect.bottom < -40 || rect.top > innerHeight + 40 || rect.width < 4) continue;
      state.rects[count * 4] = rect.left * ratio;
      state.rects[count * 4 + 1] = rect.top * ratio;
      state.rects[count * 4 + 2] = rect.width * ratio;
      state.rects[count * 4 + 3] = rect.height * ratio;
      state.rads[count] = (item.round ? Math.min(rect.width, rect.height) / 2 : item.radius) * ratio;
      count += 1;
    }

    for (let i = 0; i < MAX_RIPPLES; i += 1) {
      const r = ripples[i];
      state.rips[i * 3] = r ? r.x * ratio : 0;
      state.rips[i * 3 + 1] = r ? r.y * ratio : 0;
      state.rips[i * 3 + 2] = r ? r.t - state.t0 : -99;
    }

    const maxScroll = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    gl.uniform2f(u.uRes, canvas.width, canvas.height);
    gl.uniform1f(u.uTime, time - state.t0);
    gl.uniform2f(u.uPar, (pointer.sx - 0.5) * -0.022, (scrollY / maxScroll - 0.5) * 0.05 + (pointer.sy - 0.5) * -0.012);
    gl.uniform1f(u.uLevel, ARX.level);
    gl.uniform1f(u.uDpr, ratio);
    gl.uniform4fv(u.uRect, state.rects);
    gl.uniform1fv(u.uRad, state.rads);
    gl.uniform1i(u.uCount, count);
    gl.uniform3fv(u.uRip, state.rips);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const registerGlass = () => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const item = entry.target.__glass;
          if (entry.isIntersecting) visibleGlass.add(item);
          else visibleGlass.delete(item);
        });
      },
      { rootMargin: "60px" }
    );
    document
      .querySelectorAll(".aero-window, .profile-nav, .web-button-marquee, .web-stamp-marquee, .hero__bubble")
      .forEach((el) => {
        const radius = getComputedStyle(el).borderTopLeftRadius;
        const item = { el, radius: parseFloat(radius) || 0, round: radius.endsWith("%"), bubble: el.classList.contains("hero__bubble") };
        el.__glass = item;
        glassEls.push(item);
        observer.observe(el);
      });
  };

  /* Chromium only: SVG displacement on the backdrop bends DOM content too. */
  const initLiquidBackdrop = () => {
    const chromium = !!window.chrome || (navigator.userAgentData && navigator.userAgentData.brands.some((b) => b.brand === "Chromium"));
    if (!chromium || !fine) return;
    const holder = document.createElement("div");
    holder.innerHTML =
      '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="fx-liquid" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">' +
      '<feTurbulence type="fractalNoise" baseFrequency="0.011 0.024" numOctaves="2" seed="7" result="n"/>' +
      '<feDisplacementMap in="SourceGraphic" in2="n" scale="22" xChannelSelector="R" yChannelSelector="G"/></filter></svg>';
    document.body.append(holder.firstChild);
    root.classList.add("fx-liquid");
  };

  /* ------------------------------------------------------------------ */
  /* Flying icons                                                         */
  /* ------------------------------------------------------------------ */

  const FLY_SOURCES = [
    "emoji/mango.png",
    "emoji/star.png",
    "emoji/wolf.png",
    "emoji/sushi.png",
    "emoji/rainbow-flag.png",
    "emoji/warning.png",
    "maimai/icon-star.png",
    "emoji/toro/torostars.gif",
    "emoji/toro/rainbowtoro.gif",
    "emoji/toro/toroloveyou.gif",
    "emoji/toro/tororavew.gif",
    "emoji/toro/toroangel.gif",
    "emoji/toro/toroupvote.gif",
  ];
  const flyers = [];

  const spawnFlyer = (flyer, fromEdge) => {
    const w = innerWidth;
    const h = innerHeight;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const speed = rand(26, 80) * (flyer.front ? 1.6 : 1);
    flyer.vx = dir * speed;
    flyer.vy = rand(-18, 18);
    flyer.x = fromEdge ? (dir > 0 ? -90 : w + 90) : rand(0, w);
    flyer.y = rand(h * 0.04, h * 0.94);
    flyer.ex = 0;
    flyer.ey = 0;
    flyer.rot = rand(-20, 20);
    flyer.vr = rand(-40, 40);
    flyer.phase = rand(0, 6);
    flyer.freq = rand(0.6, 1.6);
    flyer.amp = rand(10, 34);
    flyer.pop = 0;
    if (flyer.bubble) {
      // bubbles drift upward instead of across
      flyer.vx = rand(-14, 14);
      flyer.vy = rand(-70, -28);
      flyer.vr = 0;
      flyer.rot = 0;
      flyer.x = rand(0, w);
      flyer.y = fromEdge ? h + 90 : rand(0, h);
    }
  };

  const initFlyers = () => {
    if (reduce) return;
    const back = document.createElement("div");
    back.className = "fx-fly-layer";
    const front = document.createElement("div");
    front.className = "fx-fly-layer fx-fly-layer--front";
    [back, front].forEach((layer) => layer.setAttribute("aria-hidden", "true"));
    document.body.append(back, front);

    const small = isSmall();
    const backCount = small ? 6 : 11;
    const frontCount = small ? 2 : 3;
    const bubbleCount = 0; // no decorative bubbles: the glass UI is the decoration
    const pool = [...FLY_SOURCES].sort(() => Math.random() - 0.5);
    for (let i = 0; i < backCount + frontCount + bubbleCount; i += 1) {
      const isBubble = i >= backCount + frontCount;
      const isFront = !isBubble && i >= backCount;
      const img = document.createElement(isBubble ? "div" : "img");
      img.className = isBubble ? "fx-fly fx-fly--bubble" : "fx-fly";
      if (!isBubble) {
        img.alt = "";
        img.decoding = "async";
        img.draggable = false;
        img.src = `/assets/${pool[i % pool.length]}`;
      }
      const size = isBubble ? rand(16, 62) : isFront ? (small ? rand(38, 54) : rand(54, 84)) : rand(24, 46);
      img.style.width = `${size}px`;
      const flyer = { el: img, size, front: isFront, bubble: isBubble };
      spawnFlyer(flyer, false);
      (isFront ? front : back).append(img);
      flyers.push(flyer);
      if (!isFront) {
        img.addEventListener("pointerdown", (event) => {
          event.preventDefault();
          burst(event.clientX, event.clientY, 22, 1.1);
          ripple(event.clientX, event.clientY);
          flyer.pop = 1;
          spawnFlyer(flyer, true);
          flyer.pop = 0.0001;
        });
      }
    }
  };

  const updateFlyers = (time, dt) => {
    const w = innerWidth;
    const h = innerHeight;
    const level = ARX.level;
    for (const f of flyers) {
      // pointer repulsion
      if (pointer.seen && !f.front) {
        const dx = f.x + f.size / 2 - pointer.x;
        const dy = f.y + f.size / 2 - pointer.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 150 && dist > 0.01) {
          const push = (1 - dist / 150) * 900 * dt;
          f.ex += (dx / dist) * push;
          f.ey += (dy / dist) * push;
        }
      }
      f.ey += scrollKick * (f.front ? -0.5 : -0.22);
      f.ex *= 1 - Math.min(1, 2.2 * dt);
      f.ey *= 1 - Math.min(1, 2.2 * dt);
      f.x += (f.vx * (1 + level * 2) + f.ex) * dt;
      f.y += (f.vy + f.ey + Math.cos(time * f.freq + f.phase) * f.amp) * dt;
      f.rot += f.vr * dt;
      if (f.pop > 0) f.pop = Math.min(1, f.pop + dt * 2.5);
      if (f.x < -120 || f.x > w + 120 || (f.bubble && f.y < -110)) spawnFlyer(f, true);
      if (f.y < -120) f.y = h + 100;
      else if (f.y > h + 120) f.y = -100;
      const grow = f.pop > 0 && f.pop < 1 ? f.pop : 1;
      const scale = grow * (1 + level * 0.5);
      f.el.style.transform = `translate3d(${f.x.toFixed(1)}px,${f.y.toFixed(1)}px,0) rotate(${f.rot.toFixed(1)}deg) scale(${scale.toFixed(3)})`;
    }
  };

  /* ------------------------------------------------------------------ */
  /* Windows                                                              */
  /* ------------------------------------------------------------------ */

  const REVEAL_SELECTOR =
    ".hero__copy, .aero-window, .wmp-window, .web-button-marquee, .web-stamp-marquee, .pixel-divider, .popup-ad, .site-footer, .device-gallery, .gallery-item";

  const reveal = (el, index) => {
    el.classList.add("is-in");
    if (reduce) return;
    // the intro's welcome title glides onto this one, so it must not move
    if (el.classList.contains("hero__copy") && root.classList.contains("arx-title")) return;
    const isItem = el.classList.contains("gallery-item");
    const isPopup = el.classList.contains("popup-ad");
    // Straight after the intro's boop the windows are thrown outward from the
    // fingertip: nearest first, each landing with a small overshoot.
    const boop = window.ARX.boop;
    if (boop && performance.now() - boop.t < 500 && !isItem && !el.classList.contains("hero__copy")) {
      const rect = el.getBoundingClientRect();
      const dx = boop.x - (rect.left + rect.width / 2);
      const dy = boop.y - (rect.top + rect.height / 2);
      const far = Math.min(1, Math.hypot(dx, dy) / Math.hypot(innerWidth, innerHeight));
      el.animate(
        [
          { opacity: 0, scale: 0.5, translate: `${(dx * 0.45).toFixed(0)}px ${(dy * 0.45).toFixed(0)}px` },
          { opacity: 1, offset: 0.3 },
          { opacity: 1, scale: 1, translate: "0 0" },
        ],
        { duration: 820, delay: 30 + far * 300, easing: "cubic-bezier(0.22, 1.08, 0.3, 1)", fill: "backwards" }
      );
      return;
    }
    const from = isItem
      ? { opacity: 0, scale: 0.4, rotate: `${rand(-25, 25).toFixed(0)}deg` }
      : isPopup
        ? { opacity: 0, scale: 0.2 }
        : { opacity: 0, scale: 0.86, translate: "0 54px" };
    const to = isItem ? { opacity: 1, scale: 1, rotate: "0deg" } : isPopup ? { opacity: 1, scale: 1 } : { opacity: 1, scale: 1, translate: "0 0" };
    el.animate([from, to], {
      duration: isItem ? 520 : 780,
      delay: index * (isItem ? 45 : 85),
      easing: "cubic-bezier(0.2, 1.35, 0.3, 1)",
      fill: "backwards",
    });

    if (el.classList.contains("status-window")) {
      const fill = el.querySelector(".aero-progress__fill");
      if (fill) {
        fill.animate([{ width: "0%" }, { width: getComputedStyle(fill).width }], {
          duration: 2200,
          delay: 350,
          easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
          fill: "backwards",
        });
      }
    }
  };

  const initReveal = () => {
    const targets = [...document.querySelectorAll(REVEAL_SELECTOR)];
    targets.forEach((el) => el.classList.add("fx-r"));
    let batch = [];
    let queued = false;
    const flush = () => {
      queued = false;
      batch.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
      batch.forEach((el, index) => reveal(el, Math.min(index, 10)));
      batch = [];
    };
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          observer.unobserve(entry.target);
          batch.push(entry.target);
        });
        if (batch.length && !queued) {
          queued = true;
          requestAnimationFrame(flush);
        }
      },
      { rootMargin: "0px 0px -4% 0px", threshold: 0.01 }
    );
    targets.forEach((el) => observer.observe(el));
  };

  const initWindows = () => {
    let zTop = 10;
    document.querySelectorAll(".aero-window").forEach((win, index) => {
      const bar = win.querySelector(".aero-window__titlebar");
      const big = win.classList.contains("gallery-window");
      win.classList.add("fx-win");
      if (!big && !reduce) {
        win.classList.add("fx-float");
        win.style.setProperty("--fd", `${(6 + (index % 4) * 0.9).toFixed(1)}s`);
        win.style.setProperty("--fdel", `${(-index * 1.3).toFixed(1)}s`);
      }

      // caption buttons actually do something now
      const act = (kind) => {
        if (win.__busy || reduce) return;
        win.__busy = true;
        const rect = win.getBoundingClientRect();
        const done = () => {
          win.__busy = false;
        };
        if (kind === "close") {
          burst(rect.right - 24, rect.top + 14, 26, 1.2);
          win
            .animate(
              [
                { scale: 1, opacity: 1, filter: "none" },
                { scale: 0.82, opacity: 0, filter: "blur(6px)", offset: 0.14 },
                { scale: 0.82, opacity: 0, filter: "blur(6px)", offset: 0.72 },
                { scale: 1.04, opacity: 1, filter: "none", offset: 0.9 },
                { scale: 1, opacity: 1, filter: "none" },
              ],
              { duration: 2400, easing: "ease-out" }
            )
            .finished.then(done, done);
        } else if (kind === "min") {
          const drop = Math.max(120, innerHeight - rect.top - 60);
          win
            .animate(
              [
                { scale: "1 1", translate: "0 0", opacity: 1 },
                { scale: "0.16 0.04", translate: `0 ${drop}px`, opacity: 0.2, offset: 0.25 },
                { scale: "0.16 0.04", translate: `0 ${drop}px`, opacity: 0.2, offset: 0.6 },
                { scale: "1.03 1.03", translate: "0 0", opacity: 1, offset: 0.9 },
                { scale: "1 1", translate: "0 0", opacity: 1 },
              ],
              { duration: 1900, easing: "cubic-bezier(0.5, 0, 0.2, 1)" }
            )
            .finished.then(done, done);
        } else {
          win
            .animate([{ scale: 1 }, { scale: 1.07 }, { scale: 0.98 }, { scale: 1 }], {
              duration: 520,
              easing: "cubic-bezier(0.2, 1.35, 0.3, 1)",
            })
            .finished.then(done, done);
        }
      };
      win.querySelectorAll(".aero-caption-button").forEach((button) => {
        const label = button.getAttribute("aria-label");
        button.addEventListener("click", () => act(label === "Close" ? "close" : label === "Minimize" ? "min" : "max"));
      });

      if (!fine || reduce) return;

      // pointer tilt + glare
      if (!big) {
        win.addEventListener("pointermove", (event) => {
          if (win.classList.contains("is-dragging")) return;
          const rect = win.getBoundingClientRect();
          const px = (event.clientX - rect.left) / rect.width;
          const py = (event.clientY - rect.top) / rect.height;
          const strength = clamp(520 / Math.max(rect.width, rect.height), 0.5, 1.6) * 3.2;
          win.style.setProperty("--ry", `${((px - 0.5) * strength).toFixed(2)}deg`);
          win.style.setProperty("--rx", `${((0.5 - py) * strength).toFixed(2)}deg`);
          win.style.setProperty("--gx", `${(px * 100).toFixed(1)}%`);
          win.style.setProperty("--gy", `${(py * 100).toFixed(1)}%`);
          win.classList.add("is-hot");
        });
        win.addEventListener("pointerleave", () => {
          win.classList.remove("is-hot");
          win.style.setProperty("--rx", "0deg");
          win.style.setProperty("--ry", "0deg");
        });
      }

      // drag by the titlebar, double-click to send it home
      if (!bar || big) return;
      let drag = null;
      bar.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || event.target.closest("button, a")) return;
        drag = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          dx: parseFloat(win.style.getPropertyValue("--dx")) || 0,
          dy: parseFloat(win.style.getPropertyValue("--dy")) || 0,
          lastX: event.clientX,
        };
        bar.setPointerCapture(event.pointerId);
        win.classList.remove("is-settling");
        win.classList.add("is-dragging");
        win.style.zIndex = String((zTop += 1));
        win.style.setProperty("--rx", "0deg");
        win.style.setProperty("--ry", "0deg");
      });
      bar.addEventListener("pointermove", (event) => {
        if (!drag || event.pointerId !== drag.id) return;
        win.style.setProperty("--dx", `${drag.dx + event.clientX - drag.x}px`);
        win.style.setProperty("--dy", `${drag.dy + event.clientY - drag.y}px`);
        const velocity = event.clientX - drag.lastX;
        drag.lastX = event.clientX;
        win.style.setProperty("--wob", `${clamp(velocity * 0.22, -7, 7).toFixed(2)}deg`);
      });
      const drop = (event) => {
        if (!drag || event.pointerId !== drag.id) return;
        drag = null;
        win.classList.remove("is-dragging");
        win.classList.add("is-settling");
        win.style.setProperty("--wob", "0deg");
        ripple(event.clientX, event.clientY);
        setTimeout(() => win.classList.remove("is-settling"), 720);
      };
      bar.addEventListener("pointerup", drop);
      bar.addEventListener("pointercancel", drop);
      bar.addEventListener("dblclick", (event) => {
        if (event.target.closest("button, a")) return;
        win.classList.add("is-settling");
        win.style.setProperty("--dx", "0px");
        win.style.setProperty("--dy", "0px");
        setTimeout(() => win.classList.remove("is-settling"), 720);
      });
    });

    // The popups are "ads": close one and it comes back.
    document.querySelectorAll(".popup-ad").forEach((popup) => {
      const button = popup.querySelector(".popup-ad__bar button");
      if (!button) return;
      button.addEventListener("click", () => {
        if (popup.__busy) return;
        popup.__busy = true;
        const rect = popup.getBoundingClientRect();
        burst(rect.left + rect.width / 2, rect.top + rect.height / 2, 30, 1.3);
        const out = popup.animate([{ scale: 1, opacity: 1 }, { scale: 1.15, opacity: 1, offset: 0.3 }, { scale: 0, opacity: 0 }], {
          duration: 260,
          easing: "ease-in",
          fill: "forwards",
        });
        setTimeout(() => {
          out.cancel();
          popup.animate([{ scale: 0, opacity: 0, rotate: "-20deg" }, { scale: 1, opacity: 1, rotate: "0deg" }], {
            duration: 620,
            easing: "cubic-bezier(0.2, 1.35, 0.3, 1)",
          });
          popup.__busy = false;
        }, rand(1800, 3200));
      });
    });
  };

  /* ------------------------------------------------------------------ */
  /* Input + loading helpers                                              */
  /* ------------------------------------------------------------------ */

  const initInput = () => {
    let trail = 0;
    addEventListener(
      "pointermove",
      (event) => {
        if (fine && pointer.seen && !reduce) {
          trail += Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y);
          if (trail > 46) {
            trail = 0;
            sparks.length < 160 &&
              sparks.push({
                x: event.clientX,
                y: event.clientY,
                vx: rand(-30, 30),
                vy: rand(-40, 10),
                life: 0,
                max: rand(0.35, 0.7),
                size: rand(3, 7),
                rot: rand(0, 6),
                vr: rand(-6, 6),
                color: SPARK_COLORS[(Math.random() * SPARK_COLORS.length) | 0],
                ring: false,
              });
          }
        }
        pointer.x = event.clientX;
        pointer.y = event.clientY;
        pointer.seen = true;
      },
      { passive: true }
    );
    addEventListener(
      "pointerdown",
      (event) => {
        pointer.x = event.clientX;
        pointer.y = event.clientY;
        ripple(event.clientX, event.clientY);
        if (!event.target.closest(".fx-fly")) burst(event.clientX, event.clientY, fine ? 7 : 10, 0.6);
      },
      { passive: true }
    );
    addEventListener(
      "scroll",
      () => {
        const next = window.scrollY;
        scrollKick += (next - scrollY) * 0.6;
        scrollY = next;
      },
      { passive: true }
    );
    let resizeTimer = 0;
    addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        sizeSparks();
        if (glState) glState.resize();
      }, 120);
    });
  };

  /* Warm the next page as soon as the visitor shows intent. */
  const initPrefetch = () => {
    const seen = new Set();
    document.querySelectorAll("a[href]").forEach((link) => {
      const url = new URL(link.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      if (/\.(jpe?g|png|webp|gif|mp4|webm|pdf)$/i.test(url.pathname)) return;
      const warm = () => {
        if (seen.has(url.href)) return;
        seen.add(url.href);
        const hint = document.createElement("link");
        hint.rel = "prefetch";
        hint.href = url.href;
        document.head.append(hint);
      };
      link.addEventListener("pointerenter", warm, { passive: true });
      link.addEventListener("touchstart", warm, { passive: true });
      link.addEventListener("focus", warm);
    });
  };

  /* ------------------------------------------------------------------ */
  /* Boot                                                                 */
  /* ------------------------------------------------------------------ */

  let last = performance.now();
  let running = false;
  let skip = 0;
  const frame = (now) => {
    if (document.hidden) {
      running = false;
      return;
    }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const time = now / 1000;
    pointer.sx += (pointer.x / innerWidth - pointer.sx) * Math.min(1, dt * 4);
    pointer.sy += (pointer.y / innerHeight - pointer.sy) * Math.min(1, dt * 4);
    updateFlyers(time, dt);
    scrollKick *= Math.max(0, 1 - dt * 9);
    // While the intro covers the page the wallpaper shader only ticks over
    // (every 4th frame) so the 3D intro gets the GPU; it is warm when revealed.
    skip = (skip + 1) % 4;
    if (!root.classList.contains("intro-pending") || skip === 0) drawGL(time, dt * (root.classList.contains("intro-pending") ? 4 : 1));
    drawSparks(dt);
    requestAnimationFrame(frame);
  };
  const start = () => {
    if (running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  };
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) start();
  });

  const enter = () => {
    if (enter.done) return;
    enter.done = true;
    initReveal();
  };

  const boot = () => {
    document.body.append(sparkCanvas);
    sizeSparks();
    initGL();
    if (glState) glState.t0 = performance.now() / 1000;
    registerGlass();
    initLiquidBackdrop();
    initFlyers();
    initWindows();
    initInput();
    initPrefetch();
    start();

    const replay = document.querySelector("[data-replay-intro]");
    if (replay && window.WebGLRenderingContext) {
      replay.hidden = false;
      replay.addEventListener("click", () => {
        try {
          sessionStorage.removeItem("arxIntro");
        } catch {}
        window.scrollTo(0, 0);
        location.href = "/?intro=1";
      });
    }

    // Windows fly in once the intro (if there is one) hands over.
    if (root.classList.contains("intro-pending")) {
      addEventListener("arx:enter", enter, { once: true });
      setTimeout(enter, 12000);
    } else {
      enter();
    }

    // The 3D mascot is heavy (three.js + model), so it loads on its own:
    // immediately when the intro needs it, otherwise once the page is idle.
    if (document.querySelector("[data-hero-stage]")) {
      const load = () => import(`/js/mascot.js?v=${VERSION}`).catch(() => dispatchEvent(new Event("arx:mascot-failed")));
      if (root.classList.contains("intro-pending")) load();
      else if ("requestIdleCallback" in window) requestIdleCallback(load, { timeout: 1500 });
      else setTimeout(load, 600);
    }
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
  else boot();
})();
