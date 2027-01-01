/*
  ARX's headphones on the Music page, modelled on the Coloud Boom that Nokia sold
  with its Lumias in 2013, in pink and white. Everything that was coloured there
  is pink, everything that was black (padding, cushions, straps, cable) is white.

  Measured in metres around the middle between the ears, ARX facing +Z, its left
  at +X. The set hangs on the head bone; the cable also holds on to the body.
*/
import * as THREE from "three";

const PINK = 0xff7cbf;
const DISC = 0xff55a9; // the flat side of the cups, a shade deeper so the edge shows
const WHITE = 0xffffff;
const DEEP = 0xc40068; // the holes

const CENTER = [-0.002, 1.335, 0.006]; // between the ears, in the model's rest pose
// Half an ellipse, cut off above the cups. It presses the hair, whose top is
// 0.12 to 0.15 above the centre, a little flat and leans forward to pass in front of the ears.
const BAND = { x: 0.119, y: 0.14, end: 0.485, tilt: 0.23, ahead: 0.008, width: 0.0165 };
// A cup is a cone cut short: wide at the cushion, a smaller flat disc outside.
const CUP = { x: 0.134, radius: 0.0545, face: 0.79, depth: 0.029, toe: 0.3, lean: 0.05 };

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// The outline of a rounded rectangle (a circle when round = 2) with its normals.
const section = (halfWidth, halfHeight, round = 5, steps = 16) =>
  Array.from({ length: steps }, (_, k) => {
    const c = Math.cos((k / steps) * Math.PI * 2);
    const s = Math.sin((k / steps) * Math.PI * 2);
    const u = Math.sign(c) * Math.abs(c) ** (2 / round);
    const v = Math.sign(s) * Math.abs(s) ** (2 / round);
    const nu = (Math.sign(u) * Math.abs(u) ** (round - 1)) / halfWidth;
    const nv = (Math.sign(v) * Math.abs(v) ** (round - 1)) / halfHeight;
    const length = Math.hypot(nu, nv);
    return { u: u * halfWidth, v: v * halfHeight, nu: nu / length, nv: nv / length };
  });

// A bar with that outline along a line of points. `up` is the way its flat side
// faces at a point, `swell` scales its thickness below the line there. Draw again when the points move.
const bar = (shape, count, up, swell = () => 1) => {
  const around = shape.length;
  const rings = count + 2; // one more at each end, drawn together to close it
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(new Float32Array(rings * around * 3), 3);
  const normal = new THREE.BufferAttribute(new Float32Array(rings * around * 3), 3);
  const index = [];
  for (let i = 0; i < rings - 1; i++) {
    for (let k = 0; k < around; k++) {
      const a = i * around + k;
      const b = i * around + ((k + 1) % around);
      index.push(a, b, a + around, b, b + around, a + around);
    }
  }
  geometry.setAttribute("position", position);
  geometry.setAttribute("normal", normal);
  geometry.setIndex(index);
  const along = v3();
  const out = v3();
  const side = v3();
  const draw = (points) => {
    for (let i = 0; i < rings; i++) {
      const at = Math.max(0, Math.min(count - 1, i - 1));
      const cap = i === 0 ? -1 : i === rings - 1 ? 1 : 0;
      const edge = at === 0 ? -0.6 : at === count - 1 ? 0.6 : 0;
      along.subVectors(points[Math.min(count - 1, at + 1)], points[Math.max(0, at - 1)]).normalize();
      up(at / (count - 1), out);
      out.addScaledVector(along, -out.dot(along)).normalize();
      side.crossVectors(out, along);
      const p = points[at];
      const thick = swell(at / (count - 1));
      shape.forEach(({ u, v: flat, nu, nv }, k) => {
        const v = flat < 0 ? flat * thick : flat;
        const size = cap ? 0 : 1;
        const j = i * around + k;
        position.setXYZ(j, p.x + (side.x * u + out.x * v) * size, p.y + (side.y * u + out.y * v) * size, p.z + (side.z * u + out.z * v) * size);
        const a = cap || edge;
        const b = cap ? 0 : 1;
        normal.setXYZ(j, (side.x * nu + out.x * nv) * b + along.x * a, (side.y * nu + out.y * nv) * b + along.y * a, (side.z * nu + out.z * nv) * b + along.z * a);
      });
    }
    position.needsUpdate = normal.needsUpdate = true;
  };
  return { geometry, draw };
};

