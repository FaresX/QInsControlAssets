/* QInsControl Web Dashboard —— UI 逻辑（v0：UI 设计评审版，数据来自 mock.js）
   接入真实后端时只需重写下方 API 对象（fetch + WebSocket），界面代码不变。 */
(function () {
  'use strict';

  /* ================= API 层（mock / live 自动探测） =================
     打开页面时探测同源 /api/*：存在即 live（Julia 后端服务），否则走 mock。
     live 模式下 subscribeLive 用 WebSocket，断线 2s 自动重连。 */
  const API = {
    mode: 'mock',
    detect() {
      const done = (m) => { this.mode = m; return m; };
      if (typeof fetch === 'function' && location.protocol.indexOf('http') === 0) {
        return fetch('/api/status').then(r => done(r.ok ? 'live' : 'mock')).catch(() => done('mock'));
      }
      return Promise.resolve(done('mock'));
    },
    getStatus() {
      return this.mode === 'live'
        ? fetch('/api/status').then(r => r.json())
        : MOCK_BACKEND.getStatus();
    },
    listFiles(segs) {
      return this.mode === 'live'
        ? fetch('/api/files?dir=' + encodeURIComponent(segs.join('/'))).then(r => r.json())
        : MOCK_BACKEND.listFiles(segs);
    },
    loadFile(path) {
      return this.mode === 'live'
        ? fetch('/api/file/data?path=' + encodeURIComponent(path)).then(r => r.json())
        : MOCK_BACKEND.loadFile(path);
    },
    subscribeLive(h) {
      if (this.mode === 'mock') return MOCK_BACKEND.subscribeLive(h);
      let ws = null, alive = true, timer = null;
      const connect = () => {
        if (!alive) return;
        const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
        // Julia 后端：HTTP 在 port，WebSocket 在 port+1（HTTP.WebSockets.listen 独立端口）
        const wsPort = location.port ? String(+location.port + 1) : '81';
        ws = new WebSocket(proto + location.hostname + ':' + wsPort + '/ws');
        ws.onmessage = (ev) => {
          let m;
          try { m = JSON.parse(ev.data); } catch (e) { return; }
          if (m.t === 'hello') h.onReset && h.onReset();
          m.status && h.onStatus(m.status);
          m.progress && h.onProgress(m.progress);
          m.channels && h.onChannels(m.channels);
          m.streams && h.onStreams(m.streams);
          if (m.deltas) for (const k in m.deltas) {
            const arr = m.deltas[k];
            for (let i = 0; i < arr.length; i++) h.onPoint({ key: k }, m.ts, arr[i]);
          }
        };
        ws.onclose = () => { if (alive) timer = setTimeout(connect, 2000); };
        ws.onerror = () => { try { ws.close(); } catch (e) { /* noop */ } };
      };
      connect();
      return () => { alive = false; clearTimeout(timer); ws && ws.close(); };
    },
    aiState() {
      return this.mode === 'live'
        ? fetch('/api/ai/state').then(r => r.json())
        : Promise.resolve(MOCK_AI.getState());
    },
    aiSend(text, agent, images) {
      if (this.mode === 'mock') return MOCK_AI.send(text, agent);
      return fetch('/api/ai/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: text, agent: agent,
          images: (images || []).map(i => ({ mime: i.mime, b64: i.b64, name: i.name }))
        })
      }).then(r => r.json());
    },
    aiStop() {
      return this.mode === 'mock'
        ? MOCK_AI.stop()
        : fetch('/api/ai/stop', { method: 'POST' }).then(r => r.json());
    },
    aiNew() {
      return this.mode === 'mock'
        ? MOCK_AI.new()
        : fetch('/api/ai/new', { method: 'POST' }).then(r => r.json());
    }
  };

  /* ================= 工具 ================= */
  const $ = (sel, el) => (el || document).querySelector(sel);
  const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));
  const el = (tag, cls, html) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  };
  const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const PALETTE = ['#2975f5', '#00daff', '#33cc66', '#ffb020', '#ff5bd6', '#ffd700', '#ff6b6b', '#9d7bff'];
  const SI = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];
  function fmtSI(v, unit) {
    if (v === null || v === undefined || v !== v) return '—';
    const av = Math.abs(v);
    if (av === 0) return '0 ' + (unit || '');
    if (av >= 1e12 || av < 1e-12) return v.toExponential(2) + ' ' + (unit || '');
    for (const [f, p] of SI) if (av >= f) return (v / f).toFixed(3) + ' ' + p + (unit || '');
    return v.toFixed(3) + ' ' + (unit || '');
  }
  function fmtMMSS(sec) {
    sec = Math.max(0, Math.floor(sec));
    return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
  }
  function fmtHMS(sec) {
    sec = Math.floor(sec);
    return String(Math.floor(sec / 3600)).padStart(2, '0') + ':' +
      String(Math.floor((sec % 3600) / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
  }
  function fmtAuto(v) {
    if (v === null || v === undefined || v !== v) return '—';
    const a = Math.abs(v);
    if (a !== 0 && (a >= 10000 || a < 0.01)) return v.toExponential(2);
    return a >= 100 ? v.toFixed(1) : v.toFixed(3);
  }

  function fmtSize(b) { return b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : (b / 1e3).toFixed(0) + ' KB'; }
  function fmtPts(n) { return n >= 1e4 ? (n / 1e4).toFixed(1) + ' 万' : String(n); }

  // 步长抽稀（显示用；接入后服务端为 min-max 抽稀，客户端此函数仅兜底）
  function decimate(x, ys, target) {
    const n = x.length;
    if (n <= target) return { x: x, ys: ys };
    const k = Math.ceil(n / target), m = Math.floor(n / k);
    const dx = new Array(m), dys = ys.map(() => new Array(m));
    for (let j = 0; j < m; j++) {
      const i = j * k;
      dx[j] = x[i];
      for (let s = 0; s < ys.length; s++) dys[s][j] = ys[s][i];
    }
    return { x: dx, ys: dys };
  }
  function movingAvg(a, w) {
    const n = a.length, out = new Float64Array(n);
    if (w < 2) return Array.from(a);
    const half = w >> 1;
    for (let i = 0; i < n; i++) {
      let s = 0, c = 0;
      for (let j = Math.max(0, i - half), e = Math.min(n - 1, i + half); j <= e; j++) {
        const v = a[j];
        if (v === v) { s += v; c++; }
      }
      out[i] = c ? s / c : NaN;
    }
    return out;
  }
  function stats(a) {
    let mn = Infinity, mx = -Infinity, s = 0, s2 = 0, c = 0;
    for (let i = 0; i < a.length; i++) {
      const v = a[i];
      if (v !== v) continue;
      if (v < mn) mn = v;
      if (v > mx) mx = v;
      s += v; s2 += v * v; c++;
    }
    if (!c) return { min: NaN, max: NaN, mean: NaN, std: NaN, n: 0 };
    const mean = s / c;
    return { min: mn, max: mx, mean: mean, std: Math.sqrt(Math.max(0, s2 / c - mean * mean)), n: c };
  }

  /* ================= uPlot 封装 ================= */
  const AXIS = {
    stroke: '#8b95a5',
    grid: { stroke: 'rgba(255,255,255,.06)' },
    ticks: { stroke: 'rgba(255,255,255,.12)' }
  };
  function baseOpts(box, seriesDefs, o) {
    o = o || {};
    return {
      width: box.clientWidth || 600,
      height: o.h || Math.max(120, box.clientHeight || 220),
      scales: { x: { time: false } },
      axes: [
        Object.assign({}, AXIS, o.xFmt ? { values: (u, vals) => vals.map(o.xFmt) } : {}),
        Object.assign({}, AXIS, o.yFmt ? { values: (u, vals) => vals.map(o.yFmt) } : {})
      ],
      series: [{}].concat(seriesDefs),
      legend: { show: !!o.legend },
      cursor: {
        drag: { setScale: true },
        sync: o.syncKey ? { key: o.syncKey } : undefined,
        dblclick: o.noZoomReset ? undefined : (u) => {
          const x = u.data[0];
          if (x && x.length) u.setScale('x', { min: x[0], max: x[x.length - 1] });
        }
      }
    };
  }
  function makeChart(box, seriesDefs, o) {
    o = o || {};
    // 显示图例时从容器高度中预留图例行，初始与 ResizeObserver 必须使用同一高度函数
    const hFor = () => Math.max(120, (box.clientHeight || 220) - (o.legend ? 32 : 0));
    const opts = baseOpts(box, seriesDefs, Object.assign({}, o, { h: hFor() }));
    const u = new uPlot(opts, o.initData || [[], []], box);
    const ro = new ResizeObserver(() => {
      if (box.clientWidth && box.clientHeight) u.setSize({ width: box.clientWidth, height: hFor() });
    });
    ro.observe(box);
    return u;
  }

  /* ================= 标签页 ================= */
  $$('.tab').forEach(btn => btn.addEventListener('click', () => {
    $$('.tab').forEach(b => b.classList.remove('active'));
    $$('.view').forEach(v => v.classList.remove('active'));
    btn.classList.add('active');
    $('#view-' + btn.dataset.view).classList.add('active');
    onViewShown(btn.dataset.view);
  }));
  const built = { live: false, browse: false, analyze: false, ai: false };
  function onViewShown(name) {
    if (name === 'browse' && !built.browse) { built.browse = true; initBrowse(); }
    if (name === 'analyze' && !built.analyze) { built.analyze = true; initAnalyze(); }
    if (name === 'ai' && !built.ai) { built.ai = true; initAi(); }
  }

  /* ================= Live 实时监控 ================= */
  const LIVE_MAX = 600; // 600 × 0.2s = 120s 窗口
  const liveCharts = []; // {key, x:[], y:[], u, paused, head elements}
  let liveStatus = null, instrRows = new Map(), elapsedTimer = null;

  function buildStatCards() {
    const defs = [
      ['c-state', '运行状态'], ['c-task', '当前任务'], ['c-elapsed', '运行时长'],
      ['c-points', '累计数据点'], ['c-file', '数据文件']
    ];
    $('#statcards').append(...defs.map(([id, lbl]) => {
      const c = el('div', 'card');
      c.append(el('div', 'lbl', lbl), el('div', 'val', '—'));
      if (id === 'c-file') c.append(el('div', 'sub', ''));
      c.id = id;
      return c;
    }));
  }

  function renderStatus(s) {
    liveStatus = s;
    const st = $('#c-state .val');
    let badge, cls;
    if (s.interrupted) { badge = '已中断'; cls = 'err'; }
    else if (s.blocked) { badge = '已暂停'; cls = 'pause'; }
    else if (s.running) { badge = '● 运行中'; cls = 'run'; }
    else { badge = '空闲'; cls = 'idle'; }
    st.innerHTML = '<span class="badge ' + cls + '">' + badge + '</span>';
    $('#c-task .val').textContent = 'Task ' + s.taskIndex + ' · ' + s.task;
    $('#c-points .val').textContent = fmtPts(s.totalPoints);
    $('#c-file .val').textContent = s.savepath.split('/').pop();
    $('#c-file .sub').textContent = s.savepath;
    if (!elapsedTimer) {
      const tickEl = () => {
        if (liveStatus && liveStatus.running && liveStatus.startedAt > 0) {
          $('#c-elapsed .val').textContent = fmtHMS(Date.now() / 1000 - liveStatus.startedAt);
        }
      };
      tickEl();
      elapsedTimer = setInterval(tickEl, 1000);
    }
  }

  function renderProgress(list) {
    const box = $('#progress-list');
    box.replaceChildren(...list.map(p => {
      const pct = p.total ? Math.min(100, 100 * p.cur / p.total) : 0;
      const row = el('div', 'prow');
      row.append(
        el('div', 'ptop', '<span class="pname">' + esc(p.name) + '</span><span class="pcount">' +
          p.cur.toLocaleString() + ' / ' + p.total.toLocaleString() + ' · ' + pct.toFixed(1) + '%</span>'),
        el('div', 'pbar', '<div class="pfill" style="width:' + pct.toFixed(2) + '%"></div>')
      );
      return row;
    }));
  }

  function renderInstrs(chans) {
    const tb = $('#instr-tbody');
    for (const c of chans) {
      let row = instrRows.get(c.key);
      if (!row) {
        row = el('tr', '', '<td class="instr">' + esc(c.instr) + '</td><td class="addr">' + esc(c.addr) + '</td>' +
          '<td class="qt">' + esc(c.qt || c.short || '') + '</td><td class="valcell">—</td>');
        instrRows.set(c.key, row);
        tb.append(row);
      }
      const cell = row.querySelector('.valcell');
      const txt = c.si ? fmtSI(c.v, c.unit)
        : (c.value !== undefined ? (c.value === '' ? '—' : c.value)
          : (c.v === c.v ? c.v.toFixed(c.digits || 3) + (c.unit ? ' ' + c.unit : '') : '—'));
      // 变化超过 1.5% 才闪烁提示，避免常驻高亮
      const prev = parseFloat(cell.dataset.v);
      const changed = isFinite(c.v) && isFinite(prev) &&
        Math.abs(c.v - prev) / Math.max(1e-12, Math.abs(prev)) > 0.015;
      if (cell.textContent !== txt) {
        cell.textContent = txt;
        cell.dataset.v = String(c.v);
        row.classList.remove('flash');
        if (changed) {
          void row.offsetWidth;
          row.classList.add('flash');
        }
      }
    }
  }

  function liveChartCard(title, channelKey, unit, color, si) {
    const card = el('div', 'panel chart-card');
    const head = el('div', 'chart-head');
    const val = el('div', 'chart-val', '—');
    const pts = el('div', 'chart-pts', '0 pts');
    const btn = el('button', 'icon-btn', '❚❚');
    btn.title = '暂停 / 继续（暂停后可框选缩放）';
    btn.addEventListener('click', () => {
      const c = liveCharts.find(x => x.key === channelKey);
      c.paused = !c.paused;
      btn.textContent = c.paused ? '▶' : '❚❚';
      btn.classList.toggle('on', c.paused);
    });
    head.append(el('div', 'chart-title', esc(title) + ' <span class="unit">' + esc(unit) + '</span>'), val, pts, btn);
    const box = el('div', 'chart-box');
    card.append(head, box);
    $('#live-charts').append(card);
    const series = [{
      label: title, stroke: color, width: 1.5,
      points: { show: false },
      value: (u, v) => (v === undefined || v !== v) ? '—' : (si ? fmtSI(v, unit) : fmtAuto(v) + (unit ? ' ' + unit : ''))
    }];
    const buf = { x: [], y: [] };
    const u = makeChart(box, series, {
      syncKey: 'live', xFmt: fmtClockLocal,
      yFmt: (v) => si ? fmtSI(v, '') : fmtAuto(v)
    });
    liveCharts.push({ key: channelKey, buf: buf, u: u, paused: false, val: val, pts: pts, unit: unit, si: si });
  }

  // 实时图 X 轴：unix 秒 → 本地 HH:MM:SS
  function fmtClockLocal(sec) {
    const d = new Date(sec * 1000);
    const p = (x) => String(x).padStart(2, '0');
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  // 采集数据流 → 动态创建实时曲线卡（上限 MAXLIVE 张）
  const MAXLIVE = 6;
  let liveMapCtl = null;
  function streamLabel(key) {
    const parts = String(key).split('/');
    return parts.length >= 3 ? parts.slice(parts.length - 3).join('·') : key;
  }
  function ensureStreamChart(key) {
    if (liveCharts.some(c => c.key === key)) return;
    if (liveCharts.length >= MAXLIVE) return;
    liveChartCard(streamLabel(key), key, '', PALETTE[liveCharts.length % PALETTE.length], false);
  }

    // Widget/EXTRADATA 来源的实时二维图卡片（有 onMap 数据时才创建）
  function liveMapCard() {
    const card = el('div', 'panel chart-card');
    const head = el('div', 'chart-head');
    const val = el('div', 'chart-val', '—');
    let ctl = null;
    const sel = el('select', 'sel mini');
    QHeat.colormaps.forEach(c => { const o = el('option', '', c); o.value = c; sel.append(o); });
    sel.addEventListener('change', () => ctl && ctl.setColormap(sel.value));
    head.append(el('div', 'chart-title', '二维扫描 <span class="unit">Widget · EXTRADATA</span>'), val, sel);
    const box = el('div', 'chart-box map');
    card.append(head, box);
    $('#live-charts').append(card);
    return {
      onMap(m) {
        if (!ctl) ctl = QHeat.attach(box, m);
        else ctl.setData(m);
        const i = ctl.info();
        val.textContent = i.zmin.toFixed(2) + ' ~ ' + i.zmax.toFixed(2) + (m.zunit ? ' ' + m.zunit : '');
      }
    };
  }

  function initLive() {
    buildStatCards();
    API.subscribeLive({
      onStatus: renderStatus,
      onProgress: renderProgress,
      onChannels: renderInstrs,
      onStreams: (keys) => keys.forEach(ensureStreamChart),
      onReset: () => {
        for (const c of liveCharts) { c.buf.x.length = 0; c.buf.y.length = 0; }
      },
      onPoint: (ch, t, v) => {
        for (const c of liveCharts) {
          if (c.key !== ch.key) continue;
          c.buf.x.push(t);
          c.buf.y.push(v);
          if (c.buf.x.length > LIVE_MAX) { c.buf.x.shift(); c.buf.y.shift(); }
          c.val.textContent = c.si ? fmtSI(v, c.unit) : fmtAuto(v) + (c.unit ? ' ' + c.unit : '');
          c.pts.textContent = c.buf.x.length + ' pts';
          if (!c.paused) {
            c.u.setData([c.buf.x, c.buf.y]);
            const n = c.buf.x.length;
            if (n > 2) c.u.setScale('x', { min: c.buf.x[0], max: c.buf.x[n - 1] }, false);
          }
        }
      },
      onMap: (ch, t, m) => {
        if (!liveMapCtl) liveMapCtl = liveMapCard();
        liveMapCtl.onMap(m);
      }
    });
    built.live = true;
  }

  /* ================= Browse 数据浏览 ================= */
  let browseSegs = ['2026', '2026-9', '2026-09-12']; // 默认定位到日期目录
  let dataset = null;
  let browseChart = null;
  let browseSel = { x: 't', cols: ['TempA', 'R'] };

  const ICON_FOLDER = '<svg viewBox="0 0 16 16" width="14" height="14"><path fill="#5aa2f7" d="M1.5 3h4l1.2 1.5H14.5c.6 0 1 .4 1 1V12.5c0 .6-.4 1-1 1h-13c-.6 0-1-.4-1-1V4c0-.6.4-1 1-1z"/></svg>';
  const ICON_FILE = '<svg viewBox="0 0 16 16" width="14" height="14"><path fill="none" stroke="#8b95a5" stroke-width="1.2" d="M4 1.5h5.5L13 5v9.5H4z"/><path fill="none" stroke="#8b95a5" stroke-width="1.2" d="M9.5 1.5V5H13"/></svg>';

  function renderCrumb(segs) {
    const crumb = $('#crumb');
    crumb.replaceChildren();
    const mk = (txt, i) => {
      const s = el('span', 'crumb-item', esc(txt));
      if (i < segs.length) s.addEventListener('click', () => { browseSegs = segs.slice(0, i); refreshTree(); });
      else s.classList.add('here');
      return s;
    };
    crumb.append(mk('ExpData', 0));
    segs.forEach((sg, i) => {
      crumb.append(el('span', 'crumb-sep', '/'), mk(sg, i + 1));
    });
  }

  function refreshTree() {
    renderCrumb(browseSegs);
    API.listFiles(browseSegs).then(r => {
      const tree = $('#filetree');
      tree.replaceChildren();
      r.dirs.forEach(d => {
        const row = el('div', 'frow', ICON_FOLDER + '<span class="fname">' + esc(d.name) + '</span><span class="fmeta">文件夹</span>');
        row.addEventListener('click', () => { browseSegs = browseSegs.concat([d.name]); refreshTree(); });
        tree.append(row);
      });
      r.files.forEach(f => {
        const badge = f.cache
          ? '<span class="vbadge cache">cache</span>'
          : f.valid === true ? '<span class="vbadge ok">有效</span>'
            : f.valid === false ? '<span class="vbadge bad">无效</span>'
              : '<span class="vbadge unk">未验</span>';
        const row = el('div', 'frow' + (f.cache ? ' iscache' : ''),
          ICON_FILE + '<span class="fname">' + esc(f.file) + '</span>' + badge +
          '<span class="fmeta">' + fmtSize(f.size) + ' · ' + esc(f.mtime) + '</span>');
        if (f.path) row.addEventListener('click', () => {
          $$('#filetree .frow').forEach(x => x.classList.remove('sel'));
          row.classList.add('sel');
          API.loadFile(f.path).then(openDataset);
        });        tree.append(row);
      });
    });
  }

  function renderDatasetHead(d) {
    const head = $('#dataset-head');
    head.replaceChildren();
    const meta = el('div', 'ds-meta');
    meta.innerHTML =
      '<div class="ds-title">' + esc(d.file) +
      (d.valid ? '<span class="vbadge ok">有效</span>' : '<span class="vbadge bad">无效</span>') + '</div>' +
      '<div class="ds-sub">' + esc(d.task) + ' · ' + fmtSize(d.size) + ' · ' + esc(d.mtime) +
      (d.map2d ? ' · 二维 ' + d.map2d.ny + '×' + d.map2d.nx + ' ·' : '') +
      ' · ' + d.n.toLocaleString() + ' 点 · ' + d.cols.length + ' 列 · ' + esc(d.columntypes) + '</div>';
    const det = el('details', 'explog');
    det.append(el('summary', '', '实验记录'));
    det.append(el('pre', '', esc(d.explog)));
    head.append(meta, det);
  }

  function renderColChips() {
    const list = $('#col-list');
    list.replaceChildren();
    dataset.cols.forEach((c, i) => {
      const nm = c.label || c.key;
      const isX = c.key === browseSel.x;
      const on = browseSel.cols.includes(c.key);
      const idx = browseSel.cols.indexOf(c.key);
      const chip = el('div', 'chip' + (on ? ' on' : '') + (isX ? ' isx' : ''),
        '<span class="sw" style="background:' + (isX ? 'transparent;border:1.5px solid #8b95a5;background:none' : PALETTE[idx % PALETTE.length]) + '"></span>' +
        esc(nm) + ' <span class="cu">(' + esc(c.unit) + ')</span><span class="cn">' + fmtPts(c.data.length) + '</span>');
      chip.addEventListener('click', () => {
        if (isX) return;
        if (on) browseSel.cols = browseSel.cols.filter(k => k !== c.key);
        else browseSel.cols = browseSel.cols.concat([c.key]);
        drawDatasetChart();
        renderColChips();
      });
      list.append(chip);
    });
  }

  function renderXSelect() {
    const sel = $('#xsel');
    sel.replaceChildren();
    const s = el('select', 'sel');
    dataset.cols.forEach(c => {
      const op = el('option', '', 'X: ' + c.key + ' (' + c.unit + ')');
      op.value = c.key;
      if (c.key === browseSel.x) op.selected = true;
      s.append(op);
    });
    s.addEventListener('change', () => { browseSel.x = s.value; drawDatasetChart(); renderColChips(); });
    sel.append(s);
  }

  function drawDatasetChart() {
    const box = $('#archive-chart');
    box.replaceChildren();
    if (!dataset) return;
    const xcol = dataset.cols.find(c => c.key === browseSel.x) || dataset.cols[0];
    const scol = browseSel.cols.map(k => dataset.cols.find(c => c.key === k)).filter(Boolean);
    const dec = decimate(xcol.data, scol.map(c => c.data), 20000);
    const defs = scol.map((c, i) => ({
      label: (c.label || c.key) + ' (' + c.unit + ')',
      stroke: PALETTE[i % PALETTE.length],
      width: 1.5,
      points: { show: false }
    }));
    browseChart = makeChart(box, defs, { legend: true, initData: [dec.x].concat(dec.ys) });
  }

  /* ---- 二维热图 + 切线提取 ---- */
  let mapHandle = null;
  let cutMode = 'none';
  const cutsH = [], cutsV = []; // {label, x[], y[]}，H 切共享 X 轴，V 切共享 Y 轴

  function renderMapPanel(d) {
    const panel = $('#map-panel');
    if (!d || !d.map2d) {
      panel.style.display = 'none';
      if (mapHandle) { mapHandle.destroy(); mapHandle = null; }
      return;
    }
    panel.style.display = '';
    const m = d.map2d;
    $('#map-zname').textContent = m.key + ' (' + m.unit.trim() + ')';
    const box = $('#heatmap-box');
    box.replaceChildren();
    mapHandle = QHeat.attach(box, {
      nx: m.nx, ny: m.ny, data: m.data,
      xmin: m.xmin, xmax: m.xmax, ymin: m.ymin, ymax: m.ymax,
      xname: m.xname, yname: m.yname, zname: m.zname,
      xunit: m.xunit, yunit: m.yunit, zunit: m.unit,
      colormap: $('#cmap-select').value,
      smooth: $('#map-smooth').checked,
      onClick: (x, y) => addCut(d.map2d, x, y)
    });
    cutsH.length = 0; cutsV.length = 0;
    drawCuts();
  }

  function setCutMode(mode) {
    cutMode = mode;
    $$('#map-tools .seg').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
    $('#cut-hint').textContent = mode === 'h' ? '在热图上点击 → 提取该 Y 处的横向切线' :
      mode === 'v' ? '在热图上点击 → 提取该 X 处的纵向切线' :
        '选择切线方向后在图上点击，提取 1D 曲线';
  }

  function addCut(m, x, y) {
    if (cutMode === 'none' || !mapHandle) return;
    const j = Math.max(0, Math.min(m.ny - 1, Math.round(((m.ymax - y) / (m.ymax - m.ymin)) * (m.ny - 1))));
    const i = Math.max(0, Math.min(m.nx - 1, Math.round(((x - m.xmin) / (m.xmax - m.xmin)) * (m.nx - 1))));
    const yv = m.ymin + (j * (m.ymax - m.ymin)) / (m.ny - 1);
    const xv = m.xmin + (i * (m.xmax - m.xmin)) / (m.nx - 1);
    if (cutMode === 'h') {
      const xs = [], ys = [];
      for (let k = 0; k < m.nx; k++) {
        xs.push(m.xmin + (k * (m.xmax - m.xmin)) / (m.nx - 1));
        ys.push(m.data[j * m.nx + k]);
      }
      cutsH.push({ label: m.yname + '=' + yv.toFixed(2) + m.yunit.trim(), x: xs, y: ys });
    } else {
      const xs = [], ys = [];
      for (let k = 0; k < m.ny; k++) {
        xs.push(m.ymin + (k * (m.ymax - m.ymin)) / (m.ny - 1));
        ys.push(m.data[k * m.nx + i]);
      }
      cutsV.push({ label: m.xname + '=' + xv.toFixed(2) + m.xunit.trim(), x: xs, y: ys });
    }
    if (cutMode === 'h' && cutsH.length > 6) cutsH.shift();
    if (cutMode === 'v' && cutsV.length > 6) cutsV.shift();
    drawCuts();
  }

  function drawCutsChart(boxId, cuts) {
    const box = $(boxId);
    box.replaceChildren();
    if (!cuts.length) return;
    const defs = cuts.map((c, i) => ({
      label: c.label, stroke: PALETTE[i % PALETTE.length], width: 1.5, points: { show: false }
    }));
    makeChart(box, defs, { legend: true, initData: [cuts[0].x].concat(cuts.map(c => c.y)) });
  }

  function drawCuts() {
    drawCutsChart('#cuts-h-chart', cutsH);
    $('#cuts-h').style.display = cutsH.length ? '' : 'none';
    drawCutsChart('#cuts-v-chart', cutsV);
    $('#cuts-v').style.display = cutsV.length ? '' : 'none';
    $('#cuts-empty').style.display = (cutsH.length || cutsV.length) ? 'none' : '';
  }

  function exportCuts() {
    if (!cutsH.length && !cutsV.length) return;
    let csv = '\uFEFF';
    const sec = (title, cuts, axName, axUnit) => {
      if (!cuts.length) return;
      csv += title + '\n' + [axName + '(' + axUnit + ')']
        .concat(cuts.map(c => c.label.replace(/[,\n]/g, ' '))).join(',') + '\n';
      for (let i = 0; i < cuts[0].x.length; i++) {
        csv += cuts[0].x[i];
        for (const c of cuts) {
          const v = c.y[i];
          csv += ',' + (v === undefined || v !== v ? '' : v);
        }
        csv += '\n';
      }
      csv += '\n';
    };
    sec('横向切线', cutsH, 'X', '');
    sec('纵向切线', cutsV, 'Y', '');
    download('cuts_' + new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-') + '.csv', 'text/csv', csv);
  }

  function openDataset(d) {
    if (!d || d.error) return;
    dataset = d;
    if (!d.cols.some(c => c.key === browseSel.x)) browseSel.x = d.cols[0].key;
    browseSel.cols = browseSel.cols.filter(k => d.cols.some(c => c.key === k));
    if (!browseSel.cols.length) {
      const cand = d.cols.find(c => c.key !== browseSel.x);
      browseSel.cols = cand ? [cand.key] : [];
    }
    renderDatasetHead(d);
    renderXSelect();
    renderColChips();
    drawDatasetChart();
    renderMapPanel(d);
  }

  function initBrowse() {
    if (API.mode === 'live') browseSegs = []; // live 模式从工作区根目录开始
    const cmap = $('#cmap-select');
    QHeat.colormaps.forEach(c => { const o = el('option', '', c); o.value = c; cmap.append(o); });
    $$('#map-tools .seg').forEach(b => b.addEventListener('click', () => setCutMode(b.dataset.mode)));
    cmap.addEventListener('change', e => mapHandle && mapHandle.setColormap(e.target.value));
    $('#map-smooth').addEventListener('change', e => mapHandle && mapHandle.setSmooth(e.target.checked));
    $('#btn-cuts-csv').addEventListener('click', exportCuts);
    setCutMode('none');
    refreshTree();
    // 评审预载：默认打开第一个归档，避免空面板
    API.loadFile('2026/2026-9/2026-09-12/[2026-09-12 09.15.03] Task 1 变温输运-升温.qdt').then(openDataset);
  }

  /* ================= Analyze 数据处理 ================= */
  let anSources = []; // {id, label, cols, n, path?}
  let anState = {
    srcId: null, xKey: 't',
    curves: [
      { col: 'R', op: 'raw', operand: null, k: 1, w: 51, on: true },
      { col: 'R', op: 'mov', operand: null, k: 1, w: 101, on: true }
    ]
  };
  let anChart = null;

  const OPS = [
    ['raw', '原始'], ['mov', '滑动平均'], ['diff', '差分 A−B'], ['ratio', '比值 A/B'],
    ['scale', '× 系数'], ['norm', '归一化 0-1']
  ];

  function syncAnalyzeSources(list) {
    // 来源 = 传入的文件列表（live 从工作区收集 / mock 预载列表）+ 实时缓冲快照
    const prev = anState.srcId;
    anSources = (list || MOCK_ARCHIVES.map(a => ({ path: a.path, label: a.file })))
      .map(a => ({ id: a.path, label: a.label, path: a.path }));
    anSources.push({ id: '__live__', label: '★ 实时缓冲 (Live)', live: true });
    const sel = $('#src-select');
    sel.replaceChildren(...anSources.map(s => {
      const op = el('option', '', s.label);
      op.value = s.id;
      return op;
    }));
    anState.srcId = prev && anSources.some(s => s.id === prev) ? prev : anSources[0].id;
    sel.value = anState.srcId;
  }

  // 横轴选择器：与当前来源联动；来源无当前 xKey 时回退第一列
  function syncXAxis() {
    const src = curSourceCols();
    const sel = $('#xaxis-select');
    sel.replaceChildren();
    if (!src || !src.cols.length) {
      sel.append(el('option', '', '—'));
      return;
    }
    if (!src.cols.some(c => c.key === anState.xKey)) anState.xKey = src.cols[0].key;
    src.cols.forEach(c => {
      const op = el('option', '', (c.label || c.key) + (c.unit ? ' (' + c.unit + ')' : ''));
      op.value = c.key;
      if (c.key === anState.xKey) op.selected = true;
      sel.append(op);
    });
  }

  // 来源切换后把失效的曲线列归位（真实数据没有 t/R 等列名时）
  function normalizeCurves() {
    const cols = (curSourceCols() || { cols: [] }).cols;
    const names = cols.map(c => c.key);
    anState.curves.forEach(cv => {
      if (!names.includes(cv.col)) {
        const cand = cols.find(c => c.key !== anState.xKey);
        cv.col = cand ? cand.key : '';
        cv.operand = null;
      }
      if (cv.operand && !names.includes(cv.operand)) cv.operand = null;
    });
  }

  function afterSourceReady() {
    syncXAxis();
    normalizeCurves();
    renderCurveList();
    rebuildAnalyze();
  }

  function switchAnalyzeSource(id) {
    anState.srcId = id;
    $('#src-select').value = id;
    const src = anSources.find(s => s.id === id);
    if (src && !src.live && !anColsCache[src.path]) {
      ensureSourceCols(src); // rebuildAnalyze 会显示加载中
      return;
    }
    afterSourceReady();
  }

  const ensuring = {};
  function ensureSourceCols(src) {
    if (ensuring[src.path]) return;
    ensuring[src.path] = true;
    API.loadFile(src.path).then(d => {
      ensuring[src.path] = false;
      if (d.error) return;
      anColsCache[src.path] = { cols: d.cols, n: d.n, task: d.task };
      if (anState.srcId === src.id) afterSourceReady();
    }).catch(() => { ensuring[src.path] = false; });
  }

  // live 模式：递归收集工作区的 .qdt（限深 3 层、最多 40 个）
  async function collectLiveArchives() {
    const found = [];
    async function walk(dir, depth) {
      if (depth > 3 || found.length >= 40) return;
      const r = await API.listFiles(dir);
      for (const f of r.files || []) {
        if (!f.cache && f.path && /\.qdt$/i.test(f.path)) found.push({ path: f.path, label: f.file });
      }
      for (const d of r.dirs || []) await walk(dir.concat([d.name]), depth + 1);
    }
    await walk([], 0);
    return found;
  }

  const anColsCache = {}; // path -> {cols, n}（已加载数据的缓存）
  let MOCK_ARCHIVES = [];

  function initAnalyze() {
    $('#src-select').addEventListener('change', (e) => switchAnalyzeSource(e.target.value));
    $('#xaxis-select').addEventListener('change', (e) => {
      anState.xKey = e.target.value;
      renderCurveList();
      rebuildAnalyze();
    });
    if (API.mode === 'live') {
      collectLiveArchives().then(list => {
        syncAnalyzeSources(list);
        switchAnalyzeSource(anState.srcId);
      });
    } else {
      Promise.all(['2026/2026-9/2026-09-12/[2026-09-12 09.15.03] Task 1 变温输运-升温.qdt',
        '2026/2026-9/2026-09-12/[2026-09-12 10.02.41] Task 2 变温输运-降温.qdt',
        '2026/2026-9/2026-09-12/[2026-09-12 14.30.00] Task 4 磁滞回线.qdt',
        '2026/2026-9/2026-09-11/[2026-09-11 16.44.12] Task 2 室温稳定性.qdt'
      ].map(p => API.loadFile(p).then(d => { anColsCache[p] = { cols: d.cols, n: d.n, task: d.task }; }))).then(() => {
        MOCK_ARCHIVES = Object.keys(anColsCache).map(p => ({ path: p, file: anColsCache[p].task }));
        syncAnalyzeSources();
        afterSourceReady();
      });
    }
  }

  function curSourceCols() {
    const src = anSources.find(s => s.id === anState.srcId);
    if (!src) return null;
    if (src.live) {
      const cols = [{ key: 'elapsed', unit: 's', data: liveCharts[0].buf.x.slice() }];
      liveCharts.forEach(c => cols.push({ key: c.key.split('/')[1] || c.key, unit: c.unit, data: c.buf.y.slice() }));
      return { cols: cols, n: cols[0].data.length };
    }
    return anColsCache[src.path] || null;
  }

  function curveExpr(cv) {
    const src0 = curSourceCols();
    const colName = (k) => {
      const c = src0 ? src0.cols.find(c => c.key === k) : null;
      return c ? (c.label || c.key) + (c.unit ? '(' + c.unit + ')' : '') : k;
    };
    const base = colName(cv.col);
    switch (cv.op) {
      case 'mov': return base + ' · 滑动平均(w=' + cv.w + ')';
      case 'diff': return base + ' − ' + colName(cv.operand);
      case 'ratio': return base + ' ÷ ' + colName(cv.operand);
      case 'scale': return base + ' × ' + cv.k;
      case 'norm': return base + ' · 归一化';
      default: return base;
    }
  }

  function computeCurve(cv, cols, xdata) {
    const col = cols.find(c => c.key === cv.col) || cols[1];
    let y = Array.from(col.data);
    switch (cv.op) {
      case 'mov': y = movingAvg(y, cv.w); break;
      case 'diff': {
        const b = cols.find(c => c.key === cv.operand);
        if (b) y = y.map((v, i) => v - b.data[Math.min(i, b.data.length - 1)]);
        break;
      }
      case 'ratio': {
        const b = cols.find(c => c.key === cv.operand);
        if (b) y = y.map((v, i) => { const d = b.data[Math.min(i, b.data.length - 1)]; return d ? v / d : NaN; });
        break;
      }
      case 'scale': y = y.map(v => v * cv.k); break;
      case 'norm': {
        let mn = Infinity, mx = -Infinity;
        for (const v of y) { if (v !== v) continue; if (v < mn) mn = v; if (v > mx) mx = v; }
        const rg = mx - mn || 1;
        y = y.map(v => (v - mn) / rg);
        break;
      }
    }
    return y;
  }

  function renderCurveList() {
    const list = $('#curve-list');
    const cols = (curSourceCols() || { cols: [] }).cols;
    list.replaceChildren();
    anState.curves.forEach((cv, i) => {
      const row = el('div', 'crow');
      const top = el('div', 'crow-top');
      const dot = el('span', 'cdot');
      dot.style.background = PALETTE[i % PALETTE.length];
      const colSel = el('select', 'sel');
      cols.forEach(c => {
        if (c.key === anState.xKey) return;
        const op = el('option', '', (c.label || c.key) + (c.unit ? ' (' + c.unit + ')' : ''));
        op.value = c.key;
        if (c.key === cv.col) op.selected = true;
        colSel.append(op);
      });
      colSel.addEventListener('change', () => { cv.col = colSel.value; rebuildAnalyze(); });
      const opSel = el('select', 'sel');
      OPS.forEach(([v, lbl]) => {
        const op = el('option', '', lbl);
        op.value = v;
        if (v === cv.op) op.selected = true;
        opSel.append(op);
      });
      opSel.addEventListener('change', () => { cv.op = opSel.value; renderCurveList(); rebuildAnalyze(); });
      const eye = el('button', 'icon-btn' + (cv.on ? '' : ' dim'), '👁');
      eye.title = '显示 / 隐藏';
      eye.addEventListener('click', () => { cv.on = !cv.on; renderCurveList(); rebuildAnalyze(); });
      const del = el('button', 'icon-btn danger', '✕');
      del.title = '删除曲线';
      del.addEventListener('click', () => { anState.curves.splice(i, 1); renderCurveList(); rebuildAnalyze(); });
      top.append(dot, colSel, opSel, el('span', 'flex1'), eye, del);
      row.append(top);
      // 参数行
      const pr = el('div', 'crow-param');
      if (cv.op === 'mov') {
        pr.append(el('span', '', '窗口 w = ' + cv.w));
        const rng = el('input');
        rng.type = 'range'; rng.min = 3; rng.max = 501; rng.step = 2; rng.value = cv.w;
        rng.addEventListener('input', () => { cv.w = +rng.value; pr.querySelector('span').textContent = '窗口 w = ' + cv.w; });
        rng.addEventListener('change', rebuildAnalyze);
        pr.append(rng);
      } else if (cv.op === 'diff' || cv.op === 'ratio') {
        pr.append(el('span', '', cv.op === 'diff' ? 'B =' : '除以 ='));
        const bsel = el('select', 'sel');
        cols.forEach(c => {
          if (c.key === anState.xKey || c.key === cv.col) return;
          const op = el('option', '', c.key);
          op.value = c.key;
          if (c.key === cv.operand) op.selected = true;
          bsel.append(op);
        });
        if (!cv.operand && bsel.options.length) cv.operand = bsel.options[0].value;
        bsel.addEventListener('change', () => { cv.operand = bsel.value; rebuildAnalyze(); });
        pr.append(bsel);
      } else if (cv.op === 'scale') {
        pr.append(el('span', '', '系数 k ='));
        const inp = el('input', 'num');
        inp.type = 'number'; inp.step = 'any'; inp.value = cv.k;
        inp.addEventListener('change', () => { cv.k = +inp.value || 1; rebuildAnalyze(); });
        pr.append(inp);
      }
      if (pr.childNodes.length) row.append(pr);
      list.append(row);
    });
    if (!anState.curves.length) list.append(el('div', 'empty-hint', '暂无曲线，点击下方按钮添加'));
  }

  function rebuildAnalyze() {
    const srcSel = anSources.find(s => s.id === anState.srcId);
    const src = curSourceCols();
    const box = $('#analyze-chart');
    box.replaceChildren();
    if (!srcSel) {
      box.append(el('div', 'empty-hint', '请先选择数据来源'));
      return;
    }
    if (!src || !src.n) {
      if (!srcSel.live && !anColsCache[srcSel.path]) {
        ensureSourceCols(srcSel);
        box.append(el('div', 'empty-hint', '数据加载中…'));
      } else {
        box.append(el('div', 'empty-hint', '当前来源暂无数据'));
      }
      return;
    }
    const xcol = src.cols.find(c => c.key === anState.xKey) || src.cols[0];
    const vis = anState.curves.filter(c => c.on);
    const ys = vis.map(cv => computeCurve(cv, src.cols, xcol.data));
    const dec = decimate(xcol.data, ys, 20000);
    const defs = vis.map((cv, i) => ({
      label: curveExpr(cv),
      stroke: PALETTE[anState.curves.indexOf(cv) % PALETTE.length],
      width: 1.5,
      points: { show: false }
    }));
    anChart = makeChart(box, defs, { legend: true, initData: [dec.x].concat(dec.ys) });
    renderAnStats(src, vis, ys);
  }

  function renderAnStats(src, vis, ys) {
    const tb = $('#curve-stats');
    tb.replaceChildren();
    const table = el('table', 'stats-table');
    table.innerHTML = '<thead><tr><th>曲线</th><th>最小</th><th>最大</th><th>均值</th><th>σ</th><th>有效点</th></tr></thead>';
    const body = el('tbody');
    vis.forEach((cv, i) => {
      const s = stats(ys[i]);
      body.append(el('tr', '', '<td>' + esc(curveExpr(cv)) + '</td>' +
        '<td>' + s.min.toPrecision(5) + '</td><td>' + s.max.toPrecision(5) + '</td>' +
        '<td>' + s.mean.toPrecision(5) + '</td><td>' + s.std.toPrecision(4) + '</td><td>' + s.n.toLocaleString() + '</td>'));
    });
    table.append(body);
    tb.append(table);
  }

  /* ---- 导出 ---- */
  function download(name, mime, content) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: mime }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  $('#btn-export-csv').addEventListener('click', () => {
    const src = curSourceCols();
    if (!src) return;
    const xcol = src.cols.find(c => c.key === anState.xKey) || src.cols[0];
    const vis = anState.curves.filter(c => c.on);
    const ys = vis.map(cv => computeCurve(cv, src.cols, xcol.data));
    const n = Math.min(xcol.data.length, ...ys.map(y => y.length));
    let csv = '\uFEFF' + ['X_' + xcol.key + '(' + xcol.unit + ')']
      .concat(vis.map((cv, i) => 'C' + (i + 1) + '_' + curveExpr(cv).replace(/[,\n]/g, ' '))).join(',') + '\n';
    for (let i = 0; i < n; i++) {
      const row = [xcol.data[i]];
      for (const y of ys) row.push(y[i]);
      csv += row.map(v => (v === undefined || v !== v) ? '' : String(v)).join(',') + '\n';
    }
    download('processed_' + new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-') + '.csv', 'text/csv', csv);
  });
  $('#btn-export-json').addEventListener('click', () => {
    const src = curSourceCols();
    if (!src) return;
    const xcol = src.cols.find(c => c.key === anState.xKey) || src.cols[0];
    const vis = anState.curves.filter(c => c.on);
    const ys = vis.map(cv => computeCurve(cv, src.cols, xcol.data));
    download('processed.json', 'application/json', JSON.stringify({
      source: anState.srcId, x: { key: xcol.key, unit: xcol.unit, data: Array.from(xcol.data) },
      curves: vis.map((cv, i) => ({ expr: curveExpr(cv), data: Array.from(ys[i]) }))
    }));
  });
  $('#add-curve').addEventListener('click', () => {
    const src = curSourceCols();
    if (!src) return;
    const cand = src.cols.find(c => c.key !== anState.xKey);
    anState.curves.push({ col: cand ? cand.key : '', op: 'raw', operand: null, k: 1, w: 51, on: true });
    renderCurveList();
    rebuildAnalyze();
  });

  /* ================= AI 助手（复用桌面端 QInsControlAI 会话；mock 为回声演示） ================= */
  let aiBuilt = false, aiSig = '', aiPollTimer = null;

  // AI 回复渲染为 markdown（marked + DOMPurify，库缺失时退化为纯文本）
  function fillMd(div, text) {
    if (window.marked && window.DOMPurify) {
      const holder = el('div', 'md');
      try {
        holder.innerHTML = DOMPurify.sanitize(marked.parse(text));
      } catch (e) {
        holder.textContent = text;
      }
      div.append(holder);
    } else {
      div.append(document.createTextNode(text));
    }
  }

  function renderAiState(s) {
    const box = $('#ai-messages');
    $('#ai-provider').textContent = s.provider || '';
    if (!s.enable) {
      box.replaceChildren(el('div', 'ai-disabled', 'AI 功能未启用：请在桌面端 Settings → AI 中配置 provider'));
      $('#ai-send').disabled = $('#ai-input').disabled = true;
      return;
    }
    $('#ai-send').disabled = $('#ai-input').disabled = false;
    $('#ai-send').style.display = s.busy ? 'none' : '';
    $('#ai-stop').style.display = s.busy ? '' : 'none';
    const sig = s.messages.length + '|' + s.inflight.length + '|' + (s.busy ? 1 : 0) + '|' +
      (s.toolsteps ? s.toolsteps.length : 0);
    if (sig === aiSig) return;
    aiSig = sig;
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    const frag = document.createDocumentFragment();
    if (!s.messages.length && !s.inflight) {
      frag.append(el('div', 'ai-empty',
        '与桌面端共享同一 AI 会话<br>在桌面端发起的对话也会出现在这里<br><br>Enter 发送 · Shift+Enter 换行'));
    }
    for (const m of s.messages) {
      if (m.role === 'tool') continue;
      const div = el('div', 'msg ' + m.role);
      div.append(el('span', 'role', m.role === 'user' ? 'YOU' : 'AI'));
      if (m.reasoning) {
        const det = el('details', 'reasoning');
        det.append(el('summary', '', '思考过程'));
        det.append(el('div', '', m.reasoning));
        div.append(det);
      }
      for (const im of (m.images || [])) div.append(el('span', 'ai-imgchip', '🖼 ' + (im.name || 'image')));
      if (m.role === 'assistant') fillMd(div, m.content);
      else div.append(document.createTextNode(m.content));
      frag.append(div);
    }
    if (s.busy && (s.inflight || s.reasoning)) {
      const div = el('div', 'msg assistant streaming');
      div.append(el('span', 'role', 'AI'));
      if (s.reasoning) {
        const det = el('details', 'reasoning');
        det.append(el('summary', '', '思考过程'));
        det.append(el('div', '', s.reasoning));
        div.append(det);
      }
      fillMd(div, s.inflight || '…');
      frag.append(div);
    }
    box.replaceChildren(frag);
    if (nearBottom) box.scrollTop = box.scrollHeight;
  }

  function renderAiTools(steps) {
    const box = $('#ai-tools');
    if (box) box.replaceChildren(...steps.map(t =>
      el('div', 'ai-toolstep', '⚙ <b>' + esc(t.name) + '</b> ' + esc(t.arguments.slice(0, 80)) +
        ' → ' + esc(t.result.slice(0, 80)))));
  }

  async function pollAi() {
    try {
      const s = await API.aiState();
      renderAiState(s);
      renderAiTools(s.toolsteps || []);
    } catch (e) { /* 后端未就绪时静默 */ }
  }

  /* AI 附件：网页端剪贴板贴图（paste 事件 → FileReader → base64），mime/数量/大小由后端统一校验 */
  let aiPendingImgs = [];
  function renderPendingImgs() {
    const box = $('#ai-imgs');
    if (!box) return;
    box.replaceChildren(...aiPendingImgs.map((im, i) => {
      const chip = el('span', 'ai-imgchip', '🖼 ' + im.name + ' ');
      const x = el('a', '', '×');
      x.style.cursor = 'pointer';
      x.addEventListener('click', () => { aiPendingImgs.splice(i, 1); renderPendingImgs(); });
      chip.append(x);
      return chip;
    }));
  }
  function bindAiPaste() {
    const input = $('#ai-input');
    if (!input) return;
    input.addEventListener('paste', (e) => {
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      let handled = false;
      for (const it of items) {
        if (it.kind === 'file' && it.type.startsWith('image/')) {
          handled = true;
          const f = it.getAsFile();
          if (!f) continue;
          const reader = new FileReader();
          reader.onload = () => {
            const s = String(reader.result || '');
            const b64 = s.slice(s.indexOf(',') + 1);
            if (b64.length * 0.75 > 4 * 1024 * 1024) { console.warn('[AI] image >4MB dropped'); return; }
            aiPendingImgs.push({ mime: it.type === 'image/jpg' ? 'image/jpeg' : it.type, b64: b64, name: f.name || 'clipboard.png' });
            renderPendingImgs();
          };
          reader.readAsDataURL(f);
        }
      }
      if (handled) e.preventDefault();
    });
  }
  function sendAi() {
    const input = $('#ai-input');
    const text = input.value.trim();
    if (!text && !aiPendingImgs.length) return;
    input.value = '';
    const imgs = aiPendingImgs.slice();
    aiPendingImgs = [];
    renderPendingImgs();
    const agent = $('#ai-agent').checked;
    API.aiSend(text, agent, imgs).then(pollAi).catch(() => { input.value = text; aiPendingImgs = imgs; renderPendingImgs(); });
    // 立即显示用户气泡（本地乐观插入）
    pollAi();
  }

  function initAi() {
    if (aiBuilt) return;
    aiBuilt = true;
    $('#ai-send').addEventListener('click', sendAi);
    $('#ai-stop').addEventListener('click', () => API.aiStop().then(pollAi));
    $('#ai-new').addEventListener('click', () => API.aiNew().then(() => { aiSig = ''; pollAi(); }));
    $('#ai-input').addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); sendAi(); }
    });
    bindAiPaste();
    pollAi();
    aiPollTimer = setInterval(() => {
      document.querySelector('#view-ai').classList.contains('active') && pollAi();
    }, 900);
  }

  /* ================= 启动 ================= */
  (async function boot() {
    await API.detect();   // 探测同源 Julia 后端：有则 live，无则 mock
    if (API.mode === 'live') {
      $('#pill-mock').style.display = 'none';
      $('#pill-conn').innerHTML = '<span class="dot green"></span>Julia 后端';
    }
    initLive();
    onViewShown('live');
  })();
})();
