import * as THREE from 'three';

export const FX_LAYER = 1;

const vert = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
const frag = `
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor, tNormal, tDepth;
uniform vec2 texel;
uniform float near, far, thick, fogNear, fogFar;
uniform vec3 ink;
float invDepth(vec2 uv){
  float z = texture2D(tDepth, uv).x * 2. - 1.;
  return (far + near - z * (far - near)) / (2. * near * far);
}
vec3 nrm(vec2 uv){ return texture2D(tNormal, uv).xyz * 2. - 1.; }
void main(){
  vec4 col = texture2D(tColor, vUv);
  float w0 = invDepth(vUv);
  vec3 n0 = nrm(vUv);
  float e = 0.;
  vec2 o[4];
  o[0] = vec2(1., 0.); o[1] = vec2(0., 1.); o[2] = vec2(.7071, .7071); o[3] = vec2(.7071, -.7071);
  for (int i = 0; i < 4; i++) {
    vec2 d = o[i] * texel * thick;
    float wa = invDepth(vUv + d), wb = invDepth(vUv - d);
    e = max(e, smoothstep(.0035, .007, abs(wa + wb - 2. * w0) / w0));
    e = max(e, smoothstep(.25, .45, 1. - dot(nrm(vUv + d), n0)));
    e = max(e, smoothstep(.25, .45, 1. - dot(nrm(vUv - d), n0)));
  }
  e *= 1. - 0.85 * smoothstep(fogNear, fogFar, 1. / w0);
  gl_FragColor = vec4(mix(col.rgb, ink, e), 1.);
  #include <colorspace_fragment>
}`;

export function createPost(renderer) {
  const size = new THREE.Vector2();
  const normalRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  normalRT.depthTexture = new THREE.DepthTexture(1, 1);
  const colorRT = new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType });
  const normalMat = new THREE.MeshNormalMaterial();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: frag, depthTest: false, depthWrite: false,
    uniforms: {
      tColor: { value: colorRT.texture }, tNormal: { value: normalRT.texture }, tDepth: { value: normalRT.depthTexture },
      texel: { value: new THREE.Vector2() }, near: { value: 0.1 }, far: { value: 100 }, thick: { value: 1.6 }, fogNear: { value: 1e6 }, fogFar: { value: 2e6 },
      ink: { value: new THREE.Color('#121212') },
    },
  }));
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const u = quad.material.uniforms;

  function setSize(w, h) {
    renderer.getDrawingBufferSize(size);
    normalRT.setSize(size.x, size.y);
    colorRT.setSize(size.x, size.y);
    u.texel.value.set(1 / size.x, 1 / size.y);
    u.thick.value = 1.25 * renderer.getPixelRatio();
  }

  function render(scene, camera) {
    u.near.value = camera.near;
    u.far.value = camera.far;
    u.fogNear.value = scene.fog?.near ?? 1e6;
    u.fogFar.value = scene.fog?.far ?? 2e6;
    const bg = scene.background;
    scene.background = null;
    scene.overrideMaterial = normalMat;
    camera.layers.disable(FX_LAYER);
    renderer.setRenderTarget(normalRT);
    renderer.setClearColor(0x8080ff, 1);
    renderer.clear();
    renderer.render(scene, camera);
    scene.overrideMaterial = null;
    scene.background = bg;
    camera.layers.enable(FX_LAYER);
    renderer.setRenderTarget(colorRT);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(quadScene, quadCam);
  }

  return { setSize, render, uniforms: u };
}
