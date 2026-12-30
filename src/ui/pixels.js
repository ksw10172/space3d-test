import * as THREE from 'three';

// Draws a scene small, then finishes it like pixel art: dark outlines, light creases, few colours.
const vertex = 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const fragment = `
  varying vec2 at;
  uniform sampler2D colours, normals, depths, chosen;
  uniform vec2 dot1;
  uniform float range;
  uniform vec3 accent;
  float far(vec2 p) { return texture2D(depths, p).r * range; }
  vec3 facing(vec2 p) { return texture2D(normals, p).xyz * 2. - 1.; }
  float picked(vec2 p) { return step(.5, texture2D(chosen, p).r); }
  float bayer(vec2 p) {
    vec2 q = mod(floor(p), 4.);
    vec2 a = mod(q, 2.), b = floor(q / 2.);
    float low = mod(2. * a.x + 3. * a.y, 4.), high = mod(2. * b.x + 3. * b.y, 4.);
    return (4. * low + high + .5) / 16. - .5;
  }
  void main() {
    vec2 steps[4];
    steps[0] = vec2(dot1.x, 0.); steps[1] = vec2(-dot1.x, 0.); steps[2] = vec2(0., dot1.y); steps[3] = vec2(0., -dot1.y);
    float here = far(at), mine = picked(at);
    vec3 normal = facing(at);
    float outline = 0., crease = 0., glow = 0., solid = step(here, range * .999);
    float edge = 0.;
    for (int i = 0; i < 4; i++) {
      float there = far(at + steps[i]);
      outline = max(outline, step(.13, there - here));
      edge = max(edge, 1. - solid > .5 && there < range * .999 ? 1. : 0.);
      glow = max(glow, picked(at + steps[i]) * (1. - mine));
      vec3 other = facing(at + steps[i]);
      float side = dot(normal - other, vec3(.3, 1., .4));
      if (abs(there - here) < .13 && side > .25) crease = 1.;
    }
    vec3 colour = texture2D(colours, at).rgb;
    colour = colour / (1. + max(0., max(colour.r, max(colour.g, colour.b)) - .75) * .75);
    colour = pow(clamp(colour, 0., 1.), vec3(1. / 2.2));
    colour = mix(colour, min(vec3(1.), colour * 1.13 + .03), crease * .8);
    colour = mix(colour, colour * vec3(.42, .36, .48), outline * solid);
    colour = floor(colour * 22. + .5 + bayer(gl_FragCoord.xy) * .8) / 22.;
    float alpha = max(solid, edge);
    if (edge > 0.) colour = vec3(.09, .07, .13);
    if (glow > 0.) { colour = accent; alpha = 1.; }
    gl_FragColor = vec4(colour * alpha, alpha);
  }`;

export class PixelRenderer {
  constructor(renderer) {
    this.renderer = renderer;
    const options = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
    this.colours = new THREE.WebGLRenderTarget(1, 1, { ...options, type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType) });
    this.normals = new THREE.WebGLRenderTarget(1, 1, options);
    this.chosen = new THREE.WebGLRenderTarget(1, 1, options);
    this.normal = new THREE.MeshNormalMaterial();
    this.white = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.finish = new THREE.ShaderMaterial({
      vertexShader: vertex, fragmentShader: fragment, depthTest: false, depthWrite: false, transparent: true, premultipliedAlpha: true,
      uniforms: {
        colours: { value: this.colours.texture }, normals: { value: this.normals.texture }, depths: { value: this.colours.depthTexture },
        chosen: { value: this.chosen.texture }, dot1: { value: new THREE.Vector2() }, range: { value: 1 }, accent: { value: new THREE.Vector3() }
      }
    });
    this.sheet = new THREE.Scene();
    this.sheet.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.finish));
    this.flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  resize(width, height) {
    for (const target of [this.colours, this.normals, this.chosen]) target.setSize(width, height);
    this.finish.uniforms.dot1.value.set(1 / width, 1 / height);
  }

  /** piece is outlined in accent ([r, g, b], 0 to 1); overlay is drawn on top as it is. */
  render(scene, camera, piece, accent, overlay) {
    const { renderer, finish: { uniforms } } = this;
    uniforms.range.value = camera.far - camera.near;
    uniforms.accent.value.set(...accent);
    renderer.autoClear = true;
    renderer.setRenderTarget(this.colours);
    renderer.render(scene, camera);
    renderer.shadowMap.autoUpdate = false;
    scene.overrideMaterial = this.normal;
    renderer.setRenderTarget(this.normals);
    renderer.render(scene, camera);
    scene.overrideMaterial = null;
    renderer.setRenderTarget(this.chosen);
    renderer.clear();
    if (piece) {
      const before = piece.parent;
      const only = new THREE.Scene();
      only.overrideMaterial = this.white;
      only.add(piece);
      renderer.render(only, camera);
      before.add(piece);
    }
    renderer.shadowMap.autoUpdate = true;
    renderer.setRenderTarget(null);
    renderer.render(this.sheet, this.flat);
    renderer.autoClear = false;
    renderer.render(overlay, camera);
  }
}
