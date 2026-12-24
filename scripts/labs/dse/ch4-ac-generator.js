/**
 * ch4-ac-generator.js — 11 交流與直流發電機
 *
 * 左半: 偽 3D 透視磁極 N–S 內旋轉線圈 + 法線與磁通箭頭 + 集電環 (AC) / 換向器 (DC) + 燈泡負載。
 * 右半: 即時滾動 ε–t 與虛線 Φ–t 雙波形, 標出峰值 ε₀ 與有效值 V_rms。
 */
(function () {
	'use strict';

	window.DSELab.define('ac-generator', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;
		var TAU = Math.PI * 2;
		var SQRT2 = Math.sqrt(2);

		var cs = window.getComputedStyle(mount);
		var colBlue = (cs.getPropertyValue('--prussian') || '').trim() || C.ink;
		var colTeal = (cs.getPropertyValue('--miku') || '').trim() || C.inkDim;
		var colOchre = (cs.getPropertyValue('--ochre') || '').trim() || C.accent;

		var state = {
			mode: 'ac',    /* 'ac' | 'dc' */
			omega: 4.0,    /* rad/s */
			N: 50,
			B: 0.40,       /* T */
			A: 0.10,       /* m² */
			R: 10,         /* Ω */
			paused: false
		};

		var theta = 0.6;
		var t = 0;
		var lastTexT = -1;
		var HIST_N = 160;
		var WIN_S = 3.5; /* 固定時間窗 3.5 s, ω 加倍時波數與峰值同步加倍 */
		var histE = new Float32Array(HIST_N);
		var histP = new Float32Array(HIST_N);
		var NO_DASH = [];

		function mk(tag, cls, text) {
			var n = document.createElement(tag);
			if (cls) n.className = cls;
			if (text != null) n.textContent = text;
			return n;
		}
		function num(v, d) {
			return typeof v === 'number' && isFinite(v) ? v.toFixed(d) : '—';
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '交流與直流發電機旋轉線圈、集電環／換向器及 ε–t 輸出波形');
		wrap.appendChild(canvas);
		stage.appendChild(wrap);

		var legend = mk('div', 'em-legend');
		var l1 = mk('span', 'em-legend__item');
		l1.appendChild(mk('span', 'em-swatch em-swatch--dot em-swatch--accent'));
		l1.appendChild(document.createTextNode('輸出電動勢 ε(t)'));
		var l2 = mk('span', 'em-legend__item');
		l2.appendChild(mk('span', 'em-swatch em-swatch--dot em-swatch--miku'));
		l2.appendChild(document.createTextNode('磁通量 Φ(t)（虛線）'));
		var l3 = mk('span', 'em-legend__item');
		l3.appendChild(mk('span', 'em-swatch em-swatch--dot em-swatch--ochre'));
		l3.appendChild(document.createTextNode('有效值 V_rms'));
		legend.appendChild(l1);
		legend.appendChild(l2);
		legend.appendChild(l3);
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
		function mkBtn(parent, label, on) {
			var b = mk('button', on ? 'dl-btn is-on' : 'dl-btn', label);
			b.type = 'button';
			b.setAttribute('aria-pressed', on ? 'true' : 'false');
			parent.appendChild(b);
			return b;
		}
		function setOn(btn, on) {
			if (on) btn.classList.add('is-on');
			else btn.classList.remove('is-on');
			btn.setAttribute('aria-pressed', on ? 'true' : 'false');
		}
		function readout(parent, key, derived) {
			var box = mk('span', 'dl-readout');
			box.appendChild(mk('span', 'dl-readout__k', key));
			var val = mk('span', derived ? 'dl-readout__v is-derived' : 'dl-readout__v', '—');
			box.appendChild(val);
			parent.appendChild(box);
			return val;
		}

		var gMode = fieldGroup('輸出裝置');
		var segMode = mk('div', 'dl-seg');
		var btnAC = mkBtn(segMode, '集電環 (AC)', true);
		var btnDC = mkBtn(segMode, '換向器 (DC)', false);
		var btnPause = mkBtn(segMode, '暫停', false);
		gMode.appendChild(segMode);

		var gP = fieldGroup('發電機參數');
		var fOm = sliderField(gP, 'ac-w', '角速度 ω', 1.0, 12.0, 0.5, state.omega);
		var fN = sliderField(gP, 'ac-n', '匝數 N', 10, 100, 5, state.N);
		var fB = sliderField(gP, 'ac-b', '磁場 B', 0.1, 1.0, 0.05, state.B);
		var fA = sliderField(gP, 'ac-a', '面積 A', 0.02, 0.20, 0.01, state.A);
		var fR = sliderField(gP, 'ac-r', '負載 R', 2, 50, 1, state.R);

		var ro = mk('div', 'dl-readouts');
		panel.appendChild(ro);
		var outE0 = readout(ro, '峰值 ε₀', true);
		var outVrms = readout(ro, 'V_rms', true);
		var outF = readout(ro, '頻率 f', true);
		var outPavg = readout(ro, '平均功率', true);

		var gLive = fieldGroup('即時公式');
		var live = mk('div', 'dl-live');
		var r1 = mk('div', 'dl-live__row');
		var tex1 = mk('span', 'dl-live__tex', '');
		var sub1 = mk('p', 'dl-live__sub', '');
		r1.appendChild(tex1);
		r1.appendChild(sub1);
		var r2 = mk('div', 'dl-live__row');
		var tex2 = mk('span', 'dl-live__tex', '');
		var sub2 = mk('p', 'dl-live__sub', '');
		r2.appendChild(tex2);
		r2.appendChild(sub2);
		live.appendChild(r1);
		live.appendChild(r2);
		gLive.appendChild(live);

		var note = mk('p', 'dl-note', '線圈平面垂直磁場（θ = 0°）時 Φ 最大但變化率為零，ε = 0；平行磁場（θ = 90°）時 ε 達峰值。波形縱軸自動調整標尺。');
		if (ctx.reduced) note.textContent += ' 已依系統設定暫停動態。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		var view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ------------------------------------------------------------ 物理 */

		function calc(om) {
			var w = om == null ? state.omega : om;
			var e0 = state.N * state.B * state.A * w;
			var f = w / TAU;
			var vrms = e0 / SQRT2;
			var pavg = (vrms * vrms) / state.R;
			return { e0: e0, f: f, vrms: vrms, pavg: pavg };
		}

		function syncUI(withTex) {
			setOn(btnAC, state.mode === 'ac');
			setOn(btnDC, state.mode === 'dc');
			setOn(btnPause, state.paused);
			fOm.out.textContent = num(state.omega, 1) + ' rad/s';
			fN.out.textContent = state.N + ' 匝';
			fB.out.textContent = num(state.B, 2) + ' T';
			fA.out.textContent = num(state.A, 2) + ' m²';
			fR.out.textContent = state.R + ' Ω';

			var c = calc();
			outE0.textContent = num(c.e0, 2) + ' V';
			outVrms.textContent = num(c.vrms, 2) + ' V';
			outF.textContent = num(c.f, 2) + ' Hz';
			outPavg.textContent = num(c.pavg, 2) + ' W';

			if (withTex !== false) {
				ctx.katex(tex1, '\\varepsilon_0 = NBA\\omega = ' + state.N + '\\times' + num(state.B, 2) + '\\times' + num(state.A, 2) + '\\times' + num(state.omega, 1) + ' = ' + num(c.e0, 2) + '\\text{ V}', false);
				sub1.textContent = 'f = ω / 2π = ' + num(c.f, 2) + ' Hz · P_avg = V_rms² / R = ' + num(c.pavg, 2) + ' W';
				ctx.katex(tex2, 'V_{\\text{rms}} = \\frac{V_0}{\\sqrt{2}} = \\frac{' + num(c.e0, 2) + '}{\\sqrt{2}} = ' + num(c.vrms, 2) + '\\text{ V}', false);
				sub2.textContent = state.mode === 'dc'
					? '全波整流後均方根值同為 V₀/√2（因 |sin|² = sin²）'
					: '正弦交流電有效值等於產生相同熱功率的直流電壓';
			}
		}

		/* ------------------------------------------------------------ 繪製 */

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			g.setLineDash(NO_DASH);

			var c = calc();
			var sinT = Math.sin(theta);
			var cosT = Math.cos(theta);
			var rawE = c.e0 * sinT;
			var outE = state.mode === 'dc' ? Math.abs(rawE) : rawE;

			var leftW = W < 440 ? W * 0.44 : W * 0.46;
			var cx = leftW * 0.5;
			var cy = H * 0.42;

			/* 磁極 N / S */
			var poleW = Math.max(18, leftW * 0.14);
			var poleH = Math.max(66, H * 0.36);
			var gapHalf = Math.min(leftW * 0.32, 68);
			g.fillStyle = C.accent;
			g.fillRect(cx - gapHalf - poleW, cy - poleH * 0.5, poleW, poleH);
			D.frame(g, cx - gapHalf - poleW, cy - poleH * 0.5, poleW, poleH, { color: C.ink, width: 1 });
			D.label(g, 'N', cx - gapHalf - poleW * 0.5, cy, { size: 12, mono: true, color: C.paper0, align: 'center' });

			g.fillStyle = colBlue;
			g.fillRect(cx + gapHalf, cy - poleH * 0.5, poleW, poleH);
			D.frame(g, cx + gapHalf, cy - poleH * 0.5, poleW, poleH, { color: C.ink, width: 1 });
			D.label(g, 'S', cx + gapHalf + poleW * 0.5, cy, { size: 12, mono: true, color: C.paper0, align: 'center' });

			/* 水平磁場線 */
			var ly;
			for (ly = -1; ly <= 1; ly++) {
				var fy = cy + ly * (poleH * 0.28);
				D.line(g, cx - gapHalf + 2, fy, cx + gapHalf - 2, fy, { color: C.line, width: 1, dash: [3, 3] });
			}

			/* 偽 3D 旋轉線圈 (線圈平面法線 n 與水平 +x 夾角 theta:
			   theta=0 -> 法線向右 (+x), 線圈平面在垂直 yz 平面, 投影高度大、水平寬為 0;
			   theta=90° -> 法線向上 (+y), 線圈平面在水平 xz 平面) */
			var rw = Math.max(26, gapHalf * 0.68);
			var rh = Math.max(20, poleH * 0.34);
			var tiltX = 0.28; /* 偽 3D 軸向斜視 */
			var tiltY = -0.18;

			/* 兩條平行長臂 AB(上/後) 與 CD(下/前), 旋轉角 theta:
			   在垂直於轉軸的 xy 平面內, 臂位置 = (±sinθ, ±cosθ) */
			var ax = sinT * rw;
			var ay = -cosT * rh;
			var dx = tiltX * 42;
			var dy = tiltY * 42;

			var a1x = cx + ax - dx * 0.5, a1y = cy + ay - dy * 0.5;
			var a2x = cx + ax + dx * 0.5, a2y = cy + ay + dy * 0.5;
			var c1x = cx - ax - dx * 0.5, c1y = cy - ay - dy * 0.5;
			var c2x = cx - ax + dx * 0.5, c2y = cy - ay + dy * 0.5;

			/* 線圈半透明面積 */
			g.save();
			g.fillStyle = colOchre;
			g.globalAlpha = 0.14;
			g.beginPath();
			g.moveTo(a1x, a1y);
			g.lineTo(a2x, a2y);
			g.lineTo(c2x, c2y);
			g.lineTo(c1x, c1y);
			g.closePath();
			g.fill();
			g.restore();

			/* 線圈導線框 */
			D.line(g, a1x, a1y, a2x, a2y, { color: C.ink, width: 2.2 });
			D.line(g, a2x, a2y, c2x, c2y, { color: C.ink, width: 1.8 });
			D.line(g, c2x, c2y, c1x, c1y, { color: colOchre, width: 2.2 });
			D.line(g, c1x, c1y, a1x, a1y, { color: C.ink, width: 1.8 });

			/* 法線 n 箭頭 (沿 (cosθ, -sinθ)) */
			var nLen = 30;
			D.arrow(g, cx, cy, cx + cosT * nLen, cy - sinT * nLen, { color: colTeal, width: 1.8, head: 6 });
			D.label(g, 'n', cx + cosT * (nLen + 9), cy - sinT * (nLen + 9), { size: 10, mono: true, color: colTeal, align: 'center' });

			/* 集電環 (AC) / 換向器 (DC) 與電刷 + 燈泡負載 */
			var commY = cy + poleH * 0.5 + 22;
			D.dashed(g, cx, cy, cx, commY - 12, { color: C.lineStrong, dash: [2, 2] });
			if (state.mode === 'ac') {
				g.save();
				g.strokeStyle = colOchre;
				g.lineWidth = 2.4;
				g.beginPath();
				g.ellipse(cx, commY - 4, 15, 5, 0, 0, TAU);
				g.stroke();
				g.beginPath();
				g.ellipse(cx, commY + 6, 15, 5, 0, 0, TAU);
				g.stroke();
				g.restore();
				D.label(g, '集電環', cx, commY + 19, { size: 9, mono: true, color: C.inkFaint, align: 'center' });
			} else {
				/* 分裂換向環 */
				g.save();
				g.strokeStyle = colOchre;
				g.lineWidth = 3;
				g.beginPath();
				g.ellipse(cx, commY + 1, 15, 7, 0, 0.25, Math.PI - 0.25);
				g.stroke();
				g.beginPath();
				g.ellipse(cx, commY + 1, 15, 7, 0, Math.PI + 0.25, TAU - 0.25);
				g.stroke();
				g.restore();
				D.label(g, '換向器', cx, commY + 19, { size: 9, mono: true, color: C.inkFaint, align: 'center' });
			}

			/* 電刷與燈泡 */
			g.fillStyle = C.ink;
			g.fillRect(cx - 21, commY - 3, 6, 8);
			g.fillRect(cx + 15, commY - 3, 6, 8);

			var bulbY = Math.min(H - 22, commY + 42);
			var bulbR = 11;
			D.line(g, cx - 21, commY + 1, cx - 38, commY + 1, { color: C.ink, width: 1.2 });
			D.line(g, cx - 38, commY + 1, cx - 38, bulbY, { color: C.ink, width: 1.2 });
			D.line(g, cx - 38, bulbY, cx - bulbR, bulbY, { color: C.ink, width: 1.2 });
			D.line(g, cx + 21, commY + 1, cx + 38, commY + 1, { color: C.ink, width: 1.2 });
			D.line(g, cx + 38, commY + 1, cx + 38, bulbY, { color: C.ink, width: 1.2 });
			D.line(g, cx + 38, bulbY, cx + bulbR, bulbY, { color: C.ink, width: 1.2 });

			var glow = clamp((outE * outE) / Math.max(0.01, c.e0 * c.e0), 0, 1);
			if (glow > 0.05) {
				g.save();
				g.fillStyle = colOchre;
				g.globalAlpha = 0.15 + glow * 0.65;
				g.beginPath();
				g.arc(cx, bulbY, bulbR + glow * 8, 0, TAU);
				g.fill();
				g.restore();
			}
			D.dot(g, cx, bulbY, bulbR, { color: C.ink, fill: C.paper0, width: 1.2 });
			D.arc(g, cx, bulbY + 2, 4.5, Math.PI, 0, { color: glow > 0.25 ? C.accent : C.inkFaint, width: 1.4 });
			D.label(g, 'R=' + state.R + 'Ω', cx + 44, bulbY, { size: 9, mono: true, color: C.inkFaint });

			/* 右半: 即時滾動波形 */
			var pX = leftW + 6;
			var pW = W - pX - 12;
			var pY = 20;
			var pH = H - 38;
			var axY = pY + 16 + (pH - 22) * 0.5;
			var ampMax = (pH - 34) * 0.44;
			var yScale = Math.max(c.e0 * 1.18, 1);

			D.frame(g, pX, pY, pW, pH, { color: C.line, width: 1 });
			D.label(g, state.mode === 'ac' ? 'ε–t（交流 AC）' : 'ε–t（整流直流 DC）', pX + 6, pY + 10, { size: 10, mono: true, color: C.inkDim });
			D.label(g, '±' + num(yScale, 1) + ' V', pX + pW - 6, pY + 10, { size: 9, mono: true, color: C.inkFaint, align: 'right' });

			/* 零軸 */
			D.line(g, pX + 4, axY, pX + pW - 4, axY, { color: C.lineStrong, width: 1 });

			/* ε₀ 與 V_rms 水平虛線 */
			var e0Y = axY - (c.e0 / yScale) * ampMax;
			var rmsY = axY - (c.vrms / yScale) * ampMax;
			D.dashed(g, pX + 4, e0Y, pX + pW - 4, e0Y, { color: C.accent, dash: [2, 3], width: 1 });
			D.label(g, 'ε₀', pX + pW - 6, e0Y - 6, { size: 9, mono: true, color: C.accent, align: 'right', bg: C.paper0 });
			D.dashed(g, pX + 4, rmsY, pX + pW - 4, rmsY, { color: colOchre, dash: [4, 3], width: 1.1 });
			D.label(g, 'Vrms', pX + 8, rmsY + 7, { size: 8.5, mono: true, color: colOchre, bg: C.paper0 });

			/* 解析取樣繪製 Φ(t) (歸一虛線) 與 ε(t) */
			var i, tp, th, px, py;
			for (i = 0; i < HIST_N; i++) {
				tp = t - WIN_S + (i / (HIST_N - 1)) * WIN_S;
				th = state.omega * tp;
				histP[i] = Math.cos(th) * 0.72;
				var ev = c.e0 * Math.sin(th);
				histE[i] = (state.mode === 'dc' ? Math.abs(ev) : ev) / yScale;
			}

			g.save();
			g.strokeStyle = colTeal;
			g.lineWidth = 1.2;
			g.setLineDash([4, 3]);
			g.globalAlpha = 0.75;
			g.beginPath();
			for (i = 0; i < HIST_N; i++) {
				px = pX + 4 + (i / (HIST_N - 1)) * (pW - 8);
				py = axY - histP[i] * ampMax;
				if (i === 0) g.moveTo(px, py);
				else g.lineTo(px, py);
			}
			g.stroke();
			g.restore();

			g.save();
			g.strokeStyle = C.accent;
			g.lineWidth = 2;
			g.lineJoin = 'round';
			g.setLineDash(NO_DASH);
			g.beginPath();
			for (i = 0; i < HIST_N; i++) {
				px = pX + 4 + (i / (HIST_N - 1)) * (pW - 8);
				py = axY - histE[i] * ampMax;
				if (i === 0) g.moveTo(px, py);
				else g.lineTo(px, py);
			}
			g.stroke();
			g.restore();

			/* 當下時刻圓點 */
			D.dot(g, pX + pW - 4, axY - histE[HIST_N - 1] * ampMax, 3.2, { color: C.accent, fill: C.accent });

			/* 底部角度顯示 */
			var deg = Math.round(((theta * 180 / Math.PI) % 360 + 360) % 360);
			D.label(g, 'θ = ' + deg + '°  ·  時間窗 ' + num(WIN_S, 1) + ' s', pX + pW - 6, pY + pH - 8, { size: 9, mono: true, color: C.inkFaint, align: 'right' });
		}

		/* ------------------------------------------------------------ 事件 */

		btnAC.addEventListener('click', function () { state.mode = 'ac'; syncUI(true); draw(); });
		btnDC.addEventListener('click', function () { state.mode = 'dc'; syncUI(true); draw(); });
		btnPause.addEventListener('click', function () { state.paused = !state.paused; syncUI(false); });

		fOm.input.addEventListener('input', function () { state.omega = clamp(parseFloat(fOm.input.value), 1, 12); syncUI(true); draw(); });
		fN.input.addEventListener('input', function () { state.N = Math.round(clamp(parseFloat(fN.input.value), 10, 100)); syncUI(true); draw(); });
		fB.input.addEventListener('input', function () { state.B = clamp(parseFloat(fB.input.value), 0.1, 1.0); syncUI(true); draw(); });
		fA.input.addEventListener('input', function () { state.A = clamp(parseFloat(fA.input.value), 0.02, 0.20); syncUI(true); draw(); });
		fR.input.addEventListener('input', function () { state.R = Math.round(clamp(parseFloat(fR.input.value), 2, 50)); syncUI(true); draw(); });

		var offResize = ctx.onResize(draw);

		/* 自檢: ω 加倍 -> ε₀ 與 f 同時加倍; V_rms = V₀ / √2 */
		(function selfCheck() {
			var worst = 0;
			var a = calc(4.0);
			var b = calc(8.0);
			worst = Math.max(worst, Math.abs(b.e0 / a.e0 - 2.0));
			worst = Math.max(worst, Math.abs(b.f / a.f - 2.0));
			worst = Math.max(worst, Math.abs(a.vrms - a.e0 / SQRT2));
			mount.setAttribute('data-ac-check', worst < 1e-12 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		syncUI(true);
		if (ctx.reduced) {
			draw();
		} else {
			ctx.raf(function (dt, elapsed) {
				if (!state.paused) {
					t += dt;
					theta = state.omega * t;
				}
				if (elapsed - lastTexT >= 0.12) lastTexT = elapsed;
				draw();
			});
		}
		draw();

		return {
			destroy: function () {
				offResize();
			}
		};
	});
})();
