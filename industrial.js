'use strict';
/* global THREE, renderer, scene, createRandom, RING_CENTER, CRYSTAL, BAKED_LIGHT, BAKED_BAY, DOOR, SPACE_WINDOW, ROOM */

// The worn metal look of the station: its textures, its material and its bevelled shapes.
// The headset does little work for it. The light and shadows come ready-made from baked-light.js
// and baked-bay.js, which tools/bake-light.js makes, and the textures are painted once, by the graphics chip, at the start.

const BAKED_RANGE = 2;               // the light that the brightest value in baked-light.js stands for
const ATLAS = 1024;                  // pixels along each side of the picture with the light on the walls and floor

// ---------------------------------------------------------------- textures

// Each repeats after `size` metres. The colour is stored as its square root, to keep the dark tones
// smooth, with the shine in the fourth channel. A second picture holds the bumps.
const SURFACES = {
  wall: { size: 2, pixels: 1024 },
  floor: { size: 2, pixels: 1024 },
  metal: { size: 1, pixels: 1024 },
};

const SURFACE_SHADER = `
  varying vec2 vUv;

  // Everything repeats at the edges, so that copies fit together.
  float hash(vec2 p) {
    p = fract(p * vec2(0.1231, 0.2773) + 0.17);
    p += dot(p, p.yx + 33.33);
    return fract((p.x + p.y) * p.x * 41.7);
  }
  float noise(vec2 uv, vec2 cells, float seed) {
    vec2 p = uv * cells;
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    vec2 a = mod(i, cells) + seed;
    vec2 b = mod(i + 1.0, cells) + seed;
    return mix(mix(hash(a), hash(vec2(b.x, a.y)), f.x), mix(hash(vec2(a.x, b.y)), hash(b), f.x), f.y);
  }
  float cloud(vec2 uv, float cells, float seed) {
    float sum = 0.0;
    float size = 0.5;
    for (int i = 0; i < 6; i++) {
      sum += size * noise(uv, vec2(cells), seed + float(i) * 7.0);
      cells *= 2.0;
      size *= 0.5;
    }
    return sum;
  }
  // Fine lines in a few directions, only in patches.
  float scratches(vec2 uv, float seed) {
    float a = noise(vec2(uv.x + uv.y, uv.y), vec2(5.0, 340.0), seed);
    float b = noise(vec2(uv.x - uv.y * 2.0, uv.y), vec2(300.0, 7.0), seed + 3.0);
    float c = noise(uv, vec2(4.0, 420.0), seed + 5.0);
    return smoothstep(0.86, 0.97, max(a, max(b, c))) * smoothstep(0.42, 0.62, cloud(uv, 5.0, seed + 9.0));
  }
  float dome(float d, float radius) { return sqrt(max(0.0, 1.0 - d * d / (radius * radius))); }

  struct Surface { float height; vec3 color; float shine; };
  const vec3 STEEL = vec3(0.42, 0.41, 0.4);
  vec3 rust(float n) { return mix(vec3(0.06, 0.027, 0.017), vec3(0.23, 0.105, 0.046), n); }

  // Painted plates with rows of rivets, chipped along the edges, with rust running down from the joints.
  Surface wall(vec2 uv) {
    float row = floor(uv.y * 2.0);
    vec2 cell = vec2(fract(uv.x + row * 0.5), fract(uv.y * 2.0));
    vec2 at = cell * vec2(2.0, 1.0);
    vec2 edges = min(at, vec2(2.0, 1.0) - at);
    float edge = min(edges.x, edges.y);
    vec2 step_ = vec2(mod(at.x, 0.125), mod(at.y, 0.125)) - 0.0625;
    float rivet = min(length(vec2(step_.x, edges.y - 0.045)), length(vec2(edges.x - 0.045, step_.y)));
    float plate = smoothstep(0.003, 0.011, edge);
    float cloudy = cloud(uv, 4.0, 1.0);
    float fine = cloud(uv, 40.0, 20.0);

    float chips = fine * 0.75 + cloudy * 0.35 + 0.17 * smoothstep(0.07, 0.0, edge) + 0.12 * smoothstep(0.022, 0.0, rivet);
    float bare = smoothstep(0.7, 0.75, chips);
    float marks = scratches(uv, 40.0);
    float streak = noise(uv, vec2(70.0, 3.0), 60.0) * noise(uv, vec2(23.0, 2.0), 63.0);
    streak = smoothstep(0.22, 0.75, streak) * exp(-(1.0 - cell.y) * 2.6);
    float rusty = smoothstep(0.42, 0.62, cloud(uv, 11.0, 80.0) + bare * 0.06);

    vec3 color = mix(vec3(0.2, 0.215, 0.2), vec3(0.32, 0.32, 0.285), cloudy * 1.3 - 0.2) * (0.72 + 0.5 * fine);
    color = mix(color, vec3(0.42), marks * 0.4);
    color = mix(color, mix(STEEL * (0.5 + 0.6 * fine), rust(fine * 1.2), 0.25 + 0.75 * rusty), bare);
    color = mix(color, rust(0.35 + 0.4 * fine), streak * 0.75);
    color *= 0.3 + 0.7 * plate;
    float shine = mix(0.34 + 0.2 * cloudy, 0.62 * (1.0 - rusty), bare) * (1.0 - 0.7 * streak) * plate;
    float height = plate * 0.007 + 0.006 * dome(rivet, 0.012) - bare * 0.0012 - marks * 0.0004 + (cloudy - 0.5) * 0.012 + fine * 0.0012;
    return Surface(height, color, shine);
  }

  // Tread plate, worn bright on the raised bars and dirty in between.
  Surface tread(vec2 uv) {
    vec2 at = fract(uv * 2.0);
    vec2 edges = min(at, 1.0 - at);
    float edge = min(edges.x, edges.y);
    vec2 p = uv * 32.0;
    vec2 cell = floor(p);
    vec2 q = fract(p) - 0.5;
    float flip = mod(cell.x + cell.y, 2.0) * 2.0 - 1.0;
    vec2 r = vec2(q.x + q.y * flip, q.y - q.x * flip) * 0.7071;
    float bar = 1.0 - smoothstep(0.75, 1.0, length(r / vec2(0.47, 0.13)));
    bar *= smoothstep(0.06, 0.09, edge);
    float plate = smoothstep(0.002, 0.009, edge);
    float bolt = length(edges - 0.045);
    float cloudy = cloud(uv, 3.0, 100.0);
    float fine = cloud(uv, 30.0, 120.0);
    float marks = scratches(uv, 140.0);
    float worn = smoothstep(0.35, 0.62, cloudy);
    float rusty = smoothstep(0.52, 0.68, cloud(uv, 9.0, 160.0));

    vec3 color = vec3(0.115, 0.11, 0.115) * (0.55 + 0.9 * fine);
    color = mix(color, rust(fine), rusty * 0.6 * (1.0 - bar));
    color = mix(color, STEEL * (0.55 + 0.5 * fine), bar * (0.25 + 0.6 * worn));
    color = mix(color, vec3(0.3), marks * 0.4);
    color *= 0.35 + 0.65 * plate;
    float shine = (0.4 + 0.2 * worn - 0.35 * rusty + 0.25 * bar * worn + 0.1 * (fine - 0.5)) * plate;
    float height = plate * 0.005 + bar * 0.0028 + 0.004 * dome(bolt, 0.014) + (cloudy - 0.5) * 0.006 + fine * 0.0008;
    return Surface(height, color, clamp(shine, 0.04, 0.8));
  }

  // Plain old paint for everything else, which adds its own colour.
  Surface metal(vec2 uv) {
    float cloudy = cloud(uv, 3.0, 200.0);
    float fine = cloud(uv, 44.0, 220.0);
    float marks = scratches(uv, 240.0);
    float bare = smoothstep(0.66, 0.74, fine * 0.8 + cloudy * 0.42);
    float stain = smoothstep(0.52, 0.8, fine * 0.4 + cloudy * 0.65);
    float rusty = smoothstep(0.46, 0.6, cloud(uv, 13.0, 260.0));
    vec3 color = vec3(0.62) * (0.55 + 0.5 * cloudy + 0.35 * fine);
    color = mix(color, color * vec3(0.72, 0.52, 0.4), stain * 0.8);
    color = mix(color, vec3(0.95), marks * 0.4);
    color = mix(color, mix(vec3(0.85, 0.83, 0.8), vec3(0.5, 0.27, 0.15), rusty) * (0.5 + 0.6 * fine), bare * 0.85);
    float shine = mix(0.42 + 0.25 * (cloudy - 0.5), 0.7 - 0.6 * rusty, bare);
    float height = -bare * 0.0009 - marks * 0.0004 + fine * 0.0012 + (cloudy - 0.5) * 0.004;
    return Surface(height, color, shine);
  }

  void main() {
    Surface here = SURFACE(vUv);
    #ifdef BUMPS
      float d = 1.0 / PIXELS;
      vec2 slope = vec2(SURFACE(vUv + vec2(d, 0.0)).height - here.height, SURFACE(vUv + vec2(0.0, d)).height - here.height) / (d * SIZE);
      gl_FragColor = vec4(normalize(vec3(-slope, 1.0)) * 0.5 + 0.5, 1.0);
    #else
      gl_FragColor = vec4(sqrt(here.color), here.shine);
    #endif
  }`;

