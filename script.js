/* ==================== SETTINGS (edit this part) ==================== */
/*
 * CUP2EAT site settings. Edit this first block of script.js for everyday changes.
 * Leave a value empty ('') until it is confirmed: the site hides it or shows a safe fallback.
 */
window.CUP2EAT = {
  instagram: 'https://www.instagram.com/cup2eat/',
  instagramDM: 'https://ig.me/m/cup2eat',

  // Digits only, with country code, e.g. '91XXXXXXXXXX'. Switches on every WhatsApp button.
  whatsapp: '',
  // Shown in the contact section when filled in.
  phone: '',
  email: '',
  address: '',

  // Where forms are sent. Paste a form service URL here (e.g. a Formspree endpoint).
  // While empty, visitors are offered WhatsApp / Instagram and a copy button instead.
  formEndpoint: '',

  // Path to the real logo (e.g. 'assets/media/logo.png'). Replaces the text wordmark.
  logo: '',

  // Fill in verified capacities and real product photos.
  products: {
    chocolate: { capacity: '', image: '', alt: '' },
    vanilla:   { capacity: '', image: '', alt: '' },
    elaichi:   { capacity: '', image: '', alt: '' }
  },

  // type: 'product' | 'customer' | 'reel' | 'bts'
  // src: image path. video: optional .mp4 path. link: optional Instagram post URL.
  // Entries with no src show an invitation tile that links to Instagram.
  gallery: [
    { type: 'product',  src: 'assets/img/cup-chocolate.webp', caption: 'Chocolate cup, 3D render' },
    { type: 'reel',     src: '', caption: 'Watch the pour and the crunch' },
    { type: 'product',  src: 'assets/img/story.webp', caption: 'The three flavours, 3D render' },
    { type: 'customer', src: '', caption: 'First bites and reactions' },
    { type: 'product',  src: 'assets/img/bite.webp', caption: 'The best part, 3D render' },
    { type: 'bts',      src: '', caption: 'How the day comes together' },
    { type: 'product',  src: 'assets/img/cup-elaichi.webp', caption: 'Elaichi cup with chai, 3D render' },
    { type: 'product',  src: 'assets/img/cup-vanilla.webp', caption: 'Vanilla cup with ice cream, 3D render' }
  ],

  // Only real, permitted feedback: { quote: '', name: '', context: '', link: '' }
  testimonials: [],

  // Only verified details: { name: '', role: '', bio: '', photo: '' }
  founder: null
};

/* ==================== 3D CUP ==================== */
/*
 * Cup3D: a small dependency-free WebGL renderer for the edible cup.
 * All geometry and textures are generated in code, so there are no model files to download.
 *
 *   const cup = Cup3D.create(canvas, { flavour: 'vanilla', liquid: 'coffee', fill: 0.8 });
 *   cup && cup.set({ flavour: 'chocolate', bite: 1 });
 */
