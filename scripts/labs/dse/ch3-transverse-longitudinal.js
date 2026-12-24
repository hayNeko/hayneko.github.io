/**
 * ch3-transverse-longitudinal.js — 02 橫波與縱波
 *
 * 同一個行波方程 y(u,t) = A sin(ku − ωt)，兩種偏振：
 * - 橫波：質點垂直於傳播方向上下振動，py = rowY − A sin(ku − ωt)，
 *   畫布速度 vy = d(py)/dt = +A ω cos(ku − ωt)（波向右行，波峰前側向上、後側向下）。
 * - 縱波：質點沿傳播方向前後振動，px = x_eq + A sin(ku − ωt)，
 *   畫布速度 vx = d(px)/dt = −A ω cos(ku − ωt)（壓縮處向右、稀疏處向左）。
 */
(function () {
	'use strict';

	window.DSELab.define('transverse-longitudinal', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;
		var TAU = Math.PI * 2;

		var N = 46;
		var SPAN_M = 2.8;
		var F_MIN = 0.3;
		var F_MAX = 2.0;
		var LAM_MIN = 0.5;
		var LAM_MAX = 2.2;
		var AMP_MIN = 8;
		var AMP_MAX = 28;
		var MARK_FRAC = 0.68;
		var COIL_TURNS = 26;
		var COIL_STEPS = 200;

		var VEL_COLOR = '#155e95';
		var WAVE_COLOR = '#245d8f';
		var COMP_RGB = '22, 68, 112';
		var RARE_RGB = '236, 245, 252';
		var SPRING_COLOR = 'rgba(30, 74, 116, 0.30)';

		var state = { f: 1.0, lam: 1.2, amp: 18, long: false, paused: !!ctx.reduced };
		var t = ctx.reduced ? 0.18 : 0;
		var view = null;
		var stopRaf = null;
		var NO_DASH = [];
		var DASH_EQ = [4, 4];
		var DASH_DISP = [3, 3];
		var DASH_RULER = [2, 3];

		/* 每幀重用的繪圖選項物件，避免每幀配置記憶體 */
		var oArrow = { color: '', width: 1.4, head: 6 };
		var oLine = { color: '', width: 1, dash: null };
		var oLabel = { color: '', size: 10.5, mono: true, align: 'left', baseline: 'middle', bg: null, pad: 2 };
		var oDot = { color: '', fill: '', stroke: false, width: 1.2 };

		var geo = {
			x0: 0, x1: 0, span: 0, headY: 0, rowY: 0, stripH: 0, legendY: 0,
			spacing: 0, dotR: 2.4, du: 0, mIdx: 31, mEq: 0, ppm: 1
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
		function mod(a, b) {
			var r = a % b;
			return r < 0 ? r + b : r;
		}

		/* ---------------------------------------------------------------- DOM */

		mount.textContent = '';
		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '一列質點上的行波：橫波時質點上下振動，縱波時沿傳播方向前後振動並形成壓縮與稀疏');
		wrap.appendChild(canvas);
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

		var gMode = fieldGroup('偏振方向與播放');
		var seg = mk('div', 'dl-seg');
		var btnT = mk('button', 'dl-btn is-on', '橫波');
		var btnL = mk('button', 'dl-btn', '縱波');
		var btnPlay = mk('button', 'dl-btn', state.paused ? '繼續' : '暫停');
		btnT.type = 'button';
		btnL.type = 'button';
		btnPlay.type = 'button';
		btnT.setAttribute('aria-pressed', 'true');
		btnL.setAttribute('aria-pressed', 'false');
		btnPlay.setAttribute('aria-pressed', state.paused ? 'true' : 'false');
		if (state.paused) btnPlay.classList.add('is-on');
		seg.appendChild(btnT);
		seg.appendChild(btnL);
		seg.appendChild(btnPlay);
		gMode.appendChild(seg);

		var gWave = fieldGroup('波的參量');
		var fF = sliderField(gWave, 'tl-f', '頻率 f', F_MIN, F_MAX, 0.05, state.f);
		var lamF = sliderField(gWave, 'tl-lam', '波長 λ', LAM_MIN, LAM_MAX, 0.01, state.lam);
		var ampF = sliderField(gWave, 'tl-amp', '振幅 A', AMP_MIN, AMP_MAX, 1, state.amp);

		var readouts = mk('div', 'dl-readouts');
		panel.appendChild(readouts);
		function readout(key, derived) {
			var box = mk('span', 'dl-readout');
			box.appendChild(mk('span', 'dl-readout__k', key));
			var val = mk('span', derived ? 'dl-readout__v is-derived' : 'dl-readout__v', '—');
			box.appendChild(val);
			readouts.appendChild(box);
			return val;
		}
		var outV = readout('波速 v', true);
		var outT = readout('週期 T', true);
		var outLam = readout('波長 λ', false);
		var outF = readout('頻率 f', false);

		var gRel = fieldGroup('即時公式');
		var live = mk('div', 'dl-live');
		var rowV = mk('div', 'dl-live__row');
		var texV = mk('div', 'dl-live__tex');
		rowV.appendChild(texV);
		var rowT = mk('div', 'dl-live__row');
		var texT = mk('div', 'dl-live__tex');
		var subLive = mk('p', 'dl-live__sub', '波向右行：紅虛線為位移，藍箭頭為質點瞬時速度 v');
		rowT.appendChild(texT);
		rowT.appendChild(subLive);
		live.appendChild(rowV);
		live.appendChild(rowT);
		gRel.appendChild(live);

		var note = mk('p', 'dl-note', '兩種波都只傳能量與波形，質點平均位置不變；按「暫停」可定格核對各處質點的瞬時速度方向。');
		if (ctx.reduced) note.textContent += ' 已依系統設定先停在靜態畫面，可按「繼續」播放。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ------------------------------------------------------------ 幾何 */

		function layout(W, H) {
			var mx = Math.max(14, W * 0.065);
			geo.x0 = mx;
			geo.x1 = W - mx;
			geo.span = Math.max(40, geo.x1 - geo.x0);
			geo.headY = clamp(H * 0.125, 22, 34);
			geo.legendY = H - 14;
			geo.stripH = clamp(H * 0.20, 28, 48);
			geo.rowY = geo.headY + (geo.legendY - geo.headY) * 0.50;
			geo.spacing = geo.span / (N - 1);
			geo.du = SPAN_M / (N - 1);
			geo.ppm = geo.span / SPAN_M;
			geo.dotR = clamp(geo.span / 175, 2.2, 3.6);
			geo.mIdx = Math.round(MARK_FRAC * (N - 1));
			geo.mEq = geo.x0 + geo.mIdx * geo.spacing;
		}

		/* ------------------------------------------------------------- 繪製 */

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			var f = clamp(state.f, F_MIN, F_MAX);
			var lam = clamp(state.lam, LAM_MIN, LAM_MAX);
			var amp = clamp(state.amp, AMP_MIN, AMP_MAX);
			var w = TAU * f;
			var k = TAU / lam;
			var isLong = state.long;
			var ad, maxVert, lamPx;

			g.clearRect(0, 0, W, H);
			layout(W, H);
			g.setLineDash(NO_DASH);

			lamPx = lam * geo.ppm;
			maxVert = Math.max(12, Math.min(geo.rowY - geo.headY - 34, geo.legendY - geo.rowY - 34));
			ad = isLong ? Math.min(amp, 0.82 * (lamPx / TAU)) : Math.min(amp, maxVert);

			/* 頂部方向對照列（傳播 → 與 質點振動 ↕ / ↔ 清楚分開並排） */
			drawDirections(g, W, isLong);

			/* 主波場：橫波或縱波 */
			if (isLong) {
				drawDensity(g, k, w, amp);
				drawSpringCoil(g, k, w, ad);
			} else {
				drawTransverseCurve(g, k, w, ad);
			}

			/* 平衡位置中軸線 */
			oLine.color = C.lineStrong;
			oLine.width = 1;
			oLine.dash = DASH_EQ;
			D.line(g, geo.x0, geo.rowY, geo.x1, geo.rowY, oLine);

			/* 質點珠列 */
			drawParticles(g, k, w, ad, isLong);

			/* 波長 λ 標尺 */
			drawWavelengthRuler(g, k, w, lam, lamPx, ad, isLong);

			/* 標記質點（紅點）：平衡點 + 位移虛線 + 真實時間導數速度箭頭 v */
			drawMarkedParticle(g, W, k, w, ad, isLong);

			/* 縱波壓縮／稀疏標註 */
			if (isLong) {
				var bandY = geo.rowY + geo.stripH / 2 + 14;
				labelBand(g, '壓縮', Math.PI + w * t, k, lam, bandY, true);
				labelBand(g, '稀疏', w * t, k, lam, bandY, false);
			}

			/* 底部圖例 */
			drawLegend(g, W, isLong);
		}

		/* 頂部並排：左側「傳播 →」，右側留足空距畫雙向「↕／↔ 質點振動」 */
		function drawDirections(g, W, isLong) {
			var ay = geo.headY;
			var arrLen = clamp(geo.span * 0.19, 36, 86);
			var ax1 = geo.x0 + arrLen;

			oArrow.color = C.ink;
			oArrow.width = 1.5;
			oArrow.head = 6.5;
			D.arrow(g, geo.x0, ay, ax1, ay, oArrow);

			oLabel.color = C.ink;
			oLabel.size = 10.5;
			oLabel.mono = true;
			oLabel.align = 'left';
			oLabel.baseline = 'middle';
			oLabel.bg = null;
			D.label(g, '傳播', ax1 + 6, ay, oLabel);

			/* 右側質點振動圖示：確保與「傳播」文字有充足水平留白 */
			var vx = Math.max(ax1 + 56, geo.x0 + geo.span * 0.48);
			if (vx > W - 96) vx = Math.max(ax1 + 42, W - 96);

			if (isLong) {
				var hLen = 26;
				oArrow.color = VEL_COLOR;
				oArrow.width = 1.5;
				oArrow.head = 5.5;
				D.arrow(g, vx + hLen * 0.5, ay, vx + hLen, ay, oArrow);
				D.arrow(g, vx + hLen * 0.5, ay, vx, ay, oArrow);
				oLabel.color = VEL_COLOR;
				oLabel.align = 'left';
				D.label(g, '質點振動 (∥)', vx + hLen + 7, ay, oLabel);
			} else {
				var halfV = 11;
				/* 水平短基準線與直角符號 ∟，直觀呈現 振動 ⊥ 傳播 */
				oLine.color = C.lineStrong;
				oLine.width = 1;
				oLine.dash = null;
				D.line(g, vx - 12, ay, vx + 12, ay, oLine);
				D.line(g, vx, ay - 6, vx + 6, ay - 6, oLine);
				D.line(g, vx + 6, ay - 6, vx + 6, ay, oLine);

				oArrow.color = VEL_COLOR;
				oArrow.width = 1.5;
				oArrow.head = 5.5;
				D.arrow(g, vx, ay, vx, ay - halfV, oArrow);
				D.arrow(g, vx, ay, vx, ay + halfV, oArrow);

				oLabel.color = VEL_COLOR;
				oLabel.align = 'left';
				D.label(g, '質點振動 (⊥)', vx + 16, ay, oLabel);
			}
		}

		/* 橫波正弦連線與淡色振幅區域 */
		function drawTransverseCurve(g, k, w, ad) {
			var steps = 160;
			var i, frac, u, px, py;
			g.save();
			g.beginPath();
			g.moveTo(geo.x0, geo.rowY);
			for (i = 0; i <= steps; i++) {
				frac = i / steps;
				u = frac * SPAN_M;
				px = geo.x0 + frac * geo.span;
				py = geo.rowY - ad * Math.sin(k * u - w * t);
				g.lineTo(px, py);
			}
			g.lineTo(geo.x1, geo.rowY);
			g.closePath();
			g.fillStyle = 'rgba(36, 93, 143, 0.08)';
			g.fill();

			g.beginPath();
			for (i = 0; i <= steps; i++) {
				frac = i / steps;
				u = frac * SPAN_M;
				px = geo.x0 + frac * geo.span;
				py = geo.rowY - ad * Math.sin(k * u - w * t);
				if (i === 0) g.moveTo(px, py);
				else g.lineTo(px, py);
			}
			g.strokeStyle = WAVE_COLOR;
			g.lineWidth = 1.7;
			g.lineJoin = 'round';
			g.stroke();
			g.restore();
		}

		/* 縱波密度條：壓縮處深藍墨、稀疏處淡白青，並加管緣邊線 */
		function drawDensity(g, k, w, amp) {
			var alphaComp = clamp(0.46 * (amp / AMP_MAX) + 0.10, 0.14, 0.50);
			var alphaRare = clamp(0.65 * (amp / AMP_MAX) + 0.15, 0.20, 0.72);
			var bands = clamp(Math.round(geo.span / 2), 48, 360);
			var top = Math.round(geo.rowY - geo.stripH / 2);
			var hgt = Math.round(geo.stripH);
			var j, u, c, xa, xb;
			g.save();
			for (j = 0; j < bands; j++) {
				xa = Math.round(geo.x0 + (j / bands) * geo.span);
				xb = Math.round(geo.x0 + ((j + 1) / bands) * geo.span);
				if (xb <= xa) continue;
				u = ((j + 0.5) / bands) * SPAN_M;
				/* 應變 ∂(dx)/∂u ∝ cos(ku − ωt)：負值為壓縮，正值為稀疏 */
				c = Math.cos(k * u - w * t);
				if (c < -0.015) {
					g.fillStyle = 'rgba(' + COMP_RGB + ',' + (alphaComp * (-c)).toFixed(3) + ')';
					g.fillRect(xa, top, xb - xa, hgt);
				} else if (c > 0.015) {
					g.fillStyle = 'rgba(' + RARE_RGB + ',' + (alphaRare * c).toFixed(3) + ')';
					g.fillRect(xa, top, xb - xa, hgt);
				}
			}
			g.strokeStyle = C.line;
			g.lineWidth = 1;
			g.strokeRect(Math.round(geo.x0) + 0.5, top + 0.5, Math.round(geo.span), hgt);
			g.restore();
		}

		/* 縱波彈簧線圈疊影：隨局部縱向位移真實壓密與拉疏 */
		function drawSpringCoil(g, k, w, ad) {
			var coilAmp = geo.stripH * 0.34;
			var i, frac, u, px, py;
			g.save();
			g.beginPath();
			g.rect(geo.x0, geo.rowY - geo.stripH / 2, geo.span, geo.stripH);
			g.clip();
			g.beginPath();
			for (i = 0; i <= COIL_STEPS; i++) {
				frac = i / COIL_STEPS;
				u = frac * SPAN_M;
				px = geo.x0 + frac * geo.span + ad * Math.sin(k * u - w * t);
				py = geo.rowY + coilAmp * Math.sin(frac * COIL_TURNS * TAU);
				if (i === 0) g.moveTo(px, py);
				else g.lineTo(px, py);
			}
			g.strokeStyle = SPRING_COLOR;
			g.lineWidth = 1.15;
			g.lineJoin = 'round';
			g.stroke();
			g.restore();
		}

		/* 均衡質點珠 */
		function drawParticles(g, k, w, ad, isLong) {
			var i, s, px, py;
			g.save();
			g.fillStyle = C.ink;
			g.strokeStyle = C.paper0;
			g.lineWidth = 0.9;
			for (i = 0; i < N; i++) {
				if (i === geo.mIdx) continue;
				s = Math.sin(k * (i * geo.du) - w * t);
				px = geo.x0 + i * geo.spacing + (isLong ? ad * s : 0);
				py = isLong ? geo.rowY : geo.rowY - ad * s;
				g.beginPath();
				g.arc(px, py, geo.dotR, 0, TAU);
				g.fill();
				g.stroke();
			}
			g.restore();
		}

		/* 波長 λ 標尺：橫波取相鄰兩波峰，縱波取相鄰兩壓縮中心 */
		function drawWavelengthRuler(g, k, w, lam, lamPx, ad, isLong) {
			if (lamPx > geo.span * 0.88 || lamPx < 24) return;
			var targetPhase = isLong ? Math.PI : Math.PI * 0.5;
			var u0 = mod(targetPhase + w * t, TAU) / k;
			var uStart = u0;
			var guard = 0;
			while (uStart > SPAN_M * 0.14 && uStart - lam >= 0.04 && guard++ < 20) uStart -= lam;
			while (uStart < 0.04 && guard++ < 20) uStart += lam;
			if (uStart + lam > SPAN_M - 0.04) uStart = Math.max(0.04, uStart - lam);
			if (uStart < 0.02 || uStart + lam > SPAN_M - 0.02) return;

			var xA = geo.x0 + uStart * geo.ppm;
			var xB = geo.x0 + (uStart + lam) * geo.ppm;
			var rulerY = isLong
				? Math.max(geo.headY + 24, geo.rowY - geo.stripH / 2 - 22)
				: Math.max(geo.headY + 24, geo.rowY - ad - 18);
			var anchorY = isLong ? geo.rowY - geo.stripH / 2 : geo.rowY - ad;

			oLine.color = C.lineStrong;
			oLine.width = 1;
			oLine.dash = DASH_RULER;
			D.line(g, xA, anchorY, xA, rulerY - 3, oLine);
			D.line(g, xB, anchorY, xB, rulerY - 3, oLine);

			var mid = (xA + xB) * 0.5;
			oArrow.color = C.inkDim;
			oArrow.width = 1.1;
			oArrow.head = 4.5;
			D.arrow(g, mid, rulerY, xA, rulerY, oArrow);
			D.arrow(g, mid, rulerY, xB, rulerY, oArrow);

			oLabel.color = C.ink;
			oLabel.size = 10;
			oLabel.mono = true;
			oLabel.align = 'center';
			oLabel.baseline = 'middle';
			oLabel.bg = C.paper0;
			oLabel.pad = 3;
			D.label(g, 'λ = ' + num(lam, 2) + ' m', mid, rulerY, oLabel);
		}

		/* 標記質點（紅點）：平衡位置記號 + 位移虛線（自平衡點出發） + 速度箭頭 v（嚴格同號於時間導數） */
		function drawMarkedParticle(g, W, k, w, ad, isLong) {
			var ph = k * (geo.mIdx * geo.du) - w * t;
			var s = Math.sin(ph);
			var c = Math.cos(ph);
			var px = geo.mEq + (isLong ? ad * s : 0);
			var py = isLong ? geo.rowY : geo.rowY - ad * s;

			/* 平衡位置參考線與空心圓點 */
			oLine.color = C.lineStrong;
			oLine.width = 1;
			oLine.dash = DASH_DISP;
			if (isLong) {
				D.line(g, geo.mEq, geo.rowY - geo.stripH / 2 - 6, geo.mEq, geo.rowY + geo.stripH / 2 + 6, oLine);
			} else {
				D.line(g, geo.mEq, geo.rowY - ad - 10, geo.mEq, geo.rowY + ad + 10, oLine);
			}
			oDot.color = C.accent;
			oDot.fill = C.paper0;
			oDot.stroke = C.accent;
			oDot.width = 1.2;
			D.dot(g, geo.mEq, geo.rowY, 2.8, oDot);

			/* 位移虛線（從平衡點出發至質點；微偏移 2px 避免與返程速度箭頭互相遮蓋） */
			var dispLen = isLong ? Math.abs(px - geo.mEq) : Math.abs(py - geo.rowY);
			if (dispLen > 2) {
				oLine.color = C.accent;
				oLine.width = 1.7;
				oLine.dash = DASH_DISP;
				if (isLong) {
					D.line(g, geo.mEq, geo.rowY + 3, px, geo.rowY + 3, oLine);
				} else {
					D.line(g, geo.mEq - 2.5, geo.rowY, px - 2.5, py, oLine);
				}
			}

			/* 真實時間導數速度方向：
			   橫波 vy_canvas = +ad * w * cos(ph) → 符號為 +cos(ph)（+ 向下、− 向上）
			   縱波 vx_canvas = −ad * w * cos(ph) → 符號為 −cos(ph)（+ 向右、− 向左） */
			var vUnit = isLong ? -c : c;
			var vMag = Math.abs(c);
			var vSgn = vUnit >= 0 ? 1 : -1;

			if (vMag > 0.12) {
				var vLen = 14 + 22 * vMag;
				if (isLong) {
					var vx0 = px + vSgn * (geo.dotR + 2);
					var vx1 = clamp(px + vSgn * (geo.dotR + 2 + vLen), geo.x0 + 6, geo.x1 - 6);
					var vyLine = geo.rowY - 3;
					oArrow.color = VEL_COLOR;
					oArrow.width = 1.9;
					oArrow.head = 6;
					D.arrow(g, vx0, vyLine, vx1, vyLine, oArrow);
					oLabel.color = VEL_COLOR;
					oLabel.size = 10.5;
					oLabel.mono = true;
					oLabel.align = 'center';
					oLabel.baseline = 'bottom';
					oLabel.bg = C.paper0;
					oLabel.pad = 2;
					D.label(g, 'v', clamp(vx1, geo.x0 + 14, geo.x1 - 14), vyLine - 6, oLabel);
				} else {
					var vy0 = py + vSgn * (geo.dotR + 2);
					var vy1 = clamp(py + vSgn * (geo.dotR + 2 + vLen), geo.headY + 14, geo.legendY - 14);
					var vxLine = px + 2.5;
					oArrow.color = VEL_COLOR;
					oArrow.width = 1.9;
					oArrow.head = 6;
					D.arrow(g, vxLine, vy0, vxLine, vy1, oArrow);
					var lx = vxLine + 8;
					var al = 'left';
					if (lx + 24 > W - 4) {
						lx = px - 10;
						al = 'right';
					}
					oLabel.color = VEL_COLOR;
					oLabel.size = 10.5;
					oLabel.mono = true;
					oLabel.align = al;
					oLabel.baseline = 'middle';
					oLabel.bg = C.paper0;
					oLabel.pad = 2;
					D.label(g, 'v', lx, vy1, oLabel);
				}
			} else {
				/* 端點瞬時靜止 v ≈ 0 */
				oLabel.color = VEL_COLOR;
				oLabel.size = 9.5;
				oLabel.mono = true;
				oLabel.align = 'center';
				oLabel.baseline = isLong ? 'bottom' : (py < geo.rowY ? 'bottom' : 'top');
				oLabel.bg = C.paper0;
				oLabel.pad = 2;
				D.label(g, 'v=0', clamp(px, geo.x0 + 18, geo.x1 - 18),
					isLong ? geo.rowY - 10 : (py < geo.rowY ? py - 9 : py + 9), oLabel);
			}

			/* 標記紅點（帶白邊與淡紅光暈） */
			g.save();
			g.beginPath();
			g.arc(px, py, geo.dotR + 4.2, 0, TAU);
			g.fillStyle = 'rgba(' + (C.accentRgb || '158, 36, 48') + ', 0.18)';
			g.fill();
			g.restore();

			oDot.color = C.accent;
			oDot.fill = C.accent;
			oDot.stroke = C.paper0;
			oDot.width = 1.4;
			D.dot(g, px, py, geo.dotR + 1.5, oDot);
		}

		function labelBand(g, text, base, k, lam, y, isComp) {
			var u = mod(base, TAU) / k;
			var target = isComp ? SPAN_M * 0.30 : SPAN_M * 0.56;
			var guard = 0;
			while (u < target - lam / 2 && guard++ < 40) u += lam;
			while (u > target + lam / 2 && guard++ < 40) u -= lam;
			var x = geo.x0 + clamp(u, 0, SPAN_M) * geo.ppm;
			x = clamp(x, geo.x0 + 22, geo.x1 - 22);
			oLine.color = isComp ? WAVE_COLOR : C.lineStrong;
			oLine.width = 1;
			oLine.dash = null;
			D.line(g, x, y - 7, x, geo.rowY + geo.stripH / 2, oLine);
			oLabel.color = isComp ? WAVE_COLOR : C.inkDim;
			oLabel.size = 10;
			oLabel.mono = true;
			oLabel.align = 'center';
			oLabel.baseline = 'middle';
			oLabel.bg = C.paper0;
			oLabel.pad = 2;
			D.label(g, text, x, y, oLabel);
		}

		function drawLegend(g, W, isLong) {
			var y = geo.legendY;
			oLabel.size = 10;
			oLabel.mono = true;
			oLabel.align = 'left';
			oLabel.baseline = 'middle';
			oLabel.bg = null;
			oLabel.color = C.inkFaint;
			if (W >= 340) {
				var msg = isLong
					? '縱波：振動 ∥ 傳播　｜　紅虛線：位移　藍箭頭：瞬時速度 v'
					: '橫波：振動 ⊥ 傳播　｜　紅虛線：位移　藍箭頭：瞬時速度 v';
				D.label(g, msg, geo.x0, y, oLabel);
			} else {
				D.label(g, (isLong ? '縱波 ∥' : '橫波 ⊥') + '　紅虛線:位移　藍箭頭:速度 v', geo.x0, y, oLabel);
			}
		}

		/* ------------------------------------------------------------ 讀數 */

		function sync(redraw) {
			var f = clamp(state.f, F_MIN, F_MAX);
			var lam = clamp(state.lam, LAM_MIN, LAM_MAX);
			var v = f * lam;
			var T = f > 0 ? 1 / f : 0;
			fF.out.textContent = num(f, 2) + ' Hz';
			lamF.out.textContent = num(lam, 2) + ' m';
			ampF.out.textContent = Math.round(state.amp) + ' px';
			outV.textContent = num(v, 2) + ' m/s';
			outT.textContent = num(T, 2) + ' s';
			outLam.textContent = num(lam, 2) + ' m';
			outF.textContent = num(f, 2) + ' Hz';

			ctx.katex(texV,
				'v = f\\lambda = ' + num(f, 2) + ' \\times ' + num(lam, 2) + ' = ' + num(v, 2) + '\\;\\text{m/s}',
				false);
			ctx.katex(texT,
				'T = \\dfrac{1}{f} = \\dfrac{1}{' + num(f, 2) + '} = ' + num(T, 2) + '\\;\\text{s}',
				false);
			subLive.textContent = state.long
				? '縱波（振動 ∥ 傳播）：壓縮處速度與波同向，稀疏處反向'
				: '橫波（振動 ⊥ 傳播）：波峰前側質點向上，後側質點向下';

			if (redraw !== false) draw();
		}

		function setMode(long) {
			state.long = !!long;
			btnT.setAttribute('aria-pressed', long ? 'false' : 'true');
			btnL.setAttribute('aria-pressed', long ? 'true' : 'false');
			btnT.classList.toggle('is-on', !long);
			btnL.classList.toggle('is-on', !!long);
			sync();
		}

		function ensureLoop() {
			if (stopRaf || state.paused) return;
			stopRaf = ctx.raf(function (dt) {
				if (state.paused) return;
				t += dt;
				if (t > 1000) t -= 1000;
				draw();
			});
		}

		function setPaused(next) {
			state.paused = !!next;
			btnPlay.textContent = state.paused ? '繼續' : '暫停';
			btnPlay.setAttribute('aria-pressed', state.paused ? 'true' : 'false');
			btnPlay.classList.toggle('is-on', state.paused);
			if (state.paused) {
				if (stopRaf) {
					stopRaf();
					stopRaf = null;
				}
				draw();
			} else {
				ensureLoop();
			}
		}

		/* ------------------------------------------------------------ 事件 */

		fF.input.addEventListener('input', function () {
			state.f = clamp(parseFloat(fF.input.value), F_MIN, F_MAX);
			sync();
		});
		lamF.input.addEventListener('input', function () {
			state.lam = clamp(parseFloat(lamF.input.value), LAM_MIN, LAM_MAX);
			sync();
		});
		ampF.input.addEventListener('input', function () {
			state.amp = clamp(parseFloat(ampF.input.value), AMP_MIN, AMP_MAX);
			sync();
		});
		btnT.addEventListener('click', function () { setMode(false); });
		btnL.addEventListener('click', function () { setMode(true); });
		btnPlay.addEventListener('click', function () { setPaused(!state.paused); });

		var offResize = ctx.onResize(draw);

		/* 週期性與速度導數符號自檢：
		   1) 每 T 位移完全重複、半週期反向
		   2) 用微差 dt = 1e-4 驗證橫波 vy_canvas = +ad*w*cos(ph) 與縱波 vx_canvas = -ad*w*cos(ph)
		      與真實時間導數 (pos(t+dt) - pos(t))/dt 嚴格同號且數值吻合 */
		(function selfCheck() {
			var f0 = 1.0;
			var lam0 = 1.2;
			var ad0 = 18;
			var T = 1 / f0;
			var w0 = TAU * f0;
			var k0 = TAU / lam0;
			var u0 = Math.round(MARK_FRAC * (N - 1)) * (SPAN_M / (N - 1));
			var dt = 1e-4;
			var dev = 0;
			var signFail = false;
			var n, a, b, j, t0, ph0, py0, py1, dpy, vyFormula, px0, px1, dpx, vxFormula;
			var testTimes = [0.13, 0.37, 0.62, 0.89];

			for (n = 1; n <= 8; n++) {
				a = Math.sin(k0 * u0 - w0 * 0.37);
				b = Math.sin(k0 * u0 - w0 * (0.37 + n * T));
				dev = Math.max(dev, Math.abs(a - b));
			}
			a = Math.sin(k0 * u0 - w0 * 0.37);
			b = Math.sin(k0 * u0 - w0 * (0.37 + T / 2));
			dev = Math.max(dev, Math.abs(a + b));
			dev = Math.max(dev, Math.abs(f0 * lam0 - 1.2));

			for (j = 0; j < testTimes.length; j++) {
				t0 = testTimes[j];
				ph0 = k0 * u0 - w0 * t0;
				/* 橫波：py = rowY - ad * sin(ph) */
				py0 = 100 - ad0 * Math.sin(ph0);
				py1 = 100 - ad0 * Math.sin(k0 * u0 - w0 * (t0 + dt));
				dpy = (py1 - py0) / dt;
				vyFormula = ad0 * w0 * Math.cos(ph0);
				if (dpy * vyFormula <= 0) signFail = true;
				if (Math.abs(dpy - vyFormula) / (ad0 * w0) > 1e-3) dev = Math.max(dev, 1);

				/* 縱波：px = mEq + ad * sin(ph) */
				px0 = 200 + ad0 * Math.sin(ph0);
				px1 = 200 + ad0 * Math.sin(k0 * u0 - w0 * (t0 + dt));
				dpx = (px1 - px0) / dt;
				vxFormula = -ad0 * w0 * Math.cos(ph0);
				if (dpx * vxFormula <= 0) signFail = true;
				if (Math.abs(dpx - vxFormula) / (ad0 * w0) > 1e-3) dev = Math.max(dev, 1);
			}

			mount.setAttribute('data-tl-check', (!signFail && dev < 1e-12) ? 'ok' : (signFail ? 'sign-err' : 'drift ' + dev.toExponential(2)));
			mount.setAttribute('data-tl-periods', '8');
		})();

		sync(false);
		if (!state.paused) ensureLoop();
		draw();

		return {
			destroy: function () {
				if (stopRaf) {
					stopRaf();
					stopRaf = null;
				}
				offResize();
			}
		};
	});
})();