// Runs a shader over a whole picture, once.
function paintSurface(name, bumps) {
  const { size, pixels } = SURFACES[name];
  const target = new THREE.WebGLRenderTarget(pixels, pixels, {
    depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
    wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 4,
  });
  const painter = new THREE.ShaderMaterial({
    defines: { SURFACE: { wall: 'wall', floor: 'tread', metal: 'metal' }[name], PIXELS: pixels.toFixed(1), SIZE: size.toFixed(1), ...(bumps && { BUMPS: 1 }) },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: SURFACE_SHADER,
    depthTest: false,
    depthWrite: false,
  });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), painter);
  sheet.frustumCulled = false;
  renderer.setRenderTarget(target);
  renderer.render(sheet, new THREE.Camera());
  renderer.setRenderTarget(null);
  sheet.geometry.dispose();
  painter.dispose();
  return target.texture;
}

const paintedSurfaces = {};
function getSurface(name) {
  paintedSurfaces[name] = paintedSurfaces[name] || { map: paintSurface(name, false), bumps: paintSurface(name, true) };
  return paintedSurfaces[name];
}

// ---------------------------------------------------------------- the material

// What all of a room's materials share. Its baked light has four channels. In the engine room they
// are the lamps, the crystal, the strips along the wall, and how much is left of it all once the
// pistons console stands there. In the cargo bay the first three are its lamps with the things of
// each puzzle in the way, and the fourth is what comes in through the window.
const createLook = (stored, uniforms) => ({
  stored,                            // from baked-light.js or baked-bay.js
  uniforms: {
    room: { value: new THREE.Vector3() },
    baked: { value: null },
    around: { value: null },         // a picture of the room in all directions, for the reflections
    source: { value: new THREE.Vector3() }, // where the second kind of light comes from
    ...uniforms,
  },

  setUp(room, source) {
    this.uniforms.room.value.copy(room);
    this.uniforms.source.value.copy(source);
    // An even light until the picture has been unpacked, a moment later.
    const flat = new THREE.DataTexture(new Uint8Array([100, 100, 40, 255]), 1, 1);
    flat.needsUpdate = true;
    this.uniforms.baked.value = flat;
    const nothing = new THREE.CubeTexture([0, 1, 2, 3, 4, 5].map(() => {
      const dot = document.createElement('canvas');
      dot.width = dot.height = 1;
      return dot;
    }));
    nothing.needsUpdate = true;
    this.uniforms.around.value = nothing;
  },

  // The picture holds the four channels one above the other in greys, which packs smaller.
  async loadLight() {
    const picture = new Image();
    picture.src = this.stored.atlas;
    await picture.decode();
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS;
    canvas.height = ATLAS * 4;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(picture, 0, 0);
    const data = new Uint8Array(ATLAS * ATLAS * 4);
    for (let channel = 0; channel < 4; channel++) {
      const grey = ctx.getImageData(0, channel * ATLAS, ATLAS, ATLAS).data;
      for (let i = 0; i < data.length; i += 4) data[i + channel] = grey[i];
    }
    const texture = new THREE.DataTexture(data, ATLAS, ATLAS);
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    this.uniforms.baked.value = texture;
  },

  // Takes the picture for the reflections. Leave out what should not be in it.
  photograph(hidden) {
    const target = new THREE.WebGLCubeRenderTarget(128, {
      type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
    });
    const eye = new THREE.CubeCamera(0.1, 20, target);
    eye.position.copy(this.uniforms.room.value).setY(1.7);
    const seen = hidden.map(({ visible }) => visible);
    hidden.forEach((object) => { object.visible = false; });
    eye.update(renderer, scene);
    hidden.forEach((object, i) => { object.visible = seen[i]; });
    this.uniforms.around.value = target.texture;
  },
});