(function () {
  'use strict';

  const TAU = Math.PI * 2;
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

  const FLAVOURS = {
    chocolate: { dough: hex('#74401f'), toast: hex('#3b1b0b'), speck: hex('#1c0a03'), amount: 0.55 },
    vanilla:   { dough: hex('#eabd74'), toast: hex('#ac642a'), speck: hex('#4d2b10'), amount: 0.42 },
    elaichi:   { dough: hex('#d2ad62'), toast: hex('#8d5c24'), speck: hex('#38430f'), amount: 1.0 }
  };
  const DRINKS = {
    coffee: { deep: hex('#2a1207'), foam: hex('#bd7f43') },
    chai:   { deep: hex('#a96835'), foam: hex('#e6c08e') }
  };

  /* ---------- maths ---------- */
  function perspective(fov, aspect, near, far) {
    const f = 1 / Math.tan(fov / 2), n = 1 / (near - far);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * n, -1, 0, 0, 2 * far * near * n, 0]);
  }
  function lookAt(e, t) {
    let z = [e[0] - t[0], e[1] - t[1], e[2] - t[2]];
    const zl = Math.hypot(...z); z = z.map((v) => v / zl);
    let x = [z[2], 0, -z[0]];
    const xl = Math.hypot(...x); x = x.map((v) => v / xl);
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    const d = (a) => -(a[0] * e[0] + a[1] * e[1] + a[2] * e[2]);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, d(x), d(y), d(z), 1]);
  }
  /* model = translate * rotateZ * rotateX * rotateY * uniform scale */
  function model(tx, ty, tz, rx, ry, rz, s) {
    const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
    const r = [
      cz * cy - sz * sx * sy, sz * cy + cz * sx * sy, -cx * sy,
      -sz * cx, cz * cx, sx,
      cz * sy + sz * sx * cy, sz * sy - cz * sx * cy, cx * cy
    ];
    return {
      m: new Float32Array([r[0] * s, r[1] * s, r[2] * s, 0, r[3] * s, r[4] * s, r[5] * s, 0, r[6] * s, r[7] * s, r[8] * s, 0, tx, ty, tz, 1]),
      n: new Float32Array(r)
    };
  }

  /* Deterministic random numbers so every visit looks the same. */
  function seeded(seed) {
    return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  }
  function noise3(x, y, z) {
    const h = (a, b, c) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const f = (t) => t * t * (3 - 2 * t);
    const u = f(x - xi), v = f(y - yi), w = f(z - zi);
    const q = (dz) => lerp(
      lerp(h(xi, yi, zi + dz), h(xi + 1, yi, zi + dz), u),
      lerp(h(xi, yi + 1, zi + dz), h(xi + 1, yi + 1, zi + dz), u), v);
    return lerp(q(0), q(1), w);
  }

  /* ---------- geometry ---------- */
  function grid(cols, rows, point) {
    const pos = new Float32Array((cols + 1) * (rows + 1) * 3), nor = new Float32Array(pos.length), data = new Float32Array((cols + 1) * (rows + 1));
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const p = point((i % cols) / cols, j / rows, j), k = j * (cols + 1) + i;
        pos.set(p.slice(0, 3), k * 3);
        data[k] = p[3] || 0;
      }
    }
    const at = (i, j) => { const k = (j * (cols + 1) + ((i + cols) % cols)) * 3; return [pos[k], pos[k + 1], pos[k + 2]]; };
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const a = at(i + 1, j), b = at(i - 1, j), c = at(i, Math.min(rows, j + 1)), d = at(i, Math.max(0, j - 1));
        const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], v = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
        let n = [v[1] * u[2] - v[2] * u[1], v[2] * u[0] - v[0] * u[2], v[0] * u[1] - v[1] * u[0]];
        let l = Math.hypot(...n);
        if (j === 0 || j === rows || l < 1e-8) { n = [0, j < rows / 2 ? -1 : 1, 0]; l = 1; }
        nor.set([n[0] / l, n[1] / l, n[2] / l], (j * (cols + 1) + i) * 3);
      }
    }
    const idx = [];
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const a = j * (cols + 1) + i, b = a + cols + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    return { pos, nor, data, idx: new Uint16Array(idx) };
  }

  /* Cup cross-section: [radius, height, inside?] from the base, up the outside, over the lip, down the inside. */
  const PROFILE = [
    [0.001, -1.0, 0], [0.45, -1.0, 0], [0.565, -0.992, 0], [0.62, -0.95, 0], [0.638, -0.88, 0],
    [0.668, -0.7, 0], [0.722, -0.35, 0], [0.8, 0.1, 0], [0.875, 0.55, 0], [0.92, 0.8, 0],
    [0.972, 0.862, 0], [1.012, 0.925, 0], [1.0, 0.99, 0], [0.948, 1.022, 0], [0.895, 1.0, 0.4], [0.866, 0.945, 1],
    [0.85, 0.85, 1], [0.808, 0.55, 1], [0.738, 0.1, 1], [0.662, -0.35, 1], [0.602, -0.66, 1], [0.552, -0.765, 1],
    [0.43, -0.81, 1], [0.22, -0.815, 1], [0.001, -0.815, 1]
  ];
  function innerRadius(y) {
    for (let i = 15; i < PROFILE.length - 1; i++) {
      const a = PROFILE[i], b = PROFILE[i + 1];
      if (y <= a[1] && y >= b[1]) return lerp(b[0], a[0], (y - b[1]) / (a[1] - b[1] || 1));
    }
    return y > 0.9 ? 0.866 : 0.45;
  }
  function cupGeometry(segments) {
    const pts = [], SUB = 4;
    for (let i = 0; i < PROFILE.length - 1; i++) {
      const p = [PROFILE[Math.max(0, i - 1)], PROFILE[i], PROFILE[i + 1], PROFILE[Math.min(PROFILE.length - 1, i + 2)]];
      for (let s = 0; s < SUB; s++) {
        const t = s / SUB, t2 = t * t, t3 = t2 * t;
        pts.push([0, 1, 2].map((k) => 0.5 * (2 * p[1][k] + (p[2][k] - p[0][k]) * t + (2 * p[0][k] - 5 * p[1][k] + 4 * p[2][k] - p[3][k]) * t2 + (3 * p[1][k] - p[0][k] - 3 * p[2][k] + p[3][k]) * t3)));
      }
    }
    pts.push(PROFILE[PROFILE.length - 1]);
    return grid(segments, pts.length - 1, (u, v, j) => {
      const a = u * TAU;
      let [r, y, inside] = pts[j];
      r = Math.max(0.0005, r);
      if (inside < 0.2) {
        const flute = smooth(-0.9, -0.72, y) * (1 - smooth(0.34, 0.52, y));
        r += 0.026 * Math.pow(Math.abs(Math.sin(a * 13)), 0.55) * flute;
        r -= 0.017 * (Math.exp(-Math.pow((y - 0.62) / 0.022, 2)) + Math.exp(-Math.pow((y - 0.73) / 0.022, 2)));
      }
      /* hand-baked irregularity */
      const w = r > 0.05 ? 1 : 0;
      r += w * (noise3(Math.cos(a) * 3, y * 3, Math.sin(a) * 3) - 0.5) * 0.018;
      y += smooth(0.7, 1, y) * (Math.sin(a * 3 + 1) * 0.007 + Math.sin(a * 7) * 0.004);
      return [r * Math.cos(a), y, r * Math.sin(a), clamp(inside)];
    });
  }
  function blobGeometry(lumps, freq) {
    return grid(48, 32, (u, v) => {
      const a = u * TAU, b = v * Math.PI;
      const d = [Math.sin(b) * Math.cos(a), -Math.cos(b), Math.sin(b) * Math.sin(a)];
      const r = 1 + (noise3(d[0] * freq + 4, d[1] * freq, d[2] * freq) - 0.5) * lumps + (noise3(d[0] * freq * 3, d[1] * freq * 3, d[2] * freq * 3) - 0.5) * lumps * 0.4;
      return [d[0] * r, d[1] * r, d[2] * r];
    });
  }
  function swirlGeometry() {
    return grid(120, 70, (u, v) => {
      const a = u * TAU;
      const ridge = 1 + 0.17 * Math.sin(a * 5 + v * 30);
      const r = Math.max(0.001, 0.66 * Math.pow(1 - v, 0.75) * ridge * (0.92 + 0.08 * Math.sin(v * 25)));
      return [r * Math.cos(a + v), v * 1.15, r * Math.sin(a + v)];
    });
  }
  function crumbGeometry(seed) {
    const g = (1 + Math.sqrt(5)) / 2, rnd = seeded(seed);
    const V = [[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]]
      .map((p) => { const s = (0.55 + rnd() * 0.65) / Math.hypot(...p); return [p[0] * s, p[1] * s * 0.72, p[2] * s]; });
    const F = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
    const pos = [], nor = [];
    for (let i = 0; i < F.length; i += 3) {
      const [a, b, c] = [V[F[i]], V[F[i + 1]], V[F[i + 2]]];
      const u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const l = Math.hypot(...n) || 1;
      for (const p of [a, b, c]) {
        pos.push(...p);
        const pl = Math.hypot(...p);
        nor.push(...n.map((v, k) => lerp(v / l, p[k] / pl, 0.35)));
      }
    }
    return { pos: new Float32Array(pos), nor: new Float32Array(nor), data: new Float32Array(pos.length / 3), idx: new Uint16Array(pos.length / 3).map((_, i) => i) };
  }

  /* ---------- shaders ---------- */
  const COMMON = `
    precision highp float;
    float hash(vec3 p){ p = fract(p*0.3183099 + vec3(0.1,0.2,0.3)); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
    float noise(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
      return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x), mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
                 mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x), mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y), f.z); }
    vec3 toLinear(vec3 c){ return pow(c, vec3(2.2)); }
    vec3 finish(vec3 c){ c = clamp((c*(2.51*c+0.03))/(c*(2.43*c+0.59)+0.14), 0.0, 1.0); return pow(c, vec3(1.0/2.2)); }
  `;
  const SOLID_VS = `
    attribute vec3 aPos; attribute vec3 aNor; attribute float aData;
    uniform mat4 uViewProj, uModel;
    varying vec3 vP, vN, vW; varying float vIn;
    void main(){ vP=aPos; vN=aNor; vIn=aData; vec4 w=uModel*vec4(aPos,1.0); vW=w.xyz; gl_Position=uViewProj*w; }`;
  const SOLID_FS = COMMON + `
    varying vec3 vP, vN, vW; varying float vIn;
    uniform mat3 uNormal; uniform vec3 uEye, uDough, uToast, uSpeck;
    uniform float uSpeckAmt, uBump, uBrown, uSoft, uLevel; uniform vec4 uBite[7];
    float pores(vec3 p){ return smoothstep(0.68,0.92,noise(p*24.0+5.0)); }
    float height(vec3 p){ return noise(p*8.0)*0.55 + noise(p*27.0)*0.17 - pores(p)*0.2; }
    void main(){
      float cut = 10.0;
      for(int i=0;i<7;i++){ if(uBite[i].w>0.0) cut = min(cut, length(vP-uBite[i].xyz)-uBite[i].w); }
      if(cut < 0.5) cut += (noise(vP*15.0)-0.5)*0.07;
      if(cut < 0.0) discard;
      float crumb = 1.0 - smoothstep(0.015, 0.085, cut);

      float e = 0.014, h = height(vP);
      vec3 g = vec3(height(vP+vec3(e,0,0))-h, height(vP+vec3(0,e,0))-h, height(vP+vec3(0,0,e))-h)/e;
      vec3 on = normalize(vN);
      g -= on*dot(g,on);
      vec3 n = normalize(uNormal * normalize(on - g*(uBump + crumb*0.05)));

      float blotch = noise(vP*2.4)*0.65 + noise(vP*5.5)*0.35;
      float edge = smoothstep(0.55,0.99,vP.y)*0.8 + smoothstep(-0.55,-1.0,vP.y)*0.7;
      float brown = clamp((edge + (blotch-0.48)*1.5)*uBrown, 0.0, 1.0);
      vec3 col = mix(uDough, uToast, brown);
      col *= 1.0 + (noise(vP*13.0)-0.5)*0.22*uBrown;
      col *= 1.0 - pores(vP)*0.15*(1.0-uSoft);
      float sp = smoothstep(0.75,0.88,noise(vP*34.0+11.0));
      col = mix(col, uSpeck, sp*uSpeckAmt*0.85);
      col = mix(col, min(uDough*1.3+0.07, vec3(1.0))*(0.82+0.3*noise(vP*28.0)), crumb);
      col = toLinear(col);

      float ao = 1.0;
      if(vIn > 0.5){
        ao = mix(0.34, 1.0, smoothstep(-0.9, 0.95, vP.y));
        float wet = (1.0 - smoothstep(0.0, 0.09, vP.y - uLevel)) * step(-0.75, uLevel);
        ao *= 1.0 - wet*0.28;
      }
      ao *= mix(1.0, 0.55, smoothstep(-0.82,-1.0,vP.y)*(1.0-uSoft));

      vec3 v = normalize(uEye - vW);
      if(dot(n,v) < -0.2) n = -n;
      vec3 L = normalize(vec3(-0.62,0.68,0.5)), F = normalize(vec3(0.9,0.12,0.35)), R = normalize(vec3(0.75,0.35,-0.65));
      float wrap = 0.18 + uSoft*0.35;
      float key = clamp((dot(n,L)+wrap)/(1.0+wrap), 0.0, 1.0);
      vec3 light = vec3(2.05,1.74,1.38)*key + vec3(0.42,0.36,0.46)*max(dot(n,F),0.0)
                 + mix(vec3(0.1,0.055,0.032), vec3(0.56,0.47,0.39), n.y*0.5+0.5);
      vec3 c = col*light*ao;
      float fres = pow(1.0 - clamp(dot(n,v),0.0,1.0), 3.0);
      c += vec3(1.5,0.72,0.28) * fres * smoothstep(-0.25,0.85,dot(n,R)) * ao * (0.35 + col*1.6);
      c += vec3(1.0,0.82,0.58) * pow(max(dot(n,normalize(L+v)),0.0), mix(22.0,55.0,uSoft)) * mix(0.17,0.4,uSoft) * ao * (1.0-crumb);
      gl_FragColor = vec4(finish(c), 1.0);
    }`;

  const LIQUID_VS = `
    attribute vec2 aXZ; uniform mat4 uViewProj, uModel;
    uniform float uRadius, uLevel, uRipple, uTime; uniform vec2 uImpact;
    varying vec2 vXZ; varying vec3 vW;
    void main(){ vXZ=aXZ; vec2 p=aXZ*uRadius; float d=length(p-uImpact);
      float y = uLevel + uRipple*0.022*sin(d*28.0-uTime*11.0)*exp(-d*3.2) + 0.012*pow(length(aXZ),14.0);
      vec4 w=uModel*vec4(p.x,y,p.y,1.0); vW=w.xyz; gl_Position=uViewProj*w; }`;
  const LIQUID_FS = COMMON + `
    varying vec2 vXZ; varying vec3 vW; uniform vec3 uEye, uDeep, uFoam;
    uniform float uRadius, uRipple, uTime; uniform vec2 uImpact;
    void main(){
      float r = length(vXZ); vec2 p = vXZ*uRadius; vec2 dv = p-uImpact; float d = max(length(dv),0.001);
      float slope = uRipple*0.022*(28.0*cos(d*28.0-uTime*11.0) - 3.2*sin(d*28.0-uTime*11.0))*exp(-d*3.2);
      vec3 n = normalize(vec3(-slope*dv.x/d, 1.0, -slope*dv.y/d));
      float a = uTime*0.22 + r*3.4; mat2 m = mat2(cos(a),sin(a),-sin(a),cos(a)); vec2 q = m*vXZ;
      float s = noise(vec3(q*3.2, 1.0))*0.65 + noise(vec3(q*8.0, 2.0))*0.35;
      float ring = smoothstep(0.62,0.97,r + (s-0.5)*0.45);
      float swirl = smoothstep(0.52,0.82,s)*0.62;
      vec3 col = mix(uDeep, uFoam, clamp(ring*0.95 + swirl*(0.35+r*0.5),0.0,1.0));
      float bubbles = smoothstep(0.72,0.86,noise(vec3(p*34.0, 4.0))) * (ring + uRipple*exp(-d*5.0));
      col = mix(col, min(uFoam*1.35,vec3(1.0)), clamp(bubbles,0.0,1.0));
      col = toLinear(col);
      vec3 v = normalize(uEye-vW); vec3 rf = reflect(-v,n);
      float fres = 0.04 + 0.5*pow(1.0-max(dot(n,v),0.0),4.0);
      float soft = smoothstep(0.82,0.99,dot(rf, normalize(vec3(-0.35,0.72,-0.6))));
      vec3 c = col*(1.15 + 0.25*(1.0-r)) * mix(1.0, 0.62, smoothstep(0.9,1.0,r)*(1.0-ring));
      c += vec3(0.9,0.62,0.38)*fres*0.45 + vec3(1.0,0.86,0.68)*soft*0.42*(1.0-ring*0.7);
      gl_FragColor = vec4(finish(c), 1.0);
    }`;

  const STREAM_VS = `
    attribute vec2 aTA; uniform mat4 uViewProj;
    uniform float uTop, uBottom, uTime, uWidth; uniform vec2 uImpact;
    varying vec3 vN, vW; varying float vT;
    void main(){ float t=aTA.x, a=aTA.y; vT=t;
      float y = mix(uTop, uBottom, t);
      float x = uImpact.x - 0.62*pow(1.0-t,2.2) + 0.012*sin(t*17.0-uTime*13.0)*(1.0-t*0.6);
      float z = uImpact.y + 0.01*cos(t*13.0-uTime*11.0);
      float w = uWidth*(1.25-0.55*t)*(1.0+0.16*sin(t*31.0-uTime*19.0)+0.08*sin(a*3.0+t*57.0-uTime*23.0));
      w *= 1.0 + 1.1*smoothstep(0.94,1.0,t);
      vN = vec3(cos(a),0.0,sin(a)); vW = vec3(x,y,z)+vN*w; gl_Position = uViewProj*vec4(vW,1.0); }`;
  const STREAM_FS = COMMON + `
    varying vec3 vN, vW; varying float vT; uniform vec3 uEye, uDeep, uFoam; uniform float uTime;
    void main(){
      vec3 n = normalize(vN), v = normalize(uEye-vW);
      float streak = noise(vec3(vN.x*3.0, vW.y*3.5+uTime*7.0, vN.z*3.0));
      vec3 col = toLinear(mix(uDeep*1.35, uFoam, smoothstep(0.55,0.9,streak)*0.55));
      float fres = pow(1.0-max(dot(n,v),0.0),2.0);
      float spec = pow(max(dot(n,normalize(normalize(vec3(-0.7,0.25,0.65))+v)),0.0),30.0);
      vec3 c = col*1.1 + vec3(1.0,0.6,0.28)*fres*0.55 + vec3(1.0,0.88,0.7)*spec*0.9;
      float a = smoothstep(0.0,0.28,vT)*0.97;
      gl_FragColor = vec4(finish(c)*a, a);
    }`;

  const STEAM_VS = `
    attribute vec2 aXZ; uniform mat4 uView, uProj; uniform vec3 uCenter; uniform float uSize; varying vec2 vUv;
    void main(){ vUv=aXZ; vec4 p = uView*vec4(uCenter,1.0); p.xy += aXZ*uSize*vec2(0.75,1.25); gl_Position = uProj*p; }`;
  const STEAM_FS = COMMON + `
    varying vec2 vUv; uniform float uAlpha, uTime, uSeed;
    void main(){ float r = length(vUv);
      vec2 q = vUv + vec2(noise(vec3(vUv*1.6, uSeed+uTime*0.25))-0.5, noise(vec3(vUv*1.6, uSeed+9.0-uTime*0.2))-0.5)*0.9;
      float w = noise(vec3(q*vec2(3.2,1.7), uSeed - uTime*0.35));
      float a = uAlpha * smoothstep(1.0,0.1,r) * smoothstep(0.35,0.85,w);
      gl_FragColor = vec4(vec3(1.0,0.93,0.85)*a, a); }`;

  const DUST_VS = `
    attribute vec4 aSeed; uniform mat4 uViewProj; uniform float uTime, uScale; varying float vA, vHue;
    void main(){
      float a = aSeed.x*6.2831 + uTime*0.05*(aSeed.w-0.5);
      float r = 1.15 + aSeed.y*1.9;
      float y = mod(aSeed.z*4.4 + uTime*(0.035+aSeed.w*0.07), 4.4) - 1.6;
      vec4 p = uViewProj*vec4(cos(a)*r, y, sin(a)*r*0.7, 1.0);
      gl_Position = p; gl_PointSize = (1.5 + pow(aSeed.w,3.0)*7.0)*uScale*5.0/p.w;
      vA = smoothstep(-1.6,-0.8,y)*smoothstep(2.8,1.7,y); vHue = fract(aSeed.x*7.31); }`;
  const DUST_FS = `
    precision mediump float; varying float vA, vHue;
    void main(){ float d = length(gl_PointCoord-0.5)*2.0; float a = smoothstep(1.0,0.25,d)*vA*0.75;
      vec3 c = mix(vec3(0.96,0.72,0.38), vec3(0.58,0.31,0.14), step(0.55,vHue));
      gl_FragColor = vec4(c*a, a); }`;

  const SHADOW_VS = `
    attribute vec2 aXZ; uniform mat4 uViewProj; varying vec2 vUv;
    void main(){ vUv=aXZ; gl_Position = uViewProj*vec4(aXZ.x*1.7, -1.035, aXZ.y*1.5, 1.0); }`;
  const SHADOW_FS = `
    precision mediump float; varying vec2 vUv; uniform float uAlpha;
    void main(){ vec2 p = vUv - vec2(0.09,-0.03); float d = length(p)*1.7;
      float a = (exp(-d*d*2.6)*0.62 + exp(-d*d*0.9)*0.2)*smoothstep(1.0,0.6,length(vUv))*uAlpha;
      gl_FragColor = vec4(vec3(0.045,0.018,0.006)*a, a); }`;

  /* ---------- renderer ---------- */
  function create(canvas, options = {}) {
    const o = Object.assign({
      flavour: 'vanilla', liquid: 'coffee', fill: 0.78, pour: 0, bite: 0, steam: 1,
      halfH: 1.55, halfW: 1.35, targetY: 0.05, pitch: 0.4, spin: 0, auto: 0.22,
      crumbs: 22, dust: 130, interactive: false, still: false, maxDpr: 1.75
    }, options);
    let gl = null;
    try {
      gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: o.still, powerPreference: 'high-performance' });
    } catch (e) { /* handled below */ }
    if (!gl) return null;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let P, G;

    function program(vs, fs) {
      const p = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {}, a = {};
      for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
        const name = gl.getActiveUniform(p, i).name;
        u[name.replace('[0]', '')] = gl.getUniformLocation(p, name);
      }
      for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i++) {
        const name = gl.getActiveAttrib(p, i).name;
        a[name] = gl.getAttribLocation(p, name);
      }
      return { p, u, a };
    }
    const buffer = (data, target = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
    const mesh = (g) => ({ aPos: [buffer(g.pos), 3], aNor: [buffer(g.nor), 3], aData: [buffer(g.data), 1], idx: buffer(g.idx, gl.ELEMENT_ARRAY_BUFFER), n: g.idx.length });

    function use(pr, attributes) {
      gl.useProgram(pr.p);
      for (let i = 0; i < 4; i++) gl.disableVertexAttribArray(i);
      for (const name in attributes) {
        if (pr.a[name] === undefined) continue;
        const [buf, size] = attributes[name];
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.enableVertexAttribArray(pr.a[name]);
        gl.vertexAttribPointer(pr.a[name], size, gl.FLOAT, false, 0, 0);
      }
    }

    function init() {
      P = {
        solid: program(SOLID_VS, SOLID_FS), liquid: program(LIQUID_VS, LIQUID_FS), stream: program(STREAM_VS, STREAM_FS),
        steam: program(STEAM_VS, STEAM_FS), dust: program(DUST_VS, DUST_FS), shadow: program(SHADOW_VS, SHADOW_FS)
      };
      const disc = [];
      const R = 20, S = 80;
      for (let j = 0; j < R; j++) {
        for (let i = 0; i < S; i++) {
          const q = (r, s) => [Math.cos((s / S) * TAU) * r / R, Math.sin((s / S) * TAU) * r / R];
          disc.push(...q(j, i), ...q(j + 1, i), ...q(j + 1, i + 1), ...q(j, i), ...q(j + 1, i + 1), ...q(j, i + 1));
        }
      }
      const tube = [];
      for (let j = 0; j < 60; j++) {
        for (let i = 0; i < 14; i++) {
          const q = (t, s) => [t / 60, (s / 14) * TAU];
          tube.push(...q(j, i), ...q(j + 1, i), ...q(j + 1, i + 1), ...q(j, i), ...q(j + 1, i + 1), ...q(j, i + 1));
        }
      }
      const rnd = seeded(91), dust = [];
      for (let i = 0; i < o.dust * 4; i++) dust.push(rnd());
      G = {
        cup: mesh(cupGeometry(208)), scoop: mesh(blobGeometry(0.2, 3.4)), smooth: mesh(blobGeometry(0.02, 2)), swirl: mesh(swirlGeometry()),
        crumbs: [3, 17, 41].map((s) => mesh(crumbGeometry(s))),
        disc: [buffer(new Float32Array(disc)), 2], discN: disc.length / 2,
        tube: [buffer(new Float32Array(tube)), 2], tubeN: tube.length / 2,
        quad: [buffer(new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1])), 2],
        dust: [buffer(new Float32Array(dust)), 4]
      };
    }
    try { init(); } catch (e) { console.warn('Cup3D disabled:', e.message); return null; }

    const rnd = seeded(7);
    const crumbs = Array.from({ length: o.crumbs }, (_, i) => {
      const a = rnd() * TAU, r = 1.25 + rnd() * 1.15;
      return { x: Math.cos(a) * r, y: -0.95 + rnd() * 2.5, z: Math.sin(a) * r * 0.75, s: 0.025 + Math.pow(rnd(), 2) * 0.085, p: rnd() * TAU, v: 0.3 + rnd(), g: i % 3 };
    });

    const target = { fill: o.fill, pour: o.pour, bite: o.bite, steam: o.steam, spin: o.spin, tilt: 0, pitch: o.pitch, lock: 0 };
    const now = Object.assign({}, target);
    let flavour = o.flavour, liquid = o.liquid;
    const mix = {};
    for (const key in FLAVOURS) mix[key] = key === flavour ? 1 : 0;
    const top = { icecream: liquid === 'icecream' ? 1 : 0, dessert: liquid === 'dessert' ? 1 : 0 };
    const isDrink = (l) => l === 'coffee' || l === 'chai';
    let drink = isDrink(liquid) ? liquid : 'coffee';
    const deep = DRINKS[drink].deep.slice(), foam = DRINKS[drink].foam.slice();

    let time = o.still ? 4.2 : 0, auto = 0, drag = 0, dragVel = 0, dragging = false;
    let visible = true, raf = 0, last = 0, scale = 1, slow = 0, frames = 0, lost = false;
    let width = 1, height = 1;

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, o.maxDpr) * scale;
      width = Math.max(1, Math.round(canvas.clientWidth * dpr));
      height = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    }

    const ZERO_BITES = new Float32Array(28);
    const bites = new Float32Array(28);
    /* Two bites on the front-right of the rim, each with a scalloped tooth line. */
    function updateBites(b) {
      bites.fill(0);
      const put = (i, angle, y, dist, r) => bites.set([Math.sin(angle) * dist, y, Math.cos(angle) * dist, r], i * 4);
      const a = smooth(0.04, 0.2, b), c = smooth(0.52, 0.68, b), d = smooth(0.82, 1, b);
      if (a > 0) { put(0, 0.42, 1.12, 1.0, 0.47 * a); put(1, 0.1, 0.9, 0.95, 0.17 * a); put(2, 0.74, 0.88, 0.95, 0.18 * a); }
      if (c > 0) { put(3, -0.22, 0.92, 0.93, 0.5 * c); put(4, 0.28, 0.55, 0.86, 0.27 * c); }
      if (d > 0) { put(5, 0.9, 0.75, 0.9, 0.5 * d); put(6, -0.65, 0.78, 0.9, 0.34 * d); }
    }

    const common = (pr, view) => {
      gl.uniformMatrix4fv(pr.u.uViewProj, false, view.vp);
      if (pr.u.uEye) gl.uniform3fv(pr.u.uEye, view.eye);
    };

    function solid(m, tf, mat, bite) {
      const u = P.solid.u;
      use(P.solid, m);
      gl.uniformMatrix4fv(u.uModel, false, tf.m);
      gl.uniformMatrix3fv(u.uNormal, false, tf.n);
      gl.uniform3fv(u.uDough, mat.dough);
      gl.uniform3fv(u.uToast, mat.toast || mat.dough);
      gl.uniform3fv(u.uSpeck, mat.speck || mat.dough);
      gl.uniform1f(u.uSpeckAmt, mat.amount || 0);
      gl.uniform1f(u.uBump, mat.bump === undefined ? 0.03 : mat.bump);
      gl.uniform1f(u.uBrown, mat.brown === undefined ? 1 : mat.brown);
      gl.uniform1f(u.uSoft, mat.soft || 0);
      gl.uniform4fv(u.uBite, bite || ZERO_BITES);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.idx);
      gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0);
    }

    function blendMaterial() {
      const out = { dough: [0, 0, 0], toast: [0, 0, 0], speck: [0, 0, 0], amount: 0 };
      let sum = 0;
      for (const k in mix) sum += mix[k];
      for (const k in mix) {
        const w = mix[k] / sum, f = FLAVOURS[k];
        for (let i = 0; i < 3; i++) { out.dough[i] += f.dough[i] * w; out.toast[i] += f.toast[i] * w; out.speck[i] += f.speck[i] * w; }
        out.amount += f.amount * w;
      }
      return out;
    }

    function draw() {
      resize();
      const aspect = width / height, fov = 0.5;
      const t = Math.tan(fov / 2);
      const dist = Math.max(o.halfH / t, o.halfW / (t * aspect));
      const tgt = [0, o.targetY, 0];
      const eye = [0, o.targetY + Math.sin(now.pitch) * dist, Math.cos(now.pitch) * dist];
      const V = lookAt(eye, tgt), Pm = perspective(fov, aspect, 0.1, 60);
      const vp = new Float32Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) vp[c * 4 + r] = Pm[r] * V[c * 4] + Pm[4 + r] * V[c * 4 + 1] + Pm[8 + r] * V[c * 4 + 2] + Pm[12 + r] * V[c * 4 + 3];
      const view = { vp, eye };

      let rot = auto + drag + now.spin;
      const home = Math.round(rot / TAU) * TAU;
      rot = lerp(rot, home, now.lock);
      const bob = o.still || reduced ? 0 : Math.sin(time * 1.1) * 0.012;
      const cupTf = model(0, bob, 0, 0, rot, now.tilt, 1);
      const level = lerp(-0.8, 0.84, clamp(now.fill));
      const liquidOn = now.fill > 0.015;
      const impact = [-0.1, 0.06];

      gl.viewport(0, 0, width, height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
      gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);

      /* cup */
      const mat = blendMaterial();
      updateBites(now.bite);
      common(use(P.solid, {}) || P.solid, view);
      gl.uniform1f(P.solid.u.uLevel, liquidOn ? level : -2);
      solid(G.cup, cupTf, mat, bites);
      gl.uniform1f(P.solid.u.uLevel, -2);

      /* toppings */
      if (top.icecream > 0.01) {
        const s = top.icecream;
        const scoops = [[-0.34, 0.74, 0.08, 0.52, '#f4dfb1', '#5a3a1c', 0.35], [0.36, 0.76, -0.08, 0.5, '#6d3a20', '#2a1208', 0.3], [0.0, 1.22, 0.0, 0.46, '#d8934b', '#7a431a', 0.2]];
        scoops.forEach((c, i) => {
          const x = c[0] * Math.cos(rot) + c[2] * Math.sin(rot), z = -c[0] * Math.sin(rot) + c[2] * Math.cos(rot);
          solid(G.scoop, model(x, c[1] + (1 - s) * (0.9 + i * 0.35) + bob, z, 0, rot + i * 2, 0, c[3] * s), { dough: hex(c[4]), speck: hex(c[5]), amount: c[6], bump: 0.012, brown: 0.1, soft: 0.6 });
        });
      }
      if (top.dessert > 0.01) {
        const s = top.dessert;
        solid(G.swirl, model(0, 0.66 + bob + (1 - s) * 0.8, 0, 0, rot, 0, s), { dough: hex('#e8a18c'), toast: hex('#c96f62'), speck: hex('#8a352f'), amount: 0.12, bump: 0.004, brown: 0.35, soft: 1 });
        solid(G.smooth, model(0, 1.84 + bob + (1 - s) * 1.4, 0, 0, rot, 0, 0.16 * s), { dough: hex('#8f1522'), bump: 0.001, brown: 0, soft: 1 });
      }

      /* floating crumbs */
      const crumbMat = Object.assign({}, mat, { bump: 0.05 });
      for (const c of crumbs) {
        solid(G.crumbs[c.g], model(c.x, c.y + Math.sin(time * 0.45 * c.v + c.p) * 0.13, c.z, c.p + time * 0.2 * c.v, c.p * 2 + time * 0.14, c.p, c.s), crumbMat);
      }
      /* crumbs that fall with each bite */
      [[0.08, 0], [0.56, -0.5], [0.85, 0.5]].forEach(([start, side], k) => {
        const q = (now.bite - start) / 0.28;
        if (q <= 0 || q >= 1) return;
        for (let i = 0; i < 9; i++) {
          const j = i * 2.39 + k, a = 0.42 + side + Math.sin(j) * 0.5 + rot;
          const r = 1.0 + q * (0.3 + (i % 3) * 0.22);
          solid(G.crumbs[i % 3], model(Math.sin(a) * r, 0.9 + Math.sin(j * 3) * 0.12 + q * 0.5 - q * q * (2.2 + (i % 4) * 0.3), Math.cos(a) * r, q * 7 + j, q * 5, j, 0.025 + (i % 4) * 0.014), crumbMat);
        }
      });

      /* drink surface */
      if (liquidOn) {
        const L = P.liquid.u;
        use(P.liquid, { aXZ: G.disc }); common(P.liquid, view);
        gl.uniformMatrix4fv(L.uModel, false, model(0, bob, 0, 0, 0, now.tilt, 1).m);
        gl.uniform1f(L.uRadius, innerRadius(level) + 0.006);
        gl.uniform1f(L.uLevel, level);
        gl.uniform1f(L.uRipple, now.pour);
        gl.uniform1f(L.uTime, time);
        gl.uniform2fv(L.uImpact, impact);
        gl.uniform3fv(L.uDeep, deep); gl.uniform3fv(L.uFoam, foam);
        gl.drawArrays(gl.TRIANGLES, 0, G.discN);
      }

      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);

      use(P.shadow, { aXZ: G.quad }); common(P.shadow, view);
      gl.uniform1f(P.shadow.u.uAlpha, 1);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      if (now.pour > 0.015) {
        const S = P.stream.u, head = smooth(0, 0.45, now.pour);
        const topY = o.targetY + o.halfH * 1.5;
        use(P.stream, { aTA: G.tube }); common(P.stream, view);
        gl.uniform1f(S.uTop, topY);
        gl.uniform1f(S.uBottom, lerp(topY, Math.max(level, -0.8), head));
        gl.uniform1f(S.uTime, time);
        gl.uniform1f(S.uWidth, 0.052 * smooth(0, 0.6, now.pour));
        gl.uniform2fv(S.uImpact, impact);
        gl.uniform3fv(S.uDeep, deep); gl.uniform3fv(S.uFoam, foam);
        gl.drawArrays(gl.TRIANGLES, 0, G.tubeN);
      }

      const steam = now.steam * smooth(0.2, 0.6, now.fill) * (isDrink(liquid) ? 1 : 0);
      if (steam > 0.01) {
        use(P.steam, { aXZ: G.quad });
        gl.uniformMatrix4fv(P.steam.u.uView, false, V);
        gl.uniformMatrix4fv(P.steam.u.uProj, false, Pm);
        for (let i = 0; i < 11; i++) {
          const life = (time * 0.11 + i / 11) % 1;
          gl.uniform3f(P.steam.u.uCenter, Math.sin(i * 4.1) * 0.38 + Math.sin(time * 0.5 + i + life * 4) * 0.18 * life, level + 0.28 + life * 1.05, Math.cos(i * 2.7) * 0.3);
          gl.uniform1f(P.steam.u.uSize, 0.22 + life * 0.4);
          gl.uniform1f(P.steam.u.uAlpha, Math.sin(Math.PI * life) * 0.34 * steam);
          gl.uniform1f(P.steam.u.uSeed, i * 3.17);
          gl.uniform1f(P.steam.u.uTime, time);
          gl.drawArrays(gl.TRIANGLES, 0, 6);
        }
      }

      if (o.dust) {
        use(P.dust, { aSeed: G.dust }); common(P.dust, view);
        gl.uniform1f(P.dust.u.uTime, time);
        gl.uniform1f(P.dust.u.uScale, height / 700);
        gl.drawArrays(gl.POINTS, 0, o.dust);
      }
    }

    /* Ease every animated value towards its target. Returns true while still moving. */
    function step(dt) {
      let moving = false;
      const k = (speed) => (reduced ? 1 : 1 - Math.exp(-dt * speed));
      const ease = (obj, key, to, speed) => {
        const d = to - obj[key];
        if (Math.abs(d) > 0.001) { obj[key] += d * k(speed); moving = true; } else obj[key] = to;
      };
      for (const key in target) ease(now, key, target[key], key === 'pour' ? 7 : 4.5);
      for (const key in mix) ease(mix, key, key === flavour ? 1 : 0, 5);
      ease(top, 'icecream', liquid === 'icecream' ? 1 : 0, 5);
      ease(top, 'dessert', liquid === 'dessert' ? 1 : 0, 5);
      for (let i = 0; i < 3; i++) { ease(deep, i, DRINKS[drink].deep[i], 5); ease(foam, i, DRINKS[drink].foam[i], 5); }
      if (!dragging) { drag += dragVel; dragVel *= Math.exp(-dt * 5); if (Math.abs(dragVel) > 0.0005) moving = true; }
      if (!reduced) { time += dt; if (!dragging && now.lock < 0.5) auto += dt * o.auto; }
      return moving || !reduced;
    }

    function frame(ts) {
      raf = 0;
      if (!visible || lost || document.hidden) return;
      const raw = last ? (ts - last) / 1000 : 0.016;
      last = ts;
      const moving = step(Math.min(raw, 0.05));
      draw();
      /* Lower the resolution on slower devices. */
      frames++; if (raw > 0.034) slow++;
      if (frames >= 90) { if (slow > 45 && scale > 0.55) scale *= 0.82; frames = slow = 0; }
      if (moving || dragging) raf = requestAnimationFrame(frame);
    }
    function wake() { if (!raf && visible && !lost && !o.still) { last = 0; raf = requestAnimationFrame(frame); } }

    if (!o.still) {
      new IntersectionObserver((entries) => { visible = entries[0].isIntersecting; wake(); }, { rootMargin: '80px' }).observe(canvas);
      document.addEventListener('visibilitychange', wake);
      if ('ResizeObserver' in window) new ResizeObserver(() => { wake(); }).observe(canvas);
      canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; canvas.parentElement.classList.add('no-webgl'); });
      canvas.addEventListener('webglcontextrestored', () => { init(); lost = false; canvas.parentElement.classList.remove('no-webgl'); wake(); });
    }

    if (o.interactive) {
      let px = 0;
      canvas.addEventListener('pointerdown', (e) => { dragging = true; px = e.clientX; dragVel = 0; canvas.setPointerCapture(e.pointerId); wake(); });
      canvas.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        dragVel = (e.clientX - px) * 0.009; drag += dragVel; px = e.clientX; wake();
      });
      const end = () => { dragging = false; wake(); };
      canvas.addEventListener('pointerup', end);
      canvas.addEventListener('pointercancel', end);
      canvas.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault(); dragVel = e.key === 'ArrowLeft' ? -0.07 : 0.07; wake();
      });
    }

    wake();

    return {
      set(next) {
        if (next.flavour && FLAVOURS[next.flavour]) flavour = next.flavour;
        if (next.liquid) {
          liquid = next.liquid;
          if (isDrink(liquid)) drink = liquid;
        }
        for (const key in target) if (typeof next[key] === 'number') target[key] = next[key];
        wake();
      },
      /* Render one finished frame immediately (used to export product images). */
      renderStill(at) {
        if (at !== undefined) time = at;
        Object.assign(now, target);
        for (const key in mix) mix[key] = key === flavour ? 1 : 0;
        top.icecream = liquid === 'icecream' ? 1 : 0;
        top.dessert = liquid === 'dessert' ? 1 : 0;
        for (let i = 0; i < 3; i++) { deep[i] = DRINKS[drink].deep[i]; foam[i] = DRINKS[drink].foam[i]; }
        draw();
        gl.finish();
      },
      get state() { return { flavour, liquid, ...now }; }
    };
  }

  window.Cup3D = { create };
})();

