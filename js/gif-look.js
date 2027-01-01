/*
  Post-processing for the Chat page: ARX as a 90s pre-rendered GIF.

  The scene is drawn small and antialiased (that part was done by a render
  farm), then crushed the way a 1997 GIF export did it: every pixel snaps to the
  216 web-safe colours with a 4x4 ordered dither, edges are on or off, and what
  was half see-through keeps a white fringe from being matted on white.
*/
import * as THREE from "three";

export const pixelFor = (width) => (width > 180 ? 2 : 1); // CSS pixels per GIF pixel
export const FPS = 12;

// shiny plastic under a hard key light, like everything out of 3D Studio
// (the face keeps its shine off, or the eyes go milky)
export const gifPaint = (options, isFace) => new THREE.MeshPhongMaterial({ ...options, specular: isFace ? 0x10141c : 0x8fa8c8, shininess: 26 });

export const gifLights = (scene) => {
  const light = (color, power, x, y, z) => {
    const lamp = new THREE.DirectionalLight(color, power);
    lamp.position.set(x, y, z);
    scene.add(lamp);
  };
  scene.add(new THREE.AmbientLight(0xc8ccdc, 1.5));
  light(0xffffff, 2.7, -1.2, 1.8, 2.8);
  light(0x66ccff, 1.6, 2.6, 0.6, -1.4); // rim
};

export const gifLook = (renderer) => {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter });
  const material = new THREE.ShaderMaterial({
    uniforms: { frame: { value: target.texture } },
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    vertexShader: "varying vec2 at; void main() { at = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }",
    fragmentShader: `
      uniform sampler2D frame;
      varying vec2 at;
      float bayer2( vec2 p ) { p = floor( mod( p, 2.0 ) ); return mod( 2.0 * p.x + 3.0 * p.y, 4.0 ); }
      float bayer4( vec2 p ) { return ( 4.0 * bayer2( p ) + bayer2( floor( p / 2.0 ) ) + 0.5 ) / 16.0; }
      void main() {
        vec4 c = texture2D( frame, at );
        if ( c.a < 0.45 ) { gl_FragColor = vec4( 0.0 ); return; }
        vec3 rgb = pow( clamp( c.rgb / c.a, 0.0, 1.0 ), vec3( 1.0 / 2.2 ) );
        rgb = mix( vec3( 1.0 ), rgb, c.a );
        gl_FragColor = vec4( floor( rgb * 5.0 + mix( 0.5, bayer4( gl_FragCoord.xy ), 0.85 ) ) / 5.0, 1.0 );
      }`,
  });
  const page = new THREE.Scene();
  const lens = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  page.add(quad);
  const size = new THREE.Vector2();
  return (scene, camera) => {
    renderer.getDrawingBufferSize(size);
    if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(page, lens);
  };
};