const industrial = createLook(BAKED_LIGHT, {
  lampColor: { value: new THREE.Color(1, 0.87, 0.7).multiplyScalar(1.2) },
  glowColor: { value: new THREE.Color(0.5, 0.2, 1) }, // the crystal
  stripColor: { value: new THREE.Color(0.5, 0.2, 1) },
  risen: { value: 0 },
});
const bayLook = createLook(BAKED_BAY, {
  lampColor: { value: new THREE.Color(0.84, 0.95, 1).multiplyScalar(1.25) },
  glowColor: { value: new THREE.Color(0.25, 0.68, 1) }, // the planet outside the window
  stripColor: { value: new THREE.Color(0, 0, 0) },
  variant: { value: new THREE.Vector3(1, 0, 0) }, // which puzzle's shadows to show
});

// Worn metal. light says where its light comes from: the 'atlas' for walls and floors, each corner's
// own 'baked' value for parts that stand still, or a 'guess' from its place for parts that move.
// With a picture, that is painted on the metal instead of a plain colour.
function createStationMaterial(surface, light, color = 0xffffff, { look = industrial, picture = null } = {}) {
  const { map, bumps } = getSurface(surface);
  const tint = new THREE.Color(color);
  const emissive = new THREE.Color(0);
  const made = new THREE.ShaderMaterial({
    uniforms: {
      ...look.uniforms, map: { value: map }, bumps: { value: bumps }, tint: { value: tint }, emissive: { value: emissive }, picture: { value: picture },
    },
    defines: {
      [`LIGHT_${light.toUpperCase()}`]: 1,
      RANGE: BAKED_RANGE.toFixed(1),
      CRYSTAL_Y: CRYSTAL.y.toFixed(2),
      ...(look === bayLook && { BAY: 1, ROOM_SIZE: `vec3(${ROOM.x.toFixed(2)}, ${ROOM.height.toFixed(2)}, ${ROOM.z.toFixed(2)})` }),
      ...(look === bayLook && surface === 'metal' && { PAINTED: 1 }),
      ...(picture && { PICTURE: 1 }),
    },
    vertexColors: true,
    vertexShader: `
      attribute vec4 along;          // the direction in which the texture runs, and whether it is mirrored
      #ifdef LIGHT_ATLAS
        attribute vec2 spot;         // its place in the picture with the light
        varying vec2 vSpot;
      #else
        attribute vec4 light;
        varying vec3 vLight;
      #endif
      #ifdef PICTURE
        attribute vec2 face;
        varying vec2 vFace;
      #endif
      uniform vec3 variant;
      uniform vec3 source;
      uniform vec3 room;
      uniform vec3 tint;
      varying vec2 vUv;
      varying vec3 vColor;
      varying vec3 vPlace;           // from the middle of the room's floor
      varying vec3 vSeen;            // from the eye
      varying vec3 vNormal;
      varying vec3 vAlong;
      varying vec3 vAcross;
      void main() {
        vec4 place = vec4(position, 1.0);
        vec3 out_ = normal;
        vec3 run = along.xyz;
        vColor = color * tint;
        #ifdef USE_INSTANCING
          place = instanceMatrix * place;
          mat3 turn = mat3(instanceMatrix);
          out_ = turn * (out_ / max(vec3(1e-9), vec3(dot(turn[0], turn[0]), dot(turn[1], turn[1]), dot(turn[2], turn[2]))));
          run = turn * run;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vColor *= instanceColor;
        #endif
        place = modelMatrix * place;
        vNormal = normalize(mat3(modelMatrix) * out_);
        vAlong = normalize(mat3(modelMatrix) * run);
        vAcross = cross(vNormal, vAlong) * along.w;
        vPlace = place.xyz - room;
        vSeen = place.xyz - cameraPosition;
        vUv = uv;
        #ifdef PICTURE
          vFace = face;
        #endif
        #ifdef LIGHT_ATLAS
          vSpot = spot;
        #endif
        #ifdef LIGHT_BAKED
          vec4 stored = light * light * RANGE;
          #ifdef BAY
            vLight = vec3(dot(stored.rgb, variant), stored.a, 0.0);
          #else
            vLight = stored.rgb;
          #endif
        #endif
        #ifdef LIGHT_GUESS
          vec3 toSource = source - vPlace;
          float near = dot(toSource, toSource);
          float facing = dot(vNormal, toSource) / sqrt(near);
          #ifdef BAY
            vLight = vec3((0.3 + 0.24 * vNormal.y) * (0.6 + 0.4 * smoothstep(0.0, 0.8, vPlace.y)), 0.9 * max(0.0, facing) / (near + 1.0), 0.0);
          #else
          vLight = vec3(0.3 + 0.16 * vNormal.y, 11.0 * (0.06 + 0.88 * max(0.0, facing)) / (near + 0.6), 0.02);
          #endif
        #endif
        gl_Position = projectionMatrix * viewMatrix * place;
      }`,
    fragmentShader: `
      uniform sampler2D map;
      uniform sampler2D bumps;
      uniform samplerCube around;
      uniform vec3 lampColor;
      uniform vec3 glowColor;
      uniform vec3 stripColor;
      uniform vec3 emissive;
      uniform vec3 source;
      uniform vec3 variant;
      #ifdef PICTURE
        uniform sampler2D picture;
        varying vec2 vFace;
      #endif
      #ifdef LIGHT_ATLAS
        uniform sampler2D baked;
        uniform float risen;
        varying vec2 vSpot;
      #else
        varying vec3 vLight;
      #endif
      varying vec2 vUv;
      varying vec3 vColor;
      varying vec3 vPlace;
      varying vec3 vSeen;
      varying vec3 vNormal;
      varying vec3 vAlong;
      varying vec3 vAcross;
      void main() {
        vec4 paint = texture2D(map, vUv);
        vec3 color = paint.rgb * paint.rgb * vColor;
        float shine = paint.a;
        #ifdef PAINTED
          // Rust is brown on any colour of paint. (The other surfaces are hardly tinted.)
          float rust = smoothstep(0.05, 0.2, (paint.r - paint.b) / (paint.r + 0.05));
          color = mix(color, paint.rgb * paint.rgb * vec3(0.24, 0.2, 0.18), rust * 0.85);
        #endif
        #ifdef PICTURE
          // The picture, with some of the metal's wear.
          color = texture2D(picture, vFace).rgb * vColor * mix(vec3(1.0), min(vec3(1.25), paint.rgb * paint.rgb * 1.7), 0.55);
        #endif
        vec3 bump = texture2D(bumps, vUv).xyz * 2.0 - 1.0;
        vec3 flat_ = normalize(vNormal);
        vec3 facing = normalize(vAlong * bump.x + vAcross * bump.y + vNormal * bump.z);
        #ifdef LIGHT_ATLAS
          vec4 stored = texture2D(baked, vSpot);
          stored *= stored;
          #ifdef BAY
            vec3 light = vec3(dot(stored.rgb, variant), stored.a, 0.0) * RANGE;
          #else
            vec3 light = stored.rgb * RANGE * mix(1.0, stored.a, risen);
          #endif
        #else
          vec3 light = vLight;
        #endif

        // The baked light knows nothing of the bumps, so tilt it by how they lean towards its source.
        vec3 toSource = normalize(source - vPlace);
        float straight = dot(flat_, toSource);
        light.g *= clamp(1.0 + 1.6 * (dot(facing, toSource) - straight), 0.2, 2.2);
        vec3 toLamps = normalize(vec3(-vPlace.x * 0.12, 1.0, -vPlace.z * 0.12));
        light.r *= clamp(1.0 + 1.2 * (dot(facing, toLamps) - dot(flat_, toLamps)), 0.3, 2.0);
        vec3 lit = lampColor * light.r + glowColor * light.g + stripColor * light.b;

        // Reflections of the room, blurred where the metal is dull.
        vec3 eye = normalize(vSeen);
        vec3 bounce = reflect(eye, facing);
        float glance = 1.0 - max(0.0, -dot(eye, facing));
        float strength = shine * shine * (0.4 + 0.9 * glance * glance * glance);
        vec3 seen = bounce;
        #ifdef BAY
          // The room is a box, so find where on its walls the reflection comes from.
          vec3 far = (sign(bounce) * vec3(0.5, 0.5, 0.5) * ROOM_SIZE * vec3(2.0, 1.0, 2.0) - (vPlace - vec3(0.0, 0.5 * ROOM_SIZE.y, 0.0))) / (bounce + vec3(1e-5));
          seen = vPlace + bounce * max(0.0, min(far.x, min(far.y, far.z))) - vec3(0.0, 1.7, 0.0);
        #endif
        vec3 mirror = textureCube(around, seen, 4.5 * (1.0 - shine)).rgb * min(1.0, 0.25 + light.r * 1.6);
        #ifndef BAY
        // The crystal's reflection is worked out from its place.
        float reach = max(0.0, -dot(vPlace.xz, bounce.xz) / max(1e-4, dot(bounce.xz, bounce.xz)));
        vec3 passing = vPlace + bounce * reach;
        float beside = dot(passing.xz, passing.xz) + pow(max(0.0, abs(passing.y - CRYSTAL_Y) - 0.55), 2.0);
        float blur = 0.09 + pow((1.0 - shine) * reach, 2.0) * 0.16;
        mirror += glowColor * 1.3 * exp(-beside / blur) * min(1.0, 0.16 / blur) * min(1.0, light.g * 4.0);
        #endif
        vec3 result = color * lit + mirror * strength * mix(vec3(1.0), vColor, 0.5);
        result += emissive * 0.4 + max(vec3(0.0), vColor - 1.0) * 0.3; // colours above 1 glow

        // Rolls off softly in the bright parts, and a little noise hides steps between dark tones.
        result = 1.0 - exp(-result * 1.7);
        gl_FragColor = vec4(result, 1.0);
        #include <colorspace_fragment>
        gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
      }`,
  });
  Object.assign(made, { color: tint, emissive, picture }); // so that it can be recoloured like any other material
  return made;
}