/* ==================== PAGE EFFECTS, NAVIGATION, GALLERY ==================== */
/* Page behaviour: settings, navigation, scroll effects, gallery, cursor. */
(function () {
  'use strict';
  const cfg = window.CUP2EAT || {};
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const safeUrl = (u) => typeof u === 'string' && /^https:\/\//i.test(u);

  /* ---------- settings from config.js ---------- */
  if (cfg.logo) {
    $$('.brand__mark').forEach((m) => m.replaceChildren(el('img', { src: cfg.logo, alt: 'CUP2EAT' })));
  }
  Object.entries(cfg.products || {}).forEach(([key, p]) => {
    const card = $(`[data-product="${key}"]`);
    if (!card) return;
    if (p.capacity) $('[data-capacity]', card).textContent = p.capacity;
    if (p.image) {
      const img = $('img', card);
      img.src = p.image;
      img.alt = p.alt || $('h3', card).textContent;
      $('.card__note', card).remove();
    }
  });
  const list = $('#contactList');
  if (cfg.phone) list.append(el('li', {}, 'Phone: ', el('a', { href: 'tel:' + cfg.phone.replace(/[^\d+]/g, ''), textContent: cfg.phone })));
  if (cfg.email) list.append(el('li', {}, 'Email: ', el('a', { href: 'mailto:' + cfg.email, textContent: cfg.email })));
  if (cfg.address) list.append(el('li', { textContent: cfg.address }));
  $$('[data-year]').forEach((n) => { n.textContent = new Date().getFullYear(); });

  const founder = cfg.founder;
  if (founder && founder.name) {
    const box = el('div', { className: 'founder' });
    if (founder.photo) box.append(el('img', { src: founder.photo, alt: founder.name, loading: 'lazy' }));
    box.append(el('div', {}, el('h3', { textContent: founder.name }), el('p', { textContent: [founder.role, founder.bio].filter(Boolean).join('. ') })));
    $('[data-founder]').append(box);
  }

  const quotes = (cfg.testimonials || []).filter((t) => t && t.quote && t.name);
  quotes.forEach((t) => {
    const cite = el('cite', { textContent: [t.name, t.context].filter(Boolean).join(', ') });
    const li = el('li', {}, el('blockquote', { textContent: t.quote }), cite);
    if (safeUrl(t.link)) li.append(' ', el('a', { href: t.link, target: '_blank', rel: 'noopener', textContent: 'See original' }));
    $('#quotes').append(li);
  });
  if (quotes.length) $('#voicesIntro').textContent = 'Feedback shared by CUP2EAT customers. Tried a cup? Add yours.';

  /* ---------- gallery ---------- */
  const ICONS = {
    reel: '<rect x="5" y="5" width="30" height="30" rx="9"/><path d="M16 14l11 6-11 6Z"/>',
    customer: '<path d="M20 33S6 25 6 15a7 7 0 0 1 14-3 7 7 0 0 1 14 3c0 10-14 18-14 18Z"/>',
    bts: '<path d="M6 13h8l3-5h6l3 5h8v20H6Z"/><circle cx="20" cy="22" r="6"/>',
    product: '<path d="M8 13h24l-4 21H12ZM15 8h10"/>'
  };
  const LABELS = { reel: 'Reels and videos', customer: 'Customer experiences', bts: 'Behind the scenes', product: 'Product photography' };
  const grid = $('#galleryGrid');
  const box = $('#lightbox');
  (cfg.gallery || []).forEach((item, i) => {
    const li = el('li');
    li.dataset.type = item.type;
    li.style.setProperty('--vt', 'tile' + i);
    const media = item.src || item.video;
    let tile;
    if (media) {
      tile = el('button', { type: 'button', className: 'tile' });
      if (item.src) tile.append(el('img', { src: item.src, alt: item.caption || LABELS[item.type], loading: 'lazy', decoding: 'async', width: 900, height: 900 }));
      tile.append(el('span', { className: 'tile__cap', textContent: (item.video ? '▶ ' : '') + (item.caption || '') }));
      tile.addEventListener('click', () => openLightbox(item));
    } else {
      tile = el('a', { className: 'tile tile--empty', href: safeUrl(item.link) ? item.link : cfg.instagram, target: '_blank', rel: 'noopener' });
      tile.innerHTML = `<svg viewBox="0 0 40 40" aria-hidden="true">${ICONS[item.type] || ICONS.product}</svg>`;
      tile.append(el('span', {}, el('b', { textContent: item.caption || LABELS[item.type] }), el('small', { textContent: LABELS[item.type] + ' on Instagram ↗' })));
    }
    li.append(tile);
    grid.append(li);
  });
  function openLightbox(item) {
    const media = item.video
      ? el('video', { src: item.video, controls: true, playsInline: true, autoplay: true, poster: item.src || '' })
      : el('img', { src: item.src, alt: item.caption || '' });
    $('#lightboxMedia').replaceChildren(media);
    const caption = $('#lightboxCaption');
    caption.replaceChildren(item.caption || '');
    if (safeUrl(item.link)) caption.append(' ', el('a', { href: item.link, target: '_blank', rel: 'noopener', textContent: 'View on Instagram' }));
    box.showModal();
  }
  $('#lightboxClose').addEventListener('click', () => box.close());
  box.addEventListener('click', (e) => { if (e.target === box) box.close(); });
  box.addEventListener('close', () => $('#lightboxMedia').replaceChildren());
  $$('[data-filter]').forEach((button) => button.addEventListener('click', () => {
    const apply = () => {
      $$('[data-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
      $$('li', grid).forEach((li) => { li.hidden = button.dataset.filter !== 'all' && li.dataset.type !== button.dataset.filter; });
    };
    if (document.startViewTransition && !reduced) document.startViewTransition(apply); else apply();
  }));

  /* ---------- loader and headline ---------- */
  const loader = $('#loader');
  const ready = new Promise((resolve) => {
    const started = performance.now();
    const done = () => setTimeout(() => { loader.classList.add('is-done'); resolve(); }, Math.max(0, (reduced ? 0 : 900) - (performance.now() - started)));
    if (document.readyState === 'complete') done();
    else { addEventListener('load', done, { once: true }); setTimeout(done, 2600); }
  });
  $$('[data-split]').forEach((heading) => {
    let w = 0;
    const walk = (node) => {
      Array.from(node.childNodes).forEach((child) => {
        if (child.nodeType === 1) return walk(child);
        if (child.nodeType !== 3) return;
        const parts = child.textContent.split(/(\s+)/).filter(Boolean).map((part) => {
          if (/^\s+$/.test(part)) return document.createTextNode(' ');
          const span = el('span', { className: 'word', textContent: part });
          span.style.setProperty('--w', w++);
          return span;
        });
        child.replaceWith(...parts);
      });
    };
    walk(heading);
  });

  /* ---------- navigation ---------- */
  const nav = $('#nav'), toggle = $('#navToggle'), menu = $('#menu');
  const mobile = matchMedia('(max-width: 1079px)');
  $$('li', menu).forEach((li, i) => li.style.setProperty('--i', i));
  function setMenu(open) {
    toggle.setAttribute('aria-expanded', String(open));
    menu.classList.toggle('is-open', open);
    nav.classList.toggle('is-open', open);
    document.documentElement.style.overflow = open ? 'hidden' : '';
    [$('#main'), $('.footer'), $('#fab')].forEach((n) => { n.inert = open; });
    $('#fab').classList.toggle('is-hidden', open);
  }
  toggle.addEventListener('click', () => setMenu(toggle.getAttribute('aria-expanded') !== 'true'));
  menu.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menu.classList.contains('is-open')) { setMenu(false); toggle.focus(); }
  });
  mobile.addEventListener('change', () => setMenu(false));

  const sectionLinks = new Map($$('li a', menu).map((a) => [a.getAttribute('href').slice(1), a]));
  const spy = new IntersectionObserver((entries) => entries.forEach((e) => {
    const link = sectionLinks.get(e.target.id);
    if (!link) return;
    if (e.isIntersecting) link.setAttribute('aria-current', 'true'); else link.removeAttribute('aria-current');
  }), { rootMargin: '-45% 0px -50% 0px' });
  sectionLinks.forEach((_, id) => { const s = document.getElementById(id); if (s) spy.observe(s); });

  /* Keep the floating button clear of the field being typed in. */
  document.addEventListener('focusin', (e) => $('#fab').classList.toggle('is-hidden', !!e.target.closest('form')));

  /* ---------- reveal and scroll ---------- */
  const revealer = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (e.isIntersecting) { e.target.classList.add('is-in'); revealer.unobserve(e.target); }
  }), { rootMargin: '0px 0px -8% 0px', threshold: 0.04 });
  $$('[data-reveal]').forEach((n, i) => {
    if (n.matches('.card, .why__item')) n.style.transitionDelay = (i % 3) * 90 + 'ms';
    n.addEventListener('transitionend', function clear(e) { if (e.target === n && e.propertyName === 'opacity') { n.style.transitionDelay = ''; n.removeEventListener('transitionend', clear); } });
    revealer.observe(n);
  });

  const parallax = reduced ? [] : $$('[data-parallax]');
  const heroCopy = $('.hero__copy');
  const scrollTasks = [() => {
    nav.classList.toggle('is-solid', scrollY > 30);
    /* On phones the floating button waits until the hero buttons are out of the way. */
    $('#fab').classList.toggle('is-away', innerWidth < 700 && scrollY < innerHeight * 0.45);
    const wide = innerWidth >= 900 && !reduced;
    const p = Math.min(1, Math.max(0, scrollY / innerHeight));
    heroCopy.style.transform = wide ? `translateY(${p * -60}px)` : '';
    heroCopy.style.opacity = wide ? String(1 - Math.max(0, p - 0.45) * 1.4) : '';
    parallax.forEach((n) => {
      const r = n.parentElement.getBoundingClientRect();
      if (r.bottom > 0 && r.top < innerHeight) n.style.translate = `0 ${(r.top + r.height / 2 - innerHeight / 2) * -Number(n.dataset.parallax)}px`;
    });
  }];
  let ticking = false;
  const runScroll = () => { ticking = false; scrollTasks.forEach((f) => f()); };
  const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(runScroll); } };
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll, { passive: true });
  runScroll();

  /* ---------- pointer effects (desktop only) ---------- */
  if (finePointer && !reduced) {
    $$('[data-tilt]').forEach((card) => {
      card.addEventListener('pointermove', (e) => {
        const r = card.getBoundingClientRect();
        card.classList.add('is-tilting');
        card.style.setProperty('--ry', ((e.clientX - r.left) / r.width - 0.5) * 7 + 'deg');
        card.style.setProperty('--rx', ((e.clientY - r.top) / r.height - 0.5) * -5 + 'deg');
      });
      card.addEventListener('pointerleave', () => {
        card.classList.remove('is-tilting');
        card.style.setProperty('--rx', '0deg');
        card.style.setProperty('--ry', '0deg');
      });
    });
    $$('[data-magnetic]').forEach((b) => {
      b.addEventListener('pointermove', (e) => {
        const r = b.getBoundingClientRect();
        b.style.setProperty('--mx', (e.clientX - r.left - r.width / 2) * 0.14 + 'px');
        b.style.setProperty('--my', (e.clientY - r.top - r.height / 2) * 0.22 + 'px');
      });
      b.addEventListener('pointerleave', () => { b.style.removeProperty('--mx'); b.style.removeProperty('--my'); });
    });

    const cursor = $('#cursor'), ring = $('span', cursor);
    let x = 0, y = 0, cx = 0, cy = 0, raf = 0;
    const follow = () => {
      cx += (x - cx) * 0.22; cy += (y - cy) * 0.22;
      cursor.style.transform = `translate3d(${cx}px, ${cy}px, 0)`;
      raf = Math.abs(x - cx) + Math.abs(y - cy) > 0.2 ? requestAnimationFrame(follow) : 0;
    };
    addEventListener('pointermove', (e) => {
      x = e.clientX; y = e.clientY;
      if (!cursor.classList.contains('is-on')) { cx = x; cy = y; cursor.classList.add('is-on'); }
      const labelled = e.target.closest('[data-cursor]');
      ring.textContent = labelled ? labelled.dataset.cursor : '';
      cursor.classList.toggle('is-label', !!labelled);
      cursor.classList.toggle('is-link', !labelled && !!e.target.closest('a, button, label, select'));
      if (!raf) raf = requestAnimationFrame(follow);
    }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => cursor.classList.remove('is-on'));
    $$('dialog').forEach((d) => d.addEventListener('toggle', () => cursor.classList.remove('is-on')));
  }

  window.C2E = { $, $$, ready, reduced, scrollTasks, onScroll };
})();

