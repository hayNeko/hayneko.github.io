/**
 * ch2-pulley-system.js — 滑輪與連接體系統 (DSE 物理 · II.b)
 *
 * 雙模式比較同一套牛頓第二定律：
 *   1) 阿特伍德機：天花板定滑輪兩側垂掛 m₁、m₂，兩側隔離體圖並排對照
 *      m₁g、T 與 m₂g、T 的真實長度比例，直接看見加速時 T 介於兩重力之間。
 *   2) 桌面滑輪：m₁ 置於有摩擦桌面（可調 μ），經桌邊滑輪連至垂掛的 m₂；
 *      當 m₂g ≤ μm₁g 時靜摩擦鎖定（a = 0, T = m₂g），超越上限才滑動。
 */
(function () {
	'use strict';

	var G = 9.81;
	var M_MIN = 0.5;
	var M_MAX = 10.0;
	var MU_MIN = 0;
	var MU_MAX = 0.6;
	var S_MAX = 1.5;
	var PULLEY_R_PHYS = 0.14; /* 滑輪半徑（m），使輪輻角位移 θ = s / R 與真實位移對應 */
	var TAU = Math.PI * 2;

	window.DSELab.define('pulley-system', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;
		var doc = document;

		var state = {
			mode: 'atwood', /* atwood | table */
			m1: 2.0,
			m2: 6.0,
			mu: 0.20,
			playing: false,
			s: 0,
			v: 0,
			t: 0,
			ended: false
		};

		var phys = {
			a: 0,
			T: 0,
			N: 0,
			f: 0,
			fmax: 0,
			W1: 0,
			W2: 0,
			locked: false
		};

		var view = null;
		var stopRaf = null;
		var uiAcc = 0;

		var NO_DASH = [];
		var DASH_3 = [3, 3];
		var DASH_4 = [4, 4];

		var oLine = { color: '', width: 1, dash: null };
		var oArrow = { color: '', width: 1.5, head: 7, dash: null };
		var oLabel = { color: '', size: 10, align: 'left', baseline: 'middle', mono: true, bg: null, pad: 3 };
		var oFrame = { color: '', width: 1, dash: null };
		var oDot = { color: '', fill: '', stroke: true, width: 1.2 };

		/* ---------------------------------------------------------------- 小工具 */

		function mk(tag, cls, text) {
			var n = doc.createElement(tag);
			if (cls) n.className = cls;
			if (text != null) n.textContent = text;
			return n;
		}

		function num(v, d) {
			if (typeof v !== 'number' || !isFinite(v)) return '—';
			if (Math.abs(v) < 5e-5) v = 0;
			return v.toFixed(d);
		}

		function renderTex(node, src) {
			if (!node) return;
			if (ctx.katex) {
				ctx.katex(node, src, false);
				return;
			}
			if (node.__tex === src) return;
			node.__tex = src;
			if (window.katex && window.katex.render) {
				try {
					window.katex.render(src, node, { throwOnError: false, displayMode: false });
					return;
				} catch (e) {}
			}
			node.textContent = src;
		}

		function ln(g, x1, y1, x2, y2, color, width, dash) {
			oLine.color = color;
			oLine.width = width == null ? 1 : width;
			oLine.dash = dash || NO_DASH;
			D.line(g, x1, y1, x2, y2, oLine);
		}

		function arw(g, x1, y1, x2, y2, color, width, head) {
			oArrow.color = color;
			oArrow.width = width == null ? 1.6 : width;
			oArrow.head = head == null ? 6.5 : head;
			oArrow.dash = NO_DASH;
			D.arrow(g, x1, y1, x2, y2, oArrow);
		}

		function lbl(g, text, x, y, color, size, align, baseline, bg) {
			oLabel.color = color;
			oLabel.size = size == null ? 10 : size;
			oLabel.align = align || 'left';
			oLabel.baseline = baseline || 'middle';
			oLabel.bg = bg || null;
			D.label(g, text, x, y, oLabel);
		}

		function frm(g, x, y, w, h, color, dash) {
			oFrame.color = color;
			oFrame.width = 1;
			oFrame.dash = dash || NO_DASH;
			D.frame(g, x, y, w, h, oFrame);
		}

		/* ---------------------------------------------------------------- 物理 */

		function solve(mode, m1, m2, mu, out) {
			var W1 = m1 * G;
			var W2 = m2 * G;
			out.W1 = W1;
			out.W2 = W2;
			if (mode === 'atwood') {
				out.N = 0;
				out.f = 0;
				out.fmax = 0;
				out.locked = false;
				out.a = ((m2 - m1) * G) / (m1 + m2);
				out.T = (2 * m1 * m2 * G) / (m1 + m2);
			} else {
				out.N = W1;
				out.fmax = mu * W1;
				if (W2 <= out.fmax + 1e-9) {
					out.locked = true;
					out.a = 0;
					out.T = W2;
					out.f = W2;
				} else {
					out.locked = false;
					out.a = (W2 - out.fmax) / (m1 + m2);
					out.T = m2 * (G - out.a);
					out.f = out.fmax;
				}
			}
			return out;
		}

		function compute() {
			return solve(state.mode, state.m1, state.m2, state.mu, phys);
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '滑輪與連接體系統：支援阿特伍德機與桌面滑輪兩種模式，含滑輪轉動與隔離體受力圖');
		wrap.appendChild(canvas);
		wrap.appendChild(mk('p', 'dl-hint', '虛線框為各自隔離體圖（FBD），箭頭長度按力大小等比例繪製'));
		stage.appendChild(wrap);

		var panel = mk('div', 'dl-lab__panel');

		function fieldGroup(labelText) {
			var g = mk('div', 'dl-panel__group');
			g.appendChild(mk('span', 'dl-panel__label', labelText));
			panel.appendChild(g);
			return g;
		}

		function sliderField(parent, id, labelText, min, max, step, value, extraCls) {
			var row = mk('div', extraCls ? 'dl-field ' + extraCls : 'dl-field');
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

		var gMode = fieldGroup('系統模式');
		var segMode = mk('div', 'dl-seg');
		var btnAtwood = mk('button', 'dl-btn is-on', '阿特伍德機');
		var btnTable = mk('button', 'dl-btn', '桌面滑輪');
		btnAtwood.type = 'button';
		btnTable.type = 'button';
		btnAtwood.setAttribute('aria-pressed', 'true');
		btnTable.setAttribute('aria-pressed', 'false');
		segMode.appendChild(btnAtwood);
		segMode.appendChild(btnTable);
		gMode.appendChild(segMode);

		var gParam = fieldGroup('質量與摩擦');
		var m1F = sliderField(gParam, 'pl-m1', '質量 m₁', M_MIN, M_MAX, 0.1, state.m1);
		var m2F = sliderField(gParam, 'pl-m2', '質量 m₂', M_MIN, M_MAX, 0.1, state.m2);
		var muF = sliderField(gParam, 'pl-mu', '桌面摩擦 μ', MU_MIN, MU_MAX, 0.01, state.mu, 'c2x-field');

		var gCtrl = fieldGroup('動作控制');
		var segCtrl = mk('div', 'dl-seg');
		var playBtn = mk('button', 'dl-btn', '釋放');
		playBtn.type = 'button';
		playBtn.setAttribute('aria-pressed', 'false');
		var resetBtn = mk('button', 'dl-btn', '重設');
		resetBtn.type = 'button';
		segCtrl.appendChild(playBtn);
		segCtrl.appendChild(resetBtn);
		gCtrl.appendChild(segCtrl);

		var readouts = mk('div', 'dl-readouts');
		panel.appendChild(readouts);
		function readout(key, derived, extraCls) {
			var box = mk('span', extraCls ? 'dl-readout ' + extraCls : 'dl-readout');
			box.appendChild(mk('span', 'dl-readout__k', key));
			var val = mk('span', derived ? 'dl-readout__v is-derived' : 'dl-readout__v', '—');
			box.appendChild(val);
			readouts.appendChild(box);
			return val;
		}
		var outA = readout('加速度 a', true);
		var outT = readout('繩張力 T', true);
		var outS = readout('位移 s', false);
		var outSt = readout('滑動狀態', false);

		var gLive = fieldGroup('即時公式');
		var liveWrap = mk('div', 'dl-live');
		var liveRow1 = mk('div', 'dl-live__row');
		var tex1 = mk('span', 'dl-live__tex');
		var sub1 = mk('p', 'dl-live__sub', '—');
		liveRow1.appendChild(tex1);
		liveRow1.appendChild(sub1);
		var liveRow2 = mk('div', 'dl-live__row');
		var tex2 = mk('span', 'dl-live__tex');
		var sub2 = mk('p', 'dl-live__sub', '—');
		liveRow2.appendChild(tex2);
		liveRow2.appendChild(sub2);
		liveWrap.appendChild(liveRow1);
		liveWrap.appendChild(liveRow2);
		gLive.appendChild(liveWrap);

		var note = mk('p', 'dl-note', '假設輕質不可伸長細繩與無摩擦理想定滑輪（g = 9.81 m/s²），時間與位移 s（上限 1.50 m）依實時比例積分；力箭頭採統一比例尺繪製。');
		if (ctx.reduced) note.textContent += ' 系統設定減少動態，按「釋放」仍可觀察緩步或靜態受力。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ---------------------------------------------------------------- 繪圖元件 */

		function drawHatch(g, x0, y0, x1, y1, step, dx, dy) {
			var len = Math.sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0));
			if (len < 2) return;
			var ux = (x1 - x0) / len;
			var uy = (y1 - y0) / len;
			var d;
			g.save();
			g.strokeStyle = C.line;
			g.lineWidth = 1;
			g.beginPath();
			for (d = 4; d < len; d += step) {
				var px = x0 + ux * d;
				var py = y0 + uy * d;
				g.moveTo(px, py);
				g.lineTo(px + dx, py + dy);
			}
			g.stroke();
			g.restore();
		}

		function drawPulley(g, px, py, r, angle) {
			g.save();
			/* 外框與輪槽 */
			g.fillStyle = C.paper1 || C.paper0;
			g.strokeStyle = C.ink;
			g.lineWidth = 1.6;
			g.beginPath();
			g.arc(px, py, r, 0, TAU);
			g.fill();
			g.stroke();

			g.strokeStyle = C.line;
			g.lineWidth = 1;
			g.beginPath();
			g.arc(px, py, r * 0.78, 0, TAU);
			g.stroke();

			/* 隨位移真實轉動的 4 條輻條 */
			g.strokeStyle = C.inkDim;
			g.lineWidth = 1.2;
			var i, ang;
			g.beginPath();
			for (i = 0; i < 4; i++) {
				ang = angle + (i * Math.PI) / 4;
				g.moveTo(px - Math.cos(ang) * r * 0.74, py - Math.sin(ang) * r * 0.74);
				g.lineTo(px + Math.cos(ang) * r * 0.74, py + Math.sin(ang) * r * 0.74);
			}
			g.stroke();

			/* 軸心點與基準紅點，令轉動更直覺 */
			oDot.color = C.accent;
			oDot.fill = C.accent;
			oDot.stroke = false;
			D.dot(g, px + Math.cos(angle) * r * 0.54, py + Math.sin(angle) * r * 0.54, 2.3, oDot);

			oDot.color = C.ink;
			oDot.fill = C.paper0;
			oDot.stroke = true;
			oDot.width = 1.4;
			D.dot(g, px, py, 3.2, oDot);
			g.restore();
		}

		function drawBlock(g, cx, cy, bw, bh, tag, massVal) {
			var x = cx - bw / 2;
			var y = cy - bh / 2;
			g.save();
			g.fillStyle = C.paper1 || C.paper0;
			g.strokeStyle = C.ink;
			g.lineWidth = 1.5;
			g.beginPath();
			g.rect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(bw), Math.round(bh));
			g.fill();
			g.stroke();
			g.restore();
			lbl(g, tag, cx, cy - 5, C.ink, 10.5, 'center', 'middle');
			lbl(g, num(massVal, 1) + 'kg', cx, cy + 7, C.inkDim, 9, 'center', 'middle');
		}

		/* ---------------------------------------------------------------- 阿特伍德機繪製 */

		function drawAtwood(g, W, H) {
			var p = phys;
			var cx = W * 0.5;
			var ceilY = Math.max(18, H * 0.08);
			var pR = clamp(Math.min(W, H) * 0.085, 16, 26);
			var py = ceilY + pR + 12;
			var ropeSpan = pR;
			var xL = cx - ropeSpan;
			var xR = cx + ropeSpan;

			/* 天花板與支架 */
			ln(g, cx - W * 0.28, ceilY, cx + W * 0.28, ceilY, C.ink, 1.5, NO_DASH);
			drawHatch(g, cx - W * 0.28, ceilY, cx + W * 0.28, ceilY, 10, -5, -6);
			ln(g, cx, ceilY, cx, py, C.inkDim, 2, NO_DASH);

			/* 位移對應像素：s ∈ [-S_MAX, +S_MAX]；s > 0 表示 m₂ 下移、m₁ 上移 */
			var baseY = py + (H - 36 - py) * 0.52;
			var maxShiftPx = Math.max(20, Math.min(baseY - (py + pR + 30), (H - 42) - baseY));
			var shiftPx = (clamp(state.s, -S_MAX, S_MAX) / S_MAX) * maxShiftPx;

			var bh1 = clamp(28 + state.m1 * 1.4, 28, 42);
			var bw1 = clamp(36 + state.m1 * 1.6, 36, 52);
			var bh2 = clamp(28 + state.m2 * 1.4, 28, 42);
			var bw2 = clamp(36 + state.m2 * 1.6, 36, 52);

			var y1 = baseY - shiftPx;
			var y2 = baseY + shiftPx;

			/* 細繩 */
			ln(g, xL, py, xL, y1 - bh1 / 2, C.ink, 1.4, NO_DASH);
			ln(g, xR, py, xR, y2 - bh2 / 2, C.ink, 1.4, NO_DASH);
			g.save();
			g.strokeStyle = C.ink;
			g.lineWidth = 1.4;
			g.beginPath();
			g.arc(cx, py, pR, Math.PI, 0, false);
			g.stroke();
			g.restore();

			/* 滑輪（s > 0 順時針旋轉，對應 canvas 角度增加） */
			drawPulley(g, cx, py, pR, state.s / PULLEY_R_PHYS);

			/* 方塊 */
			drawBlock(g, xL, y1, bw1, bh1, 'm₁', state.m1);
			drawBlock(g, xR, y2, bw2, bh2, 'm₂', state.m2);

			/* 兩側隔離體圖（淡虛線框，力箭頭同一比例尺） */
			var maxF = Math.max(p.W1, p.W2, p.T, 10);
			var maxArrowPx = clamp(Math.min(H * 0.22, 56), 24, 56);
			var pxPerN = maxArrowPx / maxF;

			var fbdW = Math.max(66, Math.min(W * 0.24, 118));
			var fbdH = Math.max(104, Math.min(H * 0.56, 178));
			var fbdY = clamp(baseY - fbdH * 0.5, ceilY + 12, H - 28 - fbdH);
			var fbdLX = Math.max(8, xL - bw1 / 2 - fbdW - 14);
			var fbdRX = Math.min(W - 8 - fbdW, xR + bw2 / 2 + 14);

			/* 如果畫面極窄，將隔離體框貼近左右邊緣 */
			drawVerticalFBD(g, fbdLX, fbdY, fbdW, fbdH, 'm₁ 隔離體', p.T, p.W1, pxPerN, -p.a);
			drawVerticalFBD(g, fbdRX, fbdY, fbdW, fbdH, 'm₂ 隔離體', p.T, p.W2, pxPerN, p.a);

			/* 系統整體加速度方向提示 */
			if (Math.abs(p.a) > 0.01) {
				var dirSign = p.a > 0 ? 1 : -1;
				var aTopY = ceilY + 14;
				if (dirSign > 0) {
					arw(g, cx - pR - 6, aTopY, cx + pR + 6, aTopY, C.accent, 1.4, 6);
					lbl(g, 'a=' + num(Math.abs(p.a), 2) + ' m/s² (m₂↓)', cx, aTopY - 10, C.accent, 9.5, 'center', 'middle', C.paper0);
				} else {
					arw(g, cx + pR + 6, aTopY, cx - pR - 6, aTopY, C.accent, 1.4, 6);
					lbl(g, 'a=' + num(Math.abs(p.a), 2) + ' m/s² (m₁↓)', cx, aTopY - 10, C.accent, 9.5, 'center', 'middle', C.paper0);
				}
			} else {
				lbl(g, 'm₁ = m₂ · 平衡 (a = 0)', cx, ceilY + 11, C.inkDim, 9.5, 'center', 'middle', C.paper0);
			}
		}

		/* 繪製單側垂直隔離體框（aDown > 0 代表該物體向下加速） */
		function drawVerticalFBD(g, x, y, w, h, title, Tval, Wval, pxPerN, aDown) {
			if (w < 44) return;
			frm(g, x, y, w, h, C.line, DASH_4);
			lbl(g, title, x + w * 0.5, y + 10, C.inkDim, 9.5, 'center', 'middle');

			var cx = x + w * 0.5;
			var cy = y + h * 0.52;
			var lenT = Math.max(8, Tval * pxPerN);
			var lenW = Math.max(8, Wval * pxPerN);
			var maxHalf = h * 0.36;
			if (lenT > maxHalf) lenT = maxHalf;
			if (lenW > maxHalf) lenW = maxHalf;

			/* 質點中心 */
			oDot.color = C.ink;
			oDot.fill = C.ink;
			oDot.stroke = false;
			D.dot(g, cx, cy, 3, oDot);

			/* 向上張力 T */
			arw(g, cx, cy - 3, cx, cy - 3 - lenT, C.accent, 1.7, 6);
			lbl(g, 'T ' + num(Tval, 1) + 'N', cx, Math.max(y + 21, cy - 6 - lenT - 4), C.accent, 9, 'center', 'bottom');

			/* 向下重力 mg */
			arw(g, cx, cy + 3, cx, cy + 3 + lenW, C.ink, 1.7, 6);
			lbl(g, 'mg ' + num(Wval, 1) + 'N', cx, Math.min(y + h - 10, cy + 6 + lenW + 4), C.ink, 9, 'center', 'top');

			/* 加速方向小箭頭 */
			if (Math.abs(aDown) > 0.02 && w >= 60) {
				var ax = x + w - 12;
				if (aDown > 0) {
					arw(g, ax, cy - 10, ax, cy + 12, C.accent, 1.2, 5);
				} else {
					arw(g, ax, cy + 10, ax, cy - 12, C.accent, 1.2, 5);
				}
				lbl(g, 'a', ax, cy - 17, C.accent, 8.5, 'center', 'middle');
			}
		}

		/* ---------------------------------------------------------------- 桌面滑輪繪製 */

		function drawTableMode(g, W, H) {
			var p = phys;
			var tableTop = Math.round(H * 0.44);
			var tableLeft = Math.max(14, Math.round(W * 0.06));
			var tableRight = Math.round(W * 0.68);
			var pR = clamp(Math.min(W, H) * 0.065, 13, 21);
			var pulX = tableRight + pR * 0.72;
			var pulY = tableTop - pR * 0.15;

			/* 桌面結構與陰影斜線 */
			g.save();
			g.fillStyle = C.paper1 || C.paper0;
			g.fillRect(tableLeft, tableTop, tableRight - tableLeft, 14);
			g.restore();
			ln(g, tableLeft, tableTop, tableRight, tableTop, C.ink, 1.6, NO_DASH);
			ln(g, tableRight, tableTop, tableRight, H - 28, C.inkDim, 1.2, NO_DASH);
			drawHatch(g, tableLeft, tableTop + 1, tableRight, tableTop + 1, 12, -5, 10);

			/* 滑輪支架 */
			ln(g, tableRight, tableTop + 2, pulX, pulY, C.inkDim, 2, NO_DASH);

			/* 計算方塊大小與位移 */
			var bw1 = clamp(42 + state.m1 * 1.4, 42, 56);
			var bh1 = clamp(28 + state.m1 * 1.0, 28, 38);
			var bw2 = clamp(34 + state.m2 * 1.4, 34, 48);
			var bh2 = clamp(28 + state.m2 * 1.1, 28, 40);

			var startX1 = tableLeft + bw1 * 0.5 + 34;
			var endX1 = tableRight - bw1 * 0.5 - 16;
			var travelH = Math.max(24, endX1 - startX1);

			var startY2 = pulY + pR + bh2 * 0.5 + 16;
			var endY2 = H - 36 - bh2 * 0.5;
			var travelV = Math.max(24, endY2 - startY2);

			var travelPx = Math.min(travelH, travelV);
			var frac = clamp(state.s / S_MAX, 0, 1);

			var x1 = startX1 + frac * travelPx;
			var y1 = tableTop - bh1 * 0.5;
			var x2 = pulX + pR;
			var y2 = startY2 + frac * travelPx;

			/* 細繩（從 m₁ 右側平連至滑輪頂端，轉 90° 下連至 m₂） */
			var ropeY = pulY - pR;
			ln(g, x1 + bw1 * 0.5, ropeY, pulX, ropeY, C.ink, 1.4, NO_DASH);
			ln(g, x2, pulY, x2, y2 - bh2 * 0.5, C.ink, 1.4, NO_DASH);
			g.save();
			g.strokeStyle = C.ink;
			g.lineWidth = 1.4;
			g.beginPath();
			g.arc(pulX, pulY, pR, -Math.PI * 0.5, 0, false);
			g.stroke();
			g.restore();

			drawPulley(g, pulX, pulY, pR, state.s / PULLEY_R_PHYS);
			drawBlock(g, x1, y1, bw1, bh1, 'm₁', state.m1);
			drawBlock(g, x2, y2, bw2, bh2, 'm₂', state.m2);

			/* 同一力比例尺 */
			var maxF = Math.max(p.W1, p.W2, p.T, p.f, 10);
			var maxArrow = clamp(Math.min(H * 0.19, 52), 24, 52);
			var pxPerN = maxArrow / maxF;

			/* m₁ 隔離體力箭頭：N（上）、m₁g（下）、T（右）、f（左） */
			var fbd1PadX = Math.max(28, maxArrow + 8);
			var fbd1PadY = Math.max(26, maxArrow * 0.85);
			frm(
				g,
				Math.max(4, x1 - fbd1PadX),
				Math.max(6, y1 - fbd1PadY),
				Math.min(W - 8, fbd1PadX * 2),
				Math.min(H - 32, fbd1PadY * 2),
				C.line,
				DASH_3
			);

			var lenN = Math.max(10, p.N * pxPerN);
			var lenW1 = Math.max(10, p.W1 * pxPerN);
			var lenT = Math.max(8, p.T * pxPerN);
			var lenf = p.f > 0.05 ? Math.max(7, p.f * pxPerN) : 0;

			/* N 向上 */
			arw(g, x1, y1 - bh1 * 0.5, x1, Math.max(12, y1 - bh1 * 0.5 - lenN), C.inkDim, 1.5, 6);
			lbl(g, 'N', x1 + 6, Math.max(14, y1 - bh1 * 0.5 - lenN * 0.7), C.inkDim, 9.5, 'left', 'middle');

			/* m₁g 向下 */
			arw(g, x1, y1 + bh1 * 0.5, x1, Math.min(H - 30, y1 + bh1 * 0.5 + lenW1), C.ink, 1.6, 6);
			lbl(g, 'm₁g', x1 + 6, Math.min(H - 32, y1 + bh1 * 0.5 + lenW1 * 0.72), C.ink, 9.5, 'left', 'middle', C.paper0);

			/* T 向右 */
			arw(g, x1 + bw1 * 0.5, y1, x1 + bw1 * 0.5 + lenT, y1, C.accent, 1.7, 6);
			lbl(g, 'T', x1 + bw1 * 0.5 + lenT + 5, y1 - 8, C.accent, 9.5, 'left', 'middle', C.paper0);

			/* f 向左 */
			if (lenf > 0) {
				arw(g, x1 - bw1 * 0.5, y1 + 4, Math.max(10, x1 - bw1 * 0.5 - lenf), y1 + 4, C.accent, 1.5, 6);
				lbl(g, 'f', Math.max(12, x1 - bw1 * 0.5 - lenf - 4), y1 + 4, C.accent, 9.5, 'right', 'middle', C.paper0);
			}

			/* m₂ 隔離體力箭頭：T（上）、m₂g（下） */
			var lenW2 = Math.max(10, p.W2 * pxPerN);
			var box2W = bw2 + 34;
			var box2H = bh2 + Math.min(lenT, 44) + Math.min(lenW2, 44) + 14;
			frm(
				g,
				Math.min(W - box2W - 4, x2 - box2W * 0.5),
				Math.max(pulY + pR + 2, y2 - box2H * 0.5),
				box2W,
				Math.min(H - 30 - Math.max(pulY + pR + 2, y2 - box2H * 0.5), box2H),
				C.line,
				DASH_3
			);

			arw(g, x2, y2 - bh2 * 0.5, x2, Math.max(pulY + 4, y2 - bh2 * 0.5 - lenT), C.accent, 1.7, 6);
			lbl(g, 'T', x2 - bw2 * 0.5 - 5, Math.max(pulY + 12, y2 - bh2 * 0.5 - lenT * 0.55), C.accent, 9.5, 'right', 'middle', C.paper0);

			arw(g, x2, y2 + bh2 * 0.5, x2, Math.min(H - 28, y2 + bh2 * 0.5 + lenW2), C.ink, 1.7, 6);
			lbl(g, 'm₂g', x2 - bw2 * 0.5 - 5, Math.min(H - 30, y2 + bh2 * 0.5 + lenW2 * 0.65), C.ink, 9.5, 'right', 'middle', C.paper0);

			/* 桌面標示與加速方向 */
			lbl(g, 'μ = ' + num(state.mu, 2), tableLeft + 6, tableTop + 26, C.inkFaint, 9.5, 'left', 'middle');
			if (p.locked) {
				lbl(g, '靜摩擦鎖定：m₂g ≤ μm₁g（a = 0）', tableLeft + 6, 16, C.accent, 10, 'left', 'middle', C.paper0);
			} else {
				arw(g, tableLeft + 8, 16, tableLeft + 44, 16, C.accent, 1.4, 6);
				lbl(g, 'a = ' + num(p.a, 2) + ' m/s²', tableLeft + 50, 16, C.accent, 10, 'left', 'middle', C.paper0);
			}
		}

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			compute();
			if (state.mode === 'atwood') drawAtwood(g, W, H);
			else drawTableMode(g, W, H);
		}

		/* ---------------------------------------------------------------- 讀數與公式 */

		function statusText() {
			var p = phys;
			if (state.ended) return '已達行程終點';
			if (state.mode === 'table' && p.locked) return '靜止（靜摩擦鎖定）';
			if (Math.abs(p.a) < 1e-4) return '受力平衡（a = 0）';
			if (!state.playing && Math.abs(state.s) < 1e-4) return '待釋放';
			if (!state.playing) return '已暫停';
			if (state.mode === 'atwood') return p.a > 0 ? 'm₂ 下降加速' : 'm₁ 下降加速';
			return '向右加速滑動';
		}

		function syncControls() {
			var isAtwood = state.mode === 'atwood';
			btnAtwood.setAttribute('aria-pressed', isAtwood ? 'true' : 'false');
			btnTable.setAttribute('aria-pressed', isAtwood ? 'false' : 'true');
			if (isAtwood) {
				btnAtwood.classList.add('is-on');
				btnTable.classList.remove('is-on');
			} else {
				btnAtwood.classList.remove('is-on');
				btnTable.classList.add('is-on');
			}
			muF.row.hidden = isAtwood;

			m1F.out.textContent = num(state.m1, 1) + ' kg';
			m2F.out.textContent = num(state.m2, 1) + ' kg';
			muF.out.textContent = num(state.mu, 2);

			playBtn.textContent = state.playing ? '暫停' : '釋放';
			playBtn.setAttribute('aria-pressed', state.playing ? 'true' : 'false');
			if (state.playing) playBtn.classList.add('is-on');
			else playBtn.classList.remove('is-on');
		}

		function syncLive() {
			var p = compute();
			var m1s = num(state.m1, 1);
			var m2s = num(state.m2, 1);
			var mus = num(state.mu, 2);

			outA.textContent = num(p.a, 2) + ' m/s²';
			outT.textContent = num(p.T, 2) + ' N';
			outS.textContent = num(Math.abs(state.s), 2) + ' m';
			outSt.textContent = statusText();

			if (state.mode === 'atwood') {
				renderTex(
					tex1,
					'a = \\frac{(m_2 - m_1)g}{m_1 + m_2} = \\frac{(' + m2s + ' - ' + m1s + ')\\times 9.81}{' + m1s + ' + ' + m2s + '} = ' + num(p.a, 2) + '\\ \\text{m/s}^2'
				);
				sub1.textContent = p.a > 0 ? '正號代表 m₂ 向下、m₁ 向上加速' : (p.a < 0 ? '負號代表 m₁ 向下、m₂ 向上加速' : '兩側等重，系統保持平衡');

				renderTex(
					tex2,
					'T = \\frac{2m_1 m_2 g}{m_1 + m_2} = \\frac{2(' + m1s + ')(' + m2s + ')(9.81)}{' + m1s + ' + ' + m2s + '} = ' + num(p.T, 2) + '\\ \\text{N}'
				);
				sub2.textContent = 'm₁g = ' + num(p.W1, 1) + ' N · T = ' + num(p.T, 1) + ' N · m₂g = ' + num(p.W2, 1) + ' N';
			} else if (p.locked) {
				renderTex(
					tex1,
					'm_2 g = ' + num(p.W2, 1) + '\\ \\text{N} \\le \\mu m_1 g = ' + num(p.fmax, 1) + '\\ \\text{N} \\implies a = 0'
				);
				sub1.textContent = '未超過最大靜摩擦力 f_max = μm₁g，系統靜止';

				renderTex(
					tex2,
					'T = m_2 g = ' + num(p.T, 2) + '\\ \\text{N},\\quad f = T = ' + num(p.f, 2) + '\\ \\text{N}'
				);
				sub2.textContent = '靜止時靜摩擦力剛好抵消繩張力，並非 μm₁g';
			} else {
				renderTex(
					tex1,
					'a = \\frac{m_2 g - \\mu m_1 g}{m_1 + m_2} = \\frac{' + num(p.W2, 1) + ' - ' + mus + '\\times' + num(p.W1, 1) + '}{' + m1s + ' + ' + m2s + '} = ' + num(p.a, 2) + '\\ \\text{m/s}^2'
				);
				sub1.textContent = '動摩擦力 f = μm₁g = ' + num(p.f, 2) + ' N（小於驅動力 m₂g = ' + num(p.W2, 1) + ' N）';

				renderTex(
					tex2,
					'T = m_2(g - a) = ' + m2s + '(9.81 - ' + num(p.a, 2) + ') = ' + num(p.T, 2) + '\\ \\text{N}'
				);
				sub2.textContent = '加速下降時繩張力 T 小於 m₂g（失重效應）';
			}
		}

		/* ---------------------------------------------------------------- 步進與事件 */

		function resetMotion() {
			state.s = 0;
			state.v = 0;
			state.t = 0;
			state.ended = false;
			state.playing = false;
			syncControls();
			syncLive();
			draw();
		}

		function step(dt) {
			if (!state.playing || dt <= 0) return;
			compute();
			if (state.mode === 'table' && phys.locked) {
				state.playing = false;
				syncControls();
				syncLive();
				draw();
				return;
			}
			var a = phys.a;
			state.v += a * dt;
			state.s += state.v * dt;
			state.t += dt;

			if (state.mode === 'atwood') {
				if (state.s >= S_MAX) {
					state.s = S_MAX;
					state.v = 0;
					state.ended = true;
					state.playing = false;
				} else if (state.s <= -S_MAX) {
					state.s = -S_MAX;
					state.v = 0;
					state.ended = true;
					state.playing = false;
				}
			} else {
				if (state.s >= S_MAX) {
					state.s = S_MAX;
					state.v = 0;
					state.ended = true;
					state.playing = false;
				} else if (state.s < 0) {
					state.s = 0;
					state.v = 0;
				}
			}

			uiAcc += dt;
			if (uiAcc >= 0.1 || !state.playing) {
				uiAcc = 0;
				syncControls();
				syncLive();
			}
			draw();
		}

		function setMode(next) {
			if (state.mode === next) return;
			state.mode = next;
			resetMotion();
		}

		function onAtwood() { setMode('atwood'); }
		function onTable() { setMode('table'); }

		function onParamChange() {
			state.m1 = clamp(parseFloat(m1F.input.value), M_MIN, M_MAX);
			state.m2 = clamp(parseFloat(m2F.input.value), M_MIN, M_MAX);
			state.mu = clamp(parseFloat(muF.input.value), MU_MIN, MU_MAX);
			compute();
			if (state.mode === 'table' && phys.locked && state.playing) {
				state.v = 0;
				state.playing = false;
			}
			syncControls();
			syncLive();
			draw();
		}

		function onPlayClick() {
			if (state.ended) {
				state.s = 0;
				state.v = 0;
				state.t = 0;
				state.ended = false;
			}
			compute();
			if (state.mode === 'table' && phys.locked) {
				state.playing = false;
				syncControls();
				syncLive();
				draw();
				return;
			}
			state.playing = !state.playing;
			syncControls();
			syncLive();
			draw();
		}

		btnAtwood.addEventListener('click', onAtwood);
		btnTable.addEventListener('click', onTable);
		m1F.input.addEventListener('input', onParamChange);
		m2F.input.addEventListener('input', onParamChange);
		muF.input.addEventListener('input', onParamChange);
		playBtn.addEventListener('click', onPlayClick);
		resetBtn.addEventListener('click', resetMotion);

		var offResize = ctx.onResize(draw);

		/* 自檢：阿特伍德 m₁=2, m₂=6 → a=0.5g, T=3g；桌面無摩擦 m₁=2, m₂=6 → a=0.75g, T=1.5g */
		(function selfCheck() {
			var worst = 0;
			var tmp = {};
			solve('atwood', 2, 6, 0, tmp);
			worst = Math.max(worst, Math.abs(tmp.a - 0.5 * G));
			worst = Math.max(worst, Math.abs(tmp.T - 3 * G));

			solve('table', 2, 6, 0, tmp);
			worst = Math.max(worst, Math.abs(tmp.a - 0.75 * G));
			worst = Math.max(worst, Math.abs(tmp.T - 1.5 * G));

			solve('table', 6, 2, 0.5, tmp);
			worst = Math.max(worst, Math.abs(tmp.a));
			worst = Math.max(worst, Math.abs(tmp.T - 2 * G));

			mount.setAttribute('data-pl-check', worst < 1e-12 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		syncControls();
		syncLive();
		draw();

		stopRaf = ctx.raf(function (dt) {
			step(dt);
		});

		return {
			destroy: function () {
				if (stopRaf) stopRaf();
				btnAtwood.removeEventListener('click', onAtwood);
				btnTable.removeEventListener('click', onTable);
				m1F.input.removeEventListener('input', onParamChange);
				m2F.input.removeEventListener('input', onParamChange);
				muF.input.removeEventListener('input', onParamChange);
				playBtn.removeEventListener('click', onPlayClick);
				resetBtn.removeEventListener('click', resetMotion);
				offResize();
			}
		};
	});
})();