// ---------------------------------------------------------------- shapes

// Collects shapes and joins them into one, so that hundreds of parts take one draw call.
class Parts {
  constructor(name, look = industrial) {
    this.name = name;                // of its baked light, for parts that stand still
    this.look = look;
    this.position = [];
    this.normal = [];
    this.uv = [];
    this.color = [];
    this.index = [];
    this.base = new THREE.Matrix4(); // put in front of every place
  }

  corner(place, normal, u, v, color) {
    this.position.push(place.x, place.y, place.z);
    this.normal.push(normal.x, normal.y, normal.z);
    this.uv.push(u, v);
    this.color.push(color.r, color.g, color.b);
    return this.position.length / 3 - 1;
  }

  // A box with bevelled edges, worn down to brighter metal. It is cut into pieces no longer than
  // `piece`, because each corner has its own light.
  box(color, matrix, width, height, depth, { bevel = 0.008, piece = 0.4, worn = 1.7 } = {}) {
    const whole = new THREE.Matrix4().multiplyMatrices(this.base, matrix);
    const turn = new THREE.Matrix3().getNormalMatrix(whole);
    const half = [width / 2, height / 2, depth / 2];
    const cut = Math.min(bevel, ...half.map((value) => value * 0.6));
    const plain = new THREE.Color(color);
    const bright = plain.clone().lerp(new THREE.Color(0.5, 0.48, 0.46), 0.35).multiplyScalar(worn);
    // Moves the texture about, so that no two boxes look alike.
    const shift = this.position.length * 0.0137;
    const middle = new THREE.Vector3();
    const point = (at, axis, sign, u, v, tone) => {
      const place = middle.fromArray(at).applyMatrix4(whole);
      const normal = new THREE.Vector3().setComponent(axis, sign).applyMatrix3(turn).normalize();
      return this.corner(place, normal, u + shift, v + shift * 1.7, tone);
    };
    // Corners go anticlockwise, seen from outside; this turns them round where they do not.
    const face = (a, b, c, d) => this.index.push(a, b, c, a, c, d);

    for (let axis = 0; axis < 3; axis++) {
      const [j, k] = [(axis + 1) % 3, (axis + 2) % 3];
      const steps = [j, k].map((i) => Math.max(1, Math.ceil((half[i] * 2) / piece)));
      for (const sign of [-1, 1]) {
        const start = this.position.length / 3;
        for (let q = 0; q <= steps[1]; q++) {
          for (let p = 0; p <= steps[0]; p++) {
            const at = [];
            at[axis] = sign * half[axis];
            at[j] = (p / steps[0] * 2 - 1) * (half[j] - cut);
            at[k] = (q / steps[1] * 2 - 1) * (half[k] - cut);
            point(at, axis, sign, at[j], at[k], plain);
          }
        }
        const row = steps[0] + 1;
        for (let q = 0; q < steps[1]; q++) {
          for (let p = 0; p < steps[0]; p++) {
            const i = start + q * row + p;
            if (sign > 0) face(i, i + 1, i + row + 1, i + row);
            else face(i, i + row, i + row + 1, i + 1);
          }
        }
      }
      if (!cut) continue;
      // The four bevels that run along this axis.
      const along = Math.max(1, Math.ceil((half[axis] * 2) / piece));
      for (const sj of [-1, 1]) {
        for (const sk of [-1, 1]) {
          const start = this.position.length / 3;
          for (let p = 0; p <= along; p++) {
            const way = (p / along * 2 - 1) * (half[axis] - cut);
            const one = [];
            one[axis] = way;
            one[j] = sj * half[j];
            one[k] = sk * (half[k] - cut);
            point(one, j, sj, way, 0, bright);
            const two = [];
            two[axis] = way;
            two[j] = sj * (half[j] - cut);
            two[k] = sk * half[k];
            point(two, k, sk, way, cut, bright);
          }
          for (let p = 0; p < along; p++) {
            const i = start + p * 2;
            if (sj * sk > 0) face(i, i + 1, i + 3, i + 2);
            else face(i, i + 2, i + 3, i + 1);
          }
        }
      }
    }
    if (cut) {
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const signs = [sx, sy, sz];
            const three = [0, 1, 2].map((axis) => (
              point(signs.map((sign, i) => sign * (half[i] - (i === axis ? 0 : cut))), axis, signs[axis], axis * cut, 0, bright)
            ));
            if (sx * sy * sz > 0) this.index.push(three[0], three[1], three[2]);
            else this.index.push(three[0], three[2], three[1]);
          }
        }
      }
    }
    return this;
  }

  // Any other shape from three.js. across and down are its size in metres, for the texture.
  shape(color, matrix, geometry, across = 1, down = 1) {
    const whole = new THREE.Matrix4().multiplyMatrices(this.base, matrix);
    const turn = new THREE.Matrix3().getNormalMatrix(whole);
    const tone = new THREE.Color(color);
    const start = this.position.length / 3;
    const { position, normal, uv } = geometry.attributes;
    const place = new THREE.Vector3();
    const out = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      place.fromBufferAttribute(position, i).applyMatrix4(whole);
      out.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize();
      this.corner(place, out, uv.getX(i) * across + start * 0.013, uv.getY(i) * down, tone);
    }
    for (let i = 0; i < geometry.index.count; i++) this.index.push(start + geometry.index.getX(i));
    geometry.dispose();
    return this;
  }

  // A round bar between two points.
  bar(color, from, to, radius, sides = 8) {
    const [a, b] = [new THREE.Vector3(...from), new THREE.Vector3(...to)];
    const length = a.distanceTo(b);
    const matrix = new THREE.Matrix4().compose(
      a.clone().add(b).divideScalar(2),
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()),
      new THREE.Vector3(1, 1, 1),
    );
    const pieces = Math.max(1, Math.ceil(length / 0.4));
    return this.shape(color, matrix, new THREE.CylinderGeometry(radius, radius, length, sides, pieces, true), radius * 6.3, length);
  }

  // A short, closed cylinder: a flange, a bolt head or a foot.
  disc(color, matrix, radius, thickness, sides = 14) {
    return this.shape(color, matrix, new THREE.CylinderGeometry(radius, radius, thickness, sides), radius * 6.3, thickness);
  }

  // A cable or bent pipe through a list of points.
  tube(color, points, radius, { sides = 6, pieces = 0, closed = false } = {}) {
    const curve = new THREE.CatmullRomCurve3(points.map((at) => new THREE.Vector3(...at)), closed);
    const length = curve.getLength();
    const geometry = new THREE.TubeGeometry(curve, pieces || Math.max(4, Math.ceil(length / 0.12)), radius, sides, closed);
    // Its texture runs the other way round: first along, then around.
    return this.shape(color, new THREE.Matrix4(), geometry, length, radius * 6.3);
  }

  // Something turned on a lathe, from pairs of a radius and a height.
  lathe(color, matrix, outline, sides = 32) {
    // Every point twice, for sharp edges between the bands.
    const points = outline.slice(1).flatMap((to, i) => [outline[i], to]).map(([radius, y]) => new THREE.Vector2(radius, y));
    const geometry = new THREE.LatheGeometry(points, sides);
    const position = geometry.attributes.position;
    const normal = geometry.attributes.normal;
    for (let i = 0; i < position.count; i++) {
      const k = i % points.length;
      const from = points[k - (k % 2)];
      const to = points[k - (k % 2) + 1];
      const [rise, run] = [to.y - from.y, to.x - from.x];
      const length = Math.hypot(rise, run) || 1;
      const angle = Math.floor(i / points.length) / sides * Math.PI * 2;
      normal.setXYZ(i, Math.sin(angle) * rise / length, -run / length, Math.cos(angle) * rise / length);
    }
    const reach = Math.max(...outline.map(([radius]) => radius));
    return this.shape(color, matrix, geometry, reach * 6.3, reach);
  }

  build(extra = {}) {
    const geometry = new THREE.BufferGeometry();
    const put = (name, values, size) => geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
    put('position', this.position, 3);
    put('normal', this.normal, 3);
    put('uv', this.uv, 2);
    put('color', this.color, 3);
    for (const [name, values] of Object.entries(extra)) put(name, values, 2);
    geometry.setIndex(this.index);
    addTextureDirection(geometry);
    if (this.name) addCornerLight(geometry, this.look, this.name);
    return geometry;
  }
}