/* ==================== FORMS AND WHATSAPP ==================== */
/* Enquiry forms, WhatsApp hand-off and "Enquire" shortcuts. */
(function () {
  'use strict';
  const { $, $$ } = window.C2E;
  const cfg = window.CUP2EAT || {};
  const number = String(cfg.whatsapp || '').replace(/\D/g, '');

  const LABELS = {
    enquiryType: 'Enquiry', name: 'Name', business: 'Business', businessType: 'Business type', city: 'City', phone: 'Phone',
    email: 'Email', flavours: 'Flavours', quantity: 'Quantity (cups)', neededBy: 'Needed by', message: 'Message'
  };

  /* ---------- chat hand-off ---------- */
  const sheet = $('#chatSheet'), sheetText = $('#sheetMessage'), sheetStatus = $('#sheetStatus');
  function openChat(message) {
    if (number) {
      window.open(`https://wa.me/${number}?text=${encodeURIComponent(message)}`, '_blank', 'noopener');
      return;
    }
    sheetText.value = message;
    sheetStatus.textContent = '';
    sheet.showModal();
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {
      const area = document.createElement('textarea');
      area.value = text;
      (document.querySelector('dialog[open]') || document.body).append(area);
      area.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
      area.remove();
      return ok;
    }
  }
  $('#sheetGo').href = cfg.instagramDM || cfg.instagram;
  $('#sheetGo').addEventListener('click', () => {
    copy(sheetText.value).then((ok) => {
      sheetStatus.textContent = ok ? 'Message copied. Paste it into the Instagram chat.' : 'Copy the message above, then paste it into the Instagram chat.';
    });
  });
  $('#sheetClose').addEventListener('click', () => sheet.close());
  sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });
  $$('[data-wa]').forEach((b) => b.addEventListener('click', () => openChat(b.dataset.wa)));
  $('#fab').addEventListener('click', () => openChat('Hello CUP2EAT! I would like to know more about your edible cups.'));

  /* ---------- form helpers ---------- */
  function collect(form) {
    const data = {};
    new FormData(form).forEach((value, key) => {
      const v = String(value).trim();
      if (!v) return;
      data[key] = data[key] ? `${data[key]}, ${v}` : v;
    });
    return data;
  }
  const compose = (data) => ['Hello CUP2EAT!', ...Object.keys(LABELS).filter((k) => data[k]).map((k) => `${LABELS[k]}: ${data[k]}`)].join('\n');

  function problem(field) {
    const v = field.value.trim();
    if (field.required && !v) return field.tagName === 'SELECT' ? 'Please choose an option.' : 'Please fill this in.';
    if (field.validity.badInput) return 'Please enter a valid value.';
    if (!v) return '';
    if (field.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return 'Enter an email like name@example.com.';
    if (field.type === 'tel') {
      const digits = v.replace(/\D/g, '');
      if (!/^\+?[\d\s()-]+$/.test(v) || digits.length < 10 || digits.length > 15) return 'Enter a phone number with at least 10 digits.';
    }
    if (field.type === 'number' && !(Number(v) >= 1 && Number.isInteger(Number(v)))) return 'Enter a whole number of cups.';
    if (field.type === 'date' && field.min && v < field.min) return 'Choose today or a later date.';
    return '';
  }
  function mark(field) {
    if (!field.name || field.type === 'radio' || field.type === 'checkbox' || field.name === 'website') return true;
    const text = problem(field);
    const wrap = field.closest('.field');
    let note = wrap.querySelector('.field__error');
    field.setAttribute('aria-invalid', String(!!text));
    if (text) {
      if (!note) {
        note = document.createElement('span');
        note.className = 'field__error';
        note.id = `${field.form.dataset.form}-${field.name}-error`;
        wrap.append(note);
        field.setAttribute('aria-describedby', note.id);
      }
      note.textContent = text;
    } else if (note) {
      note.remove();
      field.removeAttribute('aria-describedby');
    }
    return !text;
  }
  function validate(form) {
    const bad = Array.from(form.elements).filter((f) => f.tagName !== 'BUTTON' && f.tagName !== 'FIELDSET' && !mark(f));
    if (bad.length) bad[0].focus();
    return !bad.length;
  }
  function show(form, state, text, actions) {
    const box = form.querySelector('.form__status');
    const p = document.createElement('p');
    p.textContent = text;
    box.dataset.state = state;
    box.replaceChildren(p);
    if (actions) box.append(actions);
  }
  /* Offered when the message could not be delivered online. */
  function fallback(form, message) {
    const reason = cfg.formEndpoint ? 'the online form could not be reached' : 'online sending is not set up yet';
    const row = document.createElement('div');
    row.className = 'actions';
    const make = (label, cls, run) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn ' + cls; b.textContent = label;
      b.addEventListener('click', () => run(b));
      row.append(b);
    };
    make(number ? 'Send on WhatsApp' : 'Send on Instagram', number ? 'btn--wa' : 'btn--dark', () => openChat(message));
    make('Copy message', 'btn--line', async (b) => { b.textContent = (await copy(message)) ? 'Copied' : 'Copy not available'; });
    show(form, 'error', `Your enquiry has not been sent: ${reason}. Your details are still here. Send them another way:`, row);
  }

  async function send(data) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(cfg.formEndpoint, {
        method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(data)
      });
      const body = await response.json().catch(() => null);
      if (response.ok && body && body.ok !== false) return { ok: true };
      return { ok: false, status: response.status, error: body && body.error };
    } finally { clearTimeout(timer); }
  }

  $$('form[data-form]').forEach((form) => {
    const submit = form.querySelector('[type="submit"]');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (submit.disabled || !validate(form)) return;
      const data = collect(form);
      data.form = form.dataset.form;
      const message = compose(data);
      if (!cfg.formEndpoint) return fallback(form, message);
      const label = submit.textContent;
      submit.disabled = true; submit.textContent = 'Sending…';
      show(form, 'busy', 'Sending your enquiry…');
      try {
        const result = await send(data);
        if (result.ok) {
          form.reset(); syncBulk();
          show(form, 'ok', 'Thank you. Your enquiry has been received.');
        } else if ((result.status === 422 || result.status === 429) && result.error) {
          show(form, 'error', result.error);
        } else fallback(form, message);
      } catch (err) {
        fallback(form, message);
      } finally {
        submit.disabled = false; submit.textContent = label;
      }
    });
    form.querySelector('[data-form-wa]').addEventListener('click', () => {
      if (!validate(form)) return;
      openChat(compose(collect(form)));
    });
    form.addEventListener('input', (e) => { if (e.target.getAttribute('aria-invalid') === 'true') mark(e.target); });
    form.addEventListener('focusout', (e) => { if (e.target.value && e.target.name) mark(e.target); });
  });

  /* Sample requests do not need a quantity. */
  const biz = $('#business-form'), contact = $('#contact-form');
  function syncBulk() {
    const sample = biz.elements.enquiryType.value === 'Sample request';
    const field = biz.querySelector('[data-bulk-only]');
    field.hidden = sample;
    field.querySelector('input').disabled = sample;
  }
  biz.addEventListener('change', (e) => { if (e.target.name === 'enquiryType') syncBulk(); });
  const today = new Date();
  biz.elements.neededBy.min = new Date(today - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

  /* ---------- shortcuts into the forms ---------- */
  let autoMessage = '';
  document.addEventListener('click', (e) => {
    const product = e.target.closest('[data-enquire]');
    if (product) {
      const name = product.dataset.enquire;
      contact.elements.enquiryType.value = 'Product enquiry';
      const box = contact.elements.message;
      if (!box.value || box.value === autoMessage) box.value = autoMessage = `I would like to enquire about the ${name}.`;
      mark(contact.elements.enquiryType); mark(box);
    }
    const kind = e.target.closest('[data-enquiry]');
    if (kind) {
      const value = kind.dataset.enquiry;
      if (kind.getAttribute('href') === '#contact') contact.elements.enquiryType.value = value;
      else { biz.elements.enquiryType.value = value; syncBulk(); }
    }
    const audience = e.target.closest('[data-audience]');
    if (audience) {
      $$('[data-audience]').forEach((b) => b.setAttribute('aria-pressed', String(b === audience)));
      biz.elements.businessType.value = audience.dataset.audience;
      mark(biz.elements.businessType);
      biz.scrollIntoView();
    }
  });
})();

