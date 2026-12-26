'use strict';
/* global THREE, game, WALL, DOOR, BUTTON_REACH, COLORS, scene, raycaster, audio, laptopHolder, createDoor, setDoor,
   updateDoor, findDoorButton, headPosition, drawBoxes, addPanel, createTexture, createRandom, font, playTones,
   createShutdownPuzzle, createJudge */

// The engine room: a circular walkway, called the Ring, around a tall reactor that hides what is
// on the other side. Its puzzles all follow one beat. Loaded before game.js, which calls
// engineRoom.build() once everything used here exists.

const RING = {
  sides: 16,                         // the outer wall is made of flat panels
  radius: 5.2,                       // from the middle to the front of each panel
  core: 1.85,                        // radius of the glowing reactor
  rail: 2.4,                         // and of the railing around it
  height: 3.7,
};
const RING_STEP = (Math.PI * 2) / RING.sides;
// It lines up with the cargo bay's door, DOOR, which is defined later.
// Side 0 is the way in, and the numbers go clockwise from there. Side 8 is behind the reactor.
const RING_CENTER = { x: 2.4, z: -6.005 - RING.radius };
const ENTRY_SIDE = 0;
const EXIT_SIDE = RING.sides / 2;
const SHUTDOWN_SIDES = [9, 10];      // out of sight from the way in
const EXIT_BUTTON_OUT = 0.4;         // how far its button stands out from the wall
const PUZZLE_REACH = 3;              // walk further away than this and the puzzle waits for you

// The alcoves of the two panels. shift moves them towards each other, so both are easy to see at once.
const CONSOLE = { width: 1.2, height: 2.3, depth: 0.5, shift: 0.34, screenWidth: 1.06, screenHeight: 0.46 };
const SLOTS_PER_ROW = 8;             // beats in one row of the screen
const LOOK_AHEAD = 0.25;             // seconds of sound planned in advance, so a slow frame cannot delay a beat
const LONGEST_LAG = 0.15;            // seconds of delay that the game makes up for

// Drawn on a 100 by 100 square.
const ENGINE_SYMBOLS = [
  'M60 4L18 57H45L36 96L82 40H54Z',                                                   // bolt
  'M50 5C62 28 81 44 81 64A31 31 0 0 1 19 64C19 44 38 28 50 5Z',                      // drop
  'M50 6L88 28V72L50 94L12 72V28Z M50 33A17 17 0 1 0 50 67A17 17 0 1 0 50 33Z',       // nut
  'M50 5L62 37L96 39L69 60L79 94L50 74L21 94L31 60L4 39L38 37Z',                      // star
  'M64 6A46 46 0 1 0 94 68A38 38 0 0 1 64 6Z',                                        // moon
];
const PLAY_SYMBOL = 'M26 10L88 50L26 90Z';
const EYE_SYMBOL = 'M4 50Q50 2 96 50Q50 98 4 50Z M50 32A18 18 0 1 0 50 68A18 18 0 1 0 50 32Z';
const HAND_SYMBOL = 'M38 14A9 9 0 0 1 56 14V44L80 51Q88 54 87 63L81 96H44L20 66Q17 57 27 57L38 65Z';
const SYMBOL_TONES = [262, 330, 392, 523, 659];

const sideAngle = (side) => side * RING_STEP;

// The place of a side: x runs along it to the right, y up, and z out from the wall into the room.
function sideMatrix(side) {
  const angle = sideAngle(side);
  return new THREE.Matrix4().makeRotationY(Math.PI - angle)
    .setPosition(-Math.sin(angle) * RING.radius, 0, Math.cos(angle) * RING.radius);
}

// Where the middle of a shutdown panel is along its side: the first to the right, the second to the left.
const consoleShift = (index) => (index ? -1 : 1) * CONSOLE.shift;

function drawSymbol(ctx, path, x, y, size, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  ctx.fillStyle = color;
  ctx.fill(new Path2D(path), 'evenodd');
  ctx.restore();
}

// ---------------------------------------------------------------- the room