// Which way the texture runs at each corner, for the bumps.
function addTextureDirection(geometry) {
  const { position, normal, uv } = geometry.attributes;
  const { index } = geometry;
  const sums = Array.from({ length: position.count }, () => new THREE.Vector3());
  const others = Array.from({ length: position.count }, () => new THREE.Vector3());
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < index.count; i += 3) {
    const corners = [0, 1, 2].map((k) => index.getX(i + k));
    [a, b, c].forEach((point, k) => point.fromBufferAttribute(position, corners[k]));
    b.sub(a);
    c.sub(a);
    const [u0, v0] = [uv.getX(corners[0]), uv.getY(corners[0])];
    const [u1, v1] = [uv.getX(corners[1]) - u0, uv.getY(corners[1]) - v0];
    const [u2, v2] = [uv.getX(corners[2]) - u0, uv.getY(corners[2]) - v0];
    const size = u1 * v2 - u2 * v1;
    if (Math.abs(size) < 1e-12) continue;
    const along = b.clone().multiplyScalar(v2).addScaledVector(c, -v1).multiplyScalar(Math.sign(size));
    const across = c.clone().multiplyScalar(u1).addScaledVector(b, -u2).multiplyScalar(Math.sign(size));
    for (const corner of corners) {
      sums[corner].add(along);
      others[corner].add(across);
    }
  }
  const values = [];
  const out = new THREE.Vector3();
  sums.forEach((sum, i) => {
    out.fromBufferAttribute(normal, i);
    sum.addScaledVector(out, -sum.dot(out));
    if (sum.lengthSq() < 1e-16) sum.set(out.y, out.z, out.x).cross(out);
    sum.normalize();
    const mirrored = out.clone().cross(sum).dot(others[i]) < 0;
    values.push(sum.x, sum.y, sum.z, mirrored ? -1 : 1);
  });
  geometry.setAttribute('along', new THREE.Float32BufferAttribute(values, 4));
}