// A turned part, its axis along +X. Creased ones are soft leather.
const turned = (profile, creased = false) => {
  const geometry = new THREE.LatheGeometry(profile.map(([r, x]) => new THREE.Vector2(r, x)), creased ? 240 : 56);
  if (creased) {
    const { position } = geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const a = Math.atan2(position.getZ(i), position.getX(i));
      const fold = 1 + 0.011 * Math.cos(a * 29) + 0.009 * Math.cos(a * 43 + 1 + position.getY(i) * 90);
      position.setXYZ(i, position.getX(i) * fold, position.getY(i), position.getZ(i) * fold);
    }
    geometry.computeVertexNormals();
  }
  return geometry.rotateZ(-Math.PI / 2);
};

export const wearHeadphones = ({ model, paint, ink }) => {
  const bone = (name) => model.getObjectByName(name);
  const materials = { [PINK]: paint(PINK), [DISC]: paint(DISC), [WHITE]: paint(WHITE), [DEEP]: paint(DEEP) };
  const part = (parent, geometry, color, outlined = true) => {
    const mesh = new THREE.Mesh(geometry, materials[color]);
    parent.add(mesh);
    mesh.frustumCulled = false;
    if (outlined) {
      geometry.setAttribute("ink", new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count).fill(0.62), 1)); // thin parts, thin line
      const outline = new THREE.Mesh(geometry, ink);
      outline.frustumCulled = false;
      mesh.add(outline);
    }
    return mesh;
  };

  /* On the head ------------------------------------------------------------- */

  const set = new THREE.Group();
  set.position.fromArray(CENTER);
  set.updateMatrixWorld(true);
  bone("Head").attach(set);

  // the band: a hard white strip over a soft lining that stops a little earlier
  const band = new THREE.Group();
  band.position.z = BAND.ahead;
  band.rotation.x = BAND.tilt;
  band.updateMatrix();
  set.add(band);
  const arch = (from, lift, count = 49) =>
    Array.from({ length: count }, (_, i) => {
      const a = from + (i / (count - 1)) * (Math.PI - 2 * from);
      const n = v3(BAND.y * Math.cos(a), BAND.x * Math.sin(a)).normalize();
      return v3(BAND.x * Math.cos(a), BAND.y * Math.sin(a)).addScaledVector(n, lift);
    });
  const outward = (from) => (t, out) => {
    const a = from + t * (Math.PI - 2 * from);
    out.set(BAND.y * Math.cos(a), BAND.x * Math.sin(a), 0);
  };
  const strip = bar(section(BAND.width, 0.0024), 49, outward(BAND.end));
  strip.draw(arch(BAND.end, 0.0072));
  part(band, strip.geometry, PINK);
  // the lining is quilted across and thins out toward its ends
  const lining = bar(section(BAND.width - 0.0008, 0.0062, 3.2), 145, outward(BAND.end + 0.06), (t) => (0.72 + 0.28 * Math.sin(t * Math.PI)) * (1 + 0.07 * Math.cos(t * Math.PI * 2 * 24)));
  lining.draw(arch(BAND.end + 0.06, 0, 145));
  part(band, lining.geometry, WHITE);

  // The band presses the hair under it down to the lining.
  const hair = bone("FlexxHair")?.geometry.attributes.position;
  const strand = v3();
  const toBand = new THREE.Matrix4().makeTranslation(...CENTER).multiply(band.matrix);
  const fromBand = toBand.clone().invert();
  for (let i = 0; i < (hair?.count ?? 0); i++) {
    strand.fromBufferAttribute(hair, i).applyMatrix4(fromBand);
    const over = Math.hypot(strand.x / (BAND.x - 0.002), strand.y / (BAND.y - 0.002));
    const under = 1 - THREE.MathUtils.smoothstep(Math.abs(strand.z), BAND.width + 0.004, BAND.width + 0.016);
    if (over <= 1 || strand.y < 0 || !under) continue;
    const press = 1 + (1 / over - 1) * under;
    strand.x *= press;
    strand.y *= press;
    strand.applyMatrix4(toBand);
    hair.setXYZ(i, strand.x, strand.y, strand.z);
  }

  const { radius: R, face, depth } = CUP;
  // the straight part of the cone, from near the cushion to near the disc
  const SIDE = { from: [R * 0.992, 0.0046], to: [R * (face + 0.03), depth * 0.9] };
  const slope = Math.atan2(SIDE.from[0] - SIDE.to[0], SIDE.to[1] - SIDE.from[1]);
  let outlet = null; // where the cable leaves the left cup
  for (const side of [-1, 1]) {
    const cup = new THREE.Group();
    cup.position.x = side * CUP.x;
    cup.rotation.set(0, side > 0 ? -CUP.toe : Math.PI + CUP.toe, 0);
    cup.rotateZ(CUP.lean);
    cup.updateMatrix();
    set.add(cup);
    part(cup, turned([[0, -0.0005], [R * 0.96, -0.0005], [R * 0.992, 0.0004], [R, 0.0024], SIDE.from, SIDE.to, [R * (face + 0.008), depth * 0.968], [R * (face - 0.03), depth * 0.998], [R * (face - 0.06), depth], [0, depth]]), PINK);
    part(cup, turned([[R * (face - 0.045), depth * 0.99], [R * (face - 0.05), depth + 0.0004], [0, depth + 0.0005]]), DISC, false);
    part(cup, turned([[R * 0.42, 0], [R * 0.4, -0.009], [R * 0.5, -0.017], [R * 0.7, -0.0205], [R * 0.87, -0.0185], [R * 0.965, -0.0125], [R * 0.985, -0.0065], [R * 0.95, -0.001], [R * 0.85, 0]], true), WHITE);

    // A spot on the cone: `turn` from straight down toward the front, `out` from
    // the cushion (0) to the disc (1).
    const onCone = (node, turn, out) => {
      const r = THREE.MathUtils.lerp(SIDE.from[0], SIDE.to[0], out);
      const radial = v3(0, -Math.cos(turn), Math.sin(turn) * side);
      node.position.copy(radial).multiplyScalar(r).setX(THREE.MathUtils.lerp(SIDE.from[1], SIDE.to[1], out));
      const normal = radial.multiplyScalar(Math.cos(slope)).setX(Math.sin(slope));
      node.quaternion.setFromUnitVectors(v3(1), normal);
      return node;
    };
    // two staggered rows of holes, and the triangle the cable comes out of
    for (let i = 0; i < 8; i++) {
      const hole = part(cup, turned([[0, 0], [0.0015, 0], [0.0014, 0.0003], [0, 0.0004]]), DEEP, false);
      onCone(hole, 0.92 + i * 0.07, i % 2 ? 0.52 : 0.2);
    }
    if (side > 0) {
      const tip = new THREE.CylinderGeometry(0.0074, 0.0092, 0.0032, 3).rotateZ(-Math.PI / 2);
      outlet = onCone(part(cup, tip, WHITE), 0.62, 0.36);
      outlet.rotateX(Math.PI / 6);
    }

    // a flat strap: up from the cushion's edge, through the end of the band, back down
    const onRim = (y, z) => v3(-0.001, y * R, z * R * side).applyMatrix4(cup.matrix);
    const end = v3(BAND.x * Math.cos(BAND.end), BAND.y * Math.sin(BAND.end));
    const onBand = (z, drop) => v3(side * (end.x + 0.003), end.y + drop, z).applyMatrix4(band.matrix);
    const w = BAND.width - 0.002;
    const strap = [onRim(0.84, -0.46), onRim(1.0, -0.43), onBand(-w, -0.004), onBand(-w + 0.004, 0.004), onBand(w - 0.004, 0.004), onBand(w, -0.004), onRim(1.0, 0.43), onRim(0.84, 0.46)];
    const bent = new THREE.CatmullRomCurve3(strap, false, "catmullrom", 0.3).getPoints(48);
    const hinge = bar(section(0.003, 0.0011, 4, 12), 49, (t, out) => out.set(side, 0.25, 0));
    hinge.draw(bent);
    part(set, hinge.geometry, WHITE);

    // a round badge with ARX's own mark on the end of the band
    const a = BAND.end + 0.1;
    const badge = new THREE.Group();
    const n = v3(BAND.y * Math.cos(a), BAND.x * Math.sin(a)).normalize();
    badge.position.set(BAND.x * Math.cos(a), BAND.y * Math.sin(a), 0).addScaledVector(n, 0.0094);
    badge.position.x *= side;
    n.x *= side;
    badge.quaternion.setFromUnitVectors(v3(1), n);
    band.add(badge);
    part(badge, turned([[0, 0], [0.0108, 0], [0.0108, 0.0009], [0.01, 0.0016], [0, 0.0017]]), WHITE, false);
    for (const tilt of [-1, 1]) {
      const stroke = part(badge, new THREE.BoxGeometry(0.0012, 0.0125, 0.0026), DEEP, false);
      stroke.position.x = 0.0019;
      stroke.rotation.x = (tilt * Math.PI) / 4;
    }
  }

  /* The cable --------------------------------------------------------------- */
  // It hangs free from the left cup to the collar and then lies on the body.

  const hold = (name, x, y, z) => ({ bone: bone(name), local: bone(name).worldToLocal(v3(x, y, z)), at: v3() });
  const from = outlet.getWorldPosition(v3());
  const plug = hold("Head", from.x, from.y, from.z);
  const below = hold("Head", from.x + 0.001, from.y - 0.02, from.z + 0.005);
  const collar = hold("Chest", 0.092, 1.115, 0.085);
  const body = [hold("Chest", 0.083, 1.04, 0.088), hold("Spine", 0.079, 0.95, 0.077), hold("Spine", 0.083, 0.86, 0.081), hold("Hips", 0.09, 0.76, 0.084)];
  const free = v3(); // the middle of the hanging part, on a spring
  const speed = v3();
  const rest = v3();
  const LENGTH = 0.19;
  const COUNT = 46;
  const points = Array.from({ length: COUNT }, () => v3());
  const curve = new THREE.CatmullRomCurve3([plug.at, below.at, free, collar.at, ...body.map((p) => p.at)], false, "centripetal");
  const cable = bar(section(0.0042, 0.0016, 4, 12), COUNT, (t, out) => out.set(0.3, 0, 1));
  cable.draw(points);
  part(model, cable.geometry, WHITE);

  const remote = new THREE.Group();
  const spot = 0.5; // share of the cable above it
  const shell = bar(section(0.0064, 0.0036, 3, 12), 9, (t, out) => out.set(0, 0, 1));
  shell.draw(Array.from({ length: 9 }, (_, i) => v3(0, (i / 8 - 0.5) * 0.036, 0)));
  part(remote, shell.geometry, PINK);
  const button = part(remote, turned([[0, 0], [0.0036, 0], [0.0032, 0.0009], [0, 0.001]]).rotateY(-Math.PI / 2), WHITE, false);
  button.position.z = 0.0036;
  button.scale.y = 1.7;
  model.add(remote);

  const toModel = new THREE.Matrix4();
  const basis = new THREE.Matrix4();
  const along = v3();
  const out = v3();
  const across = v3();
  let started = false;
  return (dt) => {
    model.updateWorldMatrix(true, true);
    toModel.copy(model.matrixWorld).invert();
    for (const pin of [plug, below, collar, ...body]) pin.at.copy(pin.local).applyMatrix4(pin.bone.matrixWorld).applyMatrix4(toModel);

    // the closer head and collar are, the deeper the slack hangs
    const gap = below.at.distanceTo(collar.at);
    rest.lerpVectors(below.at, collar.at, 0.5);
    rest.y -= 0.35 * Math.sqrt(Math.max(0, LENGTH * LENGTH - gap * gap));
    rest.z += 0.012;
    if (!started) free.copy(rest);
    started = true;
    const step = Math.min(dt, 1 / 30);
    speed.addScaledVector(out.subVectors(rest, free), 150 * step).multiplyScalar(Math.exp(-7 * step));
    free.addScaledVector(speed, step);

    points.forEach((p, i) => curve.getPoint(i / (COUNT - 1), p));
    cable.draw(points);

    const i = Math.round(spot * (COUNT - 1));
    along.subVectors(points[i - 1], points[i + 1]).normalize();
    out.set(0.3, 0, 1).addScaledVector(along, -(along.x * 0.3 + along.z)).normalize();
    across.crossVectors(along, out);
    remote.quaternion.setFromRotationMatrix(basis.makeBasis(across, along, out));
    remote.position.copy(points[i]);
  };
};
