/*
  3D ARX: the opening intro and the mascot that lives in the hero afterwards.

  Loaded on demand by js/fx.js (three.js + the model are ~2 MB together, so
  nothing else on the page waits for them). The model comes from the
  ArxMotionVideo Blender project (assets/3d/arx.glb); all of its motion here is
  procedural: poses are driven through springs so it behaves like a desk pet.
*/
import * as THREE from "three";
import { GLTFLoader } from "./vendor/GLTFLoader.js";

const MODEL_URL = "/assets/3d/arx.glb";
const MODEL_BYTES = 1255720; // fallback when Content-Length is missing

const root = document.documentElement;
const ARX = (window.ARX = window.ARX || {});
const stage = document.querySelector("[data-hero-stage]");
const intro = document.getElementById("intro");
const introTop = document.getElementById("intro-top");
const labelEl = document.querySelector("[data-intro-label]");
const pctEl = document.querySelector("[data-intro-pct]");
const barEl = document.querySelector("[data-intro-bar]");
const heroStatus = document.querySelector("[data-hero-status]");
const poke = document.querySelector("[data-hero-poke]");
const listening = stage?.dataset.mascot === "music"; // the Music page: headphones on, dancing
const posting = stage?.dataset.mascot === "chat"; // the Chat page: a 90s GIF of itself, typing replies
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const wantsIntro = root.classList.contains("intro-pending");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const nextFrame = () => new Promise(requestAnimationFrame);

const setProgress = (value, label) => {
  const pct = Math.round(value * 100);
  if (label && labelEl) labelEl.textContent = label;
  if (pctEl?.textContent === String(pct)) return;
  if (pctEl) pctEl.textContent = String(pct);
  if (barEl) {
    barEl.style.setProperty("--progress", `${pct}%`);
    barEl.parentElement.setAttribute("aria-valuenow", String(pct));
  }
  if (heroStatus && !wantsIntro) heroStatus.textContent = `loading 3d ${pct}%`;
};

/* ---------------------------------------------------------------------- */
/* Intro hand-over (works even if WebGL or the model never arrives)        */
/* ---------------------------------------------------------------------- */

let introDone = !wantsIntro;
let introSkipped = false;
const introTitle = document.getElementById("intro-title");
let titleMorphing = false;
const endTitle = () => {
  root.classList.remove("arx-title");
  introTitle?.remove();
};
// The welcome title glides from the middle of the screen to where the page's
// own title sits, then hands over to it.
const morphTitle = () => {
  const target = document.querySelector(".hero__title strong");
  const moving = introTitle?.querySelector("strong");
  if (!target || !moving || !introTitle.classList.contains("is-in")) return endTitle();
  const to = target.getBoundingClientRect();
  const from = moving.getBoundingClientRect();
  titleMorphing = true;
  const move = introTitle.animate(
    [{ transform: "none" }, { transform: `translate(${(to.left - from.left).toFixed(1)}px, ${(to.top - from.top).toFixed(1)}px)` }],
    { duration: 900, delay: 120, easing: "cubic-bezier(0.5, 0, 0.15, 1)", fill: "forwards" }
  );
  move.finished.then(endTitle, endTitle);
  setTimeout(endTitle, 1100);
};
let moveCanvasToHero = () => {};

// An even-odd clip cuts a circular hole out of the intro. The two arcs
// expand in sync with the glowing ring, without rasterizing a gradient mask.
const openIris = ({ x, y } = { x: innerWidth / 2, y: innerHeight / 2 }) => {
  const bounds = `M0 0 H${innerWidth} V${innerHeight} H0 Z`;
  const clip = (r) => `path(evenodd, "${bounds} M${x - r} ${y} a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0 Z")`;
  intro.animate(
    [{ clipPath: clip(0.1) }, { clipPath: clip(1.5 * Math.max(innerWidth, innerHeight)) }],
    { duration: 800, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)", fill: "forwards" }
  );
};

// The intro layer irises open from the middle and the page unfolds under it.
// `landAfter` leaves ARX hovering over the page for a beat before it docks.
const finishIntro = async (landAfter = 0) => {
  if (introDone) return;
  introDone = true;
  try {
    sessionStorage.setItem("arxIntro", "1");
  } catch {}
  root.classList.add("arx-flying");
  intro.classList.add("is-leaving");
  introTop.classList.add("is-leaving");
  openIris(ARX.boop);
  root.classList.remove("intro-pending");
  window.scrollTo(0, 0);
  dispatchEvent(new Event("arx:enter"));
  await wait(landAfter);
  moveCanvasToHero();
  root.classList.remove("arx-flying");
  await wait(1100);
  intro.remove();
  introTop.remove();
  root.classList.remove("arx-warm");
  if (!titleMorphing) endTitle();
};

if (wantsIntro) {
  ARX.skipIntro = () => {
    introSkipped = true;
    finishIntro();
  };
}

/* ---------------------------------------------------------------------- */
/* Loading                                                                  */
/* ---------------------------------------------------------------------- */

