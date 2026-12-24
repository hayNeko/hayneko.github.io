/**
 * ch1-mixing.js — 02 熱平衡混合
 *
 * 上方兩個燒杯（高溫紅、低溫藍）與中央絕熱量熱器，粒子顏色隨溫度、速率隨
 * √T_K 變化。下方繪製兩條溫度曲線隨時間指數收斂到同一平衡溫度 T_f，並以水平
 * 虛線標示理論 T_f（計入量熱器熱容量 C）。
 */
(function () {
	'use strict';

	window.DSELab.define('mixing', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;

		var TAU_MIX = 3.0;         /* 混合趨近平衡的時間常數 s */
		var T_PLOT_MAX = 16.0;     /* 溫度曲線時間窗 s */
		var T_Y_MIN = 0;
		var T_Y_MAX = 100;
		var POUR_DUR = 0.9;        /* 倒入過渡動畫時間 s */
		var N_PART = 26;           /* 每杯粒子數 */
		var HIST_SAMPLES = 120;
		var NO_DASH = [];

		var MATERIALS = [
			{ id: 'water', name: '水', c: 4200, tint: 'rgba(52, 120, 178, 0.20)' },
			{ id: 'oil',   name: '油', c: 2000, tint: 'rgba(196, 152, 54, 0.22)' },
			{ id: 'al',    name: '鋁', c: 900,  tint: 'rgba(150, 160, 170, 0.36)' },
			{ id: 'cu',    name: '銅', c: 385,  tint: 'rgba(186, 114, 72, 0.36)' }
		];

		var state = {
			m1: 0.5, T1: 80, mat1: 0,
			m2: 0.5, T2: 20, mat2: 0,
			Ccal: 100,
			mixed: ctx.reduced ? true : false,
			running: false,
			t: ctx.reduced ? 9.0 : 0.0
		};

		/* 固定粒子陣列: [0..N_PART-1] = 熱組, [N_PART..2*N_PART-1] = 冷組 */
		var TOTAL_P = N_PART * 2;
		var px = new Float32Array(TOTAL_P);
		var py = new Float32Array(TOTAL_P);
		var vx = new Float32Array(TOTAL_P);
		var vy = new Float32Array(TOTAL_P);

		var view = null;
		var stopRaf = null;
		var lastTexTime = -1;
		var phaseT = 0;

		var geo = {
			b1x: 0, b1y: 0, b1w: 0, b1h: 0,
			b2x: 0, b2y: 0, b2w: 0, b2h: 0,
			cx: 0, cy: 0, cw: 0, ch: 0,
			gx: 0, gy: 0, gw: 0, gh: 0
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

		function calcEq(m1, c1, T1, m2, c2, T2, Ccal) {
			var cap1 = m1 * c1;
			var cap2 = m2 * c2 + Ccal;
			var Tf = (cap1 * T1 + cap2 * T2) / (cap1 + cap2);
			var Qlost = cap1 * (T1 - Tf);
			var Qgain = cap2 * (Tf - T2);
			return { Tf: Tf, dT1: Tf - T1, dT2: Tf - T2, Qlost: Qlost, Qgain: Qgain, cap1: cap1, cap2: cap2 };
		}

		function tempAt(t) {
			var c1 = MATERIALS[state.mat1].c;
			var c2 = MATERIALS[state.mat2].c;
			var eq = calcEq(state.m1, c1, state.T1, state.m2, c2, state.T2, state.Ccal);
			if (!state.mixed || t <= POUR_DUR) {
				return { T1: state.T1, T2: state.T2, eq: eq };
			}
			var te = t - POUR_DUR;
			var decay = Math.exp(-te / TAU_MIX);
			return {
				T1: eq.Tf + (state.T1 - eq.Tf) * decay,
				T2: eq.Tf + (state.T2 - eq.Tf) * decay,
				eq: eq
			};
		}

		function tempColor(T) {
			var u = clamp((T - 5) / 90, 0, 1);
			var r, g, b;
			if (u < 0.5) {
				var k = u * 2;
				r = Math.round(44 + (142 - 44) * k);
				g = Math.round(100 + (98 - 100) * k);
				b = Math.round(155 + (142 - 155) * k);
			} else {
				var k2 = (u - 0.5) * 2;
				r = Math.round(142 + (186 - 142) * k2);
				g = Math.round(98 + (48 - 98) * k2);
				b = Math.round(142 + (39 - 142) * k2);
			}
			return 'rgb(' + r + ',' + g + ',' + b + ')';
		}

		function initParticles() {
			for (var i = 0; i < TOTAL_P; i++) {
				var ang = ((i * 73) % 360) * Math.PI / 180;
				px[i] = 0.14 + ((i * 37) % 100) / 138;
				py[i] = 0.16 + ((i * 53) % 100) / 145;
				vx[i] = Math.cos(ang);
				vy[i] = Math.sin(ang);
			}
		}

		function stepParticles(dt, T1cur, T2cur) {
			/* 速率正比於 √T_K */
			var sp1 = 0.35 * Math.sqrt((T1cur + 273.15) / 293.15);
			var sp2 = 0.35 * Math.sqrt((T2cur + 273.15) / 293.15);
			for (var i = 0; i < TOTAL_P; i++) {
				var sp = i < N_PART ? sp1 : sp2;
				px[i] += vx[i] * sp * dt;
				py[i] += vy[i] * sp * dt;
				if (px[i] < 0.08) { px[i] = 0.08; vx[i] = Math.abs(vx[i]); }
				if (px[i] > 0.92) { px[i] = 0.92; vx[i] = -Math.abs(vx[i]); }
				if (py[i] < 0.10) { py[i] = 0.10; vy[i] = Math.abs(vy[i]); }
				if (py[i] > 0.90) { py[i] = 0.90; vy[i] = -Math.abs(vy[i]); }
			}
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '熱平衡混合實驗：上方兩燒杯與中央量熱器粒子，下方為兩條溫度收斂曲線');
		wrap.appendChild(canvas);
		stage.appendChild(wrap);

		var legend = mk('div', 'ht-legend');
		var lHot = mk('span', 'ht-legend__item');
		lHot.appendChild(mk('span', 'ht-swatch ht-swatch--hot'));
		lHot.appendChild(document.createTextNode('高溫 T₁(t)'));
		var lCold = mk('span', 'ht-legend__item');
		lCold.appendChild(mk('span', 'ht-swatch ht-swatch--cold'));
		lCold.appendChild(document.createTextNode('低溫 T₂(t)（含量熱器）'));
		var lEq = mk('span', 'ht-legend__item');
		lEq.appendChild(mk('span', 'ht-swatch ht-swatch--ideal'));
		lEq.appendChild(document.createTextNode('理論平衡 T_f'));
		legend.appendChild(lHot);
		legend.appendChild(lCold);
		legend.appendChild(lEq);
		stage.appendChild(legend);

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

		function makeMatRow(parent, activeIdx, onPick) {
			var seg = mk('div', 'dl-seg');
			var btns = [];
			for (var i = 0; i < MATERIALS.length; i++) {
				(function (idx) {
					var btn = mk('button', 'dl-btn ht-btn-compact' + (idx === activeIdx ? ' is-on' : ''), MATERIALS[idx].name);
					btn.type = 'button';
					btn.setAttribute('aria-pressed', idx === activeIdx ? 'true' : 'false');
					btn.addEventListener('click', function () { onPick(idx); });
					btns.push(btn);
					seg.appendChild(btn);
				})(i);
			}
			parent.appendChild(seg);
			return btns;
		}

		var g1 = fieldGroup('高溫物體 1');
		var mat1Btns = makeMatRow(g1, state.mat1, function (idx) {
			state.mat1 = idx;
			syncMatBtns(mat1Btns, idx);
			updateReadoutsAndTex(true);
			draw();
		});
		var m1F = sliderField(g1, 'mx-m1', '質量 m₁', 0.1, 1.5, 0.05, state.m1);
		var t1F = sliderField(g1, 'mx-t1', '初溫 T₁', 40, 95, 1, state.T1);

		var g2 = fieldGroup('低溫物體 2');
		var mat2Btns = makeMatRow(g2, state.mat2, function (idx) {
			state.mat2 = idx;
			syncMatBtns(mat2Btns, idx);
			updateReadoutsAndTex(true);
			draw();
		});
		var m2F = sliderField(g2, 'mx-m2', '質量 m₂', 0.1, 1.5, 0.05, state.m2);
		var t2F = sliderField(g2, 'mx-t2', '初溫 T₂', 5, 40, 1, state.T2);

		var gCal = fieldGroup('量熱器與控制');
		var cF = sliderField(gCal, 'mx-c', '熱容量 C', 0, 400, 10, state.Ccal);
		var btnRow = mk('div', 'dl-seg');
		var mixBtn = mk('button', 'dl-btn ht-btn-compact', '混合');
		mixBtn.type = 'button';
		var resetBtn = mk('button', 'dl-btn ht-btn-compact', '重設');
		resetBtn.type = 'button';
		btnRow.appendChild(mixBtn);
		btnRow.appendChild(resetBtn);
		gCal.appendChild(btnRow);

		var readouts = mk('div', 'dl-readouts');
		panel.appendChild(readouts);
		function readout(key, derived) {
			var box = mk('span', 'dl-readout');
			box.appendChild(mk('span', 'dl-readout__k', key));
			var val = mk('span', 'dl-readout__v' + (derived ? ' is-derived' : ''), '—');
			box.appendChild(val);
			readouts.appendChild(box);
			return val;
		}
		var outTf = readout('T_f（理論）', true);
		var outQ = readout('Q 轉移', true);
		var outDT1 = readout('ΔT₁', true);
		var outDT2 = readout('ΔT₂', true);

		var gLive = fieldGroup('即時公式');
		var liveBox = mk('div', 'dl-live');
		var r1 = mk('div', 'dl-live__row');
		var tex1 = mk('span', 'dl-live__tex');
		r1.appendChild(tex1);
		var r2 = mk('div', 'dl-live__row');
		var tex2 = mk('span', 'dl-live__tex');
		r2.appendChild(tex2);
		var liveSub = mk('p', 'dl-live__sub', '—');
		liveBox.appendChild(r1);
		liveBox.appendChild(r2);
		liveBox.appendChild(liveSub);
		gLive.appendChild(liveBox);

		var note = mk('p', 'dl-note', '假設量熱器與環境絕熱，忽略蒸發與熱損失。粒子速率 ∝ √T(K)；混合曲線按時間常數 τ = 3 s 指數收斂至 T_f（示意過程）。');
		if (ctx.reduced) note.textContent += ' 已依系統設定顯示靜態平衡預覽。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		function syncMatBtns(btns, active) {
			for (var i = 0; i < btns.length; i++) {
				var on = i === active;
				btns[i].classList.toggle('is-on', on);
				btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
			}
		}
		function syncMixBtn() {
			if (!state.mixed) {
				mixBtn.textContent = '混合';
				mixBtn.classList.remove('is-on');
			} else {
				mixBtn.textContent = state.running ? '暫停' : '繼續';
				mixBtn.classList.toggle('is-on', state.running);
			}
		}

		function updateReadoutsAndTex(forceTex) {
			var cur = tempAt(state.t);
			var eq = cur.eq;
			var m1Mat = MATERIALS[state.mat1];
			var m2Mat = MATERIALS[state.mat2];

			m1F.out.textContent = num(state.m1, 2) + ' kg';
			t1F.out.textContent = Math.round(state.T1) + ' °C';
			m2F.out.textContent = num(state.m2, 2) + ' kg';
			t2F.out.textContent = Math.round(state.T2) + ' °C';
			cF.out.textContent = Math.round(state.Ccal) + ' J/K';

			outTf.textContent = num(eq.Tf, 1) + ' °C';
			outDT1.textContent = num(eq.dT1, 1) + ' °C';
			outDT2.textContent = '+' + num(eq.dT2, 1) + ' °C';
			outQ.textContent = eq.Qlost >= 1000 ? num(eq.Qlost / 1000, 1) + ' kJ' : Math.round(eq.Qlost) + ' J';

			if (forceTex || lastTexTime < 0 || Math.abs(phaseT - lastTexTime) >= 0.1) {
				lastTexTime = phaseT;
				setTex(tex1,
					'm_1c_1(T_1-T_f)=m_2c_2(T_f-T_2)+C(T_f-T_2)'
				);
				setTex(tex2,
					Math.round(eq.cap1) + '(' + Math.round(state.T1) + '-T_f)=' +
					Math.round(state.m2 * m2Mat.c) + '(T_f-' + Math.round(state.T2) + ')+' +
					Math.round(state.Ccal) + '(T_f-' + Math.round(state.T2) + ')'
				);
				liveSub.textContent =
					m1Mat.name + '→' + m2Mat.name + '：T_f = ' + num(eq.Tf, 2) + ' °C · Q_失 = Q_得 = ' +
					num(eq.Qlost / 1000, 2) + ' kJ';
			}
		}

		/* ------------------------------------------------------------- 幾何與繪製 */

		function layout(W, H) {
			var topH = Math.max(96, H * 0.45);
			var sideW = clamp(W * 0.24, 72, 130);
			var bkH = clamp(topH * 0.68, 56, 98);
			var padX = Math.max(12, W * 0.04);

			geo.b1w = sideW;
			geo.b1h = bkH;
			geo.b1x = padX;
			geo.b1y = 18;

			geo.b2w = sideW;
			geo.b2h = bkH;
			geo.b2x = W - padX - sideW;
			geo.b2y = 18;

			geo.cw = clamp(W * 0.34, 108, 220);
			geo.ch = clamp(topH * 0.78, 66, 114);
			geo.cx = (W - geo.cw) / 2;
			geo.cy = Math.max(22, topH - geo.ch - 6);

			geo.gx = Math.max(40, W * 0.09);
			geo.gy = topH + 14;
			geo.gw = Math.max(120, W - geo.gx - Math.max(16, W * 0.04));
			geo.gh = Math.max(76, H - geo.gy - 30);
		}

		function drawVessel(g, x, y, w, h, title, fillT, particleStart, particleEnd, showFluid, strokeCol, isCal) {
			if (isCal) {
				/* 外層保溫殼 */
				g.save();
				g.fillStyle = C.paper2;
				g.strokeStyle = C.lineStrong;
				g.lineWidth = 1.4;
				g.fillRect(x - 6, y, w + 12, h + 7);
				g.strokeRect(x - 6, y, w + 12, h + 7);
				g.restore();
			}
			g.save();
			g.fillStyle = C.paper0;
			g.fillRect(x, y, w, h);
			if (showFluid) {
				g.fillStyle = fillT;
				g.globalAlpha = 0.22;
				g.fillRect(x + 1, y + h * 0.14, w - 2, h * 0.86 - 1);
				g.globalAlpha = 1;
				D.line(g, x + 1, y + h * 0.14, x + w - 1, y + h * 0.14, { color: fillT, width: 1.4 });
			}
			/* 粒子 */
			if (showFluid && particleEnd > particleStart) {
				for (var i = particleStart; i < particleEnd; i++) {
					var dx = x + 4 + px[i] * (w - 8);
					var dy = y + h * 0.16 + py[i] * (h * 0.82 - 4);
					D.dot(g, dx, dy, 2.5, { color: fillT, fill: fillT, stroke: false });
				}
			}
			/* 杯壁 */
			g.strokeStyle = strokeCol;
			g.lineWidth = 1.5;
			g.beginPath();
			g.moveTo(x, y);
			g.lineTo(x, y + h);
			g.lineTo(x + w, y + h);
			g.lineTo(x + w, y);
			g.stroke();
			g.restore();

			D.label(g, title, x + w / 2, y - 8, { size: 10, mono: true, color: C.ink, align: 'center' });
		}

		function drawTop(g, cur) {
			var c1 = tempColor(cur.T1);
			var c2 = tempColor(cur.T2);
			var colEq = tempColor(cur.eq.Tf);
			var pourFrac = !state.mixed ? 0 : clamp(state.t / POUR_DUR, 0, 1);

			/* 左燒杯(高溫) */
			var t1Lab = '1 · ' + MATERIALS[state.mat1].name + ' ' + num(state.T1, 0) + '°C';
			drawVessel(g, geo.b1x, geo.b1y, geo.b1w, geo.b1h, t1Lab, c1, 0, pourFrac < 0.7 ? N_PART : 0, pourFrac < 0.7, C.lineStrong, false);

			/* 右燒杯(低溫) */
			var t2Lab = '2 · ' + MATERIALS[state.mat2].name + ' ' + num(state.T2, 0) + '°C';
			drawVessel(g, geo.b2x, geo.b2y, geo.b2w, geo.b2h, t2Lab, c2, N_PART, pourFrac < 0.7 ? TOTAL_P : N_PART, pourFrac < 0.7, C.lineStrong, false);

			/* 傾倒液流示意 */
			if (state.mixed && pourFrac > 0 && pourFrac < 1) {
				D.line(g, geo.b1x + geo.b1w, geo.b1y + geo.b1h * 0.3, geo.cx + geo.cw * 0.28, geo.cy + geo.ch * 0.4, {
					color: c1, width: 3.5
				});
				D.line(g, geo.b2x, geo.b2y + geo.b2h * 0.3, geo.cx + geo.cw * 0.72, geo.cy + geo.ch * 0.4, {
					color: c2, width: 3.5
				});
			}

			/* 導向箭頭 (未混合時) */
			if (!state.mixed) {
				D.arrow(g, geo.b1x + geo.b1w + 4, geo.b1y + geo.b1h * 0.55, geo.cx - 8, geo.cy + geo.ch * 0.35, {
					color: c1, width: 1.3, head: 5.5
				});
				D.arrow(g, geo.b2x - 4, geo.b2y + geo.b2h * 0.55, geo.cx + geo.cw + 8, geo.cy + geo.ch * 0.35, {
					color: c2, width: 1.3, head: 5.5
				});
			}

			/* 中央量熱器 */
			var calLab = state.mixed ? '量熱器 (C=' + Math.round(state.Ccal) + ' J/K)' : '量熱器 (待混合)';
			var hasMixed = state.mixed && pourFrac >= 0.35;
			g.save();
			/* 外殼 */
			g.fillStyle = C.paper2;
			g.strokeStyle = C.lineStrong;
			g.lineWidth = 1.4;
			g.fillRect(geo.cx - 6, geo.cy, geo.cw + 12, geo.ch + 7);
			g.strokeRect(geo.cx - 6, geo.cy, geo.cw + 12, geo.ch + 7);
			/* 內杯底色 */
			g.fillStyle = C.paper0;
			g.fillRect(geo.cx, geo.cy, geo.cw, geo.ch);
			if (hasMixed) {
				g.fillStyle = colEq;
				g.globalAlpha = 0.22;
				g.fillRect(geo.cx + 1, geo.cy + geo.ch * 0.14, geo.cw - 2, geo.ch * 0.86 - 1);
				g.globalAlpha = 1;
				D.line(g, geo.cx + 1, geo.cy + geo.ch * 0.14, geo.cx + geo.cw - 1, geo.cy + geo.ch * 0.14, { color: colEq, width: 1.5 });
				for (var i = 0; i < TOTAL_P; i++) {
					var col = i < N_PART ? c1 : c2;
					var dx = geo.cx + 5 + px[i] * (geo.cw - 10);
					var dy = geo.cy + geo.ch * 0.18 + py[i] * (geo.ch * 0.78 - 6);
					D.dot(g, dx, dy, 2.7, { color: col, fill: col, stroke: false });
				}
			} else {
				D.label(g, '點擊「混合」倒入', geo.cx + geo.cw / 2, geo.cy + geo.ch / 2, {
					size: 10, mono: true, color: C.inkFaint, align: 'center'
				});
			}
			/* 內杯框 */
			g.strokeStyle = C.lineStrong;
			g.lineWidth = 1.4;
			g.beginPath();
			g.moveTo(geo.cx, geo.cy);
			g.lineTo(geo.cx, geo.cy + geo.ch);
			g.lineTo(geo.cx + geo.cw, geo.cy + geo.ch);
			g.lineTo(geo.cx + geo.cw, geo.cy);
			g.stroke();
			g.restore();

			D.label(g, calLab, geo.cx + geo.cw / 2, geo.cy - 9, { size: 10, mono: true, color: C.ink, align: 'center' });
		}

		function drawGraph(g, cur) {
			var x = geo.gx;
			var y = geo.gy;
			var w = geo.gw;
			var h = geo.gh;
			var eq = cur.eq;

			function gx(t) { return x + (t / T_PLOT_MAX) * w; }
			function gy(T) { return y + h - ((T - T_Y_MIN) / (T_Y_MAX - T_Y_MIN)) * h; }

			D.frame(g, x, y, w, h, { color: C.line, width: 1 });
			g.save();
			g.strokeStyle = C.line;
			g.globalAlpha = 0.5;
			g.lineWidth = 0.7;
			for (var tk = 20; tk <= 80; tk += 20) {
				var yy = gy(tk);
				g.beginPath();
				g.moveTo(x, yy);
				g.lineTo(x + w, yy);
				g.stroke();
			}
			for (var tt = 4; tt < T_PLOT_MAX; tt += 4) {
				var xx = gx(tt);
				g.beginPath();
				g.moveTo(xx, y);
				g.lineTo(xx, y + h);
				g.stroke();
			}
			g.restore();

			for (var tl = 0; tl <= 100; tl += 20) {
				D.label(g, String(tl), x - 6, gy(tl), { size: 9.5, mono: true, color: C.inkFaint, align: 'right' });
			}
			for (var ti = 0; ti <= T_PLOT_MAX; ti += 4) {
				D.label(g, String(ti), gx(ti), y + h + 11, { size: 9.5, mono: true, color: C.inkFaint, align: 'center' });
			}
			D.label(g, 'T (°C)', x - 4, y - 9, { size: 9.5, mono: true, color: C.inkDim, align: 'left' });
			D.label(g, 't (s)', x + w, y + h + 21, { size: 9.5, mono: true, color: C.inkDim, align: 'right' });

			/* 理論平衡線 T_f */
			var yEq = gy(eq.Tf);
			D.dashed(g, x, yEq, x + w, yEq, { color: C.inkDim, width: 1.2, dash: [5, 4] });
			D.label(g, 'T_f = ' + num(eq.Tf, 1) + ' °C', x + w - 4, yEq - 9, {
				size: 9.5, mono: true, color: C.ink, align: 'right', bg: C.paper0
			});

			/* 預覽淡虛線 */
			var i, tp, dec, t1v, t2v;
			function tracePreview(Tinit, col) {
				g.save();
				g.strokeStyle = col;
				g.globalAlpha = 0.28;
				g.lineWidth = 1.2;
				g.setLineDash([3, 3]);
				g.beginPath();
				for (i = 0; i <= HIST_SAMPLES; i++) {
					tp = (i / HIST_SAMPLES) * T_PLOT_MAX;
					if (tp <= POUR_DUR) dec = 1;
					else dec = Math.exp(-(tp - POUR_DUR) / TAU_MIX);
					var Tv = eq.Tf + (Tinit - eq.Tf) * dec;
					if (i === 0) g.moveTo(gx(tp), gy(Tv));
					else g.lineTo(gx(tp), gy(Tv));
				}
				g.stroke();
				g.restore();
			}
			tracePreview(state.T1, '#b83227');
			tracePreview(state.T2, '#2c6496');

			/* 實測進行曲線 */
			if (state.mixed && state.t > 0) {
				var tShow = Math.min(state.t, T_PLOT_MAX);
				var nRun = Math.max(2, Math.round((tShow / T_PLOT_MAX) * HIST_SAMPLES));

				g.save();
				g.strokeStyle = '#b83227';
				g.lineWidth = 2.1;
				g.lineJoin = 'round';
				g.setLineDash(NO_DASH);
				g.beginPath();
				for (i = 0; i <= nRun; i++) {
					tp = (i / nRun) * tShow;
					dec = tp <= POUR_DUR ? 1 : Math.exp(-(tp - POUR_DUR) / TAU_MIX);
					t1v = eq.Tf + (state.T1 - eq.Tf) * dec;
					if (i === 0) g.moveTo(gx(tp), gy(t1v));
					else g.lineTo(gx(tp), gy(t1v));
				}
				g.stroke();

				g.strokeStyle = '#2c6496';
				g.beginPath();
				for (i = 0; i <= nRun; i++) {
					tp = (i / nRun) * tShow;
					dec = tp <= POUR_DUR ? 1 : Math.exp(-(tp - POUR_DUR) / TAU_MIX);
					t2v = eq.Tf + (state.T2 - eq.Tf) * dec;
					if (i === 0) g.moveTo(gx(tp), gy(t2v));
					else g.lineTo(gx(tp), gy(t2v));
				}
				g.stroke();
				g.restore();

				D.dashed(g, gx(tShow), y, gx(tShow), y + h, { color: C.lineStrong, width: 0.8, dash: [2, 3] });
				D.dot(g, gx(tShow), gy(cur.T1), 3.8, { color: '#b83227', fill: '#b83227', stroke: false });
				D.dot(g, gx(tShow), gy(cur.T2), 3.8, { color: '#2c6496', fill: '#2c6496', stroke: false });
			} else {
				D.dot(g, gx(0), gy(state.T1), 3.6, { color: '#b83227', fill: '#b83227', stroke: false });
				D.dot(g, gx(0), gy(state.T2), 3.6, { color: '#2c6496', fill: '#2c6496', stroke: false });
			}
		}

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			layout(W, H);
			var cur = tempAt(state.t);
			drawTop(g, cur);
			drawGraph(g, cur);
		}

		/* ------------------------------------------------------------ 事件 */

		function bindSlider(field, prop, min, max) {
			function handler() {
				state[prop] = clamp(parseFloat(field.input.value), min, max);
				updateReadoutsAndTex(true);
				draw();
			}
			field.input.addEventListener('input', handler);
			return function () { field.input.removeEventListener('input', handler); };
		}
		var off1 = bindSlider(m1F, 'm1', 0.1, 1.5);
		var off2 = bindSlider(t1F, 'T1', 40, 95);
		var off3 = bindSlider(m2F, 'm2', 0.1, 1.5);
		var off4 = bindSlider(t2F, 'T2', 5, 40);
		var off5 = bindSlider(cF, 'Ccal', 0, 400);

		function onMixClick() {
			if (!state.mixed) {
				state.mixed = true;
				state.t = ctx.reduced ? 9.0 : 0.0;
				state.running = !ctx.reduced;
			} else if (ctx.reduced) {
				state.t = Math.min(T_PLOT_MAX, state.t + 3.0);
			} else {
				if (state.t >= T_PLOT_MAX) state.t = 0;
				state.running = !state.running;
			}
			syncMixBtn();
			updateReadoutsAndTex(true);
			draw();
		}
		function onResetClick() {
			state.mixed = false;
			state.running = false;
			state.t = 0;
			syncMixBtn();
			updateReadoutsAndTex(true);
			draw();
		}
		mixBtn.addEventListener('click', onMixClick);
		resetBtn.addEventListener('click', onResetClick);

		var offResize = ctx.onResize(draw);

		/* 自檢: 驗算熱量守恆 |Q_lost - Q_gained| < 1e-9 */
		(function selfCheck() {
			var worst = 0;
			var cases = [
				[0.5, 4200, 80, 0.5, 4200, 20, 100],
				[0.3, 385,  90, 0.8, 4200, 18, 250],
				[0.6, 2000, 75, 0.4, 900,  15, 0]
			];
			for (var i = 0; i < cases.length; i++) {
				var k = cases[i];
				var res = calcEq(k[0], k[1], k[2], k[3], k[4], k[5], k[6]);
				worst = Math.max(worst, Math.abs(res.Qlost - res.Qgain));
			}
			mount.setAttribute('data-mx-check', worst < 1e-9 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		initParticles();
		syncMixBtn();
		updateReadoutsAndTex(true);
		draw();

		if (!ctx.reduced) {
			stopRaf = ctx.raf(function (dt, elapsed) {
				phaseT = elapsed;
				if (state.mixed && state.running && dt > 0) {
					state.t = Math.min(T_PLOT_MAX, state.t + dt);
					if (state.t >= T_PLOT_MAX) {
						state.running = false;
						syncMixBtn();
					}
				}
				var cur = tempAt(state.t);
				stepParticles(dt, cur.T1, cur.T2);
				updateReadoutsAndTex(false);
				draw();
			});
		}

		return {
			destroy: function () {
				if (stopRaf) stopRaf();
				off1(); off2(); off3(); off4(); off5();
				mixBtn.removeEventListener('click', onMixClick);
				resetBtn.removeEventListener('click', onResetClick);
				offResize();
			}
		};
	});
})();
