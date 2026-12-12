/* QHeat —— 零依赖二维热图组件（canvas + ImageData）。
   用法:
     const h = QHeat.attach(box, {
       nx, ny, data,               // 行主序, 行 j 对应 ymin+ (j+0.5)dy，y 轴向上
       xmin, xmax, ymin, ymax,
       xname, yname, zname, xunit, yunit,
       colormap: 'inferno', smooth: true,
       onClick(x, y, i, j, z)      // 切线提取等交互
     });
     h.setData(cfg) / h.setColormap(name) / h.setSmooth(bool) / h.info() / h.destroy() */
window.QHeat = (function () {
  'use strict';

  const STOPS = {
    inferno: [[0, 0, 4], [22, 11, 57], [66, 10, 104], [106, 23, 110], [147, 38, 103], [188, 55, 84], [221, 81, 58], [243, 120, 25], [252, 165, 10], [246, 215, 70], [252, 255, 164]],
    viridis: [[68, 1, 84], [72, 33, 115], [67, 62, 133], [56, 88, 140], [45, 112, 142], [37, 133, 142], [30, 144, 138], [53, 183, 121], [109, 205, 89], [180, 222, 44], [253, 231, 37]],
    hot: [[0, 0, 0], [128, 0, 0], [255, 0, 0], [255, 128, 0], [255, 255, 0], [255, 255, 255]],
    coolwarm: [[59, 76, 192], [123, 140, 227], [181, 210, 245], [238, 236, 225], [245, 217, 173], [246, 164, 113], [180, 4, 38]],
    gray: [[0, 0, 0], [255, 255, 255]]
  };
  const LUTCACHE = {};
  function lut(name) {
    if (LUTCACHE[name]) return LUTCACHE[name];
    const stops = STOPS[name] || STOPS.inferno;
    const a = new Uint8Array(256 * 3), n = stops.length - 1;
    for (let i = 0; i < 256; i++) {
      const f = (i / 255) * n, k = Math.min(n - 1, Math.floor(f)), t = f - k;
      for (let c = 0; c < 3; c++) a[i * 3 + c] = Math.round(stops[k][c] + (stops[k + 1][c] - stops[k][c]) * t);
    }
    return (LUTCACHE[name] = a);
  }
  function fmtTick(v) {
    const a = Math.abs(v);
    if (a >= 10000 || (a < 0.01 && a > 0)) return v.toExponential(1);
    if (a >= 100) return v.toFixed(0);
    if (a >= 1) return v.toFixed(1);
    return v.toFixed(2);
  }

  function attach(box, cfg) {
    const state = Object.assign({ colormap: 'inferno', smooth: true }, cfg);
    box.classList.add('hmap');
    box.replaceChildren();
    const canvas = document.createElement('canvas');
    const tip = document.createElement('div');
    const vx = document.createElement('div');
    const hy = document.createElement('div');
    tip.className = 'hmap-tip'; vx.className = 'hmap-x'; hy.className = 'hmap-y';
    box.append(canvas, vx, hy, tip);
    const ctx = canvas.getContext('2d');
    const off = document.createElement('canvas');
    const octx = off.getContext('2d');
    const G = { l: 54, r: 66, t: 8, b: 26 }; // 轴/色标留白 (css px)
    let W = 0, H = 0, mw = 0, mh = 0, zmin = 0, zmax = 1;

    function calcRange() {
      let mn = Infinity, mx = -Infinity;
      const d = state.data;
      for (let i = 0; i < d.length; i++) {
        const v = d[i];
        if (v === v) { if (v < mn) mn = v; if (v > mx) mx = v; }
      }
      if (mn === Infinity) { mn = 0; mx = 1; }
      if (mx === mn) mx = mn + 1;
      zmin = mn; zmax = mx;
    }
    function resize() {
      W = box.clientWidth; H = box.clientHeight;
      if (!W || !H) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      mw = W - G.l - G.r; mh = H - G.t - G.b;
      vx.style.top = G.t + 'px'; vx.style.height = mh + 'px';
      hy.style.left = G.l + 'px'; hy.style.width = mw + 'px';
      paint();
    }
    function paint() {
      if (!W || !H || !state.data) return;
      const { nx, ny, data } = state;
      const l = lut(state.colormap);
      off.width = nx; off.height = ny;
      const img = octx.createImageData(nx, ny);
      const px = img.data;
      const span = (zmax - zmin) || 1;
      for (let j = 0; j < ny; j++) {
        const rowPix = (ny - 1 - j) * nx * 4; // y 轴向上：首行画在顶端
        for (let i = 0; i < nx; i++) {
          const v = data[j * nx + i];
          const k = (v === v) ? Math.max(0, Math.min(255, Math.round(((v - zmin) / span) * 255))) : 0;
          const o = rowPix + i * 4;
          px[o] = l[k * 3]; px[o + 1] = l[k * 3 + 1]; px[o + 2] = l[k * 3 + 2];
          px[o + 3] = (v === v) ? 255 : 0;
        }
      }
      octx.putImageData(img, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.imageSmoothingEnabled = !!state.smooth;
      ctx.drawImage(off, G.l, G.t, mw, mh);
      const { xmin, xmax, ymin, ymax } = state;
      ctx.font = '11px ui-monospace, Consolas, monospace';
      ctx.fillStyle = '#8b95a5';
      ctx.strokeStyle = 'rgba(255,255,255,.18)';
      ctx.lineWidth = 1;
      // 框
      ctx.strokeRect(G.l + 0.5, G.t + 0.5, mw - 1, mh - 1);
      // Y 轴
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let i = 0; i <= 4; i++) {
        const v = ymin + ((ymax - ymin) * i) / 4;
        ctx.fillText(fmtTick(v), G.l - 6, G.t + mh - (mh * i) / 4);
      }
      // X 轴
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      for (let i = 0; i <= 4; i++) {
        const v = xmin + ((xmax - xmin) * i) / 4;
        ctx.fillText(fmtTick(v), G.l + (mw * i) / 4, G.t + mh + 5);
      }
      // 轴单位
      ctx.fillStyle = '#6b7686'; ctx.textAlign = 'left';
      if (state.xunit) ctx.fillText('[' + state.xunit + ']', G.l + mw - 40, G.t + mh + 5);
      // 色标
      const cbx = W - G.r + 20, cbw = 12;
      const grad = ctx.createLinearGradient(0, G.t + mh, 0, G.t);
      for (let s = 0; s <= 16; s++) {
        const k = Math.round((s / 16) * 255) * 3;
        grad.addColorStop(s / 16, 'rgb(' + l[k] + ',' + l[k + 1] + ',' + l[k + 2] + ')');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(cbx, G.t, cbw, mh);
      ctx.strokeStyle = 'rgba(255,255,255,.18)';
      ctx.strokeRect(cbx + 0.5, G.t + 0.5, cbw - 1, mh - 1);
      ctx.fillStyle = '#8b95a5'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(fmtTick(zmax), cbx + cbw + 4, G.t + 5);
      ctx.fillText(fmtTick(zmin), cbx + cbw + 4, G.t + mh - 5);
      ctx.textBaseline = 'top';
      ctx.fillText('[' + (state.zunit || '') + ']', cbx - 2, G.t + mh + 5);
    }
    function locate(ev) {
      const r = canvas.getBoundingClientRect();
      const mx = ev.clientX - r.left, my = ev.clientY - r.top;
      if (mx < G.l || mx > G.l + mw || my < G.t || my > G.t + mh) return null;
      const { nx, ny, xmin, xmax, ymin, ymax } = state;
      const x = xmin + ((mx - G.l) / mw) * (xmax - xmin);
      const y = ymax - ((my - G.t) / mh) * (ymax - ymin);
      const i = Math.max(0, Math.min(nx - 1, Math.floor(((mx - G.l) / mw) * nx)));
      const j = Math.max(0, Math.min(ny - 1, Math.floor(((ymax - y) / (ymax - ymin)) * ny)));
      return { mx: mx, my: my, x: x, y: y, i: i, j: j, z: state.data[j * nx + i] };
    }
    function hide() {
      vx.style.display = hy.style.display = tip.style.display = 'none';
    }
    canvas.addEventListener('mousemove', function (ev) {
      const p = locate(ev);
      if (!p) { hide(); return; }
      vx.style.display = hy.style.display = tip.style.display = 'block';
      vx.style.left = (G.l + ((p.i + 0.5) / state.nx) * mw) + 'px';
      hy.style.top = (G.t + (1 - (p.j + 0.5) / state.ny) * mh) + 'px';
      tip.textContent = state.xname + ': ' + fmtTick(p.x) + (state.xunit || '') +
        ' · ' + state.yname + ': ' + fmtTick(p.y) + (state.yunit || '') +
        ' · ' + (state.zname || 'z') + ': ' + (p.z === p.z ? fmtTick(p.z) : '—');
      tip.style.left = Math.min(W - 230, Math.max(2, p.mx + 14)) + 'px';
      tip.style.top = Math.max(2, p.my - 36) + 'px';
    });
    canvas.addEventListener('mouseleave', hide);
    canvas.addEventListener('click', function (ev) {
      const p = locate(ev);
      if (p && state.onClick) state.onClick(p.x, p.y, p.i, p.j, p.z);
    });
    const ro = new ResizeObserver(resize);
    ro.observe(box);
    calcRange();
    resize();
    return {
      setData: function (c) { Object.assign(state, c); calcRange(); paint(); },
      setColormap: function (c) { state.colormap = c; paint(); },
      setSmooth: function (s) { state.smooth = s; paint(); },
      info: function () { return { zmin: zmin, zmax: zmax }; },
      destroy: function () { ro.disconnect(); box.replaceChildren(); }
    };
  }
  return { attach: attach, colormaps: Object.keys(STOPS) };
})();
