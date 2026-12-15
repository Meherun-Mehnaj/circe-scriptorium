// Themed tapes and sticker lines. Every sticker is a small original vector drawing, so it can be
// written into the PDF as plain shapes.
//
// A sticker is a list of { d, fill?, stroke?, w? } in a box from -50 to 50 with y pointing down.
// Paths use only absolute M, L, C and Z with coordinate pairs, which map 1:1 onto PDF operators.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CirceThemes = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ── Building blocks ──
  const r2 = (n) => Math.round(n * 100) / 100;
  const fill = (d, color) => ({ d, fill: color });
  const line = (d, color, w = 4) => ({ d, stroke: color, w });

  /** Move, scale (sx, sy) and rotate shapes. */
  function at(shapes, x = 0, y = 0, sx = 1, deg = 0, sy = Math.abs(sx)) {
    const c = Math.cos((deg * Math.PI) / 180);
    const s = Math.sin((deg * Math.PI) / 180);
    return [shapes].flat().map((shape) => ({
      ...shape,
      ...(shape.w ? { w: shape.w * Math.abs(sx) } : {}),
      d: shape.d.replace(/(-?[\d.]+)\s+(-?[\d.]+)/g, (_, px, py) => {
        const a = px * sx;
        const b = py * sy;
        return `${r2(a * c - b * s + x)} ${r2(a * s + b * c + y)}`;
      }),
    }));
  }
  const mirror = (shapes) => [...[shapes].flat(), ...at(shapes, 0, 0, -1, 0, 1)];

  function oval(cx, cy, rx, ry = rx) {
    const k = 0.5523;
    const p = (x, y) => `${r2(cx + x * rx)} ${r2(cy + y * ry)}`;
    return `M${p(-1, 0)}C${p(-1, -k)} ${p(-k, -1)} ${p(0, -1)}C${p(k, -1)} ${p(1, -k)} ${p(1, 0)}` +
      `C${p(1, k)} ${p(k, 1)} ${p(0, 1)}C${p(-k, 1)} ${p(-1, k)} ${p(-1, 0)}Z`;
  }
  const arch = (r, y = 0) => `M${-r} ${y}C${-r} ${r2(y - r * 0.5523)} ${r2(-r * 0.5523)} ${y - r} 0 ${y - r}C${r2(r * 0.5523)} ${y - r} ${r} ${r2(y - r * 0.5523)} ${r} ${y}`;

  function spikes(n, outer, inner) {
    const pts = [];
    for (let i = 0; i < n * 2; i++) {
      const a = (i * Math.PI) / n - Math.PI / 2;
      const r = i % 2 ? inner : outer;
      pts.push(`${r2(Math.cos(a) * r)} ${r2(Math.sin(a) * r)}`);
    }
    return `M${pts.join('L')}Z`;
  }
  const ring = (n, shapes) => Array.from({ length: n }, (_, i) => at(shapes, 0, 0, 1, (i * 360) / n)).flat();

  // ── Stickers ──
  const heart = (c) => [
    fill('M0 42C-62 2 -46 -40 -22 -38C-9 -37 0 -26 0 -18C0 -26 9 -37 22 -38C46 -40 62 2 0 42Z', c),
    fill(oval(-22, -18, 6, 8), '#ffffff'),
  ];
  const star = (c) => [fill(spikes(5, 46, 21), c)];
  const sparkle = (c) => [fill(spikes(4, 44, 11), c)];
  const bolt = (c, edge) => [
    { ...fill('M14 -48L-28 8L-4 8L-14 48L30 -12L6 -12L26 -48Z', c), ...(edge ? { stroke: edge, w: 4 } : {}) },
  ];
  const leaf = (c, vein) => [fill('M0 44C-36 12 -26 -26 0 -46C26 -26 36 12 0 44Z', c), line('M0 44L0 -22', vein, 4)];

  const butterfly = (top, bottom, dots) => [
    ...mirror([
      fill('M0 -6C-8 -44 -50 -50 -48 -20C-46 4 -18 10 0 4Z', top),
      fill('M0 2C-20 4 -42 14 -34 34C-26 48 -6 32 0 12Z', bottom),
      fill(oval(-31, -22, 7), dots),
      fill(oval(-22, 25, 5), dots),
      line('M0 -20C-3 -34 -8 -40 -15 -43', '#4a3b5c', 3),
    ]),
    fill(oval(0, 2, 4.5, 24), '#4a3b5c'),
  ];
  const blossom = (petal, deep, middle) => [
    ...ring(5, [fill('M0 -4C-26 -18 -20 -46 -5 -47L0 -40L5 -47C20 -46 26 -18 0 -4Z', petal)]),
    ...ring(5, [line('M0 -6L0 -22', deep, 3)]),
    fill(oval(0, 0, 8), middle),
  ];
  // White petals get an outline, or they would disappear on a white page.
  const daisy = (petal, middle, n = 10) => [
    ...ring(n, [{ ...fill(oval(0, -30, 9, 17), petal), ...(petal === '#ffffff' ? { stroke: '#b9b4d6', w: 3 } : {}) }]),
    fill(oval(0, 0, 14), middle),
  ];
  const tulip = (c, dark) => [
    line('M0 0L0 48', '#4f9d57', 5),
    fill('M0 46C-22 40 -28 22 -26 10C-12 16 -2 30 0 46Z', '#6cbf73'),
    fill('M-22 -34L-10 -20L0 -44L10 -20L22 -34C30 -4 16 12 0 12C-16 12 -30 -4 -22 -34Z', c),
    fill('M-6 -28L0 -44L6 -28C10 -10 6 4 0 12C-6 4 -10 -10 -6 -28Z', dark),
  ];

  const catchBall = (top) => [
    fill(oval(0, 0, 42), '#ffffff'),
    fill(`${arch(42)}Z`, top),
    line(oval(0, 0, 42), '#2b2b33', 6),
    line('M-42 0L42 0', '#2b2b33', 7),
    { ...fill(oval(0, 0, 13), '#ffffff'), stroke: '#2b2b33', w: 6 },
  ];
  const flame = [
    fill('M2 -48C10 -24 38 -12 34 16C31 38 14 46 0 46C-16 46 -34 36 -34 14C-34 0 -24 -8 -20 -22C-12 -18 -8 -12 -6 -4C2 -16 4 -32 2 -48Z', '#ff7a33'),
    fill('M2 -4C8 8 18 14 16 28C14 38 8 42 0 42C-10 42 -17 36 -16 26C-15 16 -2 10 2 -4Z', '#ffd84d'),
  ];
  const drop = [
    fill('M0 -46C14 -20 34 0 34 18C34 36 18 46 0 46C-18 46 -34 36 -34 18C-34 0 -14 -20 0 -46Z', '#4aa8ff'),
    line('M-20 18C-19 27 -13 33 -5 35', '#d6eeff', 6),
  ];

  const shield = [
    fill(oval(0, 0, 46), '#d62839'), fill(oval(0, 0, 35), '#ffffff'),
    fill(oval(0, 0, 25), '#d62839'), fill(oval(0, 0, 16.5), '#2454b8'),
    ...at(star('#ffffff'), 0, 0, 0.34),
  ];
  const powerCore = [
    fill(oval(0, 0, 44), '#37474f'), fill(oval(0, 0, 35), '#8ff0ff'),
    ...ring(8, [line('M0 -24L0 -35', '#37474f', 5)]),
    fill(oval(0, 0, 20), '#37474f'), fill(oval(0, 0, 14), '#e8fdff'),
  ];
  const spider = [
    ...mirror([
      line('M0 -6L-22 -20L-30 -42', '#1d1d24', 5), line('M0 -2L-30 -8L-44 -22', '#1d1d24', 5),
      line('M0 4L-30 12L-42 30', '#1d1d24', 5), line('M0 8L-20 22L-24 46', '#1d1d24', 5),
    ]),
    fill(oval(0, 14, 13, 21), '#1d1d24'), fill(oval(0, -12, 10), '#1d1d24'),
    fill('M-7 5L7 5L0 14L7 24L-7 24L0 14Z', '#e23636'),
  ];
  const hammer = at([
    line('M0 -10L0 46', '#8d5a34', 11),
    fill('M-34 -42L34 -42L40 -34L40 -10L34 -2L-34 -2L-40 -10L-40 -34Z', '#9aa7b4'),
    fill('M-34 -42L34 -42L40 -34L-40 -34Z', '#c9d3dc'),
  ], 0, 0, 0.95, 28);
  const burst = [
    fill(spikes(11, 48, 31), '#e23636'), fill(spikes(11, 37, 23), '#ffd23f'), fill(oval(0, 0, 11), '#ffffff'),
  ];

  const glasses = [
    ...bolt('#e0a526').flatMap((s) => at(s, 0, -28, 0.36)),
    ...mirror([line(oval(-24, 12, 18), '#2b2b33', 6), line('M-42 8L-49 0', '#2b2b33', 5)]),
    line('M-7 8C-3 3 3 3 7 8', '#2b2b33', 5),
  ];
  const wand = [
    line('M-36 40L14 -14', '#6b4226', 8), line('M-36 40L-18 20', '#4a2c17', 12),
    ...at(sparkle('#f5b921'), 25, -26, 0.5), ...at(sparkle('#f5b921'), -8, -32, 0.22), ...at(sparkle('#f5b921'), 34, 10, 0.22),
  ];
  const goldenBall = [
    ...mirror([
      fill('M-12 -4C-22 -32 -42 -34 -49 -28C-44 -24 -44 -20 -46 -16C-40 -14 -38 -10 -38 -5C-30 -6 -22 -2 -12 4Z', '#f7efd2'),
      line('M-12 -4C-22 -32 -42 -34 -49 -28C-44 -24 -44 -20 -46 -16C-40 -14 -38 -10 -38 -5C-30 -6 -22 -2 -12 4Z', '#c9a23a', 3),
    ]),
    fill(oval(0, 4, 19), '#e8b423'), line('M-13 -2C-4 4 4 4 13 -2', '#a87b10', 3), line('M-12 12C-4 6 4 6 12 12', '#a87b10', 3),
  ];
  const witchHat = [
    fill('M-26 24C-16 -4 -10 -26 12 -46C10 -34 14 -26 24 -24C16 -16 20 6 27 24Z', '#4b3a78'),
    fill(oval(0, 29, 46, 11), '#4b3a78'),
    fill('M-27 25C-10 33 12 33 28 25L25 13C10 20 -8 20 -22 13Z', '#e0a526'),
  ];

  const bow = (c, dark) => [
    ...mirror([
      fill('M0 4C-10 18 -22 34 -30 42L-16 40L-8 46C-4 32 0 18 0 4Z', dark),
      fill('M0 -6C-20 -34 -44 -34 -47 -20C-49 -8 -49 6 -44 14C-36 22 -16 12 0 4Z', c),
      line('M-12 -3C-22 -8 -30 -10 -36 -9', dark, 4),
    ]),
    fill(oval(0, -1, 10, 12), dark),
  ];
  const moon = [fill('M16 -44C-22 -42 -44 -14 -40 12C-36 40 -2 52 26 36C-2 30 -18 8 -12 -14C-8 -28 4 -38 16 -44Z', '#ffd873')];
  const paw = (c) => [
    fill('M0 -2C16 -2 32 18 30 32C28 44 12 40 0 40C-12 40 -28 44 -30 32C-32 18 -16 -2 0 -2Z', c),
    ...mirror([fill(oval(-14, -28, 10, 14), c), ...at(fill(oval(0, 0, 9, 13), c), -36, -6, 1, -18)]),
  ];
  const strawberry = [
    fill('M0 46C-26 34 -42 6 -36 -12C-30 -26 -10 -24 0 -20C10 -24 30 -26 36 -12C42 6 26 34 0 46Z', '#ff4d6a'),
    fill('M0 -40L7 -28L26 -32L16 -18L22 -8L0 -15L-22 -8L-16 -18L-26 -32L-7 -28Z', '#4caf6a'),
    ...[[-18, 4], [0, 2], [18, 4], [-9, 18], [9, 18], [0, 32]].map(([x, y]) => fill(oval(x, y, 2.6, 4), '#ffe9a8')),
  ];
  const cherry = [
    line('M-18 16C-14 -10 0 -30 16 -42C18 -20 22 -4 20 12', '#5a8f4e', 4),
    ...at(leaf('#6cbf73', '#4f9d57'), 0, -34, 0.34, 70),
    fill(oval(-19, 24, 18), '#e0284f'), fill(oval(20, 22, 18), '#f0436a'),
    fill(oval(-25, 18, 4, 5), '#ffffff'), fill(oval(14, 16, 4, 5), '#ffffff'),
  ];
  const puffs = (c, grow) => [[-20, 8, 20, 16], [20, 8, 20, 16], [0, -4, 22, 21], [0, 14, 26, 11]]
    .map(([x, y, rx, ry]) => fill(oval(x, y, rx + grow, ry + grow), c));
  const cloud = [...puffs('#8fc3ea', 4), ...puffs('#ffffff', 0)];
  const rainbow = [
    ...['#ff6b6b', '#ffb454', '#ffe14d', '#7fe07f', '#63b8ff', '#b58cff'].map((c, i) => line(arch(42 - i * 5.4, 20), c, 6)),
    ...at(cloud, -29, 24, 0.42), ...at(cloud, 29, 24, 0.42),
  ];
  const dot = (c) => [fill(oval(0, 0, 40), c)];
  const stripe = (c) => [fill('M-26 50L2 -50L26 -50L-2 50Z', c)];

  // ── Themes ──
  // base: tape color; line: pen color(s); scale: sticker height / tape width; gap: spacing / sticker height
  const theme = (name, base, lineStops, stickers, o = {}) => ({ name, base, line: lineStops, stickers, scale: 0.86, gap: 1.3, ...o });

  // ── Sticky notes ──
  // 'paint' is filled with the note's own color or gradient, 'edge' with a darker shade of it.
  // area: where the text goes, [left, top, right, bottom]
  const outlined = (d, w = 4) => ({ d, fill: 'paint', stroke: 'edge', w });
  const cloudNote = [[-25, 8, 23, 23], [25, 8, 23, 23], [-11, -13, 23, 22], [14, -15, 21, 20], [0, 16, 26, 20]];
  const flowerNote = Array.from({ length: 6 }, (_, i) => {
    const a = (i * Math.PI) / 3;
    return [r2(Math.sin(a) * 27), r2(-Math.cos(a) * 27), 20, 20];
  });
  const merged = (ovals) => [
    ...ovals.map(([x, y, rx, ry]) => fill(oval(x, y, rx + 2, ry + 2), 'edge')),
    ...ovals.map(([x, y, rx, ry]) => fill(oval(x, y, rx, ry), 'paint')),
  ];
  const NOTES = {
    sticky: {
      name: 'Sticky note', area: [-40, -34, 40, 34],
      shapes: [
        fill('M-47 -44L47 -44L47 30L31 47L-47 47Z', 'paint'),
        fill('M47 30L31 47L29 28Z', 'edge'),
        fill('M-18 -50L18 -48L17 -37L-19 -39Z', '#ffffff'), line('M-18 -50L18 -48L17 -37L-19 -39Z', 'edge', 1.2),
      ],
    },
    heart: {
      name: 'Heart', area: [-32, -24, 32, 14],
      shapes: [outlined('M0 46C-72 2 -50 -44 -25 -44C-10 -44 0 -33 0 -25C0 -33 10 -44 25 -44C50 -44 72 2 0 46Z', 3)],
    },
    star: {
      name: 'Star', area: [-25, -16, 25, 22],
      shapes: [{ ...outlined(spikes(5, 47, 28), 5), stroke: 'edge' }, fill(spikes(5, 46, 27), 'paint')],
    },
    cloud: { name: 'Cloud', area: [-37, -16, 37, 25], shapes: merged(cloudNote) },
    flower: { name: 'Flower', area: [-29, -25, 29, 25], shapes: [...merged(flowerNote), fill(oval(0, 0, 33), 'paint')] },
    cat: {
      name: 'Cat', area: [-33, -14, 33, 32],
      shapes: [
        outlined('M-44 10C-46 -10 -44 -34 -40 -46C-32 -42 -22 -34 -17 -29C-6 -32 6 -32 17 -29C22 -34 32 -42 40 -46C44 -34 46 -10 44 10C42 34 22 46 0 46C-22 46 -42 34 -44 10Z', 3),
        fill('M-36 -36C-32 -33 -27 -29 -23 -26L-37 -15C-38 -22 -37 -30 -36 -36Z', '#ffb3c7'),
        fill('M36 -36C32 -33 27 -29 23 -26L37 -15C38 -22 37 -30 36 -36Z', '#ffb3c7'),
        fill(oval(-12, -20, 2.6, 3.6), 'ink'), fill(oval(12, -20, 2.6, 3.6), 'ink'),
        fill('M-3 -17L3 -17L0 -13.5Z', '#ff7a9c'),
      ],
    },
    bubble: {
      name: 'Speech bubble', area: [-38, -36, 38, 20],
      shapes: [outlined('M-34 -45L34 -45C42 -45 47 -40 47 -32L47 14C47 22 42 27 34 27L-4 27L-25 47L-23 27L-34 27C-42 27 -47 22 -47 14L-47 -32C-47 -40 -42 -45 -34 -45Z', 3)],
    },
    round: { name: 'Round', area: [-32, -27, 32, 27], shapes: [outlined(oval(0, 0, 46), 3)] },
  };

  const THEMES = {
    butterflies: theme('Butterflies', '#f1e6ff', ['#c79bff', '#ff9dd6', '#8ecbff', '#c79bff'], [
      butterfly('#b58cff', '#ff9dd6', '#ffffff'), butterfly('#ff8cc6', '#ffc38c', '#fff6c9'), butterfly('#6db9ff', '#8ee6d8', '#ffffff'),
    ]),
    blossoms: theme('Cherry blossom', '#ffeaf1', ['#e7a3b8', '#ffc4d6'], [
      blossom('#ffb3cb', '#e8688f', '#ffd65c'), at(blossom('#ff8fb1', '#d94a78', '#ffe9a0'), 0, 0, 0.7, 20), at(leaf('#9fd3a2', '#74b57a'), 0, 0, 0.6, 55),
    ]),
    wildflowers: theme('Wildflowers', '#eef8e4', ['#6cbf73', '#a6d785'], [
      daisy('#ffffff', '#ffc83d'), tulip('#ff7a9c', '#e9557c'), daisy('#ffc400', '#7a4a1e', 13), tulip('#b48cff', '#9067e6'), daisy('#8fb8ff', '#fff0a0', 8),
    ]),
    monsters: theme('Pocket monsters', '#fff6cf', ['#ffcb05', '#ee1515', '#3d7dca', '#ffcb05'], [
      catchBall('#ee3a3a'), bolt('#ffd21f', '#a8781a'), catchBall('#3d7dca'), flame, drop, at(leaf('#6cc65f', '#3f8f3a'), 0, 0, 0.9, 30),
    ]),
    heroes: theme('Super heroes', '#e7eefc', ['#e23636', '#ffd23f', '#2454b8', '#e23636'], [
      shield, spider, burst, hammer, powerCore, bolt('#ffd23f', '#1d1d24'),
    ]),
    wizards: theme('Wizard school', '#f6e7c1', ['#7f0909', '#e0a526'], [
      glasses, goldenBall, wand, witchHat, bolt('#e0a526', '#7a4a08'),
    ]),
    powergirls: theme('Power girls', '#fff0f8', ['#ff7eb6', '#6ecbff', '#86df86', '#ff7eb6'], [
      heart('#ff7eb6'), bow('#ff4d5e', '#c9253c'), heart('#6ecbff'), star('#ffd84d'), heart('#86df86'), sparkle('#c79bff'),
    ]),
    hearts: theme('Hearts', '#ffe3ea', ['#ff5c8a', '#ffa3bd'], [heart('#ff5c8a'), at(heart('#ff9dbb'), 0, 0, 0.65, -14), heart('#e63e6d')]),
    bows: theme('Bows', '#fdebf3', ['#f7a8c8'], [bow('#ff9ec4', '#f0709f'), at(bow('#ffc9dd', '#f7a8c8'), 0, 0, 0.75)]),
    night: theme('Moon and stars', '#dfe3ff', ['#5b5fc7', '#b9a3ff'], [moon, sparkle('#8c7bff'), at(star('#ffc94d'), 0, 0, 0.75, 10), at(sparkle('#5b8cff'), 0, 0, 0.6)]),
    paws: theme('Cat paws', '#fbefe3', ['#c99a75', '#e8c4a4'], [at(paw('#b98563'), 0, 0, 1, 14), at(paw('#e0a98a'), 0, 0, 0.85, -14)]),
    berries: theme('Berries', '#fff0ee', ['#ff4d6a', '#ff9db0'], [strawberry, cherry, at(daisy('#ffffff', '#ffc83d', 6), 0, 0, 0.7)]),
    rainbows: theme('Rainbows', '#e2f3ff', ['#ff8a8a', '#ffd166', '#8ce08c', '#7fb8ff', '#c79bff', '#ff8a8a'], [rainbow, cloud, at(star('#ffd84d'), 0, 0, 0.6)]),
    dots: theme('Polka dots', '#fff3c9', ['#ffb347', '#ff7eb6', '#6ecbff', '#ffb347'], ['#ff8fb1', '#ffb347', '#7fcf9a', '#6ebeff', '#b99bff'].map(dot), { scale: 0.45, gap: 1.5 }),
    stripes: theme('Candy stripes', '#ffffff', ['#ff6f91', '#ffd0dc'], [stripe('#ff8fa9'), stripe('#ffc2cf')], { scale: 1, gap: 0.5 }),
  };

  return { THEMES, NOTES };
});
