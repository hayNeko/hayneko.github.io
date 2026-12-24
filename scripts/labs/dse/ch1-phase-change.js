/**
 * ch1-phase-change.js — 04 冰的加熱曲線與潛熱
 *
 * 左圖為 −20 °C 冰加熱至 120 °C 水蒸氣的完整 T–t 曲線（含兩段水平相變平台，
 * 標出「能量用於克服分子間作用力」），支援直接拖動時間遊標跳轉。右框以 36 個
 * 分子呈現固體晶格振動 → 液體流動 → 氣體高速彈跳的微觀排布。
 */
(function () {
	'use strict';

	window.DSELab.define('phase-change', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;

		/* DSE 標準物理常數 */
		var C_ICE = 2100;          /* J kg⁻¹ K⁻¹ */
		var C_WATER = 4200;        /* J kg⁻¹ K⁻¹ */
		var C_STEAM = 2010;        /* J kg⁻¹ K⁻¹ */
		var L_F = 3.34e5;          /* 熔化比潛熱 J kg⁻¹ */
		var L_V = 2.26e6;          /* 汽化比潛熱 J kg⁻¹ */
		var T0 = -20;
		var T_MELT = 0;
		var T_BOIL = 100;
		var T_END = 120;
		var T_PLOT_MIN = -30;
		var T_PLOT_MAX = 130;

		var N_MOL = 36;            /* 6×6 晶格 */
		var GRID_SIDE = 6;
		var NO_DASH = [];

		var STAGE_NAMES = [
			'固體升溫（冰）',
			'熔化平台（0 °C）',
			'液體升溫（水）',
			'沸騰平台（100 °C）',
			'氣體升溫（蒸氣）'
		];
		var STAGE_COLORS = ['#2c6496', '#3a8ea8', '#c4832c', '#d15a2a', '#9e2620'];
		var T_TICKS = [-20, 0, 50, 100, 120];
		var CURVE_TEMPS = [T0, T_MELT, T_MELT, T_BOIL, T_BOIL, T_END];

		var state = {
			m: 0.10,
			P: 1000,
			speed: 5,              /* 加熱時間加速倍率: 1 | 5 | 20 */
			playing: !ctx.reduced,
			t: ctx.reduced ? 55.0 : 0.0
		};

		/* 固定分子陣列 (零每幀配置) */
		var molX = new Float32Array(N_MOL);
		var molY = new Float32Array(N_MOL);
		var molVX = new Float32Array(N_MOL);
		var molVY = new Float32Array(N_MOL);
		var molPh = new Float32Array(N_MOL);
		var latX = new Float32Array(N_MOL);
		var latY = new Float32Array(N_MOL);

		var view = null;
		var stopRaf = null;
		var dragging = false;
		var lastTexTime = -1;
		var animT = 0;

		var geo = {
			gx: 0, gy: 0, gw: 0, gh: 0,
			bx: 0, by: 0, bw: 0, bh: 0
		};

		function mk(tag, cls, text) {
			var n = document.createElement(tag);
			if (cls) n.className = cls;
			if (text != null) n.textContent = text;
			return n;
		}
		function num(v, d) {
			return typeof v === 'number' && isFinite(v) ? v.toFixed(d) : '—';
		}
		function setTex(node, src) {
			if (!node) return;
			if (ctx.katex) { ctx.katex(node, src, false); return; }
			if (node.__tex === src) return;
			node.__tex = src;
			if (window.katex && window.katex.render) {
				try { window.katex.render(src, node, { throwOnError: false, displayMode: false }); return; } catch (e) {}
			}
			node.textContent = src;
		}

		function calcProfile(m, P) {
			var q1 = m * C_ICE * 20;
			var q2 = m * L_F;
			var q3 = m * C_WATER * 100;
			var q4 = m * L_V;
			var q5 = m * C_STEAM * 20;
			var qTot = q1 + q2 + q3 + q4 + q5;
			var t1 = q1 / P;
			var t2 = (q1 + q2) / P;
			var t3 = (q1 + q2 + q3) / P;
			var t4 = (q1 + q2 + q3 + q4) / P;
			var t5 = qTot / P;
			return {
				q: [q1, q2, q3, q4, q5],
				qTot: qTot,
				t: [0, t1, t2, t3, t4, t5],
				tTot: t5
			};
		}

		var cachedM = -1;
		var cachedP = -1;
		var cachedProf = null;
		function getProf() {
			if (!cachedProf || cachedM !== state.m || cachedP !== state.P) {
				cachedM = state.m;
				cachedP = state.P;
				cachedProf = calcProfile(state.m, state.P);
			}
			return cachedProf;
		}

		function evalAt(t, prof) {
			var tc = clamp(t, 0, prof.tTot);
			var Q = tc * state.P;
			if (tc <= prof.t[1]) {
				var f1 = tc / Math.max(1e-9, prof.t[1]);
				return { stage: 0, T: T0 + 20 * f1, frac: f1, Q: Q, stageQ: Q, dT: 20 * f1 };
			}
			if (tc <= prof.t[2]) {
				var f2 = (tc - prof.t[1]) / Math.max(1e-9, prof.t[2] - prof.t[1]);
				return { stage: 1, T: T_MELT, frac: f2, Q: Q, stageQ: Q - prof.q[0], dT: 0 };
			}
			if (tc <= prof.t[3]) {
				var f3 = (tc - prof.t[2]) / Math.max(1e-9, prof.t[3] - prof.t[2]);
				return { stage: 2, T: T_MELT + 100 * f3, frac: f3, Q: Q, stageQ: Q - prof.q[0] - prof.q[1], dT: 100 * f3 };
			}
			if (tc <= prof.t[4]) {
				var f4 = (tc - prof.t[3]) / Math.max(1e-9, prof.t[4] - prof.t[3]);
				return { stage: 3, T: T_BOIL, frac: f4, Q: Q, stageQ: Q - prof.q[0] - prof.q[1] - prof.q[2], dT: 0 };
			}
			var f5 = (tc - prof.t[4]) / Math.max(1e-9, prof.t[5] - prof.t[4]);
			return { stage: 4, T: T_BOIL + 20 * f5, frac: f5, Q: Q, stageQ: Q - prof.q[0] - prof.q[1] - prof.q[2] - prof.q[3], dT: 20 * f5 };
		}

		function initMolecules() {
			for (var i = 0; i < N_MOL; i++) {
				var r = Math.floor(i / GRID_SIDE);
				var c = i % GRID_SIDE;
				/* 晶格位置在框下半部 */
				latX[i] = 0.16 + (c / (GRID_SIDE - 1)) * 0.68;
				latY[i] = 0.44 + (r / (GRID_SIDE - 1)) * 0.46;
				molX[i] = latX[i];
				molY[i] = latY[i];
				var ang = ((i * 89 + 17) % 360) * Math.PI / 180;
				molVX[i] = Math.cos(ang);
				molVY[i] = Math.sin(ang);
				molPh[i] = (i * 2.13) % (Math.PI * 2);
			}
		}

		function stepMolecules(dt, ev) {
			/* 依階段更新自由分子速度: 固體固定在晶格, 液體較慢受限於下部, 氣體高速充滿全框 */
			var liquidLimit = 0.34; /* top boundary of liquid zone (canvas y down) */
			var i;
			for (i = 0; i < N_MOL; i++) {
				var isSolid = (ev.stage === 0) || (ev.stage === 1 && i >= Math.round(ev.frac * N_MOL));
				var isGas   = (ev.stage === 4) || (ev.stage === 3 && i < Math.round(ev.frac * N_MOL));
				if (isSolid) continue;

				var spd = isGas
					? 0.92 + 0.25 * clamp((ev.T - 100) / 20, 0, 1)
					: 0.26 + 0.24 * clamp(ev.T / 100, 0, 1);
				molX[i] += molVX[i] * spd * dt;
				molY[i] += molVY[i] * spd * dt;
				var yMin = isGas ? 0.08 : liquidLimit;
				if (molX[i] < 0.07) { molX[i] = 0.07; molVX[i] = Math.abs(molVX[i]); }
				if (molX[i] > 0.93) { molX[i] = 0.93; molVX[i] = -Math.abs(molVX[i]); }
				if (molY[i] < yMin) { molY[i] = yMin; molVY[i] = Math.abs(molVY[i]); }
				if (molY[i] > 0.93) { molY[i] = 0.93; molVY[i] = -Math.abs(molVY[i]); }
			}
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas dl-canvas--drag');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '冰的加熱曲線與潛熱：左側為 −20 °C 至 120 °C 加熱曲線（可拖動跳轉），右側為固液氣分子排布');
		wrap.appendChild(canvas);
		wrap.appendChild(mk('p', 'dl-hint', '拖動曲線上時間遊標跳轉'));
		stage.appendChild(wrap);

		var panel = mk('div', 'dl-lab__panel');

		function fieldGroup(labelText) {
			var g = mk('div', 'dl-panel__group');
			g.appendChild(mk('span', 'dl-panel__label', labelText));
			panel.appendChild(g);
			return g;
		}
		function sliderField(parent, id, labelText, min, max, step, value) {
			var row = mk('div', 'dl-field');
			var lab = mk('label', 'dl-field__label', labelText);
			lab.setAttribute('for', id);
			var input = mk('input', 'dl-range');
			input.type = 'range';
			input.id = id;
			input.min = String(min);
			input.max = String(max);
			input.step = String(step);
			input.value = String(value);
			var out = mk('output', 'dl-field__val');
			out.setAttribute('for', id);
			row.appendChild(lab);
			row.appendChild(input);
			row.appendChild(out);
			parent.appendChild(row);
			return { row: row, input: input, out: out };
		}

		var gParam = fieldGroup('加熱參數');
		var mF = sliderField(gParam, 'pc-m', '冰質量 m', 0.05, 0.50, 0.05, state.m);
		var pF = sliderField(gParam, 'pc-p', '加熱功率 P', 200, 2000, 100, state.P);

		var gCtrl = fieldGroup('播放與時間加速倍率');
		var playRow = mk('div', 'dl-seg');
		var playBtn = mk('button', 'dl-btn ht-btn-compact', '暫停');
		playBtn.type = 'button';
		var resetBtn = mk('button', 'dl-btn ht-btn-compact', '重設');
		resetBtn.type = 'button';
		playRow.appendChild(playBtn);
		playRow.appendChild(resetBtn);
		gCtrl.appendChild(playRow);

		var spRow = mk('div', 'dl-seg');
		var speeds = [1, 5, 20];
		var spBtns = [];
		for (var s = 0; s < speeds.length; s++) {
			(function (sp) {
				var btn = mk('button', 'dl-btn ht-btn-compact' + (sp === state.speed ? ' is-on' : ''), sp + '×');
				btn.type = 'button';
				btn.setAttribute('aria-pressed', sp === state.speed ? 'true' : 'false');
				btn.addEventListener('click', function () {
					state.speed = sp;
					syncSpBtns();
					updateReadoutsAndTex(true);
				});
				spBtns.push({ sp: sp, el: btn });
				spRow.appendChild(btn);
			})(speeds[s]);
		}
		gCtrl.appendChild(spRow);
		gCtrl.appendChild(mk('p', 'ht-scale-note', '1× / 5× / 20× 為加熱時間加速倍率（方便快速觀察完整 5 段曲線，並非慢動作）。'));

		var readouts = mk('div', 'dl-readouts');
		panel.appendChild(readouts);
		function readout(key, derived, wide) {
			var box = mk('span', 'dl-readout' + (wide ? ' ht-wide' : ''));
			box.appendChild(mk('span', 'dl-readout__k', key));
			var val = mk('span', 'dl-readout__v' + (derived ? ' is-derived' : ''), '—');
			box.appendChild(val);
			readouts.appendChild(box);
			return val;
		}
		var outStage = readout('目前階段', true, true);
		var outTemp = readout('T', true, false);
		var outQ = readout('累計 Q', true, false);
		var outTime = readout('t / 總時間', true, true);

		var gLive = fieldGroup('即時公式');
		var liveBox = mk('div', 'dl-live');
		var lr1 = mk('div', 'dl-live__row');
		var tex1 = mk('span', 'dl-live__tex');
		lr1.appendChild(tex1);
		var liveSub = mk('p', 'dl-live__sub', '—');
		liveBox.appendChild(lr1);
		liveBox.appendChild(liveSub);
		gLive.appendChild(liveBox);

		var note = mk('p', 'dl-note', '常數：c_ice = 2100、c_w = 4200、c_s = 2010 J kg⁻¹ K⁻¹，l_f = 3.34×10⁵、l_v = 2.26×10⁶ J kg⁻¹。分子框僅示意 36 顆分子的排列與運動。');
		if (ctx.reduced) note.textContent += ' 已依系統設定顯示靜態快照（可拖動曲線）。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		function syncPlayBtn() {
			playBtn.textContent = state.playing ? '暫停' : '播放';
			playBtn.classList.toggle('is-on', state.playing);
			playBtn.setAttribute('aria-pressed', state.playing ? 'true' : 'false');
		}
		function syncSpBtns() {
			for (var i = 0; i < spBtns.length; i++) {
				var on = spBtns[i].sp === state.speed;
				spBtns[i].el.classList.toggle('is-on', on);
				spBtns[i].el.setAttribute('aria-pressed', on ? 'true' : 'false');
			}
		}

		function updateReadoutsAndTex(forceTex) {
			var prof = getProf();
			var ev = evalAt(state.t, prof);

			mF.out.textContent = num(state.m, 2) + ' kg';
			pF.out.textContent = Math.round(state.P) + ' W';
			outStage.textContent = STAGE_NAMES[ev.stage];
			outTemp.textContent = num(ev.T, 1) + ' °C';
			outQ.textContent = num(ev.Q / 1000, 1) + ' kJ';
			outTime.textContent = num(state.t, 1) + ' / ' + num(prof.tTot, 1) + ' s';

			if (forceTex || lastTexTime < 0 || Math.abs(animT - lastTexTime) >= 0.1) {
				lastTexTime = animT;
				var src = '';
				var sub = '';
				if (ev.stage === 0) {
					src = 'Q = mc_{\\text{ice}}\\Delta T = ' + num(state.m, 2) + '\\times 2100\\times ' + num(ev.dT, 1) + ' = ' + num(ev.stageQ / 1000, 2) + '\\;\\text{kJ}';
					sub = '本段總需 ' + num(prof.q[0] / 1000, 1) + ' kJ · 分子動能增加';
				} else if (ev.stage === 1) {
					src = 'Q = ml_f = ' + num(state.m, 2) + '\\times 3.34\\!\\times\\!10^5 = ' + num(prof.q[1] / 1000, 1) + '\\;\\text{kJ}';
					sub = '已熔化 ' + Math.round(ev.frac * 100) + '% · 能量用於克服分子間作用力';
				} else if (ev.stage === 2) {
					src = 'Q = mc_w\\Delta T = ' + num(state.m, 2) + '\\times 4200\\times ' + num(ev.dT, 1) + ' = ' + num(ev.stageQ / 1000, 2) + '\\;\\text{kJ}';
					sub = '本段總需 ' + num(prof.q[2] / 1000, 1) + ' kJ · 液體升溫';
				} else if (ev.stage === 3) {
					src = 'Q = ml_v = ' + num(state.m, 2) + '\\times 2.26\\!\\times\\!10^6 = ' + num(prof.q[3] / 1000, 1) + '\\;\\text{kJ}';
					sub = '已汽化 ' + Math.round(ev.frac * 100) + '% · l_v 約為 l_f 的 6.8 倍';
				} else {
					src = 'Q = mc_s\\Delta T = ' + num(state.m, 2) + '\\times 2010\\times ' + num(ev.dT, 1) + ' = ' + num(ev.stageQ / 1000, 2) + '\\;\\text{kJ}';
					sub = '本段總需 ' + num(prof.q[4] / 1000, 2) + ' kJ · 蒸氣分子加速運動';
				}
				setTex(tex1, src);
				liveSub.textContent = sub;
			}
		}

		/* ------------------------------------------------------------- 幾何與繪製 */

		function layout(W, H) {
			geo.gx = Math.max(38, W * 0.085);
			geo.gy = 24;
			var boxW = clamp(W * 0.34, 108, 190);
			var gap = Math.max(16, W * 0.04);
			geo.gw = Math.max(130, W - geo.gx - boxW - gap - 12);
			geo.gh = Math.max(110, H - geo.gy - 42);

			geo.bx = geo.gx + geo.gw + gap;
			geo.by = 30;
			geo.bw = boxW;
			geo.bh = Math.max(110, H - geo.by - 42);
		}

		function drawCurve(g, prof, ev) {
			var x = geo.gx, y = geo.gy, w = geo.gw, h = geo.gh;
			function gx(t) { return x + (t / prof.tTot) * w; }
			function gy(T) { return y + h - ((T - T_PLOT_MIN) / (T_PLOT_MAX - T_PLOT_MIN)) * h; }

			/* 框與格線 */
			D.frame(g, x, y, w, h, { color: C.line, width: 1 });
			g.save();
			g.strokeStyle = C.line;
			g.globalAlpha = 0.45;
			g.lineWidth = 0.7;
			for (var i = 0; i < T_TICKS.length; i++) {
				var yy = gy(T_TICKS[i]);
				g.beginPath();
				g.moveTo(x, yy);
				g.lineTo(x + w, yy);
				g.stroke();
			}
			g.restore();

			/* y 軸刻度 */
			for (var tl = 0; tl < T_TICKS.length; tl++) {
				D.label(g, String(T_TICKS[tl]), x - 6, gy(T_TICKS[tl]), { size: 9.5, mono: true, color: C.inkFaint, align: 'right' });
			}
			/* x 軸刻度 */
			for (var xi = 0; xi <= 4; xi++) {
				var tv = (xi / 4) * prof.tTot;
				D.label(g, String(Math.round(tv)), gx(tv), y + h + 11, { size: 9.5, mono: true, color: C.inkFaint, align: 'center' });
			}
			D.label(g, 'T (°C)', x - 4, y - 10, { size: 9.5, mono: true, color: C.inkDim });
			D.label(g, 't (s)', x + w, y + h + 11, { size: 9.5, mono: true, color: C.inkDim, align: 'right' });

			/* 完整 5 段淡線 */
			g.save();
			g.strokeStyle = C.lineStrong;
			g.globalAlpha = 0.45;
			g.lineWidth = 1.6;
			g.lineJoin = 'round';
			g.beginPath();
			for (var p = 0; p < 6; p++) {
				if (p === 0) g.moveTo(gx(prof.t[p]), gy(CURVE_TEMPS[p]));
				else g.lineTo(gx(prof.t[p]), gy(CURVE_TEMPS[p]));
			}
			g.stroke();
			g.restore();

			/* 已加熱段高亮 (依階段上色) */
			for (var seg = 0; seg <= ev.stage; seg++) {
				var tStart = prof.t[seg];
				var tEnd = seg < ev.stage ? prof.t[seg + 1] : state.t;
				var TStart = CURVE_TEMPS[seg];
				var TEnd = seg < ev.stage ? CURVE_TEMPS[seg + 1] : ev.T;
				if (tEnd > tStart) {
					D.line(g, gx(tStart), gy(TStart), gx(tEnd), gy(TEnd), {
						color: STAGE_COLORS[seg], width: 2.6
					});
				}
			}

			/* 平台標註: 能量用於克服分子間作用力 */
			var meltMidX = gx((prof.t[1] + prof.t[2]) / 2);
			var boilMidX = gx((prof.t[3] + prof.t[4]) / 2);
			D.label(g, '熔化平台', meltMidX, gy(0) + 12, { size: 9, mono: true, color: STAGE_COLORS[1], align: 'center', bg: C.paper0 });
			D.label(g, '能量克服分子間作用力', boilMidX, gy(100) - 12, { size: 9.2, mono: false, color: STAGE_COLORS[3], align: 'center', bg: C.paper0 });
			D.label(g, '沸騰平台 (ml_v)', boilMidX, gy(100) + 12, { size: 9, mono: true, color: STAGE_COLORS[3], align: 'center', bg: C.paper0 });

			/* 時間遊標 (可拖動) */
			var cx = gx(clamp(state.t, 0, prof.tTot));
			var cy = gy(ev.T);
			D.dashed(g, cx, y, cx, y + h, { color: C.accent, width: 1, dash: [3, 3] });
			D.dot(g, cx, cy, 4.5, { color: STAGE_COLORS[ev.stage], fill: STAGE_COLORS[ev.stage], stroke: false });
			D.handle(g, cx, y + h, { size: 8, color: C.accent, fill: C.paper0 });
		}

		function drawMoleculeBox(g, ev) {
			var x = geo.bx, y = geo.by, w = geo.bw, h = geo.bh;
			var stageCol = STAGE_COLORS[ev.stage];

			/* 外框 */
			g.save();
			g.fillStyle = C.paper0;
			g.fillRect(x, y, w, h);
			D.frame(g, x, y, w, h, { color: C.lineStrong, width: 1.4 });
			g.restore();

			/* 狀態標頭 */
			var title = '分子排布';
			if (ev.stage === 1) title = '固 ' + Math.round((1 - ev.frac) * 100) + '% · 液 ' + Math.round(ev.frac * 100) + '%';
			else if (ev.stage === 3) title = '液 ' + Math.round((1 - ev.frac) * 100) + '% · 氣 ' + Math.round(ev.frac * 100) + '%';
			else if (ev.stage === 0) title = '固體晶格（冰）';
			else if (ev.stage === 2) title = '液體流動（水）';
			else title = '氣體彈跳（蒸氣）';

			D.label(g, title, x + w / 2, y - 10, { size: 10, mono: true, color: stageCol, align: 'center' });

			/* 液面參考線 (液態與沸騰中) */
			if (ev.stage === 2 || ev.stage === 3) {
				var liqTop = y + h * (0.31 + (ev.stage === 3 ? ev.frac * 0.50 : 0));
				D.dashed(g, x + 2, liqTop, x + w - 2, liqTop, { color: '#3a8ea8', width: 0.9, dash: [3, 3] });
			}

			/* 繪製固體晶格鍵 (冰 / 熔化中尚未鬆開的分子) */
			var meltedCut = ev.stage === 0 ? 0 : (ev.stage === 1 ? Math.round(ev.frac * N_MOL) : N_MOL);
			if (meltedCut < N_MOL) {
				g.save();
				g.strokeStyle = 'rgba(44, 100, 150, 0.25)';
				g.lineWidth = 1;
				for (var b = 0; b < N_MOL; b++) {
					if (b < meltedCut) continue;
					var r = Math.floor(b / GRID_SIDE);
					var c = b % GRID_SIDE;
					if (c + 1 < GRID_SIDE && b + 1 >= meltedCut) {
						g.beginPath();
						g.moveTo(x + latX[b] * w, y + latY[b] * h);
						g.lineTo(x + latX[b + 1] * w, y + latY[b + 1] * h);
						g.stroke();
					}
					if (r + 1 < GRID_SIDE && b + GRID_SIDE >= meltedCut) {
						g.beginPath();
						g.moveTo(x + latX[b] * w, y + latY[b] * h);
						g.lineTo(x + latX[b + GRID_SIDE] * w, y + latY[b + GRID_SIDE] * h);
						g.stroke();
					}
				}
				g.restore();
			}

			/* 繪製 36 顆分子 */
			var vibAmp = ev.stage === 0 ? (1.2 + 1.4 * ev.frac) : 2.6;
			for (var i = 0; i < N_MOL; i++) {
				var isSolid = (ev.stage === 0) || (ev.stage === 1 && i >= meltedCut);
				var isGas = (ev.stage === 4) || (ev.stage === 3 && i < Math.round(ev.frac * N_MOL));
				var mx, my, col, rad;
				if (isSolid) {
					mx = x + latX[i] * w + vibAmp * Math.sin(animT * 10 + molPh[i]);
					my = y + latY[i] * h + vibAmp * Math.cos(animT * 11 + molPh[i]);
					col = '#2c6496';
					rad = 3.6;
				} else if (isGas) {
					mx = x + molX[i] * w;
					my = y + molY[i] * h;
					col = ev.stage === 4 ? '#9e2620' : '#d15a2a';
					rad = 3.1;
				} else {
					mx = x + molX[i] * w;
					my = y + molY[i] * h;
					col = ev.stage === 1 ? '#3a8ea8' : (ev.T < 60 ? '#3a8ea8' : '#c4832c');
					rad = 3.5;
				}
				D.dot(g, mx, my, rad, { color: col, fill: col, stroke: false });
			}

			D.label(g, 'T = ' + num(ev.T, 1) + ' °C', x + w / 2, y + h + 11, {
				size: 10, mono: true, color: stageCol, align: 'center'
			});
		}

		function draw() {
			if (!view) return;
			var W = view.w, H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			layout(W, H);
			var prof = getProf();
			var ev = evalAt(state.t, prof);
			drawCurve(g, prof, ev);
			drawMoleculeBox(g, ev);
		}

		/* ------------------------------------------------------------ 拖動跳轉 */

		function pointerTime(e) {
			var r = canvas.getBoundingClientRect();
			var xpx = (e.clientX - r.left) * (view.w / Math.max(1, r.width));
			var prof = getProf();
			var u = clamp((xpx - geo.gx) / Math.max(1, geo.gw), 0, 1);
			return u * prof.tTot;
		}
		function onDown(e) {
			if (e.button != null && e.button !== 0) return;
			var r = canvas.getBoundingClientRect();
			var xpx = (e.clientX - r.left) * (view.w / Math.max(1, r.width));
			if (xpx > geo.bx - 8) return;
			e.preventDefault();
			if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
			dragging = true;
			state.t = pointerTime(e);
			updateReadoutsAndTex(true);
			draw();
		}
		function onMove(e) {
			if (!dragging) return;
			e.preventDefault();
			state.t = pointerTime(e);
			updateReadoutsAndTex(true);
			draw();
		}
		function onUp(e) {
			if (!dragging) return;
			dragging = false;
			if (canvas.releasePointerCapture && canvas.hasPointerCapture && canvas.hasPointerCapture(e.pointerId)) {
				canvas.releasePointerCapture(e.pointerId);
			}
		}

		function onMInput() {
			var profOld = calcProfile(state.m, state.P);
			var ratio = clamp(state.t / Math.max(1e-9, profOld.tTot), 0, 1);
			state.m = clamp(parseFloat(mF.input.value), 0.05, 0.50);
			state.t = ratio * calcProfile(state.m, state.P).tTot;
			updateReadoutsAndTex(true);
			draw();
		}
		function onPInput() {
			var profOld = calcProfile(state.m, state.P);
			var ratio = clamp(state.t / Math.max(1e-9, profOld.tTot), 0, 1);
			state.P = clamp(parseFloat(pF.input.value), 200, 2000);
			state.t = ratio * calcProfile(state.m, state.P).tTot;
			updateReadoutsAndTex(true);
			draw();
		}
		function onPlay() {
			var prof = calcProfile(state.m, state.P);
			if (state.t >= prof.tTot - 0.01) state.t = 0;
			state.playing = !state.playing;
			syncPlayBtn();
			if (state.playing && ctx.reduced) {
				state.t = Math.min(prof.tTot, state.t + 15);
				state.playing = false;
				syncPlayBtn();
				updateReadoutsAndTex(true);
				draw();
			}
		}
		function onReset() {
			state.t = 0;
			state.playing = false;
			syncPlayBtn();
			updateReadoutsAndTex(true);
			draw();
		}

		canvas.addEventListener('pointerdown', onDown);
		canvas.addEventListener('pointermove', onMove);
		canvas.addEventListener('pointerup', onUp);
		canvas.addEventListener('pointercancel', onUp);
		mF.input.addEventListener('input', onMInput);
		pF.input.addEventListener('input', onPInput);
		playBtn.addEventListener('click', onPlay);
		resetBtn.addEventListener('click', onReset);

		var offResize = ctx.onResize(draw);

		/* 自檢: 驗算 5 段 Q 總和、各時間邊界與端點溫度連續性 */
		(function selfCheck() {
			var worst = 0;
			var prof = calcProfile(0.10, 1000);
			var qSum = prof.q[0] + prof.q[1] + prof.q[2] + prof.q[3] + prof.q[4];
			worst = Math.max(worst, Math.abs(qSum - 309620));
			worst = Math.max(worst, Math.abs(prof.t[1] - 4.2));
			worst = Math.max(worst, Math.abs(prof.t[2] - 37.6));
			worst = Math.max(worst, Math.abs(prof.t[3] - 79.6));
			worst = Math.max(worst, Math.abs(prof.t[4] - 305.6));
			worst = Math.max(worst, Math.abs(prof.t[5] - 309.62));
			worst = Math.max(worst, Math.abs(evalAt(0, prof).T - (-20)));
			worst = Math.max(worst, Math.abs(evalAt(prof.t[1], prof).T - 0));
			worst = Math.max(worst, Math.abs(evalAt(prof.t[3], prof).T - 100));
			worst = Math.max(worst, Math.abs(evalAt(prof.t[5], prof).T - 120));
			mount.setAttribute('data-pc-check', worst < 1e-9 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		initMolecules();
		syncPlayBtn();
		syncSpBtns();
		updateReadoutsAndTex(true);
		draw();

		if (!ctx.reduced) {
			stopRaf = ctx.raf(function (dt, elapsed) {
				animT = elapsed;
				var prof = getProf();
				if (state.playing && !dragging && dt > 0) {
					state.t += dt * state.speed;
					if (state.t >= prof.tTot) {
						state.t = prof.tTot;
						state.playing = false;
						syncPlayBtn();
					}
				}
				var ev = evalAt(state.t, prof);
				stepMolecules(dt, ev);
				updateReadoutsAndTex(false);
				draw();
			});
		}

		return {
			destroy: function () {
				if (stopRaf) stopRaf();
				canvas.removeEventListener('pointerdown', onDown);
				canvas.removeEventListener('pointermove', onMove);
				canvas.removeEventListener('pointerup', onUp);
				canvas.removeEventListener('pointercancel', onUp);
				mF.input.removeEventListener('input', onMInput);
				pF.input.removeEventListener('input', onPInput);
				playBtn.removeEventListener('click', onPlay);
				resetBtn.removeEventListener('click', onReset);
				offResize();
			}
		};
	});
})();