// Walls, floor and ceiling in one piece, with the glow of the reactor painted into the corners'
// colours, so that it costs nothing to light.
function createRingShell(openings) {
  const positions = [];
  const colors = [];
  const uvs = [];
  const point = new THREE.Vector3();
  const half = RING.radius * Math.tan(RING_STEP / 2);

  // Corners go anticlockwise, seen from the side that shows.
  const addQuad = (matrix, corners, shades) => {
    const flat = Math.abs(corners[0][1] - corners[2][1]) < 1e-6;
    const sideways = Math.abs(corners[0][0] - corners[2][0]) < 1e-6;
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const [x, y, z] = corners[i];
      point.set(x, y, z).applyMatrix4(matrix);
      positions.push(point.x, point.y, point.z);
      const shade = new THREE.Color(shades[i] || shades[0]);
      colors.push(shade.r, shade.g, shade.b);
      if (flat) uvs.push(point.x, point.z);
      else uvs.push(sideways ? z : x, y);
    }
  };

  const wall = 0xb39c92;
  const inside = 0x9a8886;
  for (let side = 0; side < RING.sides; side++) {
    const matrix = sideMatrix(side);
    const addWall = (x1, x2, y1, y2) => {
      if (x2 > x1 && y2 > y1) addQuad(matrix, [[x1, y1, 0], [x2, y1, 0], [x2, y2, 0], [x1, y2, 0]], [wall]);
    };
    const opening = openings[side];
    if (opening) {
      const { width, height, depth } = opening;
      const shift = opening.shift || 0;
      const x1 = shift - width / 2;
      const x2 = shift + width / 2;
      addWall(-half, x1, 0, RING.height);
      addWall(x2, half, 0, RING.height);
      addWall(x1, x2, height, RING.height);
      if (depth) {
        addQuad(matrix, [[x1, 0, -depth], [x2, 0, -depth], [x2, height, -depth], [x1, height, -depth]], [inside]);
        addQuad(matrix, [[x1, 0, 0], [x1, 0, -depth], [x1, height, -depth], [x1, height, 0]], [inside]);
        addQuad(matrix, [[x2, 0, -depth], [x2, 0, 0], [x2, height, 0], [x2, height, -depth]], [inside]);
        addQuad(matrix, [[x1, 0, 0], [x2, 0, 0], [x2, 0, -depth], [x1, 0, -depth]], [inside]);
        addQuad(matrix, [[x1, height, -depth], [x2, height, -depth], [x2, height, 0], [x1, height, 0]], [inside]);
      }
    } else {
      addWall(-half, half, 0, RING.height);
    }
    // Floor and ceiling, in two steps from the wall to the reactor.
    const steps = [[RING.radius, 0x6b6a78, 0x6a6672], [3.6, 0x8d6d62, 0x7d6460], [RING.core - 0.1, 0xe0935c, 0xc07a55]];
    for (let i = 0; i < 2; i++) {
      const [[outer, floorOuter, topOuter], [inner, floorInner, topInner]] = [steps[i], steps[i + 1]];
      const [a, b] = [outer, inner].map((radius) => radius * Math.tan(RING_STEP / 2));
      const [near, far] = [RING.radius - outer, RING.radius - inner];
      addQuad(matrix, [[a, 0, near], [-a, 0, near], [-b, 0, far], [b, 0, far]], [floorOuter, floorOuter, floorInner, floorInner]);
      const top = RING.height;
      addQuad(matrix, [[-a, top, near], [a, top, near], [b, top, far], [-b, top, far]], [topOuter, topOuter, topInner, topInner]);
    }
  }

  const geometry = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    .setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  // Bolted metal plates, one metre across.
  const plates = createTexture(256, 256, (ctx, w, h) => {
    const random = createRandom(11);
    ctx.fillStyle = '#e4e4e4';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = random() < 0.5 ? 'rgba(255, 255, 255, 0.3)' : 'rgba(0, 0, 0, 0.08)';
      ctx.fillRect(random() * w, random() * h, 8 + random() * 50, 2);
    }
    ctx.strokeStyle = '#8b8b8b';
    ctx.lineWidth = 5;
    ctx.strokeRect(0, 0, w, h);
    ctx.fillStyle = '#9b9b9b';
    for (const x of [22, w - 22]) {
      for (const y of [22, h - 22]) {
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
  plates.wrapS = plates.wrapT = THREE.RepeatWrapping;
  return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map: plates, vertexColors: true }));
}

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

function buildRing(group) {
  const openings = {
    [ENTRY_SIDE]: { width: DOOR.width, height: DOOR.height },
    [EXIT_SIDE]: { width: DOOR.width, height: DOOR.height, depth: WALL },
  };
  SHUTDOWN_SIDES.forEach((side, i) => { openings[side] = { ...CONSOLE, shift: consoleShift(i) }; });
  const shell = createRingShell(openings);
  group.add(shell);

  const half = RING.radius * Math.tan(RING_STEP / 2);
  const boxes = [];
  const add = (side, color, ...place) => boxes.push({ color, matrix: sideMatrix(side).multiply(placed(...place)) });
  const trim = 0x5d5054;
  const pale = 0xd8cfc8;
  for (let side = 0; side < RING.sides; side++) {
    add(side, trim, half, RING.height / 2, 0.02, 0.2, RING.height, 0.16);
    const opening = openings[side];
    if (!opening) add(side, trim, 0, 0.15, 0.03, half * 2, 0.3, 0.06);
    if (side === ENTRY_SIDE) {
      const x = opening.width / 2 + 0.05;
      for (const at of [-x, x]) add(side, pale, at, opening.height / 2, 0.03, 0.1, opening.height, 0.1);
      add(side, pale, 0, opening.height + 0.05, 0.03, opening.width + 0.2, 0.1, 0.1);
    }
    // Lights over every other side, high up and out of the way.
    if (side % 2 === 1) add(side, new THREE.Color(9, 8, 7), 0, 3.45, 0.06, 0.9, 0.08, 0.06);
  }
  // The exit has the same frame as the cargo bay's door.
  for (const at of [-1, 1]) add(EXIT_SIDE, pale, at * (DOOR.width / 2 + 0.09), DOOR.height / 2, 0.05, 0.18, DOOR.height, 0.1);
  add(EXIT_SIDE, pale, 0, DOOR.height + 0.09, 0.05, DOOR.width + 0.36, 0.18, 0.1);
  add(ENTRY_SIDE, trim, 0, 0.005, 0, DOOR.width, 0.03, 0.2);
  // A cage around the reactor, and posts for the railing.
  for (let side = 0; side < RING.sides; side += 2) {
    add(side, 0x40383d, 0, RING.height / 2, RING.radius - RING.core - 0.1, 0.16, RING.height, 0.12);
    add(side, 0x8d7f7c, 0, 0.5, RING.radius - RING.rail, 0.05, 1, 0.05);
  }
  // The exit's button stands on a post, clear of the corner.
  add(EXIT_SIDE, 0x4a4247, -DOOR.width / 2 - 0.4, 0.77, EXIT_BUTTON_OUT - 0.1, 0.3, 1.54, 0.2);
  drawCopies(group, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), boxes);

  // Rails and pipes: rings with as many corners as the room. The pipes run above the doors.
  const ring = new THREE.TorusGeometry(1, 0.016, 6, RING.sides).rotateX(Math.PI / 2).rotateY(RING_STEP / 2);
  const wide = (RING.radius - 0.14) / Math.cos(RING_STEP / 2);
  drawCopies(group, ring, new THREE.MeshLambertMaterial(), [
    { color: 0xb3a49e, matrix: placed(0, 1, 0, RING.rail, RING.rail, RING.rail) },
    { color: 0x8d7f7c, matrix: placed(0, 0.55, 0, RING.rail, RING.rail, RING.rail) },
    { color: 0xb87347, matrix: placed(0, 2.98, 0, wide, wide, wide) },
    { color: 0x7e8894, matrix: placed(0, 3.2, 0, wide, wide * 0.8, wide) },
  ]);

  // Strips of light above the skirting, which blink on the beat all around the room.
  const strips = [];
  for (let side = 0; side < RING.sides; side++) {
    if (!openings[side]) strips.push({ color: 0xffffff, matrix: sideMatrix(side).multiply(placed(0, 0.34, 0.02, half * 2 - 0.3, 0.05, 0.05)) });
  }
  const glow = drawCopies(group, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), strips);
  return { shell, glow };
}