function addCornerLight(geometry, look, name) {
  const { count } = geometry.attributes.position;
  const size = look === bayLook ? 4 : 3;
  const packed = look.stored.parts[name];
  let light = new Uint8Array(count * size).fill(110);
  const stored = packed ? Uint8Array.from(atob(packed), (letter) => letter.charCodeAt(0)) : light;
  if (packed && stored.length === light.length) light = stored;
  else console.warn(`The baked light of "${name}" is out of date. Run tools/bake-light.js.`);
  geometry.setAttribute('light', new THREE.BufferAttribute(light, size, true));
}

// ---------------------------------------------------------------- walls, floors and ceilings

// Every flat piece has its own area, called a chart, in the picture with the baked light.
function createShell() {
  const charts = [];
  const made = { plates: new Parts(), floor: new Parts() };
  const spots = { plates: [], floor: [] };
  const white = new THREE.Color(1, 1, 1);

  return {
    // Its place in the picture, in pixels. corner, right and up are where it lies in the room.
    addChart(x, y, width, height, corner, right, up) {
      const chart = { x, y, width, height, corner, right, up, normal: right.clone().cross(up).normalize() };
      charts.push(chart);
      return chart;
    },
    // name is 'plates' or 'floor'. Corners go anticlockwise, seen from the side that shows.
    addFace(name, chart, corners, textureAt, tone = white) {
      const parts = made[name];
      const list = corners.map((corner) => {
        const inside = corner.clone().sub(chart.corner);
        const [u, v] = [chart.right, chart.up].map((side) => inside.dot(side) / side.lengthSq());
        // From the middle of the first pixel to the middle of the last, so that neighbours never leak in.
        spots[name].push((chart.x + 0.5 + u * (chart.width - 1)) / ATLAS, (chart.y + 0.5 + v * (chart.height - 1)) / ATLAS);
        return parts.corner(corner, chart.normal, ...textureAt(corner, u, v), tone);
      });
      for (let i = 2; i < list.length; i++) parts.index.push(list[0], list[i - 1], list[i]);
    },
    build(look) {
      const shell = [
        new THREE.Mesh(made.plates.build({ spot: spots.plates }), createStationMaterial('wall', 'atlas', 0xffffff, { look })),
        new THREE.Mesh(made.floor.build({ spot: spots.floor }), createStationMaterial('floor', 'atlas', 0xffffff, { look })),
      ];
      for (const mesh of shell) mesh.renderOrder = 1; // after what stands in front, which saves painting it twice
      return { shell, charts };
    },
  };
}

