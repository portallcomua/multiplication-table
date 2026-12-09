/*
 * Draw & Run — смішний герой.
 * Велике обличчя (фото користувача) на мультяшному тілі з «гумовими» руками й ногами:
 * бігає, розмахує руками, стрибає зіркою, присідає й махає рукою.
 * Працює на чистому Canvas 2D, без бібліотек.
 */
(function (root) {
  'use strict';

  var mk = function (w, h) {
    var c = root.document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  };
  function setCanvasFactory(f) { mk = f; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }

  var INK = '#1b2436';
  var OUTFITS = [
    { shirt: '#ef476f', pants: '#3a63b8' },
    { shirt: '#ffd166', pants: '#7b4ab8' },
    { shirt: '#06d6a0', pants: '#1d3557' },
    { shirt: '#ff8fb1', pants: '#118ab2' },
    { shirt: '#ff9f1c', pants: '#2b2d42' },
    { shirt: '#4cc9f0', pants: '#7f4f24' }
  ];
  var HEAD = 0.62;   // діаметр обличчя відносно висоти героя (велика голова = добре видно на 5" екрані)

  function build(face, outfit) {
    var i = (outfit | 0) % OUTFITS.length; if (i < 0) i = 0;
    return { face: face, idx: i, outfit: OUTFITS[i] };
  }

  /** Пружинка для голови: хитається, коли герой стрибає й приземляється. */
  function tick(p, f, vy) {
    p.hy = p.hy || 0; p.hv = p.hv || 0; p.ha = p.ha || 0; p.hav = p.hav || 0;
    if (p.pvy === undefined) p.pvy = vy;
    var dv = vy - p.pvy; p.pvy = vy;
    var air = p.air || 0;
    p.hv += (-0.2 * p.hy - 0.09 * p.hv) * f - dv * 0.0035;
    p.hy = clamp(p.hy + p.hv * f, -0.1, 0.1);
    var target = Math.sin(p.phase || 0) * 0.13 * (1 - air) - clamp(vy * 0.012, -0.15, 0.15) * 0.5;
    p.hav += ((target - p.ha) * 0.16 - 0.1 * p.hav) * f;
    p.ha = clamp(p.ha + p.hav * f, -0.4, 0.4);
  }

  function tube(ctx, x0, y0, cx, cy, x1, y1, w, col) {
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(cx, cy, x1, y1);
    ctx.lineWidth = w + 0.028; ctx.strokeStyle = INK; ctx.stroke();
    ctx.lineWidth = w; ctx.strokeStyle = col; ctx.stroke();
  }
  function blob(ctx, x, y, rx, ry, fill, rot) {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, Math.PI * 2);
    ctx.fillStyle = fill; ctx.fill(); ctx.lineWidth = 0.014; ctx.strokeStyle = INK; ctx.stroke();
  }
  function star(ctx, x, y, r, col) {
    ctx.beginPath();
    for (var k = 0; k < 10; k++) {
      var rr = k % 2 ? r * 0.45 : r, a = -Math.PI / 2 + k * Math.PI / 5;
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath(); ctx.fillStyle = col; ctx.fill();
  }

  /**
   * p: { phase, air 0..1, crouch 0..1, squash 0..1, wave 0..1, waveT (с), + пружина голови (hy, ha) }
   * x — центр героя, footY — земля під ногами, hpx — висота героя на екрані.
   */
  function draw(ctx, r, p, x, footY, hpx) {
    var o = r.outfit, air = p.air || 0, c = p.crouch || 0, sq = p.squash || 0;
    var ph = p.phase || 0, wave = p.wave || 0, wt = p.waveT || 0;

    ctx.save();
    ctx.translate(x, footY);
    ctx.scale(hpx * (1 + 0.16 * sq), hpx * (1 - 0.18 * sq));
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';

    var legLen = 0.22 * (1 - 0.7 * c);
    var hipY = -(0.04 + legLen);
    var torsoH = 0.18 - 0.08 * c;
    var bob = -(1 - air) * (1 - c) * Math.abs(Math.sin(ph)) * 0.03;
    var i, sgn;

    // ---- ноги («гумові»)
    var feet = [];
    for (i = 0; i < 2; i++) {
      sgn = i ? 1 : -1;
      var phi = ph + i * Math.PI, hx = sgn * 0.07, hy = hipY + bob * 0.3;
      var fxRun = hx + sgn * 0.03 + Math.sin(phi) * 0.17 * (1 - c * 0.8);
      var fyRun = -0.04 - Math.max(0, Math.cos(phi)) * 0.1 * (1 - c);
      var fxAir = hx + sgn * 0.18 + Math.sin(ph * 2 + i) * 0.02;
      var fyAir = hy + 0.19;
      var fx = lerp(fxRun, fxAir, air) + sgn * 0.06 * c;
      var fy = lerp(fyRun, fyAir, air);
      var kx = (hx + fx) / 2 + sgn * (0.05 + 0.1 * c), ky = (hy + fy) / 2 - 0.02 * c;
      tube(ctx, hx, hy, kx, ky, fx, fy, 0.075, o.pants);
      feet.push([fx, fy]);
    }
    for (i = 0; i < 2; i++) blob(ctx, feet[i][0] + 0.03, feet[i][1] + 0.005, 0.088, 0.046, '#ffffff', 0);

    // ---- верх тіла нахиляється вперед під час бігу
    var lean = 0.07 * (1 - air) + c * 0.1 + (p.ha || 0) * 0.3;
    ctx.save();
    ctx.translate(0, hipY + bob); ctx.rotate(lean); ctx.translate(0, -(hipY + bob));

    var shY = hipY + bob - torsoH;
    // штанці + футболка
    blob(ctx, 0, hipY + bob - 0.005, 0.125, 0.055, o.pants, 0);
    blob(ctx, 0, hipY + bob - torsoH / 2 - 0.01, 0.138 * (1 + 0.12 * c), torsoH / 2 + 0.03, o.shirt, 0);
    star(ctx, 0, hipY + bob - torsoH / 2 - 0.01, 0.045 * (1 - 0.3 * c), '#fff6c8');

    // ---- руки
    for (i = 0; i < 2; i++) {
      sgn = i ? 1 : -1;
      var sx = sgn * 0.12, sy = shY + 0.035;
      var al = 0.55 + 0.95 * Math.sin(ph + (i ? 0 : Math.PI));
      var aa = 2.5 + 0.25 * Math.sin(ph * 2 + i * 2);
      var a = lerp(al, aa, air);
      a = lerp(a, 0.95, c * 0.7);
      var wob = 0.045;
      if (i === 1 && wave > 0) { a = lerp(a, 2.45 + Math.sin(wt * 11) * 0.42, wave); wob = lerp(wob, 0.09, wave); }
      var L = 0.23;
      var hx2 = sx + sgn * L * Math.sin(a), hy2 = sy + L * Math.cos(a);
      var mx = (sx + hx2) / 2, my = (sy + hy2) / 2, dx = hx2 - sx, dy = hy2 - sy, dl = Math.sqrt(dx * dx + dy * dy) || 1;
      var wv = wob * Math.sin(ph * 2 + i * 1.7 + wt * 4);
      tube(ctx, sx, sy, mx - dy / dl * wv, my + dx / dl * wv, hx2, hy2, 0.06, o.shirt);
      blob(ctx, hx2, hy2, 0.05, 0.05, '#ffffff', 0);
    }

    // ---- голова (велике обличчя) на пружинці
    var D = HEAD;
    var cy = shY - D / 2 + 0.07 + 0.14 * c + (p.hy || 0);
    ctx.save();
    ctx.translate(0, shY); ctx.rotate((p.ha || 0) + wave * Math.sin(wt * 6) * 0.06 + (air ? -0.05 : 0));
    ctx.drawImage(r.face, -D / 2, cy - shY - D / 2, D, D);
    ctx.restore();

    ctx.restore();
    ctx.restore();
  }

  /** Мультяшне обличчя для «Грати за мультяшку» (без фото). */
  function makeDemoFace() {
    var N = 360, c = mk(N, N), g = c.getContext('2d');
    function circle(x, y, rad, col) { g.fillStyle = col; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill(); }
    circle(180, 180, 172, INK); circle(180, 180, 163, '#ffffff'); circle(180, 186, 148, '#ffd2a6');
    g.fillStyle = '#5a3418'; g.beginPath(); g.arc(180, 160, 150, Math.PI * 1.03, Math.PI * 1.97); g.closePath(); g.fill();
    circle(130, 190, 20, '#ffffff'); circle(230, 190, 20, '#ffffff');
    circle(133, 192, 11, INK); circle(233, 192, 11, INK);
    circle(100, 240, 17, 'rgba(255,110,110,.5)'); circle(262, 240, 17, 'rgba(255,110,110,.5)');
    g.strokeStyle = INK; g.lineWidth = 9; g.lineCap = 'round';
    g.beginPath(); g.arc(180, 232, 44, 0.12 * Math.PI, 0.88 * Math.PI); g.stroke();
    return c;
  }

  var api = { build: build, draw: draw, tick: tick, makeDemoFace: makeDemoFace, setCanvasFactory: setCanvasFactory, OUTFITS: OUTFITS, HEAD: HEAD };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DrawRunRig = api;
})(typeof window !== 'undefined' ? window : globalThis);
