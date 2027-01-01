/* 真·3D 方块预览。 (Real 3D block preview.)
 *
 * 设计取舍：不用任何 PNG，纹理全部在内存里按方块名字程序生成（256×256 图集，（* Design trade-off: no PNG at all; textures are generated in memory from block names (a 256x256 atlas,）
 * 共 256 KB），所以存档再大也不会因为贴图把内存顶爆；体素本身只存每格的（* 256 KB in total), so even a huge save cannot blow up memory with textures; the voxels themselves store only a）
 * 材质编号（Uint8），64×64×384 的体积也只有 1.5 MB。（* material id per cell (Uint8), so a 64x64x384 volume is only 1.5 MB.）
 *
 * 只画露在外面的面（面剔除），一个 draw call 画完；光照按面的朝向算，（* Only visible faces are drawn (face culling), one draw call finishes the scene; lighting follows face direction,）
 * 地下会被单独提亮，所以剖开地面能看清矿洞里的东西，而不是黑成一片。（* and underground areas are brightened separately, so cutting into the ground reveals caves instead of a black mass.）
 */
(function (root) {
  'use strict';
  const NS = root.MCBE = root.MCBE || {};

  const TILE = 16;          /* 每个方块图案 16×16 像素 (16x16 pixels per block pattern) */
  const ATLAS = 16;         /* 图集 16×16 格 → 256×256 像素 (Atlas 16x16 cells -> 256x256 pixels) */

  /* 可选调色板：方块名 → [r,g,b]。（* Optional palette: block name -> [r,g,b].）
   * 不传就是原来的中性灰——区块查看器靠材质包和光照看形状；（* Passing nothing keeps the original neutral grey: the chunk viewer reads shape from resource packs and lighting.）
   * 种子查询器没有逐方块材质，只有群系，所以由它传一张群系色表进来。（* The seed viewer has no per-block textures, only biomes, so it hands in a table of biome colours.） */
  let PALETTE = null;

  /* 面顺序：0 +X, 1 -X, 2 +Y(顶), 3 -Y(底), 4 +Z, 5 -Z (Face order: 0 +X, 1 -X, 2 +Y (top), 3 -Y (bottom), 4 +Z, 5 -Z) */
  const FACES = [
    { n: [1, 0, 0], c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], light: 0.86 },
    { n: [-1, 0, 0], c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], light: 0.70 },
    { n: [0, 1, 0], c: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], light: 1.00 },
    { n: [0, -1, 0], c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], light: 0.52 },
    { n: [0, 0, 1], c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], light: 0.78 },
    { n: [0, 0, -1], c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], light: 0.62 },
  ];

  /* ---------- 没有材质包时的灰度模型 ---------- (---------- grey model without a resource pack ----------)
   * 这里故意不去猜「这个方块应该是什么颜色」——名字和颜色没有因果关系，猜出来只会不准。（* Deliberately does not guess "what colour this block should be" -- names have no causal link to colour and guesses are only wrong.）
   * 没载入材质包时统一画中性灰，只靠顶/侧/底的光照和高度差把地形、洞穴、层次显出来；（* Without a resource pack everything is neutral grey, and terrain, caves and layers show through top/side/bottom lighting and height differences alone;）
   * 载入材质包后走真实贴图。HUD 上会写明当前是哪一种。（* with a resource pack real textures are used. The HUD states which mode is active.） */
  function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  function rng(seed) {
    let s = seed >>> 0 || 1;
    return function () { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }

  function paintTile(px, tileX, tileY, name, face) {
    const W = 256;
    const ox = tileX * TILE, oy = tileY * TILE;
    const r = rng(hash(String(name || '') + '|' + face));
    const base = PALETTE ? PALETTE[String(name || '')] : null;
    for (let y = 0; y < TILE; y++) {
      for (let x = 0; x < TILE; x++) {
        /* 每格掺一点点像素噪声，避免大片死平看起来像没画 (A little pixel noise per tile keeps large flat areas from looking unpainted) */
        const n = 0.93 + r() * 0.14;
        let cr, cg, cb;
        if (base) {
          cr = Math.min(255, Math.round(base[0] * n));
          cg = Math.min(255, Math.round(base[1] * n));
          cb = Math.min(255, Math.round(base[2] * n));
        } else {
          const v = Math.round(126 * (0.95 + r() * 0.1));
          cr = v; cg = v; cb = Math.min(255, v + 6);
        }
        const o = ((oy + y) * W + (ox + x)) * 4;
        px[o] = cr; px[o + 1] = cg; px[o + 2] = cb; px[o + 3] = 255;
      }
    }
  }

  /* ---------- 4×4 矩阵（列主序，和 WebGL 的 uniformMatrix4fv 对齐） ---------- (---------- 4x4 matrices (column-major, matching WebGL's uniformMatrix4fv) ----------) */
  function perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2);
    const nf = 1 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0,
    ]);
  }

  function lookAt(eye, center, up) {
    let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
    let len = Math.hypot(zx, zy, zz) || 1;
    zx /= len; zy /= len; zz /= len;
    let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    len = Math.hypot(xx, xy, xz) || 1;
    xx /= len; xy /= len; xz /= len;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([
      xx, yx, zx, 0,
      xy, yy, zy, 0,
      xz, yz, zz, 0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
      -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
      -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
      1,
    ]);
  }

  function multiply(a, b) {
    const out = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        out[c * 4 + r] =
          a[r] * b[c * 4] +
          a[4 + r] * b[c * 4 + 1] +
          a[8 + r] * b[c * 4 + 2] +
          a[12 + r] * b[c * 4 + 3];
      }
    }
    return out;
  }

  /* ---------- 渲染器 ---------- (---------- renderer ----------) */
  function create(canvas) {
    /* 低端机三连：不开抗锯齿（本来就是像素风）、不保留绘制缓冲（少一次整屏拷贝）、 (Low-end trio: no antialiasing (it is pixel art anyway), no preserved drawing buffer (saves a full-screen copy),)
       优先高性能 GPU。这三项在 Helio G25 那种机器上能省下相当一截。（Prefer the high-performance GPU. On machines like the Helio G25 those three save a sizable amount.） */
    const opts = {
      antialias: false, alpha: false, preserveDrawingBuffer: false, stencil: true,
      depth: true, powerPreference: 'high-performance',
    };
    let gl = null, GL2 = false;
    try { gl = canvas.getContext('webgl2', opts); GL2 = !!gl; } catch (e) { gl = null; }
    if (!gl) gl = canvas.getContext('webgl', opts);
    if (!gl) throw new Error('这台设备的浏览器不支持 WebGL');

    /* 阴影资源放在 create 这一层，别塞进下面的对象字面量里 —— (shadow resources are created at the create() level, never stuffed into the object literal below --)
       严格模式下块内的 function 声明外面看不见（之前就是栽在这上面）（In strict mode a function declared inside a block is invisible outside it (which is what broke before)） */
    let shadowSig = null, shadowSize = 1024;
    let shadowTex = null, shadowDepth = null, shadowFbo = null;
    let buildShadow = null;

    const vs = [
      'attribute vec3 aPos;',
      'attribute vec3 aMeta;',   /* x=tile, y=face, z=light */
      'attribute float aCorner;',
      'uniform mat4 uMVP;',
      'varying vec2 vUV;',
      'varying float vLight;',
      'void main() {',
      '  gl_Position = uMVP * vec4(aPos, 1.0);',
      '  float u = mod(aCorner, 2.0);',
      '  float v = floor(aCorner / 2.0);',
      '  float tx = mod(aMeta.x, 16.0);',
      '  float ty = floor(aMeta.x / 16.0 + 0.001);',
      '  float su = u * 0.875 + 0.0625;',
      '  float sv = v * 0.875 + 0.0625;',
      '  vUV = vec2((tx + su) / 16.0, (ty + sv) / 16.0);',
      '  vLight = aMeta.z / 255.0;',
      '}',
    ].join('\n');

    const fs = [
      'precision mediump float;',
      'uniform sampler2D uTex;',
      'uniform float uFog;',
      'varying vec2 vUV;',
      'varying float vLight;',
      'void main() {',
      '  vec4 c = texture2D(uTex, vUV);',
      '  vec3 rgb = c.rgb * vLight;',
      '  gl_FragColor = vec4(rgb, 1.0);',
      '}',
    ].join('\n');

    function compile(type, src) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('着色器编译失败：' + gl.getShaderInfoLog(s));
      return s;
    }

    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('着色器链接失败：' + gl.getProgramInfoLog(prog));
    gl.useProgram(prog);

    const loc = {
      pos: gl.getAttribLocation(prog, 'aPos'),
      meta: gl.getAttribLocation(prog, 'aMeta'),
      corner: gl.getAttribLocation(prog, 'aCorner'),
      mvp: gl.getUniformLocation(prog, 'uMVP'),
      origin: gl.getUniformLocation(prog, 'uOrigin'),
      tex: gl.getUniformLocation(prog, 'uTex'),
    };


    /* ================= 灵迹 LumenTrail 渲染引擎 ================= (================= LumenTrail render engine =================)
     * 自己的前向渲染管线：太阳/月亮随时刻走、天空梯度、方向光阴影贴图、（* Its own forward pipeline: sun/moon following the time of day, sky gradient, directional shadow maps,）
     * 天空光遮蔽、水面波纹与菲涅尔反射、自发光方块、距离雾、ACES 色调映射。（* sky occlusion, water ripples with Fresnel reflection, emissive blocks, distance fog, ACES tone mapping.）
     * 全景只用图集一张贴图，阴影图和程序化天空各一套资源，安卓上也吃得消。（* The whole scene uses one atlas texture plus one shadow map and one procedural sky, which Android can handle.） */
    const FX_PRESETS = {
      off: { label: '原版（关闭）', on: false },
      vv: {
        label: '灵动视效（近似）', on: true,
        sunPower: 1.05, ambient: 0.85, shadowSoft: 0.0016, fog: 0.0020,
        waterRefl: 0.55, exposure: 1.05, shadowSize: 1024, soft2: true,
      },
      rt: {
        label: '光线追踪（近似）', on: true,
        sunPower: 1.30, ambient: 0.55, shadowSoft: 0.0007, fog: 0.0016,
        waterRefl: 0.92, exposure: 1.10, shadowSize: 1536, soft2: false,
      },
    };

    let lumen = null;
    function getLumen() {
      if (lumen) return lumen;
      try { lumen = buildLumen(); } catch (e) {
        console.warn('灵迹引擎没起来，先按原渲染画：', e);
        lumen = null;
        if (state.engine) state.engine.failed = String(e && e.message || e);
        return null;
      }
      return lumen;
    }

    let lumenSun = null;

    function buildLumen() {
      function sh(type, src) {
        const o = gl.createShader(type);
        gl.shaderSource(o, src);
        gl.compileShader(o);
        if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o) || '着色器编译失败');
        return o;
      }
      function program(vsrc, fsrc) {
        const p = gl.createProgram();
        gl.attachShader(p, sh(gl.VERTEX_SHADER, vsrc));
        gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fsrc));
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || '着色器链接失败');
        return p;
      }

      const FACE_FN = [
        'vec3 faceNormal(float f) {',
        '  if (f < 0.5) return vec3(1.0, 0.0, 0.0);',
        '  if (f < 1.5) return vec3(-1.0, 0.0, 0.0);',
        '  if (f < 2.5) return vec3(0.0, 1.0, 0.0);',
        '  if (f < 3.5) return vec3(0.0, -1.0, 0.0);',
        '  if (f < 4.5) return vec3(0.0, 0.0, 1.0);',
        '  return vec3(0.0, 0.0, -1.0);',
        '}',
      ].join('\n');

      const UV_FN = [
        'vec2 atlasUV(vec3 meta, float corner) {',
        '  float u = mod(corner, 2.0);',
        '  float v = floor(corner / 2.0);',
        '  float tx = mod(meta.x, 16.0);',
        '  float ty = floor(meta.x / 16.0 + 0.001);',
        '  return vec2((tx + u * 0.875 + 0.0625) / 16.0, (ty + v * 0.875 + 0.0625) / 16.0);',
        '}',
      ].join('\n');

      /* 主通道 (Main pass) */
      const mainProg = program([
        'attribute vec3 aPos;',
        'attribute vec3 aMeta;',
        'attribute float aCorner;',
        'attribute float aFlag;',
        'uniform mat4 uMVP;',
        'uniform mat4 uLightVP;',
        'varying vec2 vUV;',
        'varying vec3 vN;',
        'varying vec3 vP;',
        'varying float vAO;',
        'varying float vFlag;',
        'varying vec4 vLP;',
        UV_FN, FACE_FN,
        'void main() {',
        '  vec3 wp = aPos;',
        '  gl_Position = uMVP * vec4(wp, 1.0);',
        '  vUV = atlasUV(aMeta, aCorner);',
        '  vN = faceNormal(aMeta.y);',
        '  vP = wp;',
        '  vAO = aMeta.z / 255.0;',
        '  vFlag = aFlag;',
        '  vLP = uLightVP * vec4(wp, 1.0);',
        '}',
      ].join('\n'), [
        '#ifdef GL_FRAGMENT_PRECISION_HIGH',
        'precision highp float;',
        '#else',
        'precision mediump float;',
        '#endif',
        'uniform sampler2D uTex;',
        'uniform sampler2D uShadow;',
        'uniform vec3 uSunDir, uSunCol, uSkyCol, uGroundCol, uEye, uFogCol;',
        'uniform float uSunPower, uAmb, uFogDen, uFogFar, uWater, uExposure, uTime, uSoft, uNight, uShadowMin;',
        'uniform float uRefl, uBloom, uFogK, uIsRefl, uMode;',
        'uniform sampler2D uReflTex;',
        'uniform vec2 uRes;',
        'varying vec2 vUV;',
        'varying vec3 vN;',
        'varying vec3 vP;',
        'varying float vAO;',
        'varying float vFlag;',
        'varying vec4 vLP;',
        'float unpackD(vec4 c) { return dot(c, vec4(1.0, 1.0 / 255.0, 1.0 / 65025.0, 1.0 / 16581375.0)); }',
        'float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
        'float shadowAt(vec4 lp, float bias) {',
        '  if (lp.w <= 0.0) return 1.0;',
        '  vec3 p = lp.xyz / lp.w * 0.5 + 0.5;',
        '  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;',
                '  float sum = 0.0;',
        '  for (int i = -1; i <= 1; i++) {',
        '    for (int j = -1; j <= 1; j++) {',
        '      float d = unpackD(texture2D(uShadow, p.xy + vec2(float(i), float(j)) * uSoft));',
        '      sum += (p.z - bias > d) ? 0.0 : 1.0;',
        '    }',
        '  }',
        '  return sum / 9.0;',
        '}',
        'vec3 aces(vec3 x) {',
        '  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);',
        '}',
        'void main() {',
        '  vec3 N = normalize(vN);',
        '  if (uMode > 1.5 && uMode < 2.5) { if (!(vFlag > 0.5 && vFlag < 1.5) || vN.y < 0.5) discard; gl_FragColor = vec4(0.0); return; }',
        '  if (uMode < 0.5 && vFlag > 0.5 && vFlag < 1.5) discard;',
        '  if (uMode > 2.5 && vFlag > 0.5 && vFlag < 1.5) discard;',
        '  float alpha = 1.0;',
        '  /* Vanilla look: texture x face direction factor x daylight, with the sun adding only a little */',
        '  /* 原版每个朝向有一套固定亮度：上 1.00 / 下 0.50 / 南北 0.80 / 东西 0.60。它不跟着太阳角度跑，所以转动视角时同一个面不会忽明忽暗 */',
        '  float faceK = N.y > 0.5 ? 1.0 : (N.y < -0.5 ? 0.5 : (abs(N.z) > 0.5 ? 0.8 : 0.6));',
        '  vec3 tex = texture2D(uTex, vUV).rgb;',
        '  vec3 V = normalize(uEye - vP);',
        '  float ndl = max(dot(N, uSunDir), 0.0);',
        '  float sh = ndl > 0.001 ? shadowAt(vLP, 0.0030 + 0.0075 * (1.0 - ndl)) : 1.0;',
        '  float shS = mix(uShadowMin, 1.0, sh);',
        '  vec3 dayCol = mix(vec3(0.98, 0.99, 1.00), vec3(0.42, 0.50, 0.86), uNight);',
        '  float lowK = clamp(1.0 - smoothstep(0.06, 0.45, abs(uSunDir.y)), 0.0, 1.0);',
        '  dayCol = mix(dayCol, vec3(1.08, 0.78, 0.56), lowK * 0.38);',,
        '  /* 原版的天光：白天正好是 1.0，也就是贴图原色，各朝向的明暗差异全交给 faceK；太阳只当一点点暖色补光，不然顶面会白到发亮 */',
        '  float baseL = clamp(uAmb * 1.35 * mix(1.0, 0.62, uNight), 0.0, 1.25);',
        '  vec3 amb = dayCol * baseL;',
        '  vec3 sun = uSunCol * uSunPower * ndl * shS;',
        '  vec3 col = tex * faceK * baseL * dayCol;',
        '  col += tex * uSunCol * uSunPower * ndl * 0.07 * shS;',
        '  /* Darken the whole shadow region a little to get the "darker under trees" feel of Vanilla Vibrant Visuals */',
        '  col *= mix(mix(1.0, uShadowMin, 0.55), 1.0, sh);',
        '  col *= mix(0.72, 1.0, vAO);',
        '  if (vFlag > 0.5 && vFlag < 1.5 && uIsRefl > 0.5) {',
        '    col = tex * vec3(0.70, 1.00, 1.10) * faceK * amb * 1.0;',
        '  } else if (vFlag > 0.5 && vFlag < 1.5) {',
        '    /* Water follows real screenshots: deep teal water + ripple highlights along the light + sky reflection + darker distance */',
        '    float w1 = sin(vP.x * 1.15 + vP.z * 0.75 + uTime * 0.9);',
        '    float w2 = sin(vP.z * 1.55 - vP.x * 0.55 - uTime * 1.25);',
        '    float w3 = sin((vP.x + vP.z) * 3.1 + uTime * 2.1) * 0.5;',
        '    float rip = w1 * 0.5 + w2 * 0.32 + w3 * 0.18;',
        '    vec3 Nw = normalize(N + vec3(rip * 0.135, 0.0, rip * 0.135));',
        '    vec3 H = normalize(uSunDir + V);',
        '    float fres = pow(1.0 - max(dot(Nw, V), 0.0), 5.0);',
        '    float sn = max(dot(Nw, H), 0.0);',
        '    float topK = step(0.5, N.y);',
        '    /* Water colour: teal near, deep blue far, giving depth through view distance */',
        '    float wd = clamp(length(uEye - vP) / 90.0, 0.0, 1.0);',
        '    /* 原版水色是那一层青蓝（群系会微调），不是发光的水面 */',
        '    vec3 wcol = tex * mix(vec3(0.26, 0.50, 0.92), vec3(0.16, 0.36, 0.78), wd) * faceK * amb * 1.00;',
        '    wcol = mix(wcol, wcol * 0.62 + vec3(0.02, 0.16, 0.24), topK * 0.55);',
        '    /* The old fat white streak looked fake: fine short highlights that flash only along the sun\'s reflection */',
        '    wcol += uSunCol * pow(sn, 90.0) * 0.025 * uSunPower * topK;',
        '    vec3 skyRefl = mix(uSkyCol * 0.70, vec3(0.24, 0.46, 0.78), 0.58) * (0.56 + 0.20 * uSunPower);',
        '    vec2 suv = gl_FragCoord.xy / uRes;',
        '    vec3 rcol = texture2D(uReflTex, suv).rgb;',
        '    wcol = mix(wcol, skyRefl, clamp(0.14 + fres * 0.62, 0.0, 0.66) * max(uRefl, 0.25));',
        '    wcol = mix(wcol, rcol, clamp(0.20 + fres * 0.75, 0.0, 0.88) * uRefl);',
        '    /* Top-surface sparkle: high-frequency glints, like the "sunlight on water" screenshot */',
        '    vec2 gc = floor(vP.xz * 24.0 + vec2(uTime * 1.4, uTime * 0.8));',
        '    float spark = step(0.93, hash21(gc)) * smoothstep(0.72, 0.99, sn);',
        '    wcol += uSunCol * spark * 0.08 * uSunPower * topK;',
        '    /* The sun path on the water: lay a band along the sun azimuth and break it into flickering shards with the ripples */',
        '    vec2 sdir = normalize(uSunDir.xz + vec2(1e-4, 1e-4));',
        '    vec2 fdir = normalize(vP.xz - uEye.xz + vec2(1e-4, 1e-4));',
        '    float road = pow(max(dot(sdir, fdir), 0.0), 16.0);',
        '    float wav = 0.5 + 0.5 * sin(vP.x * 2.7 + vP.z * 3.3 - uTime * 1.7);',
        '    float wav2 = 0.5 + 0.5 * sin(vP.x * 5.9 - vP.z * 4.1 + uTime * 2.3);',
        '    float flick = smoothstep(0.42, 0.95, wav * 0.65 + wav2 * 0.35);',
        '    float nearK = clamp(1.0 - (length(vP - uEye) - 4.0) / 70.0, 0.25, 1.0);',
        '    wcol += uSunCol * road * flick * nearK * 0.10 * uSunPower * topK;',
        '    vec3 Rv = reflect(-V, Nw);',
        '    float rg = pow(max(dot(Rv, uSunDir), 0.0), 60.0);',
        '    /* Narrow the reflection band and shatter it into short highlights with offset noise instead of one white ribbon */',
        '    float dash = 0.30 + 0.70 * hash21(floor(vec2(vP.x + vP.z, vP.x - vP.z) * 5.0) + floor(uTime * 2.5));',
        '    wcol += uSunCol * rg * dash * 0.22 * uSunPower * topK;',
        '    float shim = 0.5 + 0.5 * sin(vP.x * 2.1 + vP.z * 1.7 + uTime * 1.3);',
        '    wcol += uSunCol * pow(shim, 6.0) * 0.02 * uSunPower * topK;',
        '    col = wcol;',
        '    alpha = mix(0.80, 0.52, clamp(fres, 0.0, 1.0));',
        '  } else if (vFlag > 1.5) {',
        '    col = tex * 1.10 + uSunCol * uBloom * 0.30;',
        '  }',
        '  if (uMode > 2.5) { col = mix(col * 0.62, col * vec3(0.30, 0.58, 0.82) + vec3(0.01, 0.05, 0.09), 0.62); }',
        '  /* 原版的雾是线性的：0.6 倍视距外开始起雾，到视距尽头完全遮住，颜色就是地平线的天色。以前是指数雾并且最多只压到 58%，远处山脊会一直浮着，不像原版 */',
        '  float d = length(uEye - vP);',
        '  float fogFar = max(uFogFar, 8.0);',
        '  float fogNear = fogFar * 0.6;',
        '  float fogF = clamp((d - fogNear) / max(fogFar - fogNear, 0.001), 0.0, 1.0);',
        '  col = mix(col, uFogCol, fogF);',
        '  col *= uExposure;',
        '  /* 原版画面没有额外拉饱和和压对比：这里只留一点点饱和度修正，不然比游戏里艳一档 */',
        '  float lum = dot(col, vec3(0.299, 0.587, 0.114));',
        '  col = mix(vec3(lum), col, 1.08);',
        '  col *= vec3(1.0, 1.0, 1.0);',
        '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), alpha);',
        '}',
      ].join('\n'));

      /* 天空 (Sky) */
      const skyProg = program([
        'attribute vec2 aClip;',
        'varying vec2 vNdc;',
        'void main() { vNdc = aClip; gl_Position = vec4(aClip, 0.999, 1.0); }',
      ].join('\n'), [
        '#ifdef GL_FRAGMENT_PRECISION_HIGH',
        'precision highp float;',
        '#else',
        'precision mediump float;',
        '#endif',
        'uniform vec3 uEye, uSunDir, uSkyTop, uSkyHor, uSunCol, uFwd, uRight, uUp;',
        'uniform float uBloom, uCloudK, uFogK;',
        'uniform float uSunPower, uNight, uTime, uTan, uAspect;',
        'uniform vec3 uSkySun;',          /* 天球上的真实太阳方向 (real sun direction on the celestial sphere) */
        'uniform float uDisk;',           /* 0 不画天体 / 1 灵动视效 / 2 光线追踪 (0 none / 1 Vibrant Visuals / 2 ray tracing) */
        'varying vec2 vNdc;',
        'float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
        'float vnoise(vec2 p) {',
        '  vec2 i = floor(p), f = fract(p);',
        '  f = f * f * (3.0 - 2.0 * f);',
        '  float a = hash21(i), b = hash21(i + vec2(1.0, 0.0));',
        '  float c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));',
        '  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);',
        '}',
        'void main() {',
        '  vec3 dir = normalize(uFwd + uRight * (vNdc.x * uTan * uAspect) + uUp * (vNdc.y * uTan));',
        '  float hv = dir.y;',
        '  /* The background is a smooth vertical gradient with no hard edge near the horizon */',
        '  /* 原版天空：抬头看是一片平色，贴地平线那圈略亮，靠雾和水汽过渡到地面颜色 */',
        '  vec3 col = mix(uSkyHor, uSkyTop, smoothstep(-0.10, 0.86, hv));',
        '  /* 黄昏时天空不是整片一样亮：太阳那一侧暖亮，背后那半天要暗下去，不然整屏糊成白的 (Dusk is not uniformly bright: the sun side glows warm and the opposite half of the sky falls dark, otherwise the whole screen washes out) */',
        '  {',
        '    vec3 sflat = normalize(vec3(uSkySun.x, 0.0, uSkySun.z) + vec3(0.0001, 0.0, 0.0001));',
        '    float az = max(dot(normalize(vec3(dir.x, 0.0, dir.z) + vec3(0.0001, 0.0, 0.0001)), sflat), 0.0);',
        '    float duskW = (1.0 - uNight) * clamp(1.0 - abs(hv) * 2.2, 0.0, 1.0);',
        '    col *= mix(vec3(1.0), vec3(0.50, 0.55, 0.78), (1.0 - pow(az, 1.4)) * duskW * 0.55);',
        '  }',
        '  float sd = max(dot(dir, uSunDir), 0.0);',
        '  col += uSunCol * (pow(sd, 3000.0) * 6.0 + pow(sd, 20.0) * 0.22 + pow(sd, 4.0) * (0.05 + uBloom * 0.35)) * uSunPower;',
        '  col += uSunCol * pow(sd, 3.0) * uFogK * 0.05;',
        '  /* 太阳 / 月亮：挂在游戏刻算出来的真实天球位置上，两种高级模式各有自己的外观 (Sun and moon sit at the real celestial position derived from game ticks; each advanced mode has its own look) */',
        '  if (uDisk > 0.5) {',
        '    vec3 sd = normalize(uSkySun);',
        '    /* 用切平面上的归一化半径判定圆盘，别去比余弦：两个只差 1e-4 的余弦在中等精度下分不出来，圆盘会糊满整片天 (Test the disc with a normalised tangent-plane radius instead of comparing cosines: two cosines 1e-4 apart are indistinguishable at medium precision and the disc smears over the whole sky) */',
        '    vec3 sRight = cross(sd, vec3(0.0, 1.0, 0.0));',
        '    if (length(sRight) < 0.001) sRight = vec3(1.0, 0.0, 0.0);',
        '    sRight = normalize(sRight);',
        '    vec3 sUp = cross(sRight, sd);',
        '    float sunR = 0.0349;',
        '    vec2 sN = vec2(dot(dir, sRight), dot(dir, sUp)) / sunR;',
        '    float sD2 = dot(sN, sN);',
        '    float sunEdge = (uDisk > 1.5) ? 0.86 : 0.55;',
        '    float sunMask = (dot(dir, sd) > 0.0) ? (1.0 - smoothstep(sunEdge, 1.0, sD2)) : 0.0;',
        '    float sunUp = smoothstep(-0.10, 0.02, sd.y);',
        '    vec3 warm = mix(vec3(1.0, 0.47, 0.20), vec3(1.0, 0.98, 0.92), smoothstep(-0.02, 0.34, sd.y));',
        '    float lowK = mix(0.45, 1.0, smoothstep(-0.02, 0.32, sd.y));',
        '    /* 两档差别做在光晕上：灵动视效是大范围软光，光线追踪是一圈紧贴的亮边 (The two modes differ in the glow: the vibrant mode has a wide soft bloom, the ray-traced one a tight bright rim) */',
        '    float halo = (uDisk > 1.5)',
        '      ? (exp(-sD2 * 4.2) * 0.20 + exp(-sD2 * 0.30) * 0.055)',
        '      : (exp(-sD2 * 1.35) * 0.34 + exp(-sD2 * 0.10) * 0.16);',
        '    float rim = (uDisk > 1.5) ? (smoothstep(0.74, 0.94, sD2) * (1.0 - smoothstep(0.94, 1.0, sD2)) * 0.85) : 0.0;',
        '    col += warm * (sunMask * ((uDisk > 1.5) ? 2.2 : 1.7) + rim + halo) * sunUp * lowK;',
        '    /* 月亮永远在太阳正对面——这是游戏里那条真实关系，不是随手画一个 (The moon always sits exactly opposite the sun: the real in-game relationship, not an arbitrary placement) */',
        '    vec3 md = -sd;',
        '    vec3 mRight = cross(md, vec3(0.0, 1.0, 0.0));',
        '    if (length(mRight) < 0.001) mRight = vec3(1.0, 0.0, 0.0);',
        '    mRight = normalize(mRight);',
        '    vec3 mUp = cross(mRight, md);',
        '    float moonR = 0.0300;',
        '    vec2 mN = vec2(dot(dir, mRight), dot(dir, mUp)) / moonR;',
        '    float mD2 = dot(mN, mN);',
        '    if (dot(dir, md) > 0.0 && mD2 < 1.4) {',
        '      float moonEdge = (uDisk > 1.5) ? 0.90 : 0.58;',
        '      float moonMask = 1.0 - smoothstep(moonEdge, 1.0, mD2);',
        '      /* 太阳照在月亮球面上，背光那半边自然黑掉，月相是算出来的 (The sun lights the moon sphere and the far side goes dark by itself, so the phase is computed, not painted) */',
        '      vec3 nrm = normalize(mRight * mN.x + mUp * mN.y + md * sqrt(max(0.0, 1.0 - mD2)));',
        '      float lit = smoothstep(-0.04, 0.14, dot(nrm, sd));',
        '      float cr = vnoise(mN * 4.5 + 2.3) * 0.55 + vnoise(mN * 10.5 + 8.1) * 0.32;',
        '      /* 光线追踪那档把环形山对比拉高、边缘更利，灵动视效那档偏柔偏奶白 (The ray-traced mode pushes crater contrast up with a crisper edge; the vibrant mode stays soft and milky) */',
        '      vec3 moonCol = (uDisk > 1.5)',
        '        ? mix(vec3(0.42, 0.45, 0.52), vec3(1.02, 1.00, 0.96), clamp(cr * 1.35 - 0.06, 0.0, 1.0))',
        '        : mix(vec3(0.66, 0.68, 0.74), vec3(1.0, 0.99, 0.96), cr * 0.72 + 0.14);',
        '      float mUpK = smoothstep(-0.06, 0.03, md.y);',
        '      float mGlow = (uDisk > 1.5) ? (exp(-mD2 * 3.4) * 0.14) : (exp(-mD2 * 1.5) * 0.30);',
        '      col += (moonCol * moonMask * (0.30 + 1.05 * lit) + vec3(0.60, 0.68, 0.92) * mGlow) * mUpK;',
        '    }',
        '  }',
        '  if (hv > 0.30 && uCloudK > 0.02) {',
        '    /* Vanilla clouds are large blocks drifting slowly */',
        '    vec2 cp = dir.xz / max(hv, 0.30) * 0.62 + vec2(uTime * 0.010, uTime * 0.003);',
        '    vec2 cell = floor(cp), f = fract(cp);',
        '    float cover = step(mix(0.96, 0.34, uCloudK), hash21(cell));',
        '    float edge = smoothstep(0.06, 0.26, f.x) * smoothstep(0.94, 0.74, f.x) * smoothstep(0.06, 0.26, f.y) * smoothstep(0.94, 0.74, f.y);',
        '    float cl = cover * edge * smoothstep(0.30, 0.62, hv);',
        '    vec3 cloudCol = mix(vec3(1.04, 1.04, 1.02), vec3(0.50, 0.57, 0.78), uNight);',
        '    /* 夜里云不该跟白天一样亮，否则整片天糊成灰白 (At night clouds must not stay as bright as by day, otherwise the whole sky smears into grey) */',
        '    cloudCol *= max(0.10, 1.0 - 1.15 * uNight);',
        '    col = mix(col, cloudCol, cl * (0.85 - 0.72 * uNight));',
        '  }',
        '  if (uNight > 0.05) {',
        '    /* 星星只在抬头看得见的天空段画，贴着地平线那圈频率高、会糊成噪点 (Stars are only drawn where you actually look up; near the horizon the pattern gets too dense and smears into noise) */',
        '    float starBand = smoothstep(-0.02, 0.09, hv);',
        '    if (starBand > 0.01) {',
        '      /* 星空按方向切立方格再取到格心的距离画圆点。以前用 xz 平面投影，格子越靠地平线拉得越长，星星会变成一根根竖线 (Stars are small round dots inside a cube grid over the direction. The old xz-plane projection stretched cells near the horizon and turned stars into vertical dashes) */',
        '      vec3 sg = dir * 128.0;',
        '      vec3 sid = floor(sg);',
        '      vec3 sfg = fract(sg) - 0.5;',
        '      float h1 = hash21(vec2(sid.x + sid.z * 31.7, sid.y + sid.z * 17.3));',
        '      /* 距离按「到格心方向的夹角」算，屏幕边缘也不会被透视拉成长条 (Measure the distance as the angle to the cell-centre direction so perspective cannot stretch stars into dashes at the screen edge) */',
        '      float sang = 1.0 - dot(dir, normalize(sid + 0.5));',
        '      float st = step(0.9860, h1) * smoothstep(2.5e-6, 5.0e-7, sang);',
        '      col += vec3(0.86, 0.91, 1.0) * st * uNight * 1.25 * starBand;',
        '    }',
        '  }',
        '  gl_FragColor = vec4(col, 1.0);',
        '}',
      ].join('\n'));

      /* 阴影通道：把深度打包进 RGBA，WebGL1 也能用 (Shadow pass: pack depth into RGBA so WebGL1 works too) */
      const shadowProg = program([
        'attribute vec3 aPos;',
        'uniform mat4 uLightVP;',
        'void main() { gl_Position = uLightVP * vec4(aPos, 1.0); }',
      ].join('\n'), [
        'precision highp float;',
        'vec4 packD(float d) {',
        '  vec4 bit = vec4(1.0, 255.0, 65025.0, 16581375.0);',
        '  vec4 r = fract(d * bit);',
        '  r -= r.yzww * vec4(1.0 / 255.0, 1.0 / 255.0, 1.0 / 255.0, 0.0);',
        '  return r;',
        '}',
        'void main() { gl_FragColor = packD(gl_FragCoord.z); }',
      ].join('\n'));

      const locMain = {
        pos: gl.getAttribLocation(mainProg, 'aPos'),
        meta: gl.getAttribLocation(mainProg, 'aMeta'),
        corner: gl.getAttribLocation(mainProg, 'aCorner'),
        flag: gl.getAttribLocation(mainProg, 'aFlag'),
        mvp: gl.getUniformLocation(mainProg, 'uMVP'),
        lightVP: gl.getUniformLocation(mainProg, 'uLightVP'),
        tex: gl.getUniformLocation(mainProg, 'uTex'),
        shadow: gl.getUniformLocation(mainProg, 'uShadow'),
        sunDir: gl.getUniformLocation(mainProg, 'uSunDir'),
        sunCol: gl.getUniformLocation(mainProg, 'uSunCol'),
        skyCol: gl.getUniformLocation(mainProg, 'uSkyCol'),
        groundCol: gl.getUniformLocation(mainProg, 'uGroundCol'),
        eye: gl.getUniformLocation(mainProg, 'uEye'),
        fogCol: gl.getUniformLocation(mainProg, 'uFogCol'),
        sunPower: gl.getUniformLocation(mainProg, 'uSunPower'),
        amb: gl.getUniformLocation(mainProg, 'uAmb'),
        fogDen: gl.getUniformLocation(mainProg, 'uFogDen'),
        fogFar: gl.getUniformLocation(mainProg, 'uFogFar'),
        water: gl.getUniformLocation(mainProg, 'uWater'),
        refl: gl.getUniformLocation(mainProg, 'uRefl'),
        reflTex: gl.getUniformLocation(mainProg, 'uReflTex'),
        res: gl.getUniformLocation(mainProg, 'uRes'),
        isRefl: gl.getUniformLocation(mainProg, 'uIsRefl'),
        bloomM: gl.getUniformLocation(mainProg, 'uBloom'),
        fogK: gl.getUniformLocation(mainProg, 'uFogK'),
        exposure: gl.getUniformLocation(mainProg, 'uExposure'),
        time: gl.getUniformLocation(mainProg, 'uTime'),
        soft: gl.getUniformLocation(mainProg, 'uSoft'),
        night: gl.getUniformLocation(mainProg, 'uNight'),
        shadowMin: gl.getUniformLocation(mainProg, 'uShadowMin'),
        mode: gl.getUniformLocation(mainProg, 'uMode'),
      };
      const locSky = {
        clip: gl.getAttribLocation(skyProg, 'aClip'),
        fwd: gl.getUniformLocation(skyProg, 'uFwd'),
        right: gl.getUniformLocation(skyProg, 'uRight'),
        up: gl.getUniformLocation(skyProg, 'uUp'),
        tan: gl.getUniformLocation(skyProg, 'uTan'),
        aspect: gl.getUniformLocation(skyProg, 'uAspect'),
        eye: gl.getUniformLocation(skyProg, 'uEye'),
        sunDir: gl.getUniformLocation(skyProg, 'uSunDir'),
        skySun: gl.getUniformLocation(skyProg, 'uSkySun'),
        disk: gl.getUniformLocation(skyProg, 'uDisk'),
        top: gl.getUniformLocation(skyProg, 'uSkyTop'),
        hor: gl.getUniformLocation(skyProg, 'uSkyHor'),
        sunCol: gl.getUniformLocation(skyProg, 'uSunCol'),
        sunPower: gl.getUniformLocation(skyProg, 'uSunPower'),
        night: gl.getUniformLocation(skyProg, 'uNight'),
        time: gl.getUniformLocation(skyProg, 'uTime'),
        bloomM: gl.getUniformLocation(skyProg, 'uBloom'),
        cloudK: gl.getUniformLocation(skyProg, 'uCloudK'),
        fogK: gl.getUniformLocation(skyProg, 'uFogK'),
      };
      const locShadow = {
        pos: gl.getAttribLocation(shadowProg, 'aPos'),
        lightVP: gl.getUniformLocation(shadowProg, 'uLightVP'),
      };

      const clipBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, clipBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

      /* 阴影贴图边长是画质档位里最吃性能的一项，所以做成可换的（512 / 1024 / 2048） (Shadow map size is the most expensive item in the quality tier, so it is configurable (512 / 1024 / 2048)) */
      buildShadow = function (px) {
        shadowSize = Math.max(256, Math.min(4096, px | 0));
        if (shadowTex) gl.deleteTexture(shadowTex);
        if (shadowDepth) gl.deleteRenderbuffer(shadowDepth);
        if (shadowFbo) gl.deleteFramebuffer(shadowFbo);
        shadowTex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, shadowTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, shadowSize, shadowSize, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        shadowDepth = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, shadowDepth);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, shadowSize, shadowSize);
        shadowFbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, shadowTex, 0);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, shadowDepth);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        shadowSig = null;      /* 尺寸变了，上一张阴影图作废 (Size changed, so the previous shadow map is invalid) */
      };
      /* 灵迹是懒创建的：之前档位设的阴影边长要在这里补上，别又按 1024 建一遍 (LumenTrail is created lazily: apply the shadow map size chosen by the tier here instead of building another 1024) */
      buildShadow((state && state.perf && state.perf.shadow) || 1024);
      /* 水面倒影：把场景按水面镜像再画一遍，存进这张贴图 (Water reflection: draw the scene again mirrored about the water plane into this texture) */
      const reflTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, reflTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const reflRb = gl.createRenderbuffer();
      const reflFbo = gl.createFramebuffer();
      let reflW = 0, reflH = 0;
      function ensureRefl(w, h) {
        if (w === reflW && h === reflH) return;
        reflW = w; reflH = h;
        gl.bindTexture(gl.TEXTURE_2D, reflTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindRenderbuffer(gl.RENDERBUFFER, reflRb);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
        gl.bindFramebuffer(gl.FRAMEBUFFER, reflFbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, reflTex, 0);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, reflRb);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }


      function ortho(l, r, b, t, n, f) {
        return new Float32Array([
          2 / (r - l), 0, 0, 0,
          0, 2 / (t - b), 0, 0,
          0, 0, -2 / (f - n), 0,
          -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1,
        ]);
      }
      function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
      function cross3(a, b) {
        return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      }
      function norm3(v) {
        const l = Math.hypot(v[0], v[1], v[2]) || 1;
        return [v[0] / l, v[1] / l, v[2] / l];
      }

      function invert4(m) {
        const a = m, o = new Float32Array(16);
        const b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4];
        const b02 = a[0] * a[7] - a[3] * a[4], b03 = a[1] * a[6] - a[2] * a[5];
        const b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6];
        const b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12];
        const b08 = a[8] * a[15] - a[11] * a[12], b09 = a[9] * a[14] - a[10] * a[13];
        const b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
        let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
        if (!det) return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
        det = 1 / det;
        o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * det;
        o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * det;
        o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * det;
        o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * det;
        o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * det;
        o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * det;
        o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * det;
        o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * det;
        o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * det;
        o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * det;
        o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * det;
        o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * det;
        o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * det;
        o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * det;
        o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * det;
        o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * det;
        return o;
      }

      const c1 = [0, 0, 0], c2 = [0, 0, 0], c3 = [0, 0, 0];
      function mix3(out, a, b, k) {
        out[0] = a[0] + (b[0] - a[0]) * k;
        out[1] = a[1] + (b[1] - a[1]) * k;
        out[2] = a[2] + (b[2] - a[2]) * k;
        return out;
      }

      /* 一天里的天色：白天 / 日出日落 / 夜 (Time of day: day / sunrise and sunset / night) */
      /* 安卓端：三个 dex 里的 classes3.dex 装着 LumenEngine（Java 写的光照计算）， (Android: classes3.dex among the three dex files holds LumenEngine (lighting computed in Java),)
       * 通过原生桥 McExt.lumenLight 拿一帧结果。拿不到就返回 null，走下面 JS 那份同规则实现。（* reached through the native bridge McExt.lumenLight for one frame's result. When unavailable it returns null and the JS implementation below is used.） */
      let javaCache = { key: '', val: null };
      /* 桌面端：主进程拿 lumen.jar 起个小进程算光，异步回来，先到先用 (Desktop: the main process starts a small lumen.jar process to compute lighting, asynchronously, first come first served) */
      let deskLight = { key: '', val: null };
      const deskPending = {};
      function askDesktop(p) {
        try {
          const d = root.McDesktop;
          if (!d || typeof d.lumenLight !== 'function') return;
          const key = (p.preset || 'vv') + '@' + (Math.round((p.time || 0) * 100) / 100);
          if (deskPending[key] || deskLight.key === key) return;
          deskPending[key] = true;
          Promise.resolve(d.lumenLight(p.preset || 'vv', p.time || 0)).then(function (txt) {
            delete deskPending[key];
            if (!txt) return;
            try {
              deskLight = { key: key, val: JSON.parse(txt) };
              if (typeof root.__mcLumenJava === 'function') root.__mcLumenJava();
            } catch (e) { }
          }, function () { delete deskPending[key]; });
        } catch (e) { }
      }

      function javaSun(p) {
        try {
          const key = (p.preset || 'vv') + '@' + (Math.round((p.time || 0) * 100) / 100);
          askDesktop(p);
          if (deskLight.key === key && deskLight.val) return deskLight.val;
          const ext = root.McExt;
          if (!ext || typeof ext.lumenLight !== 'function') return null;
          if (javaCache.key === key) return javaCache.val;
          const txt = ext.lumenLight(p.preset || 'vv', p.time || 0);
          let val = null;
          if (txt) {
            const j = JSON.parse(txt);
            if (j && j.dir && j.color) val = j;
          }
          javaCache = { key: key, val: val };
          return val;
        } catch (e) {
          return null;
        }
      }

      /* 游戏刻 → 一天里的钟点：刻 0 是早上 6:00（日出），6000 正午，12000 日落，18000 午夜 (Game ticks -> clock time: tick 0 is 06:00 sunrise, 6000 noon, 12000 sunset, 18000 midnight)
         灵迹原来按 0~24 小时算，这里统一换算，别的调用方不用改 (LumenTrail used to work in hours 0-24, so convert here and leave other callers untouched) */
      function ticksToHour(p) {
        if (p && p.ticks != null) {
          const t = ((p.ticks % 24000) + 24000) % 24000;
          return (t / 1000 + 6) % 24;
        }
        return p && p.time != null ? p.time : 9.5;
      }

      /* 天体在天球上的真实方向（不是打光用的方向）：刻 0 从东边升起，6000 正头顶，12000 落到西边 (The real celestial direction (not the light direction): rises in the east at tick 0, overhead at 6000, sets west at 12000) */
      function skyDirOf(hour) {
        const ang = hour / 24 * Math.PI * 2 - Math.PI / 2;
        let d = [Math.cos(ang), Math.sin(ang), 0.28];
        const l = Math.hypot(d[0], d[1], d[2]) || 1;
        return [d[0] / l, d[1] / l, d[2] / l];
      }

      function sunAndSky(p0) {
        const hour0 = ticksToHour(p0);
        const p = (hour0 === p0.time) ? p0 : Object.assign({}, p0, { time: hour0 });
        const skySun = skyDirOf(hour0);
        const jv = javaSun(p);
        if (jv) {
          /* Java 算的方向/光色/强度/天色直接拿来用； (The direction / light colour / intensity / sky colour computed in Java are used directly;)
           * 导入光影改过的曝光、雾、水面反射率这些「口味参数」还是本地的（* "taste" parameters imported from shaders (exposure, fog, water reflectance) stay local） */
          const presets = { vv: 0.95, rt: 1.18 };
          const base = presets[p.preset] || 0.95;
          const k = (p.sunPower != null ? p.sunPower : base) / base;
          return {
            dir: jv.dir, col: jv.color, power: jv.power * k,
            skyTop: jv.skyTop, skyHor: jv.skyHor,
            skyAmb: mix3([0, 0, 0], jv.skyHor, jv.skyTop, 0.5),
            amb: jv.ambient,
            groundAmb: [jv.skyTop[0] * 0.35 + 0.06, jv.skyTop[1] * 0.33 + 0.05, jv.skyTop[2] * 0.30 + 0.04],
            night: jv.night,
            skySun: skySun, elev0: skySun[1],
            fromJava: true,
          };
        }
        const hour = p.time;
        const ang = hour / 24 * Math.PI * 2 - Math.PI / 2;
        const dx = Math.cos(ang), dy = Math.sin(ang);
        let dir = [dx * 0.92, dy, 0.42];
        const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
        dir = [dir[0] / len, dir[1] / len, dir[2] / len];
        const elev = dir[1];
        const dayK = Math.max(0, Math.min(1, (elev + 0.16) / 0.44));
        const nightK = Math.max(0, Math.min(1, (-elev - 0.14) / 0.30));

        /* 原版的白天天色就是 #78A7FF 那一片，天顶和地平线几乎一样，不再是一块往下渐深的蓝 */
        const dayTop = [0.47, 0.655, 1.00], dayHor = [0.55, 0.72, 1.00];
        const duskTop = [0.11, 0.13, 0.31], duskHor = [1.00, 0.58, 0.28];
        const nightTop = [0.015, 0.020, 0.045], nightHor = [0.030, 0.040, 0.080];

        let top = mix3([0, 0, 0], duskTop, dayTop, dayK);
        let hor = mix3([0, 0, 0], duskHor, dayHor, dayK);
        /* 这里原来算完没接住，夜色一直没生效，天黑了天空还是黄昏的粉色 (This used to compute and throw the result away, so night colours never applied and the sky stayed dusk pink after dark) */
        top = mix3(top, top, nightTop, nightK);
        hor = mix3(hor, hor, nightHor, nightK);

        const sunDay = [1.0, 0.97, 0.90], sunDusk = [1.0, 0.52, 0.22];
        const sunCol = mix3([0, 0, 0], sunDusk, sunDay, dayK);
        /* 黄昏时太阳已经落到地平线下，但地面不该直接黑掉： (At dusk the sun is below the horizon, but the ground should not go black immediately:)
         * 把光抬到贴地平线的角度继续照，才有那种长影子的暖光（* keep the light at a horizon-grazing angle so the warm long-shadow look appears） */
        const twilight = nightK < 0.6;
        const gx = dir[0], gz = dir[2], gl = Math.hypot(gx, gz) || 1;
        const graze = [gx / gl * 0.998, 0.075, gz / gl * 0.998];
        const gl2 = Math.hypot(graze[0], graze[1], graze[2]) || 1;
        const lowSun = [graze[0] / gl2, graze[1] / gl2, graze[2] / gl2];
        const lightDir = elev > 0.09 ? dir : (twilight ? lowSun : [-dir[0], -dir[1], -dir[2]]);
        const power = elev > 0.09
          ? Math.pow(elev, 0.55) * p.sunPower
          : (twilight ? (0.42 + 0.30 * dayK) * p.sunPower : 0.30 * p.sunPower);
        const lightCol = elev > 0.02 ? sunCol : (twilight ? [1.0, 0.46, 0.24] : [0.42, 0.52, 0.95]);

        return {
          dir: lightDir, col: lightCol, power: power,
          skyTop: top, skyHor: hor,
          skyAmb: mix3([0, 0, 0], hor, top, 0.5),
          /* 天黑了也留一点底光，不然整块地看不见 (Leave a little ambient light at night, otherwise the ground is invisible) */
          amb: (p.ambient != null ? p.ambient : 0.45) * (0.62 + 0.38 * dayK) + 0.20 * (1 - dayK),
          groundAmb: [top[0] * 0.35 + 0.06, top[1] * 0.33 + 0.05, top[2] * 0.30 + 0.04],
          night: nightK,
          skySun: skySun, elev0: skySun[1],
        };
      }

      let reflTick = 0;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const fbOk = (function () {
        gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
        const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return st === gl.FRAMEBUFFER_COMPLETE;
      })();
      lumenSun = sunAndSky;

      return {
        shadowTex: function () { return shadowTex; },
        fbOk: function () { return fbOk; },
        draw: function (mvp, eye, st) {
          const p = st.engine || {};
          /* 图形设置项 → 引擎参数（跟游戏里那几个下拉框一一对应） (Graphics settings -> engine parameters (one-to-one with the in-game dropdowns)) */
          const pick = function (v, arr, dflt) {
            if (typeof v !== 'number') return dflt;
            return arr[Math.max(0, Math.min(arr.length - 1, Math.round(v)))];
          };
          const softQ = [0.0026, 0.0015, 0.0008, 0.0005];
          const reflQ = [0.0, 0.32, 0.58, 0.80, 1.0];
          const fogQ = [0.0, 0.30, 0.62, 0.95, 1.35];
          const cloudQ = [0.0, 0.45, 0.72, 1.0, 1.18];
          const soft = pick(p.shadowQ, softQ, p.shadowSoft != null ? p.shadowSoft : 0.0016);
          const refl = pick(p.reflQ, reflQ, p.waterRefl != null ? p.waterRefl : 0.6);
          const fogK = pick(p.fogQ, fogQ, 1);
          const cloudK = pick(p.cloudQ, cloudQ, 1);
          const bloom = (p.bloom != null ? Math.max(0, Math.min(100, p.bloom)) : 35) / 100;
          const rtK = (p.preset === 'rt' && p.rtDist) ? Math.max(0.55, Math.min(1.5, 12 / p.rtDist)) : 1;
          const fogDen = (p.fog != null ? p.fog : 0.0011) * fogK * rtK;
          /* 原版的雾按「视距」定：0.6 视距外起雾、到视距尽头全遮。这里视距 = 相机到体积中心的距离 + 体积半径，
             镜头远近一变雾跟着变；雾浓的预设收得更近 */
          const fogSceneR = Math.max(st.volume ? st.volume.w : 64, st.volume ? st.volume.d : 64, st.volume ? st.volume.h : 64) * 0.62;
          const fogCamD = (typeof st.dist === 'number' ? st.dist : fogSceneR * 1.9);
          const fogScale = Math.max(0.65, Math.min(1.30, Math.sqrt(fogDen / 0.0002)));
          const fogFar = (fogCamD + fogSceneR) * 1.12 * fogScale;
          const sun = sunAndSky(p);
          const clock = (root.performance ? performance.now() : Date.now()) / 1000;
          p.clock = clock;

          /* 1) 阴影：从太阳方向正交投影整个体积 (1) Shadows: orthographic projection of the whole volume from the sun's direction) */
          /* 阴影相机只框住「现在要看的这一层」，不然整座 384 高全塞进去太糊 (The shadow camera frames only the layer being viewed, otherwise all 384 blocks squeezed in become mush) */
          const sy = Math.abs((st.yMax || 0) - (st.yMin || 0)) + 10;
          const R = Math.max(st.volume ? st.volume.w : 64, st.volume ? st.volume.d : 64, sy) * 0.72;
          const vy = st.volume ? st.volume.yMin : 0;
          const c = [
            st.volume ? st.volume.w / 2 : 32,
            ((st.yMin - vy) + (st.yMax - vy)) / 2,
            st.volume ? st.volume.d / 2 : 32,
          ];
          const upv = Math.abs(sun.dir[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0];
          const lightEye = [c[0] + sun.dir[0] * R * 2.2, c[1] + sun.dir[1] * R * 2.2, c[2] + sun.dir[2] * R * 2.2];
          const lightView = lookAt(lightEye, c, upv);
          const lightProj = ortho(-R, R, -R, R, 0.5, R * 5.5);
          const lightVP = multiply(lightProj, lightView);

          /* 阴影贴图只跟「太阳方向 + 体积范围」有关，跟镜头转不转没关系。 (The shadow map depends only on the sun direction and volume extent, not on whether the camera turns.)
             算一个签名，没变就直接复用上一张 —— 低端机上这是最省的一刀。（Compute a signature and reuse the previous map when unchanged -- the biggest saving on low-end devices.） */
          let sig = '';
          for (let i = 0; i < 16; i++) sig += (Math.round(lightVP[i] * 1000) / 1000) + ',';
          sig += '|' + st.count + '|' + (st.yMin || 0) + '|' + (st.yMax || 0);
          const needShadow = sig !== shadowSig;
          if (needShadow) {
          shadowSig = sig;
          gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
          gl.viewport(0, 0, shadowSize, shadowSize);
          gl.clearColor(1, 1, 1, 1);
          gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
          gl.enable(gl.DEPTH_TEST);
          gl.useProgram(shadowProg);
          /* 阴影图要把所有朝向的面都画进去：之前只画背面，太阳照到的那一面被剔掉， (The shadow map must include faces of every orientation: it used to draw back faces only, culling the sunlit side,)
             深度全是更低的面，结果整块地判成“有光”，一点影子都没有（with a lower face everywhere in that depth map the whole ground counted as lit and cast no shadow at all） */
          gl.disable(gl.CULL_FACE);
          gl.enable(gl.POLYGON_OFFSET_FILL);
          gl.polygonOffset(1.6, 3.0);
          gl.uniformMatrix4fv(locShadow.lightVP, false, lightVP);
          gl.bindBuffer(gl.ARRAY_BUFFER, bufPos);
          gl.enableVertexAttribArray(locShadow.pos);
          gl.vertexAttribPointer(locShadow.pos, 3, gl.FLOAT, false, 0, 0);
          gl.drawArrays(gl.TRIANGLES, 0, st.count);
          gl.disable(gl.POLYGON_OFFSET_FILL);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          }

          /* 天空单独抽出来，倒影那遍也要画一次 (The sky is extracted separately and also drawn in the reflection pass) */
          function paintSky() {
          gl.viewport(0, 0, canvas.width, canvas.height);
          gl.disable(gl.DEPTH_TEST);
          gl.depthMask(false);
          gl.useProgram(skyProg);
          const fwd = norm3(sub3(st.target, eye));
          const right = norm3(cross3(fwd, [0, 1, 0]));
          const upv2 = cross3(right, fwd);
          gl.uniform3fv(locSky.fwd, fwd);
          gl.uniform3fv(locSky.right, right);
          gl.uniform3fv(locSky.up, upv2);
          gl.uniform1f(locSky.tan, Math.tan(0.72 / 2));
          gl.uniform1f(locSky.aspect, canvas.width / Math.max(1, canvas.height));
          gl.uniform3fv(locSky.eye, eye);
          /* 开着天体时，天空里的光晕要跟着天体本身走，不能跟着「打光方向」走（黄昏时打光方向是被抬到地平线的假方向，会多出第二个太阳） (With celestial bodies on, the sky glow must follow the body itself, not the light direction (at dusk the light direction is a fake raised to the horizon, which would draw a second sun)) */
          const diskK = (p.disk != null ? p.disk : 0) * (p.preset === 'off' ? 0 : 1);
          /* 太阳在地平线下面时，画面上那个天体是月亮（永远在太阳正对面） (When the sun is below the horizon the body in view is the moon, which always sits opposite the sun) */
          const moonBody = !!(sun.skySun && sun.skySun[1] <= -0.02);
          const cdir = sun.skySun
            ? (moonBody ? [-sun.skySun[0], -sun.skySun[1], -sun.skySun[2]] : sun.skySun)
            : sun.dir;
          gl.uniform3fv(locSky.sunDir, diskK > 0.5 ? cdir : sun.dir);
          gl.uniform3fv(locSky.skySun, sun.skySun || sun.dir);
          gl.uniform1f(locSky.disk, diskK);
          /* 天色强度的「口味」参数：种子页可以整体压暗一点，不影响区块查看器 (A taste parameter for sky brightness: the seed page can dim the whole sky without touching the chunk viewer) */
          const skyDim = p.skyDim != null ? p.skyDim : 1;
          gl.uniform3fv(locSky.top, [sun.skyTop[0] * skyDim, sun.skyTop[1] * skyDim, sun.skyTop[2] * skyDim]);
          gl.uniform3fv(locSky.hor, [sun.skyHor[0] * skyDim, sun.skyHor[1] * skyDim, sun.skyHor[2] * skyDim]);
          gl.uniform3fv(locSky.sunCol, (diskK > 0.5 && moonBody)
            /* 月光是冷的：那圈光晕换成月光色，不然月亮被渲染成一盏暖黄灯 (Moonlight is cool: give that glow a moonlight tint, otherwise the moon ends up looking like a warm yellow lamp) */
            ? [0.30, 0.36, 0.55]
            : sun.col);
          gl.uniform1f(locSky.sunPower, sun.power);
          gl.uniform1f(locSky.night, sun.night);
          gl.uniform1f(locSky.time, clock);
          gl.uniform1f(locSky.bloomM, bloom);
          gl.uniform1f(locSky.cloudK, cloudK);
          gl.uniform1f(locSky.fogK, fogK);
          gl.bindBuffer(gl.ARRAY_BUFFER, clipBuf);
          gl.enableVertexAttribArray(locSky.clip);
          gl.vertexAttribPointer(locSky.clip, 2, gl.FLOAT, false, 0, 0);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          gl.depthMask(true);
          gl.enable(gl.DEPTH_TEST);

          }
          paintSky();

          /* 3) 主体 (3) Main body) */
          gl.useProgram(mainProg);
          gl.uniformMatrix4fv(locMain.mvp, false, mvp);
          gl.uniformMatrix4fv(locMain.lightVP, false, lightVP);
          gl.uniform3fv(locMain.sunDir, sun.dir);
          gl.uniform3fv(locMain.sunCol, sun.col);
          gl.uniform3fv(locMain.skyCol, sun.skyAmb);
          gl.uniform3fv(locMain.groundCol, sun.groundAmb);
          gl.uniform3fv(locMain.eye, eye);
          gl.uniform3fv(locMain.fogCol, [
            sun.skyHor[0] * 0.85, sun.skyHor[1] * 0.88, sun.skyHor[2] * 0.95,
          ]);
          gl.uniform1f(locMain.sunPower, sun.power);
          gl.uniform1f(locMain.amb, sun.amb);
          gl.uniform1f(locMain.fogDen, fogDen);
          if (locMain.fogFar) gl.uniform1f(locMain.fogFar, fogFar);
          gl.uniform1f(locMain.refl, refl);
          gl.uniform1f(locMain.bloomM, bloom);
          gl.uniform1f(locMain.fogK, fogK);
          gl.uniform1f(locMain.water, refl);
          gl.uniform1f(locMain.exposure, p.exposure != null ? p.exposure : 1.0);
          gl.uniform1f(locMain.time, clock);
          gl.uniform1f(locMain.soft, soft);
          gl.uniform1f(locMain.night, sun.night);
          gl.uniform2f(locMain.res, canvas.width, canvas.height);
          gl.uniform1f(locMain.isRefl, 0.0);
          gl.uniform1f(locMain.shadowMin, p.shadowMin != null ? p.shadowMin : 0.62);

          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.uniform1i(locMain.tex, 0);
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D, shadowTex);
          gl.uniform1i(locMain.shadow, 1);
          gl.activeTexture(gl.TEXTURE2);
          gl.bindTexture(gl.TEXTURE_2D, reflTex);
          gl.uniform1i(locMain.reflTex, 2);
          gl.activeTexture(gl.TEXTURE0);

          gl.bindBuffer(gl.ARRAY_BUFFER, bufPos);
          gl.enableVertexAttribArray(locMain.pos);
          gl.vertexAttribPointer(locMain.pos, 3, gl.FLOAT, false, 0, 0);
          gl.bindBuffer(gl.ARRAY_BUFFER, bufMeta);
          gl.enableVertexAttribArray(locMain.meta);
          gl.vertexAttribPointer(locMain.meta, 3, gl.UNSIGNED_SHORT, false, 0, 0);
          gl.bindBuffer(gl.ARRAY_BUFFER, bufCorner);
          gl.enableVertexAttribArray(locMain.corner);
          gl.vertexAttribPointer(locMain.corner, 1, gl.UNSIGNED_BYTE, false, 0, 0);
          gl.bindBuffer(gl.ARRAY_BUFFER, bufFlag);
          gl.enableVertexAttribArray(locMain.flag);
          gl.vertexAttribPointer(locMain.flag, 1, gl.UNSIGNED_BYTE, false, 0, 0);

          gl.uniform1f(locMain.mode, 0.0);
          gl.disable(gl.BLEND);
          gl.enable(gl.DEPTH_TEST);
          gl.depthMask(true);
          gl.drawArrays(gl.TRIANGLES, 0, st.count);

          /* 3.5) 水面：先刷模板，把镜像地形画进水面区域，再半透明盖水 → 水里能看见树和地形 (3.5) Water: fill the stencil first, draw the mirrored terrain into the water area, then layer translucent water -> trees and terrain show through) */
          if (st.waterY != null) {
            const wy = st.waterY;
            gl.enable(gl.STENCIL_TEST);
            gl.stencilMask(0xFF);
            gl.clearStencil(0);
            gl.clear(gl.STENCIL_BUFFER_BIT);
            gl.colorMask(false, false, false, false);
            gl.depthMask(false);
            gl.enable(gl.DEPTH_TEST);
            gl.depthFunc(gl.LEQUAL);
            gl.stencilFunc(gl.ALWAYS, 1, 0xFF);
            gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
            gl.uniform1f(locMain.mode, 2.0);
            if (st.waterCount > 0) {
              gl.bindBuffer(gl.ARRAY_BUFFER, bufWPos);
              gl.vertexAttribPointer(locMain.pos, 3, gl.FLOAT, false, 0, 0);
              gl.bindBuffer(gl.ARRAY_BUFFER, bufWMeta);
              gl.vertexAttribPointer(locMain.meta, 3, gl.UNSIGNED_SHORT, false, 0, 0);
              gl.bindBuffer(gl.ARRAY_BUFFER, bufWCorner);
              gl.vertexAttribPointer(locMain.corner, 1, gl.UNSIGNED_BYTE, false, 0, 0);
              gl.bindBuffer(gl.ARRAY_BUFFER, bufWFlag);
              gl.vertexAttribPointer(locMain.flag, 1, gl.UNSIGNED_BYTE, false, 0, 0);
              gl.drawArrays(gl.TRIANGLES, 0, st.waterCount);
              /* 画完把主体缓冲接回来 (Restore the main buffer afterwards) */
              gl.bindBuffer(gl.ARRAY_BUFFER, bufPos);
              gl.vertexAttribPointer(locMain.pos, 3, gl.FLOAT, false, 0, 0);
              gl.bindBuffer(gl.ARRAY_BUFFER, bufMeta);
              gl.vertexAttribPointer(locMain.meta, 3, gl.UNSIGNED_SHORT, false, 0, 0);
              gl.bindBuffer(gl.ARRAY_BUFFER, bufCorner);
              gl.vertexAttribPointer(locMain.corner, 1, gl.UNSIGNED_BYTE, false, 0, 0);
              gl.bindBuffer(gl.ARRAY_BUFFER, bufFlag);
              gl.vertexAttribPointer(locMain.flag, 1, gl.UNSIGNED_BYTE, false, 0, 0);
            } else {
              gl.drawArrays(gl.TRIANGLES, 0, st.count);
            }

            gl.colorMask(true, true, true, true);
            gl.disable(gl.DEPTH_TEST);
            /* 低配时倒影不必每帧重画：水面糊一点看不出来，省一半像素 (On low tiers the reflection need not be redrawn every frame: a slightly blurry water surface is unnoticeable and saves half the pixels) */
            const reflEvery = (st.perf && st.perf.reflEvery != null) ? st.perf.reflEvery : 1;
            const doRefl = reflEvery > 0 && (reflTick++ % reflEvery) === 0;
            if (doRefl) {
            gl.stencilFunc(gl.EQUAL, 1, 0xFF);
            gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
            gl.uniform1f(locMain.mode, 3.0);
            const eyeM = [eye[0], 2 * wy - eye[1], eye[2]];
            const tgtM = [st.target[0], 2 * wy - st.target[1], st.target[2]];
            const viewM = lookAt(eyeM, tgtM, [0, -1, 0]);
            gl.uniformMatrix4fv(locMain.mvp, false, multiply(st.proj, viewM));
            gl.drawArrays(gl.TRIANGLES, 0, st.count);
            }   /* 不重画也没事：上一帧的倒影还在贴图上 (Not redrawing is fine too: the previous frame's reflection is still in the texture) */

            gl.uniformMatrix4fv(locMain.mvp, false, mvp);
            gl.disable(gl.STENCIL_TEST);
            gl.enable(gl.DEPTH_TEST);
            gl.depthFunc(gl.LEQUAL);
            gl.uniform1f(locMain.mode, 1.0);
            gl.drawArrays(gl.TRIANGLES, 0, st.count);
            gl.disable(gl.BLEND);
            gl.depthMask(true);
          }
          return true;
        },
      };
    }

    /* 依方块名标出「水」和「会发光的」——引擎靠这个给水面和岩浆单独算 (Mark "water" and "glowing" by block name -- the engine uses these to treat water and lava separately) */
    const FLAG_CACHE = new Map();
    function flagFor(name) {
      const k = String(name || '');
      if (FLAG_CACHE.has(k)) return FLAG_CACHE.get(k);
      const id = k.replace(/^minecraft:/, '').toLowerCase();
      let v = 0;
      if (/^(water|flowing_water|bubble_column)$/.test(id) || /^water$/.test(id)) v = 1;
      else if (/lava|magma|glowstone|sea_lantern|shroomlight|froglight|redstone_lamp|torch|fire|soul_fire|campfire/.test(id)) v = 2;
      FLAG_CACHE.set(k, v);
      return v;
    }

    /* 图集与「方块名 → tile 编号」 (Atlas plus "block name -> tile index") */
    const atlasPixels = new Uint8Array(ATLAS * TILE * ATLAS * TILE * 4);
    const tileMap = new Map();
    let nextTile = 0;

    function tileOf(name, face) {
      if (!name) return 0;
      const key = String(name) + '|' + (face === 2 || face === 3 ? face : 0);
      if (tileMap.has(key)) return tileMap.get(key);
      if (nextTile >= 256) return 1;
      const id = nextTile++;
      paintTile(atlasPixels, id % ATLAS, Math.floor(id / ATLAS), name, face);
      tileMap.set(key, id);
      atlasDirty = true;   /* 新画的图块还没上 GPU，不标脏就会一直是陈旧的图集 (A freshly painted tile is not on the GPU yet; without marking the atlas dirty it keeps sampling the stale one) */
      return id;
    }

    const tex = gl.createTexture();
    function uploadAtlas() {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ATLAS * TILE, ATLAS * TILE, 0, gl.RGBA, gl.UNSIGNED_BYTE, atlasPixels);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      atlasDirty = false;
    }
    let atlasDirty = true;

    const bufPos = gl.createBuffer();
    const bufMeta = gl.createBuffer();
    const bufCorner = gl.createBuffer();
    const bufFlag = gl.createBuffer();      /* 灵迹引擎用：0 普通 / 1 水面 / 2 自发光 (Used by the LumenTrail engine: 0 normal / 1 water / 2 emissive) */
    /* 单独一份「水面顶面」几何：倒影的模板遮罩只画这一小撮， (A separate "water top face" geometry: the reflection stencil mask draws only this small set,)
       不用把几万个面再走一遍顶点管线（avoids pushing tens of thousands of faces through the vertex pipeline again） */
    const bufWPos = gl.createBuffer();
    const bufWMeta = gl.createBuffer();
    const bufWCorner = gl.createBuffer();
    const bufWFlag = gl.createBuffer();
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);   /* 面已经做过剔除，双面都画更保险 (faces are already culled, drawing both sides is safer) */
    /* 纹理坐标是自上而下的，翻一下 V 让图块正着贴 (Texture coordinates run top-down, so flip V to place the tile upright) */
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);

    const state = {
      engine: null,                /* 灵迹引擎参数（见 LumenTrail 预设） (LumenTrail engine parameters (see the LumenTrail presets)) */
      grid: 16, cell: 16,          /* 程序化图集：16×16 格，每格 16px (Procedural atlas: 16x16 cells, 16px each) */
      external: null,              /* 材质包图集：{ tiles: Map(name->{up,down,side}) } (Resource pack atlas: { tiles: Map(name->{up,down,side}) }) */
      atlasCanvas: null,           /* 材质包拼好的那张 canvas（原生渲染要读像素） (The canvas the resource pack atlas was stitched into (native rendering reads its pixels)) */
      volume: null,
      yMin: null, yMax: null,
      brightness: 0.62,
      yaw: -0.62, pitch: 0.52, dist: 90,
      target: [0, 0, 0],
      origin: [0, 0, 0],
      count: 0, faces: 0,
      lastMs: 0,
      /* 自适应画质：reflEvery=2 表示倒影两帧画一次（低配时开） (Adaptive quality: reflEvery=2 means the reflection is drawn every other frame (on for low tiers)) */
      perf: { reflEvery: 1, resAuto: null, resUser: null, shadowEvery: 1, res: 1, prCap: 2, shadow: 1024 },
    };

    function setVolume(volume) {
      state.volume = volume;
      const cx = volume.w / 2, cz = volume.d / 2, cy = volume.h / 2;
      state.origin = [cx, cy, cz];
      state.target = [cx, cy, cz];
      state.dist = Math.max(volume.w, volume.d, volume.h) * 1.35;
      state.yMin = volume.yMin;
      state.yMax = volume.yMax;
    }

    /* 重建网格：只在给定 Y 范围内画露在外面的面 (Rebuild the mesh: draw only visible faces within the given Y range) */
    function rebuild() {
      const v = state.volume;
      if (!v) return;
      const w = v.w, d = v.d, h = v.h, data = v.data;
      const y0 = Math.max(0, (state.yMin - v.yMin) | 0);
      const y1 = Math.min(h - 1, (state.yMax - v.yMin) | 0);
      /* 先估一下地表高度，用来决定地下要不要提亮 (Estimate the surface height first to decide whether to brighten the underground) */
      let surfaceSum = 0, surfaceN = 0;
      for (let z = 0; z < d; z += 2) {
        for (let x = 0; x < w; x += 2) {
          for (let y = y1; y >= y0; y--) {
            if (data[(y * d + z) * w + x]) { surfaceSum += y; surfaceN++; break; }
          }
        }
      }
      const surface = surfaceN ? surfaceSum / surfaceN : y1;
      const bright = state.brightness;

      /* 名字编号 → 每个面各自的贴图编号 (Name id -> per-face texture id)
       * 有材质包时用包里的真实贴图；没有才退回程序化花纹（* With a resource pack use its real textures; fall back to procedural patterns only without one） */
      const names = v.names || [''];
      const ext = state.external;
      const tileByFace = new Uint16Array(names.length * 6);
      for (let i = 1; i < names.length; i++) {
        const key = String(names[i] || '').replace(/^minecraft:/, '').toLowerCase();
        const hit = ext && ext.tiles.get(key);
        if (hit) {
          tileByFace[i * 6 + 0] = hit.side;
          tileByFace[i * 6 + 1] = hit.side;
          tileByFace[i * 6 + 2] = hit.up;
          tileByFace[i * 6 + 3] = hit.down;
          tileByFace[i * 6 + 4] = hit.side;
          tileByFace[i * 6 + 5] = hit.side;
        } else {
          for (let f = 0; f < 6; f++) tileByFace[i * 6 + f] = tileOf(names[i], f);
        }
      }

      /* 这两张表也留给 Java 版网格生成（同一套编号，两边算出来才对得上） (These two tables are also left for the Java mesh generator (same indices so both sides agree)) */
      const flagByName = new Uint8Array(names.length);
      for (let i = 0; i < names.length; i++) flagByName[i] = flagFor(names[i]) === 1 ? 1 : 0;
      state.tileByFace = tileByFace;
      state.flagByName = flagByName;

      const pos = [], meta = [], corner = [], flags = [];
      const wpos = [], wmeta = [], wcorner = [], wflag = [];
      let faces = 0;
      let waterTop = -1e9;
      let wCnt = 0, wMaxY = -1e9;
      /* 一个四边形拆成两个三角形（drawArrays 不建索引，直接铺 6 个顶点） (A quad splits into two triangles (drawArrays without indices, six vertices laid out)) */
      const ORDER = [0, 1, 2, 0, 2, 3];
      const push = (x, y, z, tile, face, light, flag) => {
        const f = FACES[face];
        const lit = Math.round(light * 255);
        for (let k = 0; k < 6; k++) {
          const i = ORDER[k];
          pos.push(x + f.c[i][0], y + f.c[i][1], z + f.c[i][2]);
          meta.push(tile, face, lit);
          corner.push(i);
          flags.push(flag || 0);
        }
        faces++;
      };

      for (let y = y0; y <= y1; y++) {
        for (let z = 0; z < d; z++) {
          const rowBase = (y * d + z) * w;
          for (let x = 0; x < w; x++) {
            const nameId = data[rowBase + x];
            if (!nameId) continue;
            /* 地下（低于地表 3 格以上）不算阴天直射，统一抬到可看清的亮度 (Underground (more than 3 blocks below the surface) gets no direct skylight and is raised to a readable brightness) */
            const under = y < surface - 3;
            for (let f = 0; f < 6; f++) {
              const n = FACES[f].n;
              const nx = x + n[0], ny = y + n[1], nz = z + n[2];
              if (nx < 0 || nx >= w || nz < 0 || nz >= d) { /*侧面当作空气，画出来当外墙 (treat the side as air and draw it as an outer wall) */ }
              else if (ny < y0 || ny > y1) { /*上下被裁掉的面：画出来，等于剖切面 (clipped top and bottom faces: drawn, acting as the cut plane) */ }
              else if (data[(ny * d + nz) * w + nx]) continue;
              let light = FACES[f].light;
              if (under) light = Math.max(light, bright);
              const fl = flagFor(names[nameId]);
              if (fl === 1 && f === 2) {
                /* 顺手记一份到「水面专用」数组 (Also record a copy in the "water only" array) */
                const ff = FACES[f];
                const lit = Math.round(light * 255);
                for (let k = 0; k < 6; k++) {
                  const ii = ORDER[k];
                  wpos.push(x + ff.c[ii][0], y + ff.c[ii][1], z + ff.c[ii][2]);
                  wmeta.push(tileByFace[nameId * 6 + f] || 1, f, lit);
                  wcorner.push(ii);
                  wflag.push(fl);
                }
              }
              if (fl === 1 && f === 2 && y + 1 > waterTop) waterTop = y + 1;
              if (fl === 1) { wCnt++; if (y > wMaxY) wMaxY = y; }
              push(x, y, z, tileByFace[nameId * 6 + f] || 1, f, light, fl);
            }
          }
        }
      }

      gl.bindBuffer(gl.ARRAY_BUFFER, bufPos);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pos), gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufMeta);
      gl.bufferData(gl.ARRAY_BUFFER, new Uint16Array(meta), gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufWPos);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(wpos), gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufWMeta);
      gl.bufferData(gl.ARRAY_BUFFER, new Uint16Array(wmeta), gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufWCorner);
      gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(wcorner), gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufWFlag);
      gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(wflag), gl.DYNAMIC_DRAW);
      state.waterCount = wpos.length / 3;
      gl.bindBuffer(gl.ARRAY_BUFFER, bufCorner);
      gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(corner), gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufFlag);
      gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(flags), gl.DYNAMIC_DRAW);
      state.count = corner.length;
      state.waterY = waterTop > -1e8 ? waterTop : null;
      state.waterDbg = { wCnt, wMaxY, y0, y1 };
      state.faces = faces;
      /* 给原生渲染留一份原始网格（不复制进 GPU，只留 CPU 侧一份） (Keep a raw mesh copy for native rendering (not uploaded to the GPU, just kept on the CPU side)) */
      state.meshRaw = {
        pos: new Float32Array(pos), meta: new Uint16Array(meta),
        corner: new Uint8Array(corner), count: state.count,
      };
      if (atlasDirty) uploadAtlas();
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      const perf = state.perf || {};
      const dpr = Math.min(perf.prCap || 2, root.devicePixelRatio || 1);
      /* 分辨率缩放：画小图再让浏览器拉大，跟游戏里的“分辨率 / 放大方式”是一回事。 (Resolution scaling: draw small and let the browser stretch it, the same idea as in-game "resolution / upscaling".)
         开光影时用引擎自己的 res（帧率监测会调它），没开光影用档位给的 res ——（With lighting on the engine's own resolution is used (the frame monitor adjusts it); with lighting off, the tier's resolution --）
         这样关掉光影也能自适应，不再只有开着光影才管帧率。（so adaptive quality works with lighting off too, instead of managing the frame rate only when lighting is on.） */
      const eng = state.engine;
      const rs = Math.max(0.34, Math.min(1,
        (eng && eng.on && eng.res != null) ? eng.res : (perf.res != null ? perf.res : 1)));
      const w = Math.max(1, Math.round(rect.width * dpr * rs));
      const hgt = Math.max(1, Math.round(rect.height * dpr * rs));
      if (canvas.width !== w || canvas.height !== hgt) { canvas.width = w; canvas.height = hgt; }
      gl.viewport(0, 0, canvas.width, canvas.height);
    }

    function draw() {
      resize();
      const t0 = performance.now();
      gl.clearColor(0.043, 0.055, 0.078, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (!state.count) { state.lastMs = performance.now() - t0; return; }
      const aspect = canvas.width / Math.max(1, canvas.height);
      const proj = perspective(0.72, aspect, 0.5, 2000);
      const cp = Math.cos(state.pitch), sp = Math.sin(state.pitch);
      const eye = [
        state.target[0] + state.dist * cp * Math.sin(state.yaw),
        state.target[1] + state.dist * sp,
        state.target[2] + state.dist * cp * Math.cos(state.yaw),
      ];
      const view = lookAt(eye, state.target, [0, 1, 0]);
      const mvp = multiply(proj, view);
      state.mvp = mvp; state.eye = eye; state.view = view; state.proj = proj;

      /* 引擎开着：走灵迹管线（阴影 + 天空 + 太阳光） (Engine on: use the LumenTrail pipeline (shadows + sky + sunlight)) */
      if (state.engine && state.engine.on) {
        const L = getLumen();
        if (L) {
          try {
            L.draw(mvp, eye, state);
            state.lastMs = performance.now() - t0;
            return;
          } catch (e) {
            console.warn('灵迹引擎这一帧出错，退回原渲染：', e);
            if (state.engine) state.engine.on = false;
          }
        }
      }

      gl.useProgram(prog);
      gl.uniformMatrix4fv(loc.mvp, false, mvp);
      gl.uniform3fv(loc.origin, state.origin);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(loc.tex, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, bufPos);
      gl.enableVertexAttribArray(loc.pos);
      gl.vertexAttribPointer(loc.pos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufMeta);
      gl.enableVertexAttribArray(loc.meta);
      gl.vertexAttribPointer(loc.meta, 3, gl.UNSIGNED_SHORT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufCorner);
      gl.enableVertexAttribArray(loc.corner);
      gl.vertexAttribPointer(loc.corner, 1, gl.UNSIGNED_BYTE, false, 0, 0);

      gl.drawArrays(gl.TRIANGLES, 0, state.count);
      state.lastMs = performance.now() - t0;
    }

    /* 换用材质包图集（canvas 已经拼好，固定 16×16 格），tiles 是 名字 -> {up,down,side} (Switch to the resource pack atlas (canvas already stitched, fixed 16x16 cells); tiles is name -> {up,down,side}) */
    function setAtlas(canvas, tiles) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      state.external = { tiles: tiles };
      state.atlasCanvas = canvas;
      state.volume = null;            /* 强制下次重建时重新算每个面的贴图编号 (Force the next rebuild to recompute every face's texture index) */
      atlasDirty = false;
    }

    function clearAtlas() {
      state.external = null;
      state.atlasCanvas = null;
      state.grid = 16;
      state.cell = 16;
      atlasDirty = true;
      uploadAtlas();
    }

    return {
      state: state,
      /* 给自测用：直接拿一帧光照数值，好跟 Java 版对数 (For self-testing: take one frame's lighting values so they can be compared with the Java version) */
      lumenRaw: function () { try { return getLumen(); } catch (e) { return null; } },
      lightOf: function (p) {
        if (!lumenSun) { try { getLumen(); } catch (e) { return null; } }
        return lumenSun ? lumenSun(p || { time: 9.5, preset: 'vv' }) : null;
      },
      setAtlas: setAtlas,
      clearAtlas: clearAtlas,
      /* 换调色板：清掉已经画好的图集格，按新颜色重画（* Swap the palette: clear the painted atlas cells and repaint them in the new colours）
       * 名字 → [r,g,b]；传 null 回到中性灰。（* name -> [r,g,b]; pass null to return to neutral grey.） */
      setPalette: function (map) {
        PALETTE = map || null;
        tileMap.clear();
        nextTile = 0;
        atlasPixels.fill(0);
        atlasDirty = true;
        if (state.volume) rebuild();
      },
      hasPalette: function () { return !!PALETTE; },
      /* 把光影预设表露出去，种子页要按同一份参数起引擎 (Expose the lighting preset table so the seed page can start the engine from the same parameters) */
      fxPresets: FX_PRESETS,
      /* 换阴影贴图大小（档位切换 / 手动高画质时用） (Change the shadow map size (used by tier switches and manual high quality)) */
      /* 原生渲染要用的原始数据 (Raw data needed by native rendering) */
      meshRaw: function () { return state.meshRaw || null; },
      /* Java 版网格生成要的输入（体素 + 每名字每面的图集格号 + 水标记） (Inputs for the Java mesh generator (voxels + per-name per-face atlas cell + water flags)) */
      meshInputs: function () {
        const v = state.volume;
        if (!v || !state.tileByFace) return null;
        return {
          data: v.data, w: v.w, d: v.d, h: v.h, yMin: v.yMin,
          y0: Math.max(0, (state.yMin - v.yMin) | 0),
          y1: Math.min(v.h - 1, (state.yMax - v.yMin) | 0),
          bright: state.brightness,
          tiles: state.tileByFace, flags: state.flagByName, names: v.names ? v.names.length : 0,
        };
      },
      atlasBytes: function () {
        const W = ATLAS * TILE;
        if (state.atlasCanvas) {
          /* 材质包的图集是 canvas 形式进来的，取它的像素给原生用 (The resource pack atlas arrives as a canvas, so read its pixels for native use) */
          const c = document.createElement('canvas');
          c.width = W; c.height = W;
          const g = c.getContext('2d');
          g.imageSmoothingEnabled = false;
          g.drawImage(state.atlasCanvas, 0, 0, W, W);
          return { data: g.getImageData(0, 0, W, W).data, w: W, h: W };
        }
        return { data: atlasPixels, w: W, h: W };
      },
      setShadow: function (px) {
        px = Math.max(256, Math.min(4096, px | 0));
        if (state.perf) state.perf.shadow = px;
        /* 阴影资源是建灵迹引擎时一起建的；光影还没开过就先把它建起来（只是建资源，不切光影） (Shadow resources are created together with the LumenTrail engine; create them before shaders were ever enabled (resources only, no shader switch)) */
        if (!buildShadow) { try { getLumen(); } catch (e) {} }
        if (buildShadow) buildShadow(px);
      },
      /* 换画布分辨率比例（0.34~1）和设备像素比上限 (Change the canvas resolution scale (0.34-1) and the device pixel ratio cap) */
      setRes: function (r) { if (state.perf) state.perf.res = Math.max(0.34, Math.min(1, r)); },
      setPrCap: function (v) { if (state.perf) state.perf.prCap = Math.max(0.5, Math.min(3, v)); },
      perf: function () { return state.perf; },
      tileOf: tileOf,
      setVolume: setVolume,
      rebuild: rebuild,
      draw: draw,
      resize: resize,
      info: function () { return { faces: state.faces, ms: Math.round(state.lastMs) }; },
      /* 把程序化图集导出成图片，方便核对每一格长什么样 (Export the procedural atlas as an image so each cell can be checked) */
      atlasImage: function (scale) {
        const k = scale || 1, W = ATLAS * TILE;
        const c = document.createElement('canvas');
        c.width = W * k; c.height = W * k;
        const g = c.getContext('2d');
        const img = g.createImageData(W, W);
        img.data.set(atlasPixels);
        const tmp = document.createElement('canvas');
        tmp.width = W; tmp.height = W;
        tmp.getContext('2d').putImageData(img, 0, 0);
        g.imageSmoothingEnabled = false;
        g.drawImage(tmp, 0, 0, W * k, W * k);
        return c.toDataURL('image/png');
      },
      debug: function () {
        let nz = 0, sum = 0;
        for (let i = 0; i < atlasPixels.length; i += 4) { if (atlasPixels[i] || atlasPixels[i + 1] || atlasPixels[i + 2]) nz++; sum += atlasPixels[i + 3]; }
        const list = [];
        for (const [k, id] of tileMap) {
          const cx = (id % ATLAS) * TILE + 8, cy = Math.floor(id / ATLAS) * TILE + 8;
          const o = (cy * ATLAS * TILE + cx) * 4;
          list.push([k, id, atlasPixels[o], atlasPixels[o + 1], atlasPixels[o + 2], atlasPixels[o + 3]]);
        }
        return { tiles: tileMap.size, nonZeroPixels: nz, atlasDirty: atlasDirty, count: state.count, list: list.slice(0, 40) };
      },
    };
  }

  NS.Preview3D = { create: create };
})(typeof globalThis !== 'undefined' ? globalThis : this);