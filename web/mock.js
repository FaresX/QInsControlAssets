/* 模拟数据层 —— 仅供 UI 设计评审。
   接入真实后端时：删除本文件，并在 index.html 中移除引用、app.js 中切换 API.mode='live'。 */
window.MOCK_BACKEND = (function () {
  'use strict';

  // ---------- 随机工具 ----------
  function randn() {
    let u = 0, v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  function rw(v, step, min, max) {
    v += (Math.random() - 0.5) * step;
    return v < min ? min : v > max ? max : v;
  }
  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- 任务状态 ----------
  const status = {
    running: true,
    blocked: false,
    interrupted: false,
    task: '变温输运测量',
    taskIndex: 3,
    oldi: 3,
    savepath: 'D:/ExpData/2026/2026-9/2026-09-12/[2026-09-12 09.15.03] Task 3 变温输运测量.qdt',
    startedAt: Date.now() / 1000 - 83 * 60,
    totalPoints: 12480
  };

  const progress = [
    { name: '温度扫描 1.4K → 300K', cur: 528, total: 1500 },
    { name: '磁场扫描 0 → 9 T', cur: 5580, total: 9000 }
  ];

  // ---------- 物理量模拟 ----------
  const st = { T: 4.23, B: 6.20, R: 85, I: 9.8e-6, V: 8.3e-4 };

  const channels = [
    {
      key: 'LakeShore336/TempA/TCPIP0::192.168.1.12::7777', short: 'TempA',
      instr: 'LakeShore 336', addr: 'TCPIP0::192.168.1.12', unit: 'K',
      digits: 3, get: () => st.T
    },
    {
      key: 'K2000/Resistance/GPIB0::16::INSTR', short: 'R',
      instr: 'Keithley 2000', addr: 'GPIB0::16::INSTR', unit: 'Ω',
      digits: 3, get: () => st.R
    },
    {
      key: 'K2400/Current/GPIB0::05::INSTR', short: 'I',
      instr: 'Keithley 2400', addr: 'GPIB0::05::INSTR', unit: 'A',
      si: true, get: () => st.I
    },
    {
      key: 'K2400/Voltage/GPIB0::05::INSTR', short: 'V',
      instr: 'Keithley 2400', addr: 'GPIB0::05::INSTR', unit: 'V',
      si: true, get: () => st.V
    },
    {
      key: 'IPS120/Field/TCPIP0::192.168.1.20::7020', short: 'B',
      instr: 'Oxford IPS 120', addr: 'TCPIP0::192.168.1.20', unit: 'T',
      digits: 4, get: () => st.B
    }
  ];

  function tick() {
    st.T = rw(st.T, 0.05, 1.6, 300);
    st.B = rw(st.B, 0.008, 0, 9);
    st.R = 82 + Math.pow(st.T, 1.35) * 0.9 + randn() * 0.4;
    st.I = 9.8e-6 + randn() * 1.5e-7 + Math.sin(Date.now() / 4000) * 2e-7;
    st.V = st.I * st.R + randn() * 1e-5;
    progress[0].cur = Math.min(progress[0].total, progress[0].cur + (Math.random() < 0.25 ? 1 : 0));
    progress[1].cur = Math.min(progress[1].total, progress[1].cur + (Math.random() < 0.15 ? 1 : 0));
    status.totalPoints += 2;
  }

  // ---------- 归档数据集（确定性生成，含回滞） ----------
  function makeArchive(seed, tMin, tMax, r0) {
    const rnd = mulberry32(seed);
    const n = 36000;
    const t = new Float64Array(n), T = new Float64Array(n), R = new Float64Array(n),
          I = new Float64Array(n), V = new Float64Array(n);
    const half = n / 2;
    for (let i = 0; i < n; i++) {
      const frac = i / (n - 1);
      t[i] = frac * 5 * 3600; // 5 小时
      const up = i < half ? frac * 2 : (1 - frac) * 2; // 0→1→0
      const Tt = tMin + Math.pow(up, 0.85) * (tMax - tMin);
      T[i] = Tt + rnd() * 0.02 * tMax;
      const hyst = i >= half ? 3.5 : 0; // 降温支路偏移
      R[i] = r0 + Math.pow(Tt, 1.32) * 0.88 + hyst + rnd() * (0.3 + Tt * 0.004);
      I[i] = 9.8e-6 + rnd() * 2e-7;
      V[i] = I[i] * R[i];
    }
    return {
      cols: [
        { key: 't', unit: 's', data: t },
        { key: 'TempA', unit: 'K', data: T },
        { key: 'R', unit: 'Ω', data: R },
        { key: 'I', unit: 'A', data: I },
        { key: 'V', unit: 'V', data: V }
      ],
      n: n
    };
  }

  function makeMapArchive() {
    const rnd = mulberry32(77);
    const nx = 200, ny = 240;
    const gate = new Float64Array(nx), bias = new Float64Array(ny);
    const z = new Float64Array(nx * ny);
    for (let i = 0; i < nx; i++) gate[i] = -10 + (20 * i) / (nx - 1);
    for (let j = 0; j < ny; j++) bias[j] = -20 + (40 * j) / (ny - 1);
    for (let j = 0; j < ny; j++) {
      const b = bias[j];
      for (let i = 0; i < nx; i++) {
        const g = gate[i];
        const edge = Math.abs(b) - (3.2 + 0.06 * g * g); // 相干峰弧线
        const v =
          4.5 * Math.exp(-(edge * edge) / 1.8) +
          1.2 * Math.exp(-(b * b) / 0.4) * Math.exp(-(g * g) / 20) + // 零偏反常
          0.35 * Math.exp(-Math.abs(b) / 6) +
          rnd() * 0.18;
        z[j * nx + i] = v;
      }
    }
    return {
      cols: [
        { key: 'Gate', unit: 'V', data: gate },
        { key: 'Bias', unit: 'mV', data: bias }
      ],
      n: nx,
      map2d: {
        key: 'dIdV', unit: 'a.u.', data: z, nx: nx, ny: ny,
        xname: 'Gate', yname: 'Bias', zname: 'dIdV', xunit: ' V', yunit: ' mV',
        xmin: -10, xmax: 10, ymin: -20, ymax: 20
      }
    };
  }

  const explog = [
    '样品: NbN-03 / 器件 D2 (Hall bar)',
    '目标: 变温电阻曲线, 1.4K→300K→1.4K',
    '偏置: K2400 恒流 9.8 µA, K2000 四线法测 R',
    '',
    '10:02 换样后真空腔压强 2.1e-4 Pa',
    '11:47 30K 附近出现弱反常, 已记录截图',
    '13:20 回温支路 120K 泄漏加剧, 关注回滞'
  ].join('\n');

  const archives = [
    {
      file: '[2026-09-12 09.15.03] Task 1 变温输运-升温.qdt',
      path: '2026/2026-9/2026-09-12/[2026-09-12 09.15.03] Task 1 变温输运-升温.qdt',
      task: 'Task 1 变温输运-升温', valid: true, size: 1.21e6, mtime: '09:15',
      explog: explog, columntypes: 'Float64 × 4', dataset: makeArchive(11, 1.4, 300, 82)
    },
    {
      file: '[2026-09-12 10.02.41] Task 2 变温输运-降温.qdt',
      path: '2026/2026-9/2026-09-12/[2026-09-12 10.02.41] Task 2 变温输运-降温.qdt',
      task: 'Task 2 变温输运-降温', valid: false, size: 0.98e6, mtime: '10:02',
      explog: '中断于 120K (仪器通信超时)\n数据不完整', columntypes: 'Float64 × 4',
      dataset: makeArchive(22, 300, 1.4, 88)
    },
    {
      file: '[2026-09-12 14.30.00] Task 4 磁滞回线.qdt',
      path: '2026/2026-9/2026-09-12/[2026-09-12 14.30.00] Task 4 磁滞回线.qdt',
      task: 'Task 4 磁滞回线', valid: true, size: 2.34e6, mtime: '14:30',
      explog: '固定 T=4.2K, B: -9T→9T→-9T', columntypes: 'Float64 × 2 · String × 1',
      dataset: makeArchive(33, 4.0, 4.5, 84)
    },
    {
      file: '[2026-09-12 11.45.00] Task 5 二维mapping.qdt',
      path: '2026/2026-9/2026-09-12/[2026-09-12 11.45.00] Task 5 二维mapping.qdt',
      task: 'Task 5 二维mapping', valid: true, size: 4.62e6, mtime: '11:45',
      explog: '门电压 -10→10 V × 偏压 -20→20 mV, T = 4.2K\n零偏反常在 g≈0 处最明显\n相干峰随 |g|² 展宽', columntypes: 'Float64 × 4',
      dataset: makeMapArchive()
    },
    {
      file: '[2026-09-11 16.44.12] Task 2 室温稳定性.qdt',
      path: '2026/2026-9/2026-09-11/[2026-09-11 16.44.12] Task 2 室温稳定性.qdt',
      task: 'Task 2 室温稳定性', valid: true, size: 0.62e6, mtime: '昨天 16:44',
      explog: '295K 定点漂移测试, 12h', columntypes: 'Float64 × 4',
      dataset: makeArchive(44, 294, 296, 96)
    }
  ];

  // ---------- 文件树 ----------
  const tree = {
    name: 'ExpData',
    dirs: [
      {
        name: '2026',
        dirs: [
          {
            name: '2026-9',
            dirs: [
              {
                name: '2026-09-12',
                dirs: [],
                files: [
                  { file: '[2026-09-12 14.30.00] Task 4 磁滞回线.qdt', path: archives[2].path, valid: true, size: 2.34e6, mtime: '14:30' },
                  { file: '[2026-09-12 11.45.00] Task 5 二维mapping.qdt', path: archives[3].path, valid: true, size: 4.62e6, mtime: '11:45' },
                  { file: '[2026-09-12 10.02.41] Task 2 变温输运-降温.qdt.cache', cache: true, size: 0.31e6, mtime: '10:02' },
                  { file: '[2026-09-12 10.02.41] Task 2 变温输运-降温.cfg.cache', cache: true, size: 0.04e6, mtime: '10:02' },
                  { file: '[2026-09-12 10.02.41] Task 2 变温输运-降温.qdt', path: archives[1].path, valid: false, size: 0.98e6, mtime: '10:02' },
                  { file: '[2026-09-12 09.15.03] Task 1 变温输运-升温.qdt', path: archives[0].path, valid: true, size: 1.21e6, mtime: '09:15' }
                ]
              },
              {
                name: '2026-09-11',
                dirs: [],
                files: [
                  { file: '[2026-09-11 16.44.12] Task 2 室温稳定性.qdt', path: archives[4].path, valid: true, size: 0.62e6, mtime: '昨天 16:44' }
                ]
              }
            ],
            files: []
          }
        ],
        files: []
      }
    ],
    files: []
  };

  // ---------- 二维实时图（模拟 Widget 经 EXTRADATA 通道推送） ----------
  const mapCh = { key: 'Widget/Map2D/EXTRADATA', instr: '自定义 Widget', addr: 'EXTRADATA' };
  const MAP = { nx: 160, ny: 120, x0: -8, x1: 8, y0: -2, y1: 2, data: new Float64Array(160 * 120) };
  function tickMap(t) {
    const { nx, ny, x0, x1, y0, y1, data } = MAP;
    const dx = (x1 - x0) / nx, dy = (y1 - y0) / ny;
    const c1x = 3.2 * Math.sin(t * 0.13), c1y = 0.55 * Math.cos(t * 0.09);
    const c2x = -2.6 * Math.cos(t * 0.07), c2y = -0.45 * Math.sin(t * 0.11);
    for (let j = 0; j < ny; j++) {
      const y = y0 + (j + 0.5) * dy;
      for (let i = 0; i < nx; i++) {
        const x = x0 + (i + 0.5) * dx;
        data[j * nx + i] =
          3 * Math.exp(-(((x - c1x) * (x - c1x) + (y - c1y) * (y - c1y)) / 1.4)) +
          1.6 * Math.exp(-(((x - c2x) * (x - c2x) + 2.2 * (y - c2y) * (y - c2y)) / 3)) +
          0.08 * (Math.random() - 0.5);
      }
    }
  }
  function mapSnapshot() {
    return {
      key: 'dIdV', nx: MAP.nx, ny: MAP.ny, data: MAP.data.slice(),
      xmin: MAP.x0, xmax: MAP.x1, ymin: MAP.y0, ymax: MAP.y1,
      xname: 'Gate', yname: 'Bias', zname: '信号', xunit: ' mV', yunit: ' mV', zunit: 'a.u.'
    };
  }

  /* 模拟 AI 助手（与真实 QInsControlAI 状态同形）：回声机器人 + 假流式 */
  const MOCK_AI = {
    st: {
      enable: true, busy: false, provider: 'mock / echo-model',
      conversations: [{ title: '演示会话', current: true, n: 0 }],
      messages: [], inflight: '', reasoning: '', toolsteps: []
    },
    _timer: null,
    _done() {
      const s = this.st;
      if (s.inflight) s.messages.push({ role: 'assistant', content: s.inflight, reasoning: '' });
      s.inflight = ''; s.reasoning = ''; s.busy = false;
    },
    getState() { return JSON.parse(JSON.stringify(this.st)); },
    send(text, agent) {
      const s = this.st;
      s.messages.push({ role: 'user', content: text, reasoning: '' });
      s.busy = true; s.inflight = ''; s.reasoning = '';
      s.conversations[0].n = s.messages.length;
      clearInterval(this._timer);
      const reply = agent
        ? '（mock·Agent 模式）已调用工具 `ai_context_snapshot` 获取实验状态。\n\n## 实验现状\n\n| 量 | 当前值 | 状态 |\n|---|---|---|\n| 温度 TempA | 4.12 K | 稳定 |\n| 电阻 R | 87.4 Ω | 正常 |\n\n关于「' + text + '」：接入真实后端后，Agent 模式允许 AI 调用读写工具（与桌面端开关一致）。'
        : '（mock 演示回复）你说的是：**「' + text + '」**\n\n接入真实后端后，这里由 QInsControlAI 流式回答，桌面端与网页共享同一会话与存档。markdown 渲染示例：\n\n```julia\n@sweep 64 "B" begin\n    rmpamp!()\nend\n```\n\n- 支持 **加粗**、`行内代码`、表格\n- 支持标题与列表';
      let i = 0;
      this._timer = setInterval(() => {
        i += 3;
        s.inflight = reply.slice(0, i);
        if (i >= reply.length) { clearInterval(this._timer); this._done(); }
      }, 30);
      return Promise.resolve({ ok: true });
    },
    stop() {
      clearInterval(this._timer);
      this.st.busy && this._done();
      return Promise.resolve({ ok: true });
    },
    new() {
      clearInterval(this._timer);
      const s = this.st;
      s.conversations.forEach(c => (c.current = false));
      s.conversations.unshift({ title: '新对话', current: true, n: 0 });
      s.messages = []; s.inflight = ''; s.busy = false;
      return Promise.resolve({ ok: true });
    }
  };

  // ---------- 对外接口（与未来真实后端同形） ----------
  let listeners = null;
  let liveTimer = null;
  let emitCount = 0;

  function emit() {
    tick();
    const t = Date.now() / 1000;
    emitCount++;
    for (const ch of channels) {
      listeners.onPoint(ch, t, ch.get());
    }
    status.totalPoints = status.totalPoints; // 由 tick 递增
    listeners.onStatus(Object.assign({}, status));
    listeners.onProgress(progress.map(p => Object.assign({}, p)));
    listeners.onChannels(channels.map(c => ({
      key: c.key, short: c.short, instr: c.instr, addr: c.addr,
      unit: c.unit, si: c.si, digits: c.digits, v: c.get()
    })));
    // 二维图 1 Hz 演化（模拟 Widget 经 EXTRADATA 推送）
    if (listeners.onMap && emitCount % 5 === 0) {
      tickMap(t);
      listeners.onMap(mapCh, t, mapSnapshot());
    }
  }

  window.MOCK_AI = MOCK_AI;
  return {
    mode: 'mock',
    getStatus() { return Promise.resolve(Object.assign({}, status)); },
    listFiles(segs) {
      let node = tree;
      for (const s of segs) {
        const next = node.dirs.find(d => d.name === s);
        if (!next) break;
        node = next;
      }
      return Promise.resolve({ segs: segs.slice(), dirs: node.dirs, files: node.files });
    },
    loadFile(path) {
      const a = archives.find(x => x.path === path);
      if (!a) return Promise.reject(new Error('mock: file not found'));
      return Promise.resolve({
        file: a.file, path: a.path, task: a.task, valid: a.valid,
        size: a.size, mtime: a.mtime, explog: a.explog, columntypes: a.columntypes,
        cols: a.dataset.cols, n: a.dataset.n, map2d: a.dataset.map2d || null
      });
    },
    // 预置历史: 打开页面即填满 120s 曲线窗口（600 × 0.2s）
    subscribeLive(handlers) {
      listeners = handlers;
      const t0 = Date.now() / 1000;
      for (let i = 600; i > 0; i--) {
        tick();
        const t = t0 - i * 0.2;
        for (const ch of channels) handlers.onPoint(ch, t, ch.get());
        if (i % 5 === 0) tickMap(t);
      }
      if (handlers.onStreams) handlers.onStreams(channels.map(c => c.key));
      if (handlers.onMap) handlers.onMap(mapCh, t0, mapSnapshot());
      listeners.onStatus(Object.assign({}, status));
      listeners.onProgress(progress.map(p => Object.assign({}, p)));
      listeners.onChannels(channels.map(c => ({
        key: c.key, short: c.short, instr: c.instr, addr: c.addr,
        unit: c.unit, si: c.si, digits: c.digits, v: c.get()
      })));
      liveTimer = setInterval(emit, 200);
      return function unsubscribe() { clearInterval(liveTimer); };
    }
  };
})();