const loadModelBytes = async () => {
  const response = await (window.__arxGlb || fetch(MODEL_URL));
  if (!response.ok) throw new Error(`model ${response.status}`);
  const total = Number(response.headers.get("content-length")) || MODEL_BYTES;
  if (!response.body) {
    const buffer = await response.arrayBuffer();
    setProgress(0.8);
    return buffer;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    setProgress(Math.min(0.8, 0.08 + (received / total) * 0.72)); // the last 20% is preparation
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes.buffer;
};

const start = async () => {
  setProgress(0.08); // three.js itself has arrived
  const buffer = await loadModelBytes();
  const gltf = await new GLTFLoader().parseAsync(buffer, "/assets/3d/");
  setProgress(0.86, "Preparing shaders…");
  if (!introDone) {
    await nextFrame();
    await nextFrame();
  }

  /* -------------------------------------------------------------------- */
  /* Scene                                                                 */
  /* -------------------------------------------------------------------- */

  // same ?v= as this file
  const sibling = (file) => import(`./${file}${new URL(import.meta.url).search}`);
  const gif = posting ? await sibling("gif-look.js") : null;

  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: !gif, powerPreference: "high-performance" });
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.className = "hero-canvas";
  canvas.setAttribute("aria-hidden", "true");

  const scene = new THREE.Scene();
  const drawGif = gif?.gifLook(renderer);
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 80);
  const TAN = Math.tan(THREE.MathUtils.degToRad(14));

  // One white light at exactly "albedo" strength: lit areas show the texture's
  // true colours, the shaded side is a soft cool step (see `ramp`).
  const sun = new THREE.DirectionalLight(0xffffff, Math.PI);
  sun.position.set(1.2, 1.6, 3);
  if (gif) gif.gifLights(scene);
  else scene.add(sun);
  const ramp = new THREE.DataTexture(new Uint8Array([196, 204, 232, 255, 255, 255, 255, 255]), 2, 1, THREE.RGBAFormat);
  ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
  ramp.needsUpdate = true;

  const turntable = new THREE.Group();
  const model = gltf.scene;
  // compileAsync traverses invisible meshes too. Omit the unused shirt's
  // material, texture and shader program from preparation altogether.
  model.getObjectByName("FlexxShirt")?.removeFromParent();
  turntable.add(model);
  scene.add(turntable);
  model.updateMatrixWorld(true);

  const faces = [];
  const skinned = [];
  model.traverse((node) => {
    if (!node.isMesh) return;
    const source = node.material;
    const options = {
      map: source.map,
      alphaTest: source.alphaTest || (source.transparent ? 0.5 : 0),
      side: source.side,
    };
    // the face stays unshaded so the expression reads cleanly
    const isFace = /Face|Eye/i.test(source.name);
    if (gif) node.material = gif.gifPaint(options, isFace);
    else node.material = isFace ? new THREE.MeshBasicMaterial(options) : new THREE.MeshToonMaterial({ ...options, gradientMap: ramp });
    source.dispose();
    node.frustumCulled = false;
    if (node.morphTargetDictionary && "Blink" in node.morphTargetDictionary) faces.push(node);
    if (node.isSkinnedMesh && !/Eye/i.test(source.name)) skinned.push(node); // these get an outline
  });

  const inkWidth = { value: 0.0042 };
  // `back` depth-tests the ink that much further away, so surfaces that nearly
  // touch (chin and neck, hair and brow) don't get broken hairlines between them.
  const makeInk = (back) => {
    const ink = new THREE.MeshBasicMaterial({ color: 0x0a2468, side: THREE.BackSide });
    ink.onBeforeCompile = (shader) => {
      shader.uniforms.uInk = inkWidth;
      shader.uniforms.uBack = { value: back };
      shader.vertexShader = `uniform float uInk;\nuniform float uBack;\nattribute float ink;\n${shader.vertexShader}`
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\n#ifdef USE_SKINNING\n\ttransformed += normalize( objectNormal ) * uInk * ink;\n#else\n\ttransformed += normalize( normal ) * uInk * ink;\n#endif"
        )
        .replace(
          "#include <project_vertex>",
          "#include <project_vertex>\n\tvec4 inkBack = projectionMatrix * ( mvPosition - vec4( 0.0, 0.0, uBack, 0.0 ) );\n\tgl_Position.z = inkBack.z / inkBack.w * gl_Position.w;"
        );
    };
    return ink;
  };
  const ink = makeInk(0.012);
  // The outline is the model swollen along its normals, so it pokes out of
  // hollows too. Eyes, nose and mouth have their own drawn lines: no ink there.
  const inkAmount = (mesh) => {
    const { position, uv } = mesh.geometry.attributes;
    const amount = new Float32Array(position.count).fill(1);
    if (faces.includes(mesh)) {
      for (let i = 0; i < amount.length; i++) {
        const x = Math.abs(position.getX(i));
        const y = position.getY(i);
        if (position.getZ(i) < 0.02) {
          // fluff inside the ears, which has its own corner of the texture
          if (x > 0.055 && y > 1.38 && y < 1.471 && uv.getY(i) < 0.1325) amount[i] = 0;
          continue;
        }
        const eye = Math.hypot((x - 0.045) / 0.044, (y - 1.356) / 0.05);
        const muzzle = Math.hypot(x / 0.082, (y - 1.298) / 0.05);
        amount[i] = THREE.MathUtils.smoothstep(Math.min(eye, muzzle), 1, 1.25);
        // the chin barely clears the neck behind it: a fuller line, or it breaks up
        if (y < 1.262) amount[i] *= 1 + THREE.MathUtils.smoothstep(0.075 - x, 0, 0.03);
      }
    }
    return new THREE.BufferAttribute(amount, 1);
  };
  for (const mesh of gif ? [] : skinned) {
    const scale = mesh.getWorldScale(new THREE.Vector3()).y || 1;
    inkWidth.value = 0.0042 / scale;
    mesh.geometry.setAttribute("ink", inkAmount(mesh));
    const outline = new THREE.SkinnedMesh(mesh.geometry, ink);
    outline.bind(mesh.skeleton, mesh.bindMatrix);
    outline.morphTargetInfluences = mesh.morphTargetInfluences;
    outline.morphTargetDictionary = mesh.morphTargetDictionary;
    outline.frustumCulled = false;
    mesh.parent.add(outline);
  }

  if (listening) {
    const { wearHeadphones } = await sibling("headphones.js");
    wearHeadphones({ model, ink: makeInk(0.001), paint: (color) => new THREE.MeshToonMaterial({ color, gradientMap: ramp }) });
  }

  const setFace = (name, value) => {
    for (const face of faces) {
      const index = face.morphTargetDictionary[name];
      if (index !== undefined) face.morphTargetInfluences[index] = value;
    }
  };

  /* -------------------------------------------------------------------- */
  /* Pose rig                                                              */
  /* -------------------------------------------------------------------- */
  // Every bone's rest rotation is identity in armature space, where ARX faces
  // -Z, its left is -X and up is +Y. A pose is just Euler offsets per bone;
  // each channel chases its target on a spring, which gives the overshoot and
  // follow-through that make it feel alive.

  const FINGERS = ["Index", "Middle", "Ring"];
  const SOFT = /^(Tail|Hair|LeftEar|RightEar)/;
  const rig3 = new Map();
  model.traverse((node) => {
    if (!node.isBone) return;
    rig3.set(node.name, {
      bone: node,
      rest: node.quaternion.clone(),
      target: [0, 0, 0],
      value: [0, 0, 0],
      speed: [0, 0, 0],
      soft: SOFT.test(node.name),
      late: /^(Head|Neck)$/.test(node.name),
    });
  });
  const headBone = rig3.get("Head")?.bone;

  const add = (name, x = 0, y = 0, z = 0) => {
    const joint = rig3.get(name);
    if (!joint) return;
    joint.target[0] += x;
    joint.target[1] += y;
    joint.target[2] += z;
  };
  const sideName = (side) => (side === "L" ? "Left" : "Right");
  const sign = (side) => (side === "L" ? 1 : -1);
  // down: 0 = T-pose, + lowers, - raises. fwd: + swings toward the viewer.
  const arm = (side, down, fwd = 0, twist = 0) => add(`${sideName(side)}Arm`, twist, -sign(side) * fwd, sign(side) * down);
  // bend: elbow folds forward. lift: forearm swings up.
  const fore = (side, bend, lift = 0) => add(`${sideName(side)}ForeArm`, 0, -sign(side) * bend, -sign(side) * lift);
  const hand = (side, x = 0, y = 0, z = 0) => add(`${sideName(side)}Hand`, x, -sign(side) * y, sign(side) * z);
  const fingers = (side, curl, point = false) => {
    for (const finger of FINGERS) {
      const amount = point && finger === "Index" ? 0 : curl;
      for (let i = 1; i <= 3; i++) add(`${sideName(side)}Hand${finger}${i}`, 0, 0, sign(side) * amount);
    }
  };
  // thigh: + lifts the knee forward. knee: + folds the shin back.
  const leg = (side, thigh, knee = 0, out = 0) => {
    add(`${sideName(side)}UpLeg`, thigh, 0, -sign(side) * out);
    add(`${sideName(side)}Leg`, -knee);
  };
  const pulse = (t, a, b, c, d) => THREE.MathUtils.smoothstep(t, a, b) * (1 - THREE.MathUtils.smoothstep(t, c, d));
  // gesture envelope in real seconds: in fast (0.2 s), out soft (0.4 s)
  const envelope = (clock, total) => THREE.MathUtils.smoothstep(clock, 0, 0.2) * (1 - THREE.MathUtils.smoothstep(clock, total - 0.4, total));

  const body = { y: 0, lean: 0, roll: 0, yaw: 0 }; // whole-body targets
  const bodyNow = { y: 0, lean: 0, roll: 0, yaw: 0, vy: 0, vl: 0, vr: 0, vw: 0 };
  const face = { Pleased: 0, WinkBlep: 0, Oh: 0, Ah: 0, Angry: 0, Blink: 0 };
  const look = { x: 0, y: 0, tx: 0, ty: 0 };
  let earFlick = 0;
  let earSide = "L";
  let wag = 1;

  // --- poses ------------------------------------------------------------

  // `free` says how much of each limb the idle pose still owns this frame
  // (a gesture takes its limbs over, so the two blend instead of adding up).
  // The stance is a mascot one: weight on one leg, paws held up by the chest,
  // head cocked, bouncing lightly. `mood` drifts between "both paws up" (0)
  // and "one paw up, other arm loose" (1) so it never freezes into one shape.
  const poseIdle = (time, w, free) => {
    // sines at odd ratios so nothing ticks in sync
    const breath = Math.sin(time * 1.9);
    const sway = Math.sin(time * 0.73);
    const bounce = 0.5 + 0.5 * Math.sin(time * 1.9 + 0.6);
    const mood = THREE.MathUtils.smoothstep(Math.sin(time * 0.23), -0.25, 0.25);
    add("Hips", -0.05, sway * 0.04 * w, 0.07 + sway * 0.03 * w);
    add("Spine", 0.04 + breath * 0.014, -sway * 0.04 * w, -0.06 - sway * 0.03 * w);
    add("Chest", -0.05 + breath * 0.025, 0, -0.03);
    add("Neck", 0.04, 0, 0.03);
    add("Head", 0.02 + bounce * 0.02, 0, 0.07 + Math.sin(time * 0.55) * 0.05 * w);
    add("LeftShoulder", 0, 0, 0.1 - breath * 0.03);
    add("RightShoulder", 0, 0, -0.1 + breath * 0.03);
    // right paw: always up by the chest, wrist flopped
    arm("R", (1.22 + breath * 0.02) * free.armR, 0.42 * free.armR);
    fore("R", (2.05 + sway * 0.06 + bounce * 0.05) * free.armR);
    hand("R", 0, 0, 0.75 * free.armR);
    fingers("R", 0.55 * free.armR);
    // left paw: up too, or hanging loose a little away from the body
    const upL = 1 - mood;
    arm("L", (1.22 * upL + 1.0 * mood + breath * 0.02) * free.armL, (0.42 * upL - 0.1 * mood) * free.armL);
    fore("L", (2.05 * upL + 0.35 * mood - sway * 0.06) * free.armL);
    hand("L", 0, 0, (0.75 * upL - 0.25 * mood) * free.armL);
    fingers("L", (0.55 * upL + 0.2 * mood) * free.armL);
    // weight on the left leg, right knee soft and turned out
    leg("L", (-0.04 + sway * 0.02) * free.legs, 0.05 * free.legs, 0.02 * free.legs);
    leg("R", (0.2 - sway * 0.03) * free.legs, (0.42 + bounce * 0.06) * free.legs, 0.12 * free.legs);
    add("RightFoot", 0.2 * free.legs);
    body.y += -0.008 + bounce * 0.012;
    body.roll += 0.02;
  };

  // Music page: nods on the beat, shifts weight every other beat, elbows pumping.
  const BEAT = 1.85; // beats per second (111 bpm)
  let energy = 0.6; // dances harder while a song plays
  const poseGroove = (time, w, free) => {
    const beat = time * BEAT;
    energy += ((calm.matches ? 0.2 : ARX.playing ? 1.15 : 0.6) - energy) * 0.03;
    const nod = (0.5 + 0.5 * Math.cos(beat * Math.PI * 2)) ** 1.6 * energy; // peaks on the beat
    const side = Math.sin(beat * Math.PI) * energy;
    const slow = Math.sin(beat * Math.PI * 0.25); // turns toward one side, then the other
    add("Hips", -0.04, side * 0.07, side * 0.09);
    add("Spine", 0.05 - nod * 0.05, slow * 0.08, -side * 0.06);
    add("Chest", -0.02 - nod * 0.06, slow * 0.08, -side * 0.05);
    add("Neck", -nod * 0.06, 0, side * 0.03);
    add("Head", 0.1 - nod * 0.2, slow * 0.1 * w, 0.05 + side * 0.09);
    add("LeftShoulder", 0, 0, 0.06 + side * 0.07);
    add("RightShoulder", 0, 0, -0.06 + side * 0.07);
    for (const s of ["L", "R"]) {
      const own = free[`arm${s}`];
      const pump = (s === "L" ? side : -side) * 0.16 - nod * 0.06;
      arm(s, (1.12 - pump * 0.5) * own, (0.5 + pump) * own);
      fore(s, (1.75 + pump) * own, 0.12 * own);
      hand(s, 0, 0, 0.25 * own);
      fingers(s, 1.15 * own);
    }
    leg("L", (0.1 - side * 0.08) * free.legs, (0.22 + nod * 0.14) * free.legs, 0.05 * free.legs);
    leg("R", (0.1 + side * 0.08) * free.legs, (0.22 + nod * 0.14) * free.legs, 0.05 * free.legs);
    body.y += -0.028 * nod;
    body.roll += side * 0.025;
    face.Pleased = Math.max(face.Pleased, THREE.MathUtils.smoothstep(Math.sin(time * 0.5), 0.1, 0.3)); // lost in it half of the time
    wag = 2;
  };

  const GESTURES = {
    // palm pressed on the right cup, eyes shut
    cuff: {
      time: 4.3,
      own: ["armR"],
      run(t, clock) {
        const e = envelope(clock, this.time);
        arm("R", 0.29 * e, 0.86 * e, 0.34 * e);
        fore("R", 2.5 * e, 0.32 * e);
        add("RightForeArm", 0.79 * e);
        hand("R", 0.21 * e, 0.1 * e, -0.45 * e);
        fingers("R", 0.4 * e);
        add("Head", -0.04 * e, 0, -0.12 * e);
        face.Pleased = Math.max(face.Pleased, e);
        look.hold = e;
      },
    },
    // both paws up, side to side
    paws: {
      time: 4.3,
      own: ["armR", "armL"],
      run(t, clock) {
        const e = envelope(clock, this.time);
        const sway = Math.sin(clock * BEAT * Math.PI) * 0.12;
        arm("L", (-1.28 + sway) * e, 0.2 * e);
        arm("R", (-1.2 - sway) * e, 0.2 * e);
        fore("L", 0, (0.45 - sway) * e);
        fore("R", 0, (0.45 + sway) * e);
        fingers("L", 0.1 * e);
        fingers("R", 0.1 * e);
        face.Pleased = Math.max(face.Pleased, e);
        wag = 3;
      },
    },
    // big friendly hello
    wave: {
      time: 2.3,
      own: ["armR"],
      run(t, clock) {
        const e = envelope(clock, this.time);
        const phase = t * Math.PI * 8;
        // Keep the elbow out beside the face. Roll the palm forward, then
        // wave about its local normal with the wrist trailing the forearm.
        arm("R", -0.47 * e, 0.24 * e);
        fore("R", 0.1 * e, (1.32 + Math.sin(phase) * 0.23) * e);
        hand("R", Math.PI / 2 * e, Math.sin(phase - 0.5) * 0.34 * e);
        fingers("R", 0.04 * e);
        look.hold = e;
        add("Head", -0.08 * e, 0.04 * e, -0.16 * e);
        add("Chest", 0, 0, -0.08 * e);
        body.roll += 0.05 * e;
        wag = 2.6;
      },
    },
    // paw on chin, eyes up: "let me think..."
    think: {
      time: 3.2,
      own: ["armR", "armL"],
      run(t, clock) {
        const e = envelope(clock, this.time);
        arm("R", -0.2 * e, 1.25 * e);
        fore("R", 1.75 * e, 0.25 * e);
        fingers("R", 0.9 * e, true);
        arm("L", 0.05 * e, 0.55 * e);
        fore("L", 1.2 * e);
        add("Head", 0.2 * e, -0.3 * e, 0.22 * e + Math.sin(t * 9) * 0.04 * e);
        add("Neck", 0.08 * e);
        body.roll -= 0.04 * e;
        face.Oh = Math.max(face.Oh, e * 0.5);
        look.hold = e;
        wag = 0.4;
      },
    },
    // presents the page like an assistant showing a result
    present: {
      time: 2.8,
      own: ["armR"],
      run(t, clock) {
        const e = envelope(clock, this.time);
        arm("R", -1.05 * e, 0.3 * e);
        fore("R", -0.2 * e, 0.25 * e + Math.sin(t * 16) * 0.06 * e);
        fingers("R", 1.0 * e, true);
        add("Head", 0, -0.55 * pulse(t, 0.08, 0.25, 0.45, 0.62), -0.12 * e);
        add("Head", -0.16 * pulse(t, 0.55, 0.62, 0.68, 0.78)); // little nod
        add("Chest", 0, -0.18 * e);
        body.roll += 0.06 * e;
        face.Pleased = Math.max(face.Pleased, pulse(t, 0.5, 0.6, 0.85, 1));
        look.hold = pulse(t, 0.05, 0.2, 0.45, 0.6);
      },
    },
    // happy hop (also the click reaction)
    hop: {
      time: 1.0,
      own: ["armR", "armL", "legs"],
      flat: true,
      run(t) {
        const crouch = pulse(t, 0, 0.14, 0.16, 0.26) + pulse(t, 0.62, 0.7, 0.72, 0.86) * 0.7;
        const air = pulse(t, 0.16, 0.3, 0.5, 0.68);
        body.y += Math.sin(THREE.MathUtils.clamp((t - 0.16) / 0.5, 0, 1) * Math.PI) * 0.2 - crouch * 0.07;
        const down = THREE.MathUtils.lerp(1.22, -1.75, air);
        arm("L", down, 0.42 * (1 - air) + 0.15 * air);
        arm("R", down, 0.42 * (1 - air) + 0.15 * air);
        fore("L", 2.05 * (1 - air) - 0.4 * air, 0.5 * air);
        fore("R", 2.05 * (1 - air) - 0.4 * air, 0.5 * air);
        hand("L", 0, 0, 0.75 * (1 - air));
        hand("R", 0, 0, 0.75 * (1 - air));
        fingers("L", 0.55 - 0.95 * air);
        fingers("R", 0.55 - 0.95 * air);
        leg("L", 0.9 * air + 0.5 * crouch, 1.5 * air + 0.9 * crouch, 0.12 * air);
        leg("R", 0.5 * air + 0.5 * crouch, 1.1 * air + 0.9 * crouch, 0.12 * air);
        add("Spine", -0.2 * crouch + 0.12 * air);
        add("Head", 0.2 * air);
        face.Pleased = 1;
        wag = 3;
      },
    },
    // curious head tilt with perked ears
    tilt: {
      time: 1.7,
      run(t, clock) {
        const e = envelope(clock, this.time);
        add("Head", 0.06 * e, 0, 0.36 * e);
        add("Neck", 0, 0, 0.1 * e);
        add("LeftEar_Bone_01", 0.25 * e);
        add("RightEar_Bone_01", 0.25 * e);
        body.roll -= 0.05 * e;
        face.Oh = Math.max(face.Oh, e * 0.7);
      },
    },
    // big stretch, eyes shut
    stretch: {
      time: 2.6,
      own: ["armR", "armL"],
      run(t, clock) {
        const e = envelope(clock, this.time);
        // a Y shape: up and out, so the arms never pass through the head
        arm("L", -1.2 * e, -0.12 * e);
        arm("R", -1.2 * e, -0.12 * e);
        fore("L", 0, 0.12 * e);
        fore("R", 0, 0.12 * e);
        fingers("L", -0.5 * e);
        fingers("R", -0.5 * e);
        add("Spine", 0.14 * e);
        add("Chest", 0.14 * e);
        add("Head", 0.22 * e, 0, Math.sin(t * 7) * 0.06 * e);
        body.y += 0.04 * e;
        face.Blink = Math.max(face.Blink, pulse(t, 0.1, 0.25, 0.7, 0.85));
        face.Ah = Math.max(face.Ah, e * 0.6);
        look.hold = e;
        wag = 0.3;
      },
    },
    // Chat page: hammering out a reply, eyes on the keys
    type: {
      time: Infinity,
      own: ["armR", "armL"],
      run(t, clock) {
        const e = THREE.MathUtils.smoothstep(clock, 0, 0.2);
        for (const s of ["L", "R"]) {
          const tap = Math.max(0, Math.sin(clock * 15 + (s === "L" ? 0 : Math.PI)));
          arm(s, 1.1 * e, (0.8 + tap * 0.05) * e);
          fore(s, 0.95 * e, (0.5 + tap * 0.3) * e);
          hand(s, 0, 0, (0.35 + tap * 0.35) * e);
          fingers(s, (0.3 + tap * 0.3) * e);
        }
        add("Head", -0.2 * e, Math.sin(clock * 2.1) * 0.14 * e, 0.04 * e);
        add("Chest", -0.08 * e);
        look.hold = e;
        wag = 1.8;
      },
    },
    // Chat page: paw under the chin, arms half folded
    ponder: {
      time: 3.4,
      own: ["armR", "armL"],
      run(t, clock) {
        const e = envelope(clock, this.time);
        arm("R", 0.75 * e, 0.9 * e);
        fore("R", 2.25 * e, 0.35 * e);
        hand("R", 0, 0, 0.1 * e);
        fingers("R", e);
        arm("L", 0.95 * e, 0.7 * e);
        fore("L", 1.5 * e, -0.1 * e);
        add("Head", 0.14 * e, -0.16 * e, (0.16 + Math.sin(clock * 3) * 0.04) * e);
        look.hold = e;
        wag = 0.5;
      },
    },
    // Chat page: ears back, glaring
    mad: {
      time: 2.6,
      run(t, clock) {
        const e = envelope(clock, this.time);
        add("Head", -0.16 * e, Math.sin(clock * 22) * 0.05 * e, 0);
        add("LeftEar_Bone_01", -0.2 * e, 0, 0.5 * e);
        add("RightEar_Bone_01", -0.2 * e, 0, -0.5 * e);
        face.Angry = e;
        look.hold = e;
        wag = 0.2;
      },
    },
    // intro: head pops up over the bottom edge, paws on the "ledge", looks around
    peek: {
      time: Infinity,
      run(t, clock) {
        const scan = pulse(clock, 0.42, 0.5, 0.98, 1.08);
        arm("L", 1.05, 0.75);
        arm("R", 1.05, 0.75);
        fore("L", 2.2);
        fore("R", 2.2);
        hand("L", 0, 0, 0.6);
        hand("R", 0, 0, 0.6);
        fingers("L", 0.5);
        fingers("R", 0.5);
        add("Head", 0.12, Math.sin((clock - 0.42) * 10.5) * 0.5 * scan, 0.14 * (1 - scan)); // one glance each way
        add("LeftEar_Bone_01", 0.2);
        add("RightEar_Bone_01", 0.2);
        face.Oh = scan * 0.8;
        face.Pleased = pulse(clock, 1.0, 1.1, 9, 10);
        wag = 2;
      },
    },
    // intro: finger cocked back, eyes on the glass
    wind: {
      time: Infinity,
      run() {
        arm("R", 0.5, 0.55);
        fore("R", 2.3);
        fingers("R", 1.3, true);
        arm("L", 1.2, 0.4);
        fore("L", 2.0);
        hand("L", 0, 0, 0.7);
        fingers("L", 0.55);
        add("Chest", 0.06, -0.22);
        add("Head", 0.05, 0.1, -0.12);
        face.Oh = 0.6;
        wag = 3;
      },
    },
    // intro: right index finger straight at the lens
    poke: {
      time: Infinity,
      run() {
        arm("R", 0.02, 1.38);
        fore("R", 0.06);
        hand("R", 0, 0, -0.1);
        fingers("R", 1.45, true);
        arm("L", 1.2, 0.3);
        fore("L", 1.9);
        hand("L", 0, 0, 0.7);
        fingers("L", 0.55);
        add("Chest", -0.06, 0.28);
        add("Spine", -0.08, 0.12);
        add("Head", 0.06, -0.18, 0.12);
        face.Pleased = 1;
        wag = 3;
      },
    },
    // intro: bounced off, delighted
    cheer: {
      time: Infinity,
      run(t, clock) {
        const flap = Math.sin(clock * 16) * 0.12;
        arm("L", -1.3 + flap, 0.25);
        arm("R", -1.3 - flap, 0.25);
        fore("L", -0.2, 0.7);
        fore("R", -0.2, 0.7);
        fingers("L", -0.5);
        fingers("R", -0.5);
        leg("L", 0.7, 1.3, 0.1);
        leg("R", 0.25, 0.8, 0.1);
        add("Head", 0.1, 0, flap);
        face.Pleased = 1;
        wag = 3;
      },
    },
  };
  const IDLE_GESTURES = listening ? (calm.matches ? ["tilt"] : ["cuff", "paws", "tilt"]) : posting ? (calm.matches ? ["tilt"] : ["tilt", "ponder", "tilt", "stretch"]) : ["wave", "think", "present", "tilt", "stretch", "hop", "tilt", "wave"];

  let gesture = null;
  let gestureClock = 0;
  let nextGesture = 3;
  let lastGesture = "";
  const LINES = { wave: "hi hi!", think: "hmm\u2026", present: "look, a website", tilt: "?", stretch: "*yawn*", hop: "boop!" };
  const sayEl = document.querySelector("[data-hero-say]");
  let sayTimer = 0;
  const say = (name, hold) => {
    if (!sayEl) return;
    clearTimeout(sayTimer);
    sayEl.dataset.gesture = name;
    sayEl.textContent = LINES[name];
    sayEl.classList.remove("is-on");
    void sayEl.offsetWidth; // restart the pop
    sayEl.classList.add("is-on");
    sayTimer = setTimeout(() => sayEl.classList.remove("is-on"), hold * 1000);
  };
  const act = (name) => {
    if (!GESTURES[name]) return;
    gesture = GESTURES[name];
    gestureClock = 0;
    lastGesture = name;
    if (idle && LINES[name]) say(name, Math.max(1.1, gesture.time - 0.35));
  };
  ARX.act = act; // handy from the console: ARX.act("wave")

  /* -------------------------------------------------------------------- */
  /* Camera rig                                                            */
  /* -------------------------------------------------------------------- */

  const SHOTS = {
    // straight-on intro shot: ARX flies at the lens from far away
    boop: { dir: [0, 0.02, 1], look: [0, 1.22, 0], height: 1.6, width: 1.15, shift: 0 },
    // resting framing inside the page hero
    hero: posting
      ? { dir: [0.03, 0.03, 1], look: [0, 1.22, 0], height: 0.94, width: 0.94, shift: 0 }
      : listening
      ? { dir: [-0.12, -0.05, 1], look: [0, 1.3, 0], height: 0.98, width: 0.9, shift: 0 }
      : { dir: [0.04, 0.05, 1], look: [0, 0.86, 0], height: 1.98, width: 1.5, shift: 0 },
  };
  const rig = { pos: new THREE.Vector3(), look: new THREE.Vector3(), shift: 0 };
  const goal = { pos: new THREE.Vector3(), look: new THREE.Vector3(), shift: 0 };
  let shotName = "hero";
  let size = { w: 1, h: 1 };

  const aimShot = (name, snap = false) => {
    shotName = name;
    const shot = SHOTS[name];
    const aspect = size.w / size.h;
    const view = Math.max(shot.height, shot.width / aspect);
    const distance = view / (2 * TAN);
    goal.look.fromArray(shot.look);
    goal.pos.fromArray(shot.dir).normalize().multiplyScalar(distance).add(goal.look);
    goal.shift = aspect > 1.15 ? shot.shift : 0;
    if (snap) {
      rig.pos.copy(goal.pos);
      rig.look.copy(goal.look);
      rig.shift = goal.shift;
    }
  };

  const resize = () => {
    const w = canvas.clientWidth || canvas.parentElement?.clientWidth || innerWidth;
    const h = canvas.clientHeight || canvas.parentElement?.clientHeight || innerHeight;
    if (!w || !h) return;
    // Limit the full-screen multisampled buffer on large and high-DPI displays.
    const ratio = gif ? 1 / gif.pixelFor(w) : canvas.classList.contains("is-intro") ? ARX.effectRatio(w, h, 1.5) : Math.min(devicePixelRatio || 1, 2);
    if (size.w === w && size.h === h && renderer.getPixelRatio() === ratio) return;
    size = { w, h };
    renderer.setDrawingBufferSize(w, h, ratio);
    camera.aspect = w / h;
    aimShot(shotName, true);
  };

  /* -------------------------------------------------------------------- */
  /* Interaction                                                           */
  /* -------------------------------------------------------------------- */

  let spin = 0;
  let spinVelocity = 0;
  let spinTarget = 0;
  let spinPrev = 0;
  let dragging = null;
  let blep = 0;
  let squash = 0;
  let nextBlink = 2;
  let blink = 0;
  let pointerAt = 0; // last time the pointer moved
  let pointerNear = false;

  addEventListener(
    "pointermove",
    (event) => {
      const rect = canvas.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height * 0.3;
      // a glance toward the pointer, never a full turn away from the viewer
      look.tx = THREE.MathUtils.clamp((event.clientX - cx) / (innerWidth * 0.6), -0.6, 0.6);
      look.ty = THREE.MathUtils.clamp((event.clientY - cy) / (innerHeight * 0.9), -0.45, 0.4);
      pointerAt = performance.now();
      const near = Math.hypot(event.clientX - cx, event.clientY - (rect.top + rect.height / 2)) < rect.width * 0.75;
      if (near && !pointerNear && idle && !gesture) {
        earFlick = 1; // notices you coming over
        act(Math.random() < 0.5 ? "tilt" : listening ? "paws" : "wave");
      }
      pointerNear = near;
    },
    { passive: true }
  );

  const react = (x, y) => {
    spinTarget += Math.PI * 2;
    blep = 1.3;
    squash = 0.5;
    act("hop");
    ARX.burst?.(x, y, 34, 1.4);
    ARX.ripple?.(x, y);
  };

  if (poke) {
    poke.addEventListener("pointerdown", (event) => {
      dragging = { id: event.pointerId, x: event.clientX, moved: 0 };
      poke.setPointerCapture(event.pointerId);
    });
    poke.addEventListener("pointermove", (event) => {
      if (!dragging || dragging.id !== event.pointerId) return;
      const dx = event.clientX - dragging.x;
      dragging.x = event.clientX;
      dragging.moved += Math.abs(dx);
      spinVelocity = dx * 0.6;
      spin += dx * 0.012;
      spinTarget = spin;
    });
    const release = (event) => {
      if (!dragging || dragging.id !== event.pointerId) return;
      const moved = dragging.moved;
      dragging = null;
      if (moved < 6) react(event.clientX, event.clientY);
      else spinTarget = Math.round((spin + spinVelocity * 0.05) / (Math.PI * 2)) * Math.PI * 2;
    };
    poke.addEventListener("pointerup", release);
    poke.addEventListener("pointercancel", release);
    poke.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      const rect = poke.getBoundingClientRect();
      react(rect.left + rect.width / 2, rect.top + rect.height / 2);
    });
  }

  /* -------------------------------------------------------------------- */
  /* Loop                                                                  */
  /* -------------------------------------------------------------------- */

  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const clock = new THREE.Clock();
  let visible = true;
  let idle = false;
  let running = false;
  let flight = null; // intro choreography: drives the turntable through space
  let stiff = 1; // > 1 makes every joint snappier (used for the boop)
  let wander = { x: 0, y: 0, until: 0 };

  const spring = (value, speed, target, dt, k, c) => {
    const next = speed + (k * (target - value) - c * speed) * dt;
    return [value + next * dt, next];
  };

  const step = (dt, time) => {
    // --- build this frame's target pose --------------------------------
    for (const joint of rig3.values()) joint.target[0] = joint.target[1] = joint.target[2] = 0;
    body.y = body.lean = body.roll = body.yaw = 0;
    for (const key in face) face[key] = 0;
    look.hold = 0;
    wag = 1;

    if (idle) {
      // pick something to do every few seconds
      nextGesture -= dt;
      if (!gesture && nextGesture <= 0 && !dragging) {
        let name = lastGesture;
        while (name === lastGesture) name = IDLE_GESTURES[(Math.random() * IDLE_GESTURES.length) | 0];
        act(name);
      }
    }
    if (ARX.hold && GESTURES[ARX.hold[0]]) {
      // debugging aid: ARX.hold = ["wave", 0.5] freezes a gesture mid-way
      gesture = GESTURES[ARX.hold[0]];
      gestureClock = ARX.hold[1] * (Number.isFinite(gesture.time) ? gesture.time : 1) - dt;
    }
    if (gesture) {
      gestureClock += dt;
      gesture.run(Math.min(1, gestureClock / gesture.time), gestureClock);
      if (gestureClock >= gesture.time) {
        gesture = null;
        nextGesture = 3.2 + Math.random() * 3.6; // mostly it just stands there breathing
      }
    }
    if (idle && !ARX.hold?.[2]) {
      const free = { armL: 1, armR: 1, legs: 1 };
      if (gesture?.own) {
        const t = Math.min(1, gestureClock / gesture.time);
        const taken = gesture.flat ? 1 : envelope(gestureClock, gesture.time);
        for (const limb of gesture.own) free[limb] = 1 - taken;
      }
      (listening ? poseGroove : poseIdle)(time, gesture ? 0.75 : 1, free);
    }

    // eyes on the pointer; when it has been still for a while, glance around
    let gx = look.tx;
    let gy = look.ty;
    if (performance.now() - pointerAt > 1800) {
      // pointer is resting: look straight at the viewer, with a short glance aside now and then
      if (time > wander.until) {
        const glance = Math.random() < 0.3;
        wander = {
          x: glance ? (Math.random() - 0.5) * 0.7 : 0,
          y: glance ? (Math.random() - 0.5) * 0.3 : 0,
          until: time + (glance ? 0.9 : 2.5 + Math.random() * 3),
        };
      }
      gx = wander.x;
      gy = wander.y;
    }
    const follow = idle ? 1 - look.hold : 0;
    const chase = 1 - Math.exp(-12 * dt);
    look.x += (gx * follow - look.x) * chase;
    look.y += (gy * follow - look.y) * chase;
    add("Spine", 0, look.x * 0.12);
    add("Chest", -look.y * 0.05, look.x * 0.14);
    add("Neck", -look.y * 0.14, look.x * 0.24);
    add("Head", -look.y * 0.3, look.x * 0.46, -look.x * 0.07);

    // tail wags (faster when happy), ears flick now and then
    const turn = THREE.MathUtils.clamp((spin - spinPrev) / Math.max(dt, 0.001), -8, 8);
    spinPrev = spin;
    for (let i = 1; i <= 8; i++) {
      add(`Tail_Bone_0${i}`, Math.sin(time * 1.3 - i * 0.4) * 0.03, Math.sin(time * 2.4 * Math.min(wag, 2.2) - i * 0.6) * (0.07 + i * 0.012) * Math.min(wag + 0.4, 2) + turn * 0.03, 0);
    }
    for (let i = 1; i <= 5; i++) add(`Hair_Bone_0${i}`, Math.sin(time * 2.1 - i * 0.5) * 0.02, 0, turn * 0.02);
    earFlick -= dt * 4;
    if (earFlick < -1.2 - Math.random() * 40) {
      earFlick = 1;
      earSide = Math.random() < 0.5 ? "L" : "R";
    }
    const flick = Math.max(0, earFlick) * Math.sin(Math.max(0, earFlick) * Math.PI);
    add(`${sideName(earSide)}Ear_Bone_01`, 0.1 * flick, 0, sign(earSide) * 0.5 * flick);
    add(`${sideName(earSide)}Ear_Bone_02`, 0, 0, sign(earSide) * 0.3 * flick);
    add("LeftEar_Bone_01", 0, 0, turn * 0.03);
    add("RightEar_Bone_01", 0, 0, turn * 0.03);

    // --- springs -> bones -----------------------------------------------
    for (const joint of rig3.values()) {
      // body leads, head trails a beat, tail/ears/hair trail further
      const k = joint.soft ? 60 : joint.late ? 95 * stiff : 170 * stiff;
      const c = joint.soft ? 6.5 : joint.late ? 11 * Math.sqrt(stiff) : 17 * Math.sqrt(stiff);
      for (let i = 0; i < 3; i++) {
        [joint.value[i], joint.speed[i]] = spring(joint.value[i], joint.speed[i], joint.target[i], dt, k, c);
      }
      euler.set(joint.value[0], joint.value[1], joint.value[2]);
      joint.bone.quaternion.copy(joint.rest).multiply(quat.setFromEuler(euler));
    }

    // --- face -------------------------------------------------------------
    nextBlink -= dt;
    if (nextBlink <= 0) {
      blink = 0.16;
      nextBlink = Math.random() < 0.2 ? 0.3 : 1.8 + Math.random() * 3.5; // sometimes a double blink
    }
    blink = Math.max(0, blink - dt);
    blep = Math.max(0, blep - dt);
    squash = Math.max(0, squash - dt * 3.2);
    const blepNow = Math.min(1, blep * 4);
    const happy = blepNow > 0 ? 0 : face.Pleased;
    setFace("WinkBlep", blepNow);
    setFace("Pleased", happy);
    setFace("Angry", face.Angry);
    setFace("Oh", blepNow > 0 ? 0 : face.Oh);
    setFace("Ah", blepNow > 0 ? 0 : face.Ah);
    setFace("Blink", blepNow > 0 || happy > 0.3 ? 0 : Math.max(face.Blink, Math.sin((blink / 0.16) * Math.PI)));

    // --- whole body -----------------------------------------------------
    if (!dragging) spin += (spinTarget - spin) * (1 - Math.exp(-6 * dt));
    [bodyNow.y, bodyNow.vy] = spring(bodyNow.y, bodyNow.vy, body.y, dt, 260, 20);
    [bodyNow.roll, bodyNow.vr] = spring(bodyNow.roll, bodyNow.vr, body.roll, dt, 90, 10);
    const beat = 1 + (ARX.level || 0) * 0.06;
    const squish = squash * squash - bodyNow.vy * 0.05;
    turntable.scale.set(beat * (1 + squish * 0.16), beat * (1 + squish * 0.1 + bodyNow.vy * 0.04), beat * (1 - squish * 0.45));
    if (flight) flight(dt);
    else {
      turntable.position.set(0, bodyNow.y, 0);
      turntable.rotation.set(0, spin + look.x * 0.1 * follow, bodyNow.roll);
    }
  };

  const render = () => {
    camera.position.copy(rig.pos);
    camera.lookAt(rig.look);
    camera.clearViewOffset();
    if (Math.abs(rig.shift) > 0.001) {
      camera.setViewOffset(size.w, size.h, rig.shift * size.w, 0, size.w, size.h);
    }
    if (drawGif) drawGif(scene, camera);
    else renderer.render(scene, camera);
  };

  let nextDraw = 0;
  const tick = () => {
    if (!running) return;
    if (document.hidden || (!visible && introDone)) {
      running = false;
      return;
    }
    requestAnimationFrame(tick);
    // Simulate in small fixed-ish steps so the springs stay stable and the
    // timeline keeps real time even when the frame rate drops.
    const frame = Math.min(0.35, clock.getDelta());
    const steps = Math.max(1, Math.ceil(frame / 0.034));
    const dt = frame / steps;
    for (let i = 0; i < steps; i++) step(dt, clock.elapsedTime - frame + dt * (i + 1));

    const ease = Math.min(1, frame * 3.2);
    rig.pos.lerp(goal.pos, ease);
    rig.look.lerp(goal.look, ease);
    rig.shift += (goal.shift - rig.shift) * ease;
    if (gif && clock.elapsedTime < nextDraw) return; // a GIF only has so many frames
    nextDraw = clock.elapsedTime + 1 / gif?.FPS;
    render();
  };
  const run = () => {
    // Visibility observers can fire during compilation. Only the intro
    // timeline or the docked mascot may start the simulation clock.
    if (running || (!flight && !idle)) return;
    running = true;
    clock.getDelta();
    requestAnimationFrame(tick);
  };

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) run();
  }).observe(stage);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) run();
  });
  new ResizeObserver(resize).observe(stage);
  addEventListener("resize", resize);

  const dock = (animate) => {
    const wasOnScreen = canvas.isConnected;
    flight = null;
    stiff = 1;
    canvas.classList.remove("is-intro");
    stage.append(canvas);
    resize();
    aimShot("hero", true);
    if (heroStatus) heroStatus.textContent = "online";
    idle = true;
    lastGesture = "";
    gesture = null;
    if (animate && wasOnScreen) {
      // rise from below the window's top edge with a little overshoot
      const RISE_UP = 0.8;
      let rise = 0;
      turntable.position.set(0, -1.3, 0);
      turntable.rotation.set(0, 0, 0);
      render(); // so the moved canvas never shows a stale frame
      canvas.classList.add("is-ready");
      flight = (dt) => {
        rise += dt;
        const p = Math.min(1, rise / RISE_UP);
        const out = 1 + 1.9 * (p - 1) ** 3 + 0.9 * (p - 1) ** 2; // soft, small overshoot
        turntable.position.set(0, -1.3 * (1 - out) + bodyNow.y, 0);
        turntable.rotation.set(0, spin, bodyNow.roll);
        if (p >= 1) {
          flight = null;
          squash = 0.18;
          act(listening ? "cuff" : "wave");
        }
      };
    } else {
      nextGesture = 0.6;
      requestAnimationFrame(() => canvas.classList.add("is-ready"));
    }
    run();
  };

  /* -------------------------------------------------------------------- */
  /* Intro timeline                                                        */
  /* -------------------------------------------------------------------- */

  // Draw a real, in-frame pose at the final resolution while the canvas is
  // transparent. Compilation alone misses first-use work in the GPU driver.
  const warm = async () => {
    const compiled = renderer.compileAsync(scene, camera);
    model.traverse((node) => {
      if (node.material?.map) renderer.initTexture(node.material.map);
    });
    renderer.initTexture(ramp);
    await compiled;
    setProgress(0.94);
    render();
    await ARX.waitForGPU?.(renderer.getContext()); // only fx.js pages track this
    if (introDone) return;
    await ARX.wallpaperReady;
    setProgress(0.98, "Finishing…");
    await Promise.race([document.fonts?.ready, wait(2500)]);
    await nextFrame();
    await nextFrame();
    setProgress(1, "Ready");
  };

  if (introDone) {
    // No intro this visit (or it was skipped while loading): just pop in.
    stage.append(canvas);
    resize();
    aimShot("hero", true);
    await warm();
    dock(false);
    return;
  }

  canvas.classList.add("is-intro");
  document.body.append(canvas);
  resize();
  aimShot("boop", true);
  act("peek");
  // start already posed instead of springing out of a T-pose
  GESTURES.peek.run(0, 0);
  for (const joint of rig3.values()) joint.value = [...joint.target];

  step(0, 0);
  await warm();
  if (!introDone) await wait(260); // let "100%" be seen
  if (introDone) return dock(false); // skipped while preparing
  moveCanvasToHero = () => dock(true);
  turntable.position.set(0, -1.7, 0);
  render();
  canvas.classList.add("is-ready");

  // pop up from under the screen -> look around -> stand up -> cock the
  // finger -> boop the glass with the right index finger -> bounce back
  // Pacing (seconds). Short build-up, a clear anticipation, then the poke
  // lands in ~6 frames and holds on the glass just long enough to read.
  const RISE = 0.42;
  const LOOK = 0.36;
  const UP = 0.28;
  const WIND = 0.26;
  const POKE = 0.1;
  const HOLD = 0.12;
  const DUCK_AT = 0.22; // after the recoil starts
  const DUCK = 0.26;
  const tipBone = rig3.get("RightHandIndex3")?.bone || headBone;
  const below = new THREE.Vector3(0, -1.7, 0);
  const ledge = new THREE.Vector3(0, -0.56, 0);
  const stand = new THREE.Vector3(0.1, -0.1, 0);
  const pos = new THREE.Vector3();
  const reachTo = new THREE.Vector3();
  const tipAt = new THREE.Vector3();
  const lens = new THREE.Vector3();
  const back = (t) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2; // overshoots
  let clockIn = 0;
  let stageName = "peek";
  let hit = false;
  let onHit = () => {};
  const booped = new Promise((resolve) => (onHit = resolve));
  const enter = (name) => {
    if (stageName === name) return;
    stageName = name;
    act(name);
  };

  flight = (dt) => {
    clockIn += dt;
    let t = clockIn;
    let lean = 0;
    let roll = 0;
    let yaw = 0;
    if (t < RISE + LOOK) {
      pos.lerpVectors(below, ledge, back(Math.min(1, t / RISE)));
      roll = Math.sin(t * 3) * 0.04;
    } else if ((t -= RISE + LOOK) < UP) {
      pos.lerpVectors(ledge, stand, back(t / UP));
      yaw = -0.2 * (t / UP);
    } else {
      // where the turntable has to be for the fingertip to touch the lens
      // (a little below centre and not too close, so the face stays in frame)
      camera.getWorldDirection(lens).multiplyScalar(0.92).add(camera.position);
      lens.y -= 0.17;
      reachTo.copy(lens).sub(tipBone.getWorldPosition(tipAt).sub(turntable.position));
      t -= UP;
      if (t < WIND) {
        enter("wind");
        intro.classList.add("is-wind"); // the whole scene tightens with the wind-up
        stiff = 2.2;
        const p = Math.sin((t / WIND) * Math.PI * 0.5);
        pos.copy(stand).setZ(-0.22 * p);
        lean = -0.1 * p;
        yaw = -0.2 - 0.12 * p;
      } else if (t < WIND + POKE) {
        enter("poke");
        stiff = 5;
        const p = ((t - WIND) / POKE) ** 2;
        pos.copy(stand).setZ(-0.22).lerp(reachTo, p);
        lean = 0.12 * p;
        yaw = -0.32 + 0.5 * p;
      } else {
        if (!hit) {
          hit = true;
          squash = 0.55;
          // screen position of the fingertip = where the ripple starts
          tipBone.getWorldPosition(tipAt).project(camera);
          onHit({
            x: THREE.MathUtils.clamp((tipAt.x * 0.5 + 0.5) * innerWidth, innerWidth * 0.2, innerWidth * 0.8),
            y: THREE.MathUtils.clamp((-tipAt.y * 0.5 + 0.5) * innerHeight, innerHeight * 0.2, innerHeight * 0.8),
          });
        }
        // finger stays on the glass for a beat, then a springy recoil
        const s = Math.max(0, t - WIND - POKE - HOLD);
        if (s > 0) {
          enter("cheer");
          stiff = 1;
        }
        const k = Math.exp(-s * 6) * Math.cos(s * 9);
        pos.copy(stand).lerp(reachTo, s > 0 ? Math.max(-0.2, k) : 1);
        lean = 0.12 * Math.exp(-s * 6);
        yaw = 0.18 * Math.exp(-s * 3);
        // ...then drop back down out of frame the way it came (ease-in)
        const duck = THREE.MathUtils.clamp((s - DUCK_AT) / DUCK, 0, 1);
        pos.y -= 2.4 * duck * duck;
      }
    }
    turntable.position.copy(pos);
    turntable.position.y += bodyNow.y;
    turntable.rotation.set(lean, yaw, roll);
  };

  intro.dataset.phase = "fly";
  setTimeout(() => introTitle?.classList.add("is-in"), 200);
  run();

  const at = (await Promise.race([booped, wait(6000)])) || { x: innerWidth / 2, y: innerHeight / 2 };
  if (introSkipped) return;
  root.style.setProperty("--bx", `${at.x.toFixed(0)}px`);
  root.style.setProperty("--by", `${at.y.toFixed(0)}px`);
  intro.dataset.phase = "boop";
  introTop.classList.add("is-out");
  // the wallpaper underneath ripples out from the fingertip as it is revealed
  for (const delay of [0, 110, 240]) setTimeout(() => ARX.ripple?.(at.x, at.y), delay);
  ARX.burst?.(at.x, at.y, 54, 1.7);
  ARX.boop = { x: at.x, y: at.y, t: performance.now() }; // windows burst out from here
  // the page opens on the very frame the finger lands; ARX ducks and reappears
  if (introTitle?.classList.contains("is-in")) root.classList.add("arx-title"); // the page title waits for the hand-over
  introTitle?.classList.add("is-on"); // stays displayed (and keeps its finished animation) past the intro
  finishIntro((HOLD + DUCK_AT + DUCK) * 1000 + 40);
  morphTitle();
};

start().catch((error) => {
  console.warn("[arx] 3D mascot unavailable:", error);
  if (heroStatus) heroStatus.textContent = "2d mode";
  finishIntro();
});