// ---------------------------------------------------------------- parts that both rooms use

// Colours of the parts. They are muted, and none of them glow, so that nothing looks like part of a puzzle.
const PAINT = {
  frame: 0x5c5a57, dark: 0x35343a, case: 0x626a66, pale: 0x9a958c, steel: 0x86868a, rail: 0x7d7468,
  copper: 0x8f5f45, pipe: 0x6b7478, rubber: 0x18171a, black: 0x1d1c21, wire: 0x4a2b28,
};
const at = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
const lying = (x, y, z) => new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(x, y, z);  // a cylinder that points along z
const sideways = (x, y, z) => new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(x, y, z); // and one along x

// Many copies of one shape, each with its own place and colour, drawn in one go.
function drawCopies(parent, geometry, copyMaterial, list) {
  const mesh = new THREE.InstancedMesh(geometry, copyMaterial, list.length);
  list.forEach(({ matrix, color }, i) => {
    mesh.setMatrixAt(i, matrix);
    mesh.setColorAt(i, new THREE.Color(color));
  });
  parent.add(mesh);
  return mesh;
}

const placed = (x, y, z, width, height, depth) => new THREE.Matrix4().makeScale(width, height, depth).setPosition(x, y, z);

// ---- what hangs on the walls. x runs along a side, y up and z into the room.

