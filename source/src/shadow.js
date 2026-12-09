// Tight, crisp sun shadow for the player jet only (terrain shadows are baked).
import * as THREE from 'three';

export const SHADOW_UNIFORMS = {
  tPlaneShadow: { value: null },
  uShadowMatrix: { value: new THREE.Matrix4() },
  uShadowOn: { value: 0 },
};

export const SHADOW_GLSL = /* glsl */`
uniform sampler2D tPlaneShadow; uniform mat4 uShadowMatrix; uniform float uShadowOn;
float planeShadow(vec3 wp) {
  if (uShadowOn < 0.5) return 1.0;
  vec4 sc = uShadowMatrix * vec4(wp, 1.0);
  if (sc.x < 0.0 || sc.x > 1.0 || sc.y < 0.0 || sc.y > 1.0 || sc.z > 1.0) return 1.0;
  float s = 0.0;
  vec2 tx = vec2(1.0 / 1024.0);
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
    float d = texture2D(tPlaneShadow, sc.xy + vec2(float(i), float(j)) * tx * 1.3).r;
    s += (sc.z - 0.0015 > d) ? 1.0 : 0.0;
  }
  return 1.0 - s / 9.0 * 0.78;
}`;

export class PlaneShadow {
  constructor(size = 1024) {
    this.rt = new THREE.WebGLRenderTarget(size, size);
    this.rt.depthTexture = new THREE.DepthTexture(size, size);
    this.rt.depthTexture.type = THREE.UnsignedIntType;
    this.cam = new THREE.OrthographicCamera(-16, 16, 16, -16, 1, 3000);
    this.cam.layers.set(4);
    this.bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.mat = new THREE.MeshBasicMaterial({ colorWrite: false });
    SHADOW_UNIFORMS.tPlaneShadow.value = this.rt.depthTexture;
  }
  update(renderer, scene, target, sunDir, enabled) {
    SHADOW_UNIFORMS.uShadowOn.value = enabled ? 1 : 0;
    if (!enabled) return;
    this.cam.position.copy(target).addScaledVector(sunDir, 1500);
    this.cam.lookAt(target);
    this.cam.updateMatrixWorld();
    const prevO = scene.overrideMaterial, prevBg = scene.background;
    scene.overrideMaterial = this.mat;
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, this.cam);
    renderer.setRenderTarget(null);
    scene.overrideMaterial = prevO; scene.background = prevBg;
    SHADOW_UNIFORMS.uShadowMatrix.value.copy(this.bias).multiply(this.cam.projectionMatrix).multiply(this.cam.matrixWorldInverse);
  }
}