// ---------------------------------------------------------------- the beat

// One steady beat for sound, lights and scoring. Times are in seconds, on the clock that also
// stamps mouse and key presses. It does not depend on the frame rate.
const pulse = {
  origin: 0,
  secondsPerBeat: 1,
  volume: 1,
  planned: 0,                        // the next beat that has no sound yet
  offset: null,                      // audio clock minus our clock
  now: () => performance.now() / 1000,
  timeOf(beat) { return this.origin + beat * this.secondsPerBeat; },
  beatAt(time) { return (time - this.origin) / this.secondsPerBeat; },
  // 1 on the beat, fading to 0 before the next.
  strength(time) {
    const beat = this.beatAt(time);
    return Math.exp(-4 * (beat - Math.floor(beat)));
  },

  setTempo(bpm) {
    this.secondsPerBeat = 60 / bpm;
    this.origin = this.now();
    this.planned = 0;
  },

  update(time) {
    if (audio) {
      // The audio clock moves in small jumps, so follow the most advanced reading.
      const reading = audio.currentTime - time;
      const jumped = this.offset === null || reading < this.offset - 0.1;
      this.offset = jumped ? reading : Math.max(reading, this.offset - 0.00001);
    }
    // After a pause, skip the beats that were missed.
    this.planned = Math.max(this.planned, Math.ceil(this.beatAt(time)));
    while (this.timeOf(this.planned) < time + LOOK_AHEAD) {
      this.sound(this.timeOf(this.planned), { from: 95, to: 42, length: 0.16, volume: 0.32 * this.volume });
      this.planned += 1;
    }
  },

  // Plays a tone that is heard at the given time, making up for the delay of the speakers.
  sound(time, { from, to = from, length, volume, type = 'sine' }) {
    if (!audio || audio.state !== 'running' || volume <= 0) return;
    const delay = Math.min(audio.outputLatency || audio.baseLatency || 0, LOOK_AHEAD - 0.05);
    const start = Math.max(audio.currentTime, time + this.offset - delay);
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    tone.type = type;
    tone.frequency.setValueAtTime(from, start);
    if (to !== from) tone.frequency.exponentialRampToValueAtTime(to, start + length);
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + length);
    tone.connect(gain).connect(audio.destination);
    tone.start(start);
    tone.stop(start + length);
  },
};

// ---------------------------------------------------------------- the shutdown puzzle