const wallFeatures = {
  // An air vent with slats. A broken one hangs from one corner, with some slats gone.
  vent(parts, x, y, broken = false) {
    const [width, height] = [0.86, 0.56];
    parts.box(PAINT.black, at(x, y, 0.004), width - 0.06, height - 0.06, 0.008, { bevel: 0 });
    const tilt = at(x, y, 0.035);
    if (broken) tilt.multiply(at(-width / 2, height / 2, 0.02)).multiply(new THREE.Matrix4().makeRotationZ(-0.16)).multiply(at(width / 2, -height / 2, 0));
    const add = (color, px, py, ...size) => parts.box(color, tilt.clone().multiply(at(px, py, 0)), ...size);
    for (const side of [-1, 1]) {
      add(PAINT.frame, side * (width / 2 - 0.025), 0, 0.05, height, 0.06);
      add(PAINT.frame, 0, side * (height / 2 - 0.025), width, 0.05, 0.06);
      for (const end of [-1, 1]) parts.disc(PAINT.steel, tilt.clone().multiply(lying(side * (width / 2 - 0.025), end * (height / 2 - 0.025), 0.033)), 0.011, 0.01, 6);
    }
    for (let i = 0; i < 7; i++) {
      if (broken && (i === 2 || i === 5)) continue;
      const slat = tilt.clone().multiply(at(0, (i - 3) * 0.064, 0)).multiply(new THREE.Matrix4().makeRotationX(0.65));
      parts.box(PAINT.frame, slat, width - 0.1, 0.05, 0.008, { bevel: 0.002 });
    }
  },

  // Two or three upright pipes with flanges and brackets.
  risers(parts, x, colors) {
    colors.forEach((color, i) => {
      const px = x + (i - (colors.length - 1) / 2) * 0.21;
      const radius = i % 2 ? 0.035 : 0.055;
      parts.bar(color, [px, 0.3, 0.1], [px, RING.height, 0.1], radius, 12);
      for (const y of [0.62, 2.3]) {
        for (const dy of [-0.012, 0.014]) parts.disc(PAINT.steel, at(px, y + dy, 0.1), radius + 0.028, 0.02);
        for (let k = 0; k < 6; k++) {
          const angle = k / 6 * Math.PI * 2;
          parts.disc(PAINT.dark, at(px + Math.cos(angle) * (radius + 0.016), y, 0.1 + Math.sin(angle) * (radius + 0.016)), 0.006, 0.062, 6);
        }
      }
    });
    for (const y of [1.2, 1.9, 2.75]) parts.box(PAINT.dark, at(x, y, 0.09), colors.length * 0.21 + 0.06, 0.045, 0.16);
    // A valve wheel on the first of them, long seized.
    const px = x - (colors.length - 1) / 2 * 0.21;
    parts.bar(PAINT.steel, [px, 1.55, 0.1], [px, 1.55, 0.25], 0.014);
    parts.disc(PAINT.steel, at(px, 1.55, 0.1), 0.075, 0.13);
    parts.shape(PAINT.rail, at(px, 1.55, 0.25), new THREE.TorusGeometry(0.095, 0.011, 8, 24), 0.6, 0.07);
    for (let k = 0; k < 3; k++) {
      const [dx, dy] = [Math.cos(k * 2.09 + 0.3) * 0.093, Math.sin(k * 2.09 + 0.3) * 0.093];
      parts.bar(PAINT.rail, [px, 1.55, 0.25], [px + dx, 1.55 + dy, 0.25], 0.007, 6);
    }
  },

  // A fuse box with tubes for the wires running up from it.
  junction(parts, x, y) {
    parts.box(PAINT.case, at(x, y, 0.07), 0.46, 0.62, 0.14, { bevel: 0.014 });
    parts.box(PAINT.frame, at(x, y, 0.145), 0.38, 0.54, 0.014);
    parts.box(PAINT.steel, at(x + 0.15, y, 0.16), 0.025, 0.1, 0.03);
    for (const dy of [-0.2, 0.2]) parts.bar(PAINT.steel, [x - 0.195, y + dy - 0.04, 0.15], [x - 0.195, y + dy + 0.04, 0.15], 0.012);
    for (const [i, dx] of [-0.15, -0.05, 0.05, 0.15].entries()) {
      parts.tube(PAINT.steel, [[x + dx, y + 0.3, 0.06], [x + dx, 2.45, 0.06], [x + dx, 2.62, 0.075 + i * 0.002], [x + dx, 2.92, 0.12]], 0.014, { sides: 8, pieces: 10 });
      parts.disc(PAINT.steel, at(x + dx, y + 0.325, 0.06), 0.022, 0.03, 6);
    }
    for (const at_ of [1.95, 2.3]) parts.box(PAINT.dark, at(x, at_, 0.045), 0.4, 0.03, 0.09);
  },

  // A big service hatch, bolted shut.
  access(parts, x, y) {
    parts.box(PAINT.frame, at(x, y, 0.015), 1.2, 1.5, 0.03);
    parts.box(PAINT.case, at(x, y, 0.035), 1.08, 1.38, 0.03, { bevel: 0.012 });
    for (const dy of [-0.32, 0.32]) parts.box(PAINT.case, at(x, y + dy, 0.052), 0.86, 0.5, 0.016, { bevel: 0.008 });
    for (const dx of [-1, 0, 1]) {
      for (const dy of [-1, -0.33, 0.33, 1]) {
        if (dx || Math.abs(dy) === 1) parts.disc(PAINT.steel, lying(x + dx * 0.505, y + dy * 0.655, 0.055), 0.017, 0.016, 6);
      }
    }
    for (const dx of [-0.3, 0.3]) parts.tube(PAINT.steel, [[x + dx, y - 0.09, 0.05], [x + dx, y - 0.08, 0.1], [x + dx, y + 0.08, 0.1], [x + dx, y + 0.09, 0.05]], 0.011, { pieces: 10 });
  },

  // One whose cover has come off, with the wires hanging out. The cover leans on the wall below.
  torn(parts, x, y) {
    const [width, height] = [0.9, 0.7];
    parts.box(PAINT.black, at(x, y, 0.004), width, height, 0.008, { bevel: 0 });
    for (const side of [-1, 1]) {
      parts.box(PAINT.frame, at(x + side * (width / 2 + 0.02), y, 0.03), 0.06, height + 0.1, 0.06);
      parts.box(PAINT.frame, at(x, y + side * (height / 2 + 0.02), 0.03), width + 0.1, 0.06, 0.06);
    }
    for (let i = 0; i < 4; i++) parts.box(i % 2 ? PAINT.steel : PAINT.case, at(x - 0.32 + i * 0.2, y + 0.12, 0.03), 0.13, 0.28, 0.05);
    const random = createRandom(5);
    for (let i = 0; i < 8; i++) {
      const from = x - 0.36 + i * 0.1;
      const drop = 0.25 + random() * 0.55;
      const out = 0.1 + random() * 0.12;
      const drift = (random() - 0.5) * 0.25;
      parts.tube(i % 3 ? PAINT.rubber : PAINT.wire, [[from, y + 0.02, 0.04], [from, y - 0.12, 0.09], [from + drift * 0.4, y - height / 2, out], [from + drift, y - height / 2 - drop, out * 0.75]], 0.008, { sides: 5, pieces: 10 });
    }
    const cover = at(x + 0.12, 0.44, 0.2).multiply(new THREE.Matrix4().makeRotationX(-0.24)).multiply(new THREE.Matrix4().makeRotationZ(0.05));
    parts.box(PAINT.case, cover, width, height, 0.02);
    parts.box(PAINT.case, cover.clone().multiply(at(0, 0, 0.014)), width - 0.2, height - 0.2, 0.012);
  },
};
// A door leaf with raised panels and rivets, around its own middle.
function createDoorShape(width, height, depth) {
  const parts = new Parts();
  parts.box(0xffffff, new THREE.Matrix4(), width, height, depth, { bevel: 0.01, piece: 0.5 });
  for (const y of [-1, 1]) {
    for (const x of [-1, 1]) {
      parts.box(0xffffff, at(x * width / 4, y * height / 4, 0), width / 2 - 0.12, height / 2 - 0.2, depth + 0.04, { bevel: 0.018, piece: 0.5 });
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        parts.disc(0xb0b0b0, lying(x * width / 4 + dx * (width / 4 - 0.1), y * height / 4 + dy * (height / 4 - 0.14), 0), 0.014, depth + 0.06, 6);
      }
    }
  }
  return parts.build();
}

// Turns a door made by createDoor into worn metal.
function wearDoor({ mesh, stripe, button }, look) {
  mesh.geometry = createDoorShape(DOOR.width, DOOR.height, 0.1);
  mesh.material = createStationMaterial('metal', 'guess', 0xffffff, { look });
  stripe.geometry = new Parts().box(0xffffff, new THREE.Matrix4(), DOOR.width, 0.12, 0.13).build();
  stripe.material = createStationMaterial('metal', 'guess', 0xffffff, { look });
  button.plate.geometry = new Parts().box(0xffffff, new THREE.Matrix4(), 1, 1, 1, { bevel: 0.03, piece: 2 }).build();
  button.plate.material = createStationMaterial('metal', 'guess', 0xffffff, { look });
}