/* ==================== 3D SCENES ==================== */
/* Connects the 3D cup to the hero, the flavour studio and the Pour / Sip / Eat story. */
(function () {
  'use strict';
  const { $, $$, ready, reduced, scrollTasks, onScroll } = window.C2E;
  const clamp = (v) => Math.min(1, Math.max(0, v));
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
  const NAMES = { chocolate: 'Chocolate', vanilla: 'Vanilla', elaichi: 'Elaichi' };
  const small = matchMedia('(max-width: 700px)').matches;
  const unsupported = (canvas) => canvas.parentElement.classList.add('no-webgl');

  /* Create each scene only when it is close to the screen. */
  function whenNear(node, build) {
    const io = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) { io.disconnect(); build(); }
    }, { rootMargin: '600px 0px' });
    io.observe(node);
  }

  /* ---------- hero ---------- */
  const heroCanvas = $('#heroCanvas');
  const hero = window.Cup3D && Cup3D.create(heroCanvas, {
    flavour: 'vanilla', liquid: 'coffee', fill: reduced ? 0.8 : 0.12, pour: reduced ? 1 : 0,
    halfH: 1.9, halfW: 1.5, targetY: 0.3, pitch: 0.4, interactive: true, auto: 0.24,
    crumbs: small ? 15 : 26, dust: small ? 70 : 150
  });
  if (!hero) unsupported(heroCanvas);
  else {
    ready.then(() => {
      if (reduced) return;
      setTimeout(() => hero.set({ pour: 1 }), 150);
      setTimeout(() => hero.set({ fill: 0.45 }), 700);
      setTimeout(() => hero.set({ fill: 0.66 }), 1350);
      setTimeout(() => hero.set({ fill: 0.82 }), 2100);
    });
    const section = $('#top');
    scrollTasks.push(() => {
      if (reduced) return;
      const p = clamp(scrollY / Math.max(1, section.offsetHeight - innerHeight * 0.4));
      hero.set({ spin: p * 4.2, pitch: 0.4 + p * 0.32, tilt: -p * 0.12 });
    });
  }
  $$('[data-hero-flavour]').forEach((button) => button.addEventListener('click', () => {
    $$('[data-hero-flavour]').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
    if (hero) hero.set({ flavour: button.dataset.heroFlavour });
  }));

  /* ---------- flavour studio ---------- */
  const studioCanvas = $('#studioCanvas');
  const choice = () => ({
    flavour: $('input[name="s-flavour"]:checked').value,
    filling: $('input[name="s-fill"]:checked').value
  });
  const sceneFor = ({ flavour, filling }) => ({
    flavour,
    liquid: filling,
    fill: filling === 'coffee' || filling === 'chai' ? 0.82 : 0
  });
  let studio = null;
  function updateStudio() {
    const c = choice();
    const words = { coffee: 'with coffee', chai: 'with chai', icecream: 'with ice cream', dessert: 'with a dessert swirl', none: 'on its own' };
    $('#studioSummary').textContent = `${NAMES[c.flavour]} cup ${words[c.filling]}.`;
    $('#studioEnquire').dataset.enquire = `${NAMES[c.flavour]} Edible Cup` + (c.filling === 'none' ? '' : ` (to serve ${words[c.filling].replace('with ', '')})`);
    const image = $('#studioFallback');
    image.src = `assets/img/cup-${c.flavour}.webp`;
    image.alt = `${NAMES[c.flavour]} Edible Cup`;
    if (studio) studio.set(sceneFor(c));
  }
  $$('input[name^="s-"]').forEach((input) => input.addEventListener('change', updateStudio));
  whenNear(studioCanvas, () => {
    studio = window.Cup3D && Cup3D.create(studioCanvas, Object.assign(sceneFor(choice()), {
      halfH: 1.82, halfW: 1.4, targetY: 0.36, pitch: 0.44, interactive: true, auto: 0.3, crumbs: 12, dust: 60
    }));
    if (!studio) unsupported(studioCanvas);
    updateStudio();
  });
  $$('[data-view]').forEach((button) => button.addEventListener('click', () => {
    $(`input[name="s-flavour"][value="${button.dataset.view}"]`).checked = true;
    updateStudio();
    $('#studio').scrollIntoView({ block: 'center' });
    studioCanvas.focus({ preventScroll: true });
  }));

  /* ---------- pour, sip, eat ---------- */
  const how = $('#how'), howCanvas = $('#howCanvas'), steps = $$('.how__steps li'), bar = $('#howBar');
  const STOPS = [0.27, 0.5, 0.99];
  let story = null, current = -1;
  const progress = () => clamp(-how.getBoundingClientRect().top / Math.max(1, how.offsetHeight - innerHeight));
  function storyState(p) {
    if (p < 0.333) {
      const q = p / 0.333;
      return { pour: q < 0.86 ? 1 : 0, fill: 0.06 + smooth(0.05, 0.9, q) * 0.8, bite: 0, tilt: 0, lock: 0, steam: 1, pitch: 0.46 };
    }
    if (p < 0.666) {
      const q = (p - 0.333) / 0.333;
      return { pour: 0, fill: 0.86 * (1 - smooth(0.08, 0.92, q)), bite: 0, tilt: -0.2 * Math.sin(Math.PI * q), lock: 0, steam: 1 - q, pitch: 0.62 };
    }
    const q = (p - 0.666) / 0.334;
    return { pour: 0, fill: 0, bite: smooth(0, 0.92, q), tilt: 0.05, lock: 1, steam: 0, pitch: 0.4 };
  }
  function updateStory() {
    const box = how.getBoundingClientRect();
    if (box.bottom < -200 || box.top > innerHeight + 200) return;
    const p = progress();
    const step = p < 0.333 ? 0 : p < 0.666 ? 1 : 2;
    bar.style.transform = `scaleX(${p})`;
    if (step !== current) {
      current = step;
      steps.forEach((li, i) => {
        li.classList.toggle('is-active', i === step);
        const b = li.querySelector('button');
        if (i === step) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
      });
    }
    if (story) story.set(storyState(p));
  }
  scrollTasks.push(updateStory);
  $$('[data-step]').forEach((button) => button.addEventListener('click', () => {
    const top = how.getBoundingClientRect().top + scrollY;
    scrollTo({ top: top + (how.offsetHeight - innerHeight) * STOPS[button.dataset.step], behavior: reduced ? 'auto' : 'smooth' });
  }));
  whenNear(how, () => {
    story = window.Cup3D && Cup3D.create(howCanvas, Object.assign({
      flavour: 'elaichi', liquid: 'chai', halfH: 1.7, halfW: 1.4, targetY: 0.22, auto: 0.18, crumbs: 8, dust: 50
    }, storyState(progress())));
    if (!story) unsupported(howCanvas);
    updateStory();
  });

  onScroll();
})();