// Two panels side by side. The screens show a sequence, which has to be played back on the beat.
// The second panel stays dark until a stage that is split between the two.
const shutdown = {
  state: 'idle',                     // then 'show', 'count', 'play', and 'missed' or 'cleared'; 'done' at the end
  stage: 0,
  stages: [],
  settings: null,
  rhythm: null,
  buttons: [],                       // of both panels
  panels: [],
  startButton: null,
  lamps: null,
  showFrom: 0,                       // beats on which the parts of this attempt start
  countFrom: 0,
  playFrom: 0,
  resumeAt: 0,                       // the beat on which the next attempt starts by itself
  plan: [],                          // sounds still to come
  judge: null,
  missedAt: 0,
  held: null,                        // what keeps a button down: a hand, or the name of a key
  lag: { mouse: 0, key: 0, hand: 0 }, // how late presses usually arrive, learned as you play
  drawn: '',

  // ---- building

  build(group) {
    // The start symbol, then the symbols of the buttons, side by side in one picture.
    const symbols = [PLAY_SYMBOL, ...ENGINE_SYMBOLS];
    this.texture = createTexture(1024, 128, (ctx) => {
      ctx.fillStyle = '#4b5a6c';
      ctx.fillRect(0, 0, 1024, 128);
      symbols.forEach((path, i) => {
        ctx.strokeStyle = '#8fa3b8';
        ctx.lineWidth = 6;
        ctx.strokeRect(i * 128 + 5, 5, 118, 118);
        drawSymbol(ctx, path, i * 128 + 26, 26, 76, '#ffffff');
      });
    });
    const boxes = [];
    const lamps = [];
    this.panels = SHUTDOWN_SIDES.map((side, index) => {
      const { width, depth, screenWidth, screenHeight } = CONSOLE;
      const place = new THREE.Group();
      const middle = sideMatrix(side).multiply(new THREE.Matrix4().makeTranslation(consoleShift(index), 0, 0));
      place.applyMatrix4(middle);
      group.add(place);
      const add = (color, ...at) => boxes.push({ color, matrix: middle.clone().multiply(placed(...at)) });
      add(0x4a4247, 0, 0.42, -depth / 2 - 0.02, width - 0.1, 0.84, depth - 0.06);
      add(0x2c2a33, 0, 1.75, -depth + 0.08, screenWidth + 0.08, screenHeight + 0.08, 0.14);

      // The board leans back a little, to face someone standing in front of it.
      const board = new THREE.Group();
      board.position.set(0, 1.1, -0.2);
      board.rotation.x = -0.42;
      place.add(board);
      board.updateMatrix();
      boxes.push({ color: 0x35323c, matrix: middle.clone().multiply(board.matrix).multiply(placed(0, 0, -0.05, width - 0.1, 0.56, 0.1)) });
      lamps.push({ color: 0xffffff, matrix: middle.clone().multiply(board.matrix).multiply(placed(0.44, 0, 0.01, 0.12, 0.12, 0.03)) });

      const screen = addPanel(screenWidth, screenHeight, 700, place);
      screen.mesh.position.set(0, 1.75, -depth + 0.155);
      // The bar that sweeps along the beats.
      const marker = new THREE.Mesh(new THREE.BoxGeometry(0.012, 1, 0.004), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      marker.position.z = -depth + 0.16;
      marker.visible = false;
      place.add(marker);
      return { side, place, board, screen, marker };
    });
    drawCopies(group, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), boxes);
    const lampShape = new THREE.CylinderGeometry(0.5, 0.5, 1, 20).rotateX(Math.PI / 2);
    this.lamps = drawCopies(group, lampShape, new THREE.MeshBasicMaterial(), lamps);
    this.startButton = this.addButton(this.panels[0], 0, -0.45, 0, 0.16);
  },

  // Buttons share one picture; only their colour changes.
  addButton(panel, cell, x, y, size) {
    const geometry = new THREE.BoxGeometry(size, size, 0.05);
    const { uv } = geometry.attributes;
    for (let i = 0; i < uv.count; i++) {
      // The front shows the symbol, and the other sides a plain corner of the picture.
      const front = i >= 16 && i < 20;
      if (front) uv.setXY(i, (cell + uv.getX(i)) / 8, uv.getY(i));
      else uv.setXY(i, 0.99, 0.5);
    }
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: this.texture }));
    mesh.position.set(x, y, 0.025);
    panel.board.add(mesh);
    return { mesh, panel, pressed: 0, flash: 0, flashColor: new THREE.Color() };
  },

  newGame(settings, rhythm, random) {
    if (!this.settings || this.settings.buttons !== settings.buttons) {
      for (const { mesh } of this.buttons) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      this.buttons = this.panels.flatMap((panel, index) => Array.from({ length: settings.buttons }, (_, i) => {
        // Two rows, filled from the top left.
        const columns = Math.ceil(settings.buttons / 2);
        const row = Math.floor(i / columns);
        const inRow = row ? settings.buttons - columns : columns;
        const button = this.addButton(panel, i + 1, ((i % columns) - (inRow - 1) / 2) * 0.2, row ? -0.1 : 0.1, 0.18);
        return Object.assign(button, { panelIndex: index, index: i });
      }));
    }
    this.settings = settings;
    this.rhythm = rhythm;
    this.stages = createShutdownPuzzle(settings, random);
    this.stage = 0;
    this.stop();
  },

  // ---- playing

  get current() { return this.stages[Math.min(this.stage, this.stages.length - 1)]; },
  isLive(panelIndex) { return panelIndex === 0 || this.current.split; },

  stop() {
    this.state = this.stage < this.stages.length ? 'idle' : 'done';
    this.plan = [];
    this.judge = null;
    this.held = null;
  },

  // Plans a whole attempt: the sequence is shown, four beats are counted in, then it is your turn.
  start(beat) {
    const { notes, beats } = this.current;
    const { secondsPerBeat } = pulse;
    this.state = 'show';
    this.showFrom = beat;
    this.countFrom = beat + beats + 1;
    this.playFrom = this.countFrom + 4;
    this.held = null;
    this.judge = createJudge(notes, secondsPerBeat, this.rhythm.window);
    this.plan = notes.map((note) => ({
      time: pulse.timeOf(beat + note.beat), ...this.toneOf(note.panel, note.button, note.length),
    }));
    for (let i = 0; i < 4; i++) {
      this.plan.push({ time: pulse.timeOf(this.countFrom + i), from: i === 3 ? 1320 : 880, length: 0.06, volume: 0.12 });
    }
  },

  // The second panel sounds an octave lower.
  toneOf(panel, button, length = 0) {
    return {
      from: SYMBOL_TONES[button] / (panel ? 2 : 1), type: panel ? 'triangle' : 'sine', volume: panel ? 0.24 : 0.16,
      length: length ? length * pulse.secondsPerBeat : 0.25,
    };
  },

  flash(button, color, length = 0.25) {
    button.flash = length;
    button.flashColor.setRGB(...color);
  },

  pressStart(time) {
    this.startButton.pressed = 1;
    // Not during your turn, or it would be a way around a mistake.
    if (this.state === 'idle') this.start(Math.ceil(pulse.beatAt(time)) + 1);
  },

  // kind says how it was pressed, because each way has its own delay.
  press(button, time, kind, source) {
    button.pressed = 1;
    const { panelIndex, index } = button;
    if (!this.isLive(panelIndex)) return;
    if (this.judge && (this.state === 'play' || this.state === 'count' || this.state === 'missed')) {
      const sincePlay = time - pulse.timeOf(this.playFrom);
      this.learnLag(panelIndex, index, sincePlay, kind);
      if (this.state === 'missed') return;
      const result = this.judge.press(panelIndex, index, sincePlay - this.lag[kind]);
      if (result === 'miss') {
        this.flash(button, [4, 0.4, 0.3], 0.5);
        this.miss();
        return;
      }
      if (result === 'hit' && this.judge.holding) this.held = { source, kind, button };
    } else if (this.state !== 'idle' && this.state !== 'done') {
      return; // watch first
    }
    this.flash(button, [0.5, 3, 4]);
    pulse.sound(pulse.now(), this.toneOf(panelIndex, index));
  },

  release(source, time) {
    if (!this.held || this.held.source !== source) return;
    this.judge.release(time - pulse.timeOf(this.playFrom) - this.lag[this.held.kind]);
    this.held = null;
    if (this.judge.failed) this.miss();
  },

  // Follows how late the right presses are, such as with a touchpad that takes a moment to notice
  // a tap. A press that came too late counts as well, so the next attempt is judged fairly.
  learnLag(panel, index, time, kind) {
    const note = this.judge.notes[this.judge.next];
    if (!note || note.panel !== panel || note.button !== index) return;
    const late = time - this.judge.timeOf(note);
    if (late < -0.1 || late > 0.35) return;
    this.lag[kind] = THREE.MathUtils.clamp(this.lag[kind] + (late - this.lag[kind]) * 0.3, 0, LONGEST_LAG);
  },

  miss() {
    this.state = 'missed';
    this.held = null;
    this.plan = [];
    playTones([170, 120], 0.3, 'sawtooth');
    if (this.rhythm.restart === 'puzzle') this.restarting = true;
    this.resumeAt = Math.ceil(pulse.beatAt(pulse.now())) + 4;
  },

  clear() {
    this.stage += 1;
    this.held = null;
    if (this.stage === this.stages.length) {
      this.stop();
      return;
    }
    this.state = 'cleared';
    this.resumeAt = Math.ceil(pulse.beatAt(pulse.now())) + 4;
    playTones([392, 523, 784], 0.25);
  },

  update(time, near) {
    const beat = pulse.beatAt(time);
    // Walking off stops everything but your turn, where it simply counts as a mistake.
    if (!near && ['show', 'count', 'cleared'].includes(this.state)) this.stop();
    if (this.state === 'show' && beat >= this.countFrom - 0.5) this.state = 'count';
    if (this.state === 'count' && beat >= this.playFrom - 0.5) this.state = 'play';
    if (this.state === 'play') {
      const kind = this.held ? this.held.kind : this.lastKind;
      // Leave room for a press that is still on its way.
      this.judge.tick(time - pulse.timeOf(this.playFrom) - (this.lag[kind] || 0));
      if (!this.judge.holding) this.held = null;
      if (this.judge.failed) this.miss();
      else if (this.judge.done) this.clear();
    }
    if ((this.state === 'missed' || this.state === 'cleared') && beat >= this.resumeAt - 1) {
      if (this.restarting) this.stage = 0;
      this.restarting = false;
      if (near) this.start(this.resumeAt);
      else this.stop();
    }
    while (this.plan.length && this.plan[0].time < time + LOOK_AHEAD) {
      const next = this.plan.shift();
      pulse.sound(next.time, next);
    }
  },

  // ---- drawing

  draw(time, holders, dt) {
    const beat = pulse.beatAt(time);
    const strength = pulse.strength(time);
    const { notes, beats } = this.current;

    // The note being shown lights up its button.
    let shown = null;
    if (this.state === 'show') {
      shown = notes.findIndex((note) => {
        const at = beat - this.showFrom - note.beat;
        return at >= 0 && at < (note.length || 0.4);
      });
    }
    const aimed = holders.map(({ target }) => target && target.item);
    const paint = (button, live) => {
      button.pressed = Math.max(0, button.pressed - dt * 6);
      button.flash = Math.max(0, button.flash - dt);
      const down = this.held && this.held.button === button;
      button.mesh.position.z = 0.025 - (down ? 1 : button.pressed) * 0.025;
      const { color } = button.mesh.material;
      if (button.flash || down) {
        if (down) color.setRGB(0.5, 3, 4);
        else color.copy(button.flashColor);
      } else {
        color.setScalar(live ? 0.75 : 0.16);
        if (aimed.includes(button) && live) color.setScalar(1.5);
      }
    };
    for (const button of this.buttons) {
      paint(button, this.isLive(button.panelIndex));
      const note = shown !== null && notes[shown];
      if (note && note.panel === button.panelIndex && note.button === button.index) button.mesh.material.color.setRGB(0.5, 3, 4);
    }
    paint(this.startButton, this.state === 'idle');
    if (this.state === 'idle' && !aimed.includes(this.startButton)) this.startButton.mesh.material.color.setRGB(0.6, 1.2 + strength, 1.6 + strength);

    // The lamps blink on the beat.
    const lampColor = new THREE.Color();
    this.panels.forEach((_, i) => {
      const live = this.isLive(i) && this.state !== 'done';
      lampColor.setRGB(1, 0.75, 0.55).multiplyScalar(live ? 0.12 + strength : 0.06);
      this.lamps.setColorAt(i, lampColor);
    });
    this.lamps.instanceColor.needsUpdate = true;

    // The bar is in the middle of a slot on its beat.
    const from = { show: this.showFrom, play: this.playFrom, count: this.playFrom }[this.state];
    const at = beat - from + 0.5;
    const layout = this.layOutSlots(beats);
    const row = Math.floor(at / layout.columns);
    const visible = from !== undefined && at >= 0 && at < beats;
    this.panels.forEach(({ marker }, i) => {
      marker.visible = visible && this.isLive(i);
      if (!marker.visible) return;
      const x = layout.left + (at - row * layout.columns) * layout.size;
      const y = layout.top + (row + 0.5) * layout.size;
      marker.position.x = (x / layout.width - 0.5) * CONSOLE.screenWidth;
      marker.position.y = 1.75 + (0.5 - y / layout.height) * CONSOLE.screenHeight;
      marker.scale.y = (layout.size / layout.height) * CONSOLE.screenHeight;
    });

    // The screens are only painted again when something on them changes.
    const counted = this.state === 'count' ? Math.floor(beat - this.countFrom) + 1 : 0;
    const wanted = [this.state, this.stage, shown, counted, this.judge && this.judge.next, this.drawnGame].join();
    if (wanted === this.drawn) return;
    this.drawn = wanted;
    this.panels.forEach(({ screen }, i) => screen.draw((ctx) => this.drawScreen(ctx, i, layout, shown, counted)));
  },

  // Where the beats go on a screen, in pixels.
  layOutSlots(beats) {
    const width = CONSOLE.screenWidth * 700;
    const height = CONSOLE.screenHeight * 700;
    const rows = Math.ceil(beats / SLOTS_PER_ROW);
    const columns = Math.ceil(beats / rows);
    const size = Math.min((width - 40) / columns, (height - 92) / rows, 125);
    return { width, height, columns, size, left: (width - size * columns) / 2, top: 76 + (height - 88 - size * rows) / 2 };
  },

  drawScreen(ctx, panel, { width, columns, size, left, top }, shown, counted) {
    if (!this.isLive(panel) && this.state !== 'done') return;
    const done = this.state === 'done';
    const { notes, beats, hidden } = this.current;
    const lit = '#6fe3ff';
    const dim = '#3b4a5e';

    // Along the top: watch or play, the count in, and the stages.
    const mode = { idle: PLAY_SYMBOL, show: EYE_SYMBOL, cleared: EYE_SYMBOL }[this.state] || HAND_SYMBOL;
    if (!done) drawSymbol(ctx, mode, 24, 14, 50, this.state === 'missed' ? COLORS.red : lit);
    if (this.state === 'count') {
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = i < counted ? lit : dim;
        ctx.beginPath();
        ctx.arc(width / 2 + (i - 1.5) * 50, 39, 15, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    this.stages.forEach((_, i) => {
      const x = width - 34 - (this.stages.length - 1 - i) * 42;
      ctx.lineWidth = 4;
      ctx.strokeStyle = i === this.stage ? lit : dim;
      ctx.fillStyle = i < this.stage ? COLORS.green : COLORS.background;
      ctx.beginPath();
      ctx.arc(x, 39, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
    if (done) {
      drawSymbol(ctx, 'M12 52L26 38L42 54L76 18L90 32L42 82Z', width / 2 - 70, 100, 140, COLORS.green);
      return;
    }

    const centre = (beat) => [left + (beat % columns + 0.5) * size, top + (Math.floor(beat / columns) + 0.5) * size];
    ctx.fillStyle = '#18283a';
    for (let beat = 0; beat < beats; beat++) {
      const [x, y] = centre(beat);
      ctx.fillRect(x - size / 2 + 3, y - size / 2 + 3, size - 6, size - 6);
    }
    if (this.state === 'idle' || this.state === 'cleared') return;

    // A hidden sequence is only visible while it is shown, up to the beat it has reached.
    const { next } = this.judge;
    const missed = this.state === 'missed';
    const covered = hidden && this.state !== 'show';
    const taken = new Set();
    notes.forEach((note, i) => {
      const double = note.beat % 1 !== 0 || (notes[i + 1] && notes[i + 1].beat === note.beat + 0.5);
      const slot = Math.floor(note.beat);
      taken.add(slot);
      if (note.length) taken.add(slot + 1);
      const played = this.state !== 'show' && i < next;
      const wrong = missed && i === next;
      if (covered && !played && !wrong) return;
      let [x, y] = centre(slot);
      if (double) x += (note.beat % 1 ? 0.24 : -0.24) * size;
      const color = wrong ? COLORS.red : played ? COLORS.green : i === shown ? lit : '#e8eef5';
      if (note.panel !== panel) {
        // Played on the other panel, so point at it.
        ctx.strokeStyle = dim;
        ctx.lineWidth = 7;
        const way = (note.panel ? 1 : -1) * size * 0.1;
        ctx.stroke(new Path2D(`M${x - way} ${y - size * 0.16}L${x + way} ${y}L${x - way} ${y + size * 0.16}`));
        return;
      }
      const big = size * (double ? 0.42 : 0.66);
      if (note.length) {
        // A bar for as long as the button is held.
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.5;
        const [endX, endY] = centre(slot + note.length);
        if (endY === y) {
          ctx.fillRect(x, y - size * 0.09, endX - x, size * 0.18);
        } else {
          // It carries on in the next row.
          ctx.fillRect(x, y - size * 0.09, size / 2, size * 0.18);
          ctx.fillRect(endX - size / 2, endY - size * 0.09, size / 2, size * 0.18);
        }
        ctx.fillRect(endX - 5, endY - size * 0.22, 10, size * 0.44);
        ctx.globalAlpha = 1;
      }
      drawSymbol(ctx, ENGINE_SYMBOLS[note.button], x - big / 2, y - big / 2, big, color);
    });
    if (covered) return;
    ctx.fillStyle = dim;
    for (let beat = 0; beat < beats; beat++) {
      if (taken.has(beat)) continue;
      const [x, y] = centre(beat);
      ctx.beginPath();
      ctx.arc(x, y, size * 0.08, 0, Math.PI * 2);
      ctx.fill();
    }
  },
};

// ---------------------------------------------------------------- the engine room

const engineRoom = {
  hint: 'Walk around the reactor · Click the buttons, or press 1 to 0 · Q and E turn · R stops the puzzle · N for a new game · Esc for menu',
  start: { x: RING_CENTER.x, z: RING_CENTER.z + RING.radius - 0.9 },
  group: new THREE.Group(),
  puzzle: shutdown,                  // the one being played; more will follow it
  exit: null,                        // the door to the bridge
  shutter: 0,                        // the way in: 0 is open, 1 is shut
  heat: [],                          // how bright each band of the reactor is, from 1 to 0

  build() {
    const { group } = this;
    group.position.set(RING_CENTER.x, 0, RING_CENTER.z);
    scene.add(group);
    const { shell, glow } = buildRing(group);
    this.glow = glow;
    shutdown.build(group);

    this.gate = new THREE.Mesh(new THREE.BoxGeometry(DOOR.width, DOOR.height, 0.08), new THREE.MeshLambertMaterial({ color: 0x8d7f7c }));
    group.add(this.gate);
    // What hides things from a pointer. Unseen, and simpler than what is drawn.
    const core = new THREE.Mesh(new THREE.CylinderGeometry(RING.core, RING.core, RING.height, RING.sides), new THREE.MeshBasicMaterial());
    core.position.y = RING.height / 2;
    core.visible = false;
    group.add(core);

    // This door is placed in the coordinates of the whole station, like the cargo bay's.
    const outside = new THREE.Group();
    outside.position.copy(group.position).negate();
    group.add(outside);
    this.exit = createDoor(outside, RING_CENTER.z - RING.radius, EXIT_BUTTON_OUT);
    this.blockers = [shell, core, this.gate, this.exit.mesh];

    // End of the passage, until the bridge exists.
    const notice = addPanel(1.3, 0.6, 320, outside);
    notice.mesh.position.set(DOOR.x, 1.5, RING_CENTER.z - RING.radius - WALL + 0.02);
    notice.draw((ctx, w) => {
      ctx.textAlign = 'center';
      ctx.fillStyle = COLORS.amber;
      ctx.font = font(44, 600);
      ctx.fillText('Bridge', w / 2, 84);
      ctx.fillStyle = COLORS.text;
      ctx.font = font(32);
      ctx.fillText('Still being built', w / 2, 140);
    });
    group.updateMatrixWorld(true);
  },

  // The reactor has one glowing band for each stage of the puzzles.
  buildCore(count) {
    if (this.bands) {
      if (this.bands.count === count) return;
      for (const mesh of [this.bands, this.collars]) {
        mesh.removeFromParent();
        mesh.dispose();
      }
    }
    const { core, height, sides } = RING;
    const bottom = 0.35;
    const size = (height - bottom - 0.4) / count;
    this.coreShape = this.coreShape || new THREE.CylinderGeometry(1, 1, 1, sides * 2, 1, true);
    this.collarShape = this.collarShape || new THREE.CylinderGeometry(1, 1, 1, sides * 2);
    this.coreMaterial = this.coreMaterial || new THREE.MeshBasicMaterial({
      map: createTexture(512, 128, (ctx, w, h) => {
        const random = createRandom(5);
        ctx.fillStyle = '#c8c8c8';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 90; i++) {
          ctx.fillStyle = random() < 0.5 ? 'rgba(255, 255, 255, 0.35)' : 'rgba(0, 0, 0, 0.16)';
          ctx.fillRect(random() * w, 0, 2 + random() * 9, h);
        }
        // Dimmer towards the edges of the band.
        const edges = ctx.createLinearGradient(0, 0, 0, h);
        edges.addColorStop(0, 'rgba(0, 0, 0, 0.6)');
        edges.addColorStop(0.3, 'rgba(0, 0, 0, 0)');
        edges.addColorStop(0.7, 'rgba(0, 0, 0, 0)');
        edges.addColorStop(1, 'rgba(0, 0, 0, 0.6)');
        ctx.fillStyle = edges;
        ctx.fillRect(0, 0, w, h);
      }),
    });
    this.collarMaterial = this.collarMaterial || new THREE.MeshLambertMaterial();
    const at = (i) => bottom + i * size;
    this.bands = drawCopies(this.group, this.coreShape, this.coreMaterial, Array.from({ length: count }, (_, i) => ({
      color: 0xffffff, matrix: placed(0, at(i) + size / 2, 0, core, size, core),
    })));
    const collars = Array.from({ length: count - 1 }, (_, i) => ({ color: 0x4d4348, matrix: placed(0, at(i + 1), 0, core + 0.08, 0.14, core + 0.08) }));
    collars.push({ color: 0x4d4348, matrix: placed(0, bottom / 2, 0, core + 0.25, bottom, core + 0.25) });
    collars.push({ color: 0x4d4348, matrix: placed(0, height - 0.2, 0, core + 0.25, 0.4, core + 0.25) });
    this.collars = drawCopies(this.group, this.collarShape, this.collarMaterial, collars);
  },

  newGame(random, level) {
    pulse.setTempo(level.rhythm.bpm);
    shutdown.drawnGame = (shutdown.drawnGame || 0) + 1;
    shutdown.restarting = false;
    shutdown.newGame(level.shutdown, level.rhythm, random);
    this.buildCore(shutdown.stages.length);
    this.heat = shutdown.stages.map(() => 1);
    setDoor(this.exit, 'locked');
    this.exit.slide = 0;
  },

  // Stops the attempt. On hard that starts the puzzle over, so it is no way around a mistake.
  reset() {
    const running = ['count', 'play', 'missed'].includes(shutdown.state);
    if (running && shutdown.rhythm.restart === 'puzzle') shutdown.stage = 0;
    shutdown.restarting = false;
    shutdown.stop();
  },

  // ---- moving around

  // How far a spot is from the middle, towards the nearest side of the wall.
  measure(x, z) {
    const dx = x - RING_CENTER.x;
    const dz = z - RING_CENTER.z;
    const side = (Math.round(Math.atan2(-dx, dz) / RING_STEP) + RING.sides) % RING.sides;
    const angle = sideAngle(side);
    return { side, across: Math.abs(dx), out: -dx * Math.sin(angle) + dz * Math.cos(angle), distance: Math.hypot(dx, dz) };
  },

  isInside({ x, z }) {
    const { out, distance } = this.measure(x, z);
    return z < RING_CENTER.z + RING.radius && distance < RING.radius + 1 && out < RING.radius - 0.55;
  },

  isBlocked(x, z) {
    const margin = 0.25;
    const { side, across, out, distance } = this.measure(x, z);
    if (distance < RING.rail + margin) return true;
    if (out < RING.radius - margin) return false;
    if (across > DOOR.width / 2 - margin) return true;
    if (side === ENTRY_SIDE) return this.shutter > 0;
    return side !== EXIT_SIDE || this.exit.state !== 'open' || out > RING.radius + WALL - margin;
  },

  // ---- using things

  findTarget(origin, nearReach) {
    const toExit = findDoorButton(this.exit, this.blockers, origin, nearReach);
    if (toExit) return toExit;
    const items = [shutdown.startButton, ...shutdown.buttons];
    const point = new THREE.Vector3();
    const near = items.find(({ mesh }) => mesh.getWorldPosition(point).distanceTo(origin) < nearReach);
    const hit = near ? null : raycaster.intersectObjects([...this.blockers, ...items.map(({ mesh }) => mesh)], false)[0];
    const item = near || (hit && hit.distance < BUTTON_REACH && items.find(({ mesh }) => mesh === hit.object));
    if (!item) return null;
    return {
      item,
      timed: true,
      point: hit ? hit.point : item.mesh.getWorldPosition(new THREE.Vector3()),
      press: (holder, time) => this.press(item, time, holder === laptopHolder ? 'mouse' : 'hand', holder),
    };
  },

  press(item, time, kind, source) {
    shutdown.lastKind = kind;
    if (item === shutdown.startButton) shutdown.pressStart(time);
    else shutdown.press(item, time, kind, source);
  },

  // The number keys press the buttons too, because aiming a touchpad in time is hard.
  pressKey(code, time) {
    if (code === 'Enter' && this.isNear()) this.press(shutdown.startButton, time, 'key', code);
    const match = /^(?:Digit|Numpad)(\d)$/.exec(code);
    const button = match && shutdown.buttons[(Number(match[1]) + 9) % 10];
    if (button && this.isNear()) this.press(button, time, 'key', code);
  },

  release(source, time) {
    shutdown.release(source, time);
  },

  isNear() {
    const head = headPosition(new THREE.Vector3());
    return shutdown.panels.some(({ place }) => Math.hypot(head.x - RING_CENTER.x - place.position.x, head.z - RING_CENTER.z - place.position.z) < PUZZLE_REACH);
  },

  // ---- every frame

  update(holders, dt, active) {
    const inside = game.room === 'engine';
    if (!this.group.visible) return;
    // The way in drops shut behind you.
    this.shutter = THREE.MathUtils.clamp(this.shutter + (inside ? dt : -dt) / 0.5, 0, 1);
    this.gate.position.set(0, DOOR.height * (1.5 - this.shutter), RING.radius + 0.06);
    this.gate.visible = this.shutter > 0;

    const time = pulse.now();
    if (inside && active) {
      pulse.volume = 0.25 + 0.75 * (this.heat.reduce((sum, heat) => sum + heat, 0) / this.heat.length);
      if (shutdown.state === 'done') pulse.volume = 0;
      pulse.update(time);
      shutdown.update(time, this.isNear());
      if (shutdown.state === 'done' && this.exit.state === 'locked') {
        setDoor(this.exit, 'ready');
        playTones([523, 659, 784, 1047], 0.3);
      }
    } else if (!['idle', 'done'].includes(shutdown.state)) {
      this.reset(); // the menu is open
    }
    shutdown.draw(time, holders, dt);
    updateDoor(this.exit, holders, dt);

    // Finished bands go dark from the top down, and the rest beat like a heart.
    const strength = pulse.strength(time);
    const color = new THREE.Color();
    this.glow.material.color.setRGB(1, 0.42, 0.12).multiplyScalar(shutdown.state === 'done' ? 0.08 : 0.15 + strength);
    this.heat = this.heat.map((heat, i) => {
      const band = this.heat.length - 1 - i;
      const next = THREE.MathUtils.clamp(heat + (i < shutdown.stage ? -dt : dt) / 0.8, 0, 1);
      color.setRGB(0.05, 0.07, 0.11).lerp(new THREE.Color(1.5, 0.5, 0.12).multiplyScalar(0.55 + 0.6 * strength), next);
      this.bands.setColorAt(band, color);
      return next;
    });
    this.bands.instanceColor.needsUpdate = true;
  },
};
