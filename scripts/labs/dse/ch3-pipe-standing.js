/**
 * ch3-pipe-standing.js — 管中駐波與音調（lab id: pipe-standing）
 *
 * 左端恆為開口（位移波腹 A / 氣壓波節），右端可切換開管或閉管（閉端為位移波節 N / 氣壓波腹）。
 * 畫面繪出立體感金屬／玻璃共鳴管壁、管內多列動態縱向空氣分子點陣、實線位移包絡線，
 * 以及可切換的虛線氣壓變化曲線（與位移空間相位差 90°，閉端氣壓波腹、開端氣壓波節）。
 */
(function () {
	'use strict';

	var LMIN = 0.30;
	var LMAX = 1.20;
	var VMIN = 331;
	var VMAX = 343;
	var X0 = 0.09;
	var X1 = 0.88;
	var MOTION_HZ = 0.85;
	var NO_DASH = [];
	var DASH_PRESSURE = [5, 4];
	var DASH_OPEN = [3, 3];
	var MOL_COLS = 25;
	var MOL_ROWS = 3;

	var PRES_COLOR = '#1a5e8f';
	var PRES_FILL = 'rgba(26, 94, 143, 0.08)';
	var DISP_FILL = 'rgba(158, 36, 48, 0.08)';
	var WALL_BORDER = '#46535f';
	var PISTON_DARK = '#5b6772';
	var PISTON_LIGHT = '#b8c3cd';

	function node(tag, cls, text) {
		var n = document.createElement(tag);
		if (cls) n.className = cls;
		if (text != null) n.textContent = text;
		return n;
	}

	window.DSELab.define('pipe-standing', function (mount, ctx) {
		var C = ctx.colors;
		var D = window.DSEDraw;

		/* 每幀重用的繪圖選項物件 */
		var oLine = { color: '', width: 1, dash: null };
		var oDash = { color: '', width: 1, dash: DASH_OPEN };
		var oArrow = { color: '', width: 1, head: 4.5 };
		var oLabel = { color: '', size: 10.5, align: 'left', baseline: 'middle', bg: null, pad: 2, mono: false };
		var oNode = { color: '', fill: '', size: 6.5, width: 1.3 };

		var st = { L: 0.50, v: 340, closed: false, n: 1, showPressure: true };
		var view = null;
		var phaseT = ctx.reduced ? 0.0 : 0;
		var seq = 0;

		/* m = 管內半波長數：開管 m = n，閉管 m = (2n - 1) / 2 */
		function mFor(closed, n) { return closed ? (2 * n - 1) / 2 : n; }
		function mOf() { return mFor(st.closed, st.n); }
		function lambda() { return 2 * st.L / mOf(); }
		function freq() { return st.v / lambda(); }
		function baseFor(closed, L, v) { return closed ? v / (4 * L) : v / (2 * L); }
		function base() { return baseFor(st.closed, st.L, st.v); }

		/* ---------------------------------------------------------------- DOM */

		mount.textContent = '';

		var grid = node('div', 'dl-lab__grid');
		var stage = node('div', 'dl-lab__stage');
		var wrap = node('div', 'dl-lab__canvaswrap');
		var canvas = document.createElement('canvas');
		canvas.className = 'dl-canvas';
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '共鳴管駐波示意：立體管壁內顯示縱向振動的空氣分子、實線位移包絡與虛線氣壓變化曲線');
		wrap.appendChild(canvas);
		stage.appendChild(wrap);
		grid.appendChild(stage);

		var panel = node('div', 'dl-lab__panel');

		function field(labelText, min, max, step, val, unit, digits) {
			var row = node('div', 'dl-field');
			var id = 'sd-pipe-' + (seq++);
			var lab = node('label', 'dl-field__label', labelText);
			lab.htmlFor = id;
			var input = document.createElement('input');
			input.type = 'range';
			input.className = 'dl-range';
			input.id = id;
			input.min = String(min);
			input.max = String(max);
			input.step = String(step);
			input.value = String(val);
			var out = document.createElement('output');
			out.className = 'dl-field__val';
			out.htmlFor = id;
			out.textContent = val.toFixed(digits) + ' ' + unit;
			row.appendChild(lab);
			row.appendChild(input);
			row.appendChild(out);
			return { row: row, input: input, out: out };
		}

		function seg(labels, onPick) {
			var box = node('div', 'dl-seg');
			var btns = [];
			for (var i = 0; i < labels.length; i++) {
				(function (idx) {
					var b = document.createElement('button');
					b.type = 'button';
					b.className = 'dl-btn';
					b.textContent = labels[idx];
					b.setAttribute('aria-pressed', 'false');
					b.addEventListener('click', function () { onPick(idx); });
					box.appendChild(b);
					btns.push(b);
				})(i);
			}
			return { box: box, btns: btns };
		}

		var gPipe = node('div', 'dl-panel__group');
		gPipe.appendChild(node('span', 'dl-panel__label', '共鳴管與曲線'));
		var fL = field('管長 L', LMIN, LMAX, 0.01, st.L, 'm', 2);
		var modeSeg = seg(['開管（兩端開）', '閉管（一端閉）'], function (idx) { setMode(idx === 1); });
		var btnPres = document.createElement('button');
		btnPres.type = 'button';
		btnPres.className = 'dl-btn is-on';
		btnPres.textContent = '氣壓變化曲線 ΔP';
		btnPres.setAttribute('aria-pressed', 'true');
		var presWrap = node('div', 'dl-seg');
		presWrap.appendChild(btnPres);
		gPipe.appendChild(fL.row);
		gPipe.appendChild(modeSeg.box);
		gPipe.appendChild(presWrap);

		var gWave = node('div', 'dl-panel__group');
		gWave.appendChild(node('span', 'dl-panel__label', '聲速與諧波'));
		var fV = field('聲速 v', VMIN, VMAX, 1, st.v, 'm/s', 0);
		var nSeg = seg(['第1諧波', '第2諧波', '第3諧波'], function (idx) { setN(idx + 1); });
		gWave.appendChild(fV.row);
		gWave.appendChild(nSeg.box);

		function readout(kText, derived) {
			var cell = node('span', 'dl-readout');
			cell.appendChild(node('span', 'dl-readout__k', kText));
			var v = node('span', derived ? 'dl-readout__v is-derived' : 'dl-readout__v', '—');
			cell.appendChild(v);
			return { cell: cell, val: v };
		}

		var rLam = readout('波長 λ', true);
		var rF = readout('頻率 f', true);
		var rF1 = readout('基頻 f₁', true);
		var rRatio = readout('λ / L', true);
		var readouts = node('div', 'dl-readouts');
		readouts.appendChild(rLam.cell);
		readouts.appendChild(rF.cell);
		readouts.appendChild(rF1.cell);
		readouts.appendChild(rRatio.cell);

		var gLive = node('div', 'dl-panel__group');
		gLive.appendChild(node('span', 'dl-panel__label', '即時公式'));
		var live = node('div', 'dl-live');
		var row1 = node('div', 'dl-live__row');
		var tex1 = node('div', 'dl-live__tex');
		row1.appendChild(tex1);
		var row2 = node('div', 'dl-live__row');
		var tex2 = node('div', 'dl-live__tex');
		row2.appendChild(tex2);
		var row3 = node('div', 'dl-live__row');
		var tex3 = node('div', 'dl-live__tex');
		var liveSub = node('p', 'dl-live__sub', '—');
		row3.appendChild(tex3);
		row3.appendChild(liveSub);
		live.appendChild(row1);
		live.appendChild(row2);
		live.appendChild(row3);
		gLive.appendChild(live);

		var note = node('p', 'dl-note');
		var noteText = '閉管基頻恰為同長開管的一半，且只出現奇次諧波。氣壓變化與位移空間反相：開端為位移波腹／氣壓波節，閉端為位移波節／氣壓波腹。';
		if (ctx.reduced) noteText += ' 已依系統設定停在靜態快照。';
		note.textContent = noteText;

		panel.appendChild(gPipe);
		panel.appendChild(gWave);
		panel.appendChild(readouts);
		panel.appendChild(gLive);
		panel.appendChild(note);
		grid.appendChild(panel);
		mount.appendChild(grid);

		/* ------------------------------------------------------------- 讀數 */

		function updateReadouts() {
			var lam = lambda();
			var f = freq();
			var f1 = base();
			var oddN = 2 * st.n - 1;

			rLam.val.textContent = lam.toFixed(3) + ' m';
			rF.val.textContent = f.toFixed(1) + ' Hz';
			rF1.val.textContent = f1.toFixed(1) + ' Hz';
			rRatio.val.textContent = (lam / st.L).toFixed(2);

			if (st.closed) {
				ctx.katex(tex1,
					'L = \\dfrac{(2n-1)\\lambda}{4} \\;\\Rightarrow\\; \\lambda = \\dfrac{4L}{' + oddN +
					'} = ' + lam.toFixed(3) + '\\;\\text{m}',
					false);
				ctx.katex(tex2,
					'f_{' + oddN + '} = \\dfrac{' + oddN + 'v}{4L} = \\dfrac{' + oddN + ' \\times ' + st.v +
					'}{4 \\times ' + st.L.toFixed(2) + '} = ' + f.toFixed(1) + '\\;\\text{Hz}',
					false);
				ctx.katex(tex3,
					'f_1,\\;3f_1,\\;5f_1 = ' + f1.toFixed(1) + ',\\;' + (3 * f1).toFixed(1) + ',\\;' + (5 * f1).toFixed(1) + '\\;\\text{Hz}',
					false);
				liveSub.textContent = '閉管僅具奇次諧波；f₁ = v/(4L) = ' + f1.toFixed(1) + ' Hz';
			} else {
				ctx.katex(tex1,
					'L = \\dfrac{n\\lambda}{2} \\;\\Rightarrow\\; \\lambda = \\dfrac{2L}{' + st.n +
					'} = ' + lam.toFixed(3) + '\\;\\text{m}',
					false);
				ctx.katex(tex2,
					'f_{' + st.n + '} = \\dfrac{' + st.n + 'v}{2L} = \\dfrac{' + st.n + ' \\times ' + st.v +
					'}{2 \\times ' + st.L.toFixed(2) + '} = ' + f.toFixed(1) + '\\;\\text{Hz}',
					false);
				ctx.katex(tex3,
					'f_1,\\;2f_1,\\;3f_1 = ' + f1.toFixed(1) + ',\\;' + (2 * f1).toFixed(1) + ',\\;' + (3 * f1).toFixed(1) + '\\;\\text{Hz}',
					false);
				liveSub.textContent = '開管具全體整數次諧波；f₁ = v/(2L) = ' + f1.toFixed(1) + ' Hz';
			}
		}

		/* ------------------------------------------------------------- 繪圖 */

		function draw() {
			if (!view || !view.ctx2d) return;
			var g = view.ctx2d;
			var w = view.w;
			var h = view.h;
			if (!(w > 4) || !(h > 4)) return;
			g.clearRect(0, 0, w, h);

			var fs = Math.max(9.5, Math.min(11.5, h * 0.046));
			var x0 = Math.round(w * X0);
			var x1 = Math.round(w * X1);
			var len = x1 - x0;
			var axisY = Math.round(h * 0.45);
			var half = Math.round(Math.max(24, Math.min(62, h * 0.19)));
			var top = axisY - half;
			var bot = axisY + half;
			var wallT = 6;
			var m = mOf();
			var ct = Math.cos(2 * Math.PI * MOTION_HZ * phaseT);

			/* 1. 立體感玻璃／金屬共鳴管內部底影與管壁 */
			drawTubeBody(g, x0, x1, top, bot, half, wallT, w);

			/* 2. 管內中心軸線 */
			oDash.color = 'rgba(70, 83, 95, 0.30)';
			oDash.width = 1;
			oDash.dash = DASH_OPEN;
			D.line(g, x0, axisY + 0.5, x1, axisY + 0.5, oDash);

			/* 3. 動態縱向空氣分子點陣（波節不動、波腹劇烈左右振動） */
			drawMolecules(g, x0, len, axisY, half, m, ct);

			/* 4. 氣壓變化曲線 ΔP（虛線，與位移空間相位差 90°：閉端波腹、開端波節） */
			if (st.showPressure) {
				drawEnvelope(g, x0, len, axisY, half * 0.86, m, true, ct);
			}

			/* 5. 位移包絡線（實線紅／墨）與瞬時波形 */
			drawEnvelope(g, x0, len, axisY, half * 0.90, m, false, ct);

			/* 6. 立體管壁外框與開端／閉端活塞封底（壓在曲線邊緣上更有實體感） */
			drawTubeWalls(g, x0, x1, top, bot, wallT, w);

			/* 7. 波節 N 與波腹 A 標記 */
			drawNodesAndAntinodes(g, x0, x1, len, axisY, top, bot, wallT, m, fs);

			/* 8. 兩端性質標籤與管長 L 標尺 */
			oLabel.size = fs;
			oLabel.mono = false;
			oLabel.bg = null;
			oLabel.pad = 0;
			oLabel.color = C.inkDim;
			oLabel.align = 'left';
			oLabel.baseline = 'top';
			D.label(g, '開端（位移A·氣壓N）', Math.max(6, x0 - 4), bot + wallT + 6, oLabel);
			oLabel.align = 'right';
			D.label(g, st.closed ? '閉端（位移N·氣壓A）' : '開端（位移A·氣壓N）', Math.min(w - 6, x1 + 4), bot + wallT + 6, oLabel);

			var dimY = bot + wallT + 27;
			oArrow.color = C.ink;
			oArrow.width = 1.1;
			oArrow.head = 5;
			var midx = (x0 + x1) * 0.5;
			D.arrow(g, midx, dimY, x0, dimY, oArrow);
			D.arrow(g, midx, dimY, x1, dimY, oArrow);
			oLine.color = C.lineStrong;
			oLine.width = 1;
			oLine.dash = null;
			D.line(g, x0, bot + wallT + 2, x0, dimY + 4, oLine);
			D.line(g, x1, bot + wallT + 2, x1, dimY + 4, oLine);
			oLabel.align = 'center';
			oLabel.baseline = 'middle';
			oLabel.mono = true;
			oLabel.bg = C.paper0;
			oLabel.pad = 4;
			oLabel.color = C.ink;
			D.label(g, 'L = ' + st.L.toFixed(2) + ' m', midx, dimY, oLabel);

			/* 9. 底部圖例 */
			drawLegend(g, w, h, x0);
		}

		function drawTubeBody(g, x0, x1, top, bot, half, wallT) {
			var len = x1 - x0;
			var boreGrad = g.createLinearGradient(0, top, 0, bot);
			boreGrad.addColorStop(0, 'rgba(130, 162, 188, 0.18)');
			boreGrad.addColorStop(0.28, 'rgba(246, 250, 253, 0.72)');
			boreGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0.88)');
			boreGrad.addColorStop(0.84, 'rgba(216, 230, 240, 0.36)');
			boreGrad.addColorStop(1, 'rgba(116, 146, 170, 0.24)');
			g.save();
			g.fillStyle = boreGrad;
			g.fillRect(x0, top, len, half * 2);
			g.restore();
		}

		function drawTubeWalls(g, x0, x1, top, bot, wallT, w) {
			var len = x1 - x0;
			g.save();

			/* 上管壁立體金屬漸層 */
			var topGrad = g.createLinearGradient(0, top - wallT, 0, top);
			topGrad.addColorStop(0, '#6a7885');
			topGrad.addColorStop(0.38, '#dce4ec');
			topGrad.addColorStop(0.72, '#99a7b4');
			topGrad.addColorStop(1, '#4c5965');
			g.fillStyle = topGrad;
			g.fillRect(x0, top - wallT, len, wallT);
			g.strokeStyle = WALL_BORDER;
			g.lineWidth = 1;
			g.strokeRect(x0 + 0.5, top - wallT + 0.5, len, wallT);

			/* 下管壁立體金屬漸層 */
			var botGrad = g.createLinearGradient(0, bot, 0, bot + wallT);
			botGrad.addColorStop(0, '#4c5965');
			botGrad.addColorStop(0.32, '#cfd8e0');
			botGrad.addColorStop(0.70, '#8d9ba8');
			botGrad.addColorStop(1, '#556370');
			g.fillStyle = botGrad;
			g.fillRect(x0, bot, len, wallT);
			g.strokeRect(x0 + 0.5, bot + 0.5, len, wallT);

			/* 左端（恆為開端：留白開口＋微弧口唇） */
			oDash.color = 'rgba(70, 83, 95, 0.45)';
			oDash.width = 1;
			oDash.dash = DASH_OPEN;
			D.line(g, x0 + 0.5, top, x0 + 0.5, bot, oDash);

			/* 右端：閉管畫實心封底活塞，開管留白開口 */
			if (st.closed) {
				var capW = Math.min(18, Math.max(12, w - x1 - 12));
				var pGrad = g.createLinearGradient(0, top - wallT, 0, bot + wallT);
				pGrad.addColorStop(0, PISTON_DARK);
				pGrad.addColorStop(0.35, PISTON_LIGHT);
				pGrad.addColorStop(0.65, '#96a4b2');
				pGrad.addColorStop(1, PISTON_DARK);
				g.fillStyle = pGrad;
				g.fillRect(x1, top - wallT, capW, (bot - top) + wallT * 2);
				g.strokeStyle = WALL_BORDER;
				g.lineWidth = 1.2;
				g.strokeRect(x1 + 0.5, top - wallT + 0.5, capW, (bot - top) + wallT * 2);

				/* 活塞內部斜線質感 */
				g.beginPath();
				g.rect(x1 + 1, top, capW - 2, bot - top);
				g.clip();
				g.strokeStyle = 'rgba(42, 52, 62, 0.28)';
				g.lineWidth = 1;
				g.beginPath();
				for (var hy = top - capW; hy < bot + capW; hy += 7) {
					g.moveTo(x1, hy);
					g.lineTo(x1 + capW, hy + capW);
				}
				g.stroke();
				g.restore();

				/* 右側活塞推桿 */
				var rodX = x1 + capW;
				var rodEnd = Math.min(w - 6, rodX + 14);
				if (rodEnd > rodX + 3) {
					g.save();
					g.fillStyle = '#8b99a6';
					g.fillRect(rodX, (top + bot) * 0.5 - 3, rodEnd - rodX, 6);
					g.strokeStyle = WALL_BORDER;
					g.lineWidth = 1;
					g.strokeRect(rodX + 0.5, (top + bot) * 0.5 - 2.5, rodEnd - rodX, 5);
					g.restore();
				}
			} else {
				D.line(g, x1 + 0.5, top, x1 + 0.5, bot, oDash);
				g.restore();
			}
		}

		function drawMolecules(g, x0, len, axisY, half, m, ct) {
			var spacing = len / (MOL_COLS + 1);
			var ampX = Math.min(half * 0.30, spacing * 0.62);
			var rowSpan = half * 0.52;
			var r, c, u, xEq, dx, yPos, dispFactor;

			g.save();
			g.beginPath();
			g.rect(x0 + 1, axisY - half + 2, len - 2, half * 2 - 4);
			g.clip();

			for (r = 0; r < MOL_ROWS; r++) {
				yPos = axisY + (r - (MOL_ROWS - 1) * 0.5) * rowSpan;
				var stag = (r % 2 === 1) ? 0.45 : 0;
				for (c = 0; c < MOL_COLS; c++) {
					u = (c + 0.7 + stag) / (MOL_COLS + 0.6);
					if (u <= 0.015 || u >= 0.985) continue;
					xEq = x0 + u * len;
					dispFactor = Math.cos(m * Math.PI * u);
					dx = ampX * dispFactor * ct;
					var mag = Math.abs(dispFactor);
					/* 波腹處質點略深略醒目，波節處靜止呈淡墨 */
					g.fillStyle = mag > 0.55 ? 'rgba(30, 56, 82, 0.78)' : 'rgba(60, 78, 96, 0.48)';
					g.beginPath();
					g.arc(xEq + dx, yPos, 2.0 + 0.5 * mag, 0, Math.PI * 2);
					g.fill();
				}
			}
			g.restore();
		}

		function drawEnvelope(g, x0, len, axisY, ampY, m, isPressure, ct) {
			var steps = 96;
			var i, u, px, val;

			g.save();
			/* 輕微包絡填色 */
			g.beginPath();
			for (i = 0; i <= steps; i++) {
				u = i / steps;
				px = x0 + u * len;
				val = isPressure ? Math.sin(m * Math.PI * u) : Math.cos(m * Math.PI * u);
				if (i === 0) g.moveTo(px, axisY - ampY * val);
				else g.lineTo(px, axisY - ampY * val);
			}
			for (i = steps; i >= 0; i--) {
				u = i / steps;
				px = x0 + u * len;
				val = isPressure ? Math.sin(m * Math.PI * u) : Math.cos(m * Math.PI * u);
				g.lineTo(px, axisY + ampY * val);
			}
			g.closePath();
			g.fillStyle = isPressure ? PRES_FILL : DISP_FILL;
			g.fill();

			/* 瞬時駐波曲線（淡線隨 cos(ωt) 擺動） */
			g.beginPath();
			for (i = 0; i <= steps; i++) {
				u = i / steps;
				px = x0 + u * len;
				val = (isPressure ? Math.sin(m * Math.PI * u) : Math.cos(m * Math.PI * u)) * ct;
				if (i === 0) g.moveTo(px, axisY - ampY * val);
				else g.lineTo(px, axisY - ampY * val);
			}
			g.strokeStyle = isPressure ? 'rgba(26, 94, 143, 0.36)' : 'rgba(' + (C.accentRgb || '158, 36, 48') + ', 0.40)';
			g.lineWidth = 1.2;
			g.setLineDash(isPressure ? DASH_OPEN : NO_DASH);
			g.stroke();

			/* 上下兩條鏡像包絡線 */
			g.strokeStyle = isPressure ? PRES_COLOR : C.accent;
			g.lineWidth = isPressure ? 1.55 : 1.85;
			g.lineJoin = 'round';
			g.setLineDash(isPressure ? DASH_PRESSURE : NO_DASH);
			for (var side = -1; side <= 1; side += 2) {
				g.beginPath();
				for (i = 0; i <= steps; i++) {
					u = i / steps;
					px = x0 + u * len;
					val = isPressure ? Math.sin(m * Math.PI * u) : Math.cos(m * Math.PI * u);
					var py = axisY + side * ampY * val;
					if (i === 0) g.moveTo(px, py);
					else g.lineTo(px, py);
				}
				g.stroke();
			}
			g.restore();
		}

		function drawNodesAndAntinodes(g, x0, x1, len, axisY, top, bot, wallT, m, fs) {
			var i, pos;

			/* 位移波節 N：x/L = (2i + 1) / (2m) */
			oNode.color = C.ink;
			oNode.fill = C.paper0;
			oNode.size = 6.5;
			oNode.width = 1.4;
			for (i = 0; i < 24; i++) {
				var fn = (2 * i + 1) / (2 * m);
				if (fn > 1 + 1e-9) break;
				pos = x0 + len * Math.min(1, fn);
				D.handle(g, pos, axisY, oNode);

				oLabel.size = fs;
				oLabel.align = 'center';
				oLabel.baseline = 'bottom';
				oLabel.mono = true;
				oLabel.bg = C.paper0;
				oLabel.pad = 2;
				oLabel.color = C.ink;
				D.label(g, 'N', pos, top - wallT - 5, oLabel);
			}

			/* 位移波腹 A：x/L = i / m */
			for (i = 0; i < 24; i++) {
				var fa = i / m;
				if (fa > 1 + 1e-9) break;
				pos = ctx.clamp(x0 + len * Math.min(1, fa), x0 + 3, x1 - 3);
				oArrow.color = 'rgba(' + (C.accentRgb || '158, 36, 48') + ', 0.55)';
				oArrow.width = 1.1;
				oArrow.head = 4;
				D.arrow(g, pos, axisY, pos, top + 5, oArrow);
				D.arrow(g, pos, axisY, pos, bot - 5, oArrow);

				oLabel.size = fs;
				oLabel.align = 'center';
				oLabel.baseline = 'bottom';
				oLabel.mono = true;
				oLabel.bg = C.paper0;
				oLabel.pad = 2;
				oLabel.color = C.accent;
				D.label(g, 'A', pos, top - wallT - 5, oLabel);
			}
		}

		function drawLegend(g, w, h, x0) {
			var legY = h - 12;
			var x = Math.max(8, x0 - 4);

			/* 實線：位移包絡 */
			oLine.color = C.accent;
			oLine.width = 1.8;
			oLine.dash = null;
			D.line(g, x, legY, x + 16, legY, oLine);
			oLabel.size = 9.5;
			oLabel.align = 'left';
			oLabel.baseline = 'middle';
			oLabel.mono = true;
			oLabel.bg = null;
			oLabel.color = C.inkDim;
			D.label(g, '位移包絡', x + 20, legY, oLabel);

			var x2 = x + (w < 360 ? 74 : 84);
			if (st.showPressure) {
				oLine.color = PRES_COLOR;
				oLine.width = 1.6;
				oLine.dash = DASH_PRESSURE;
				D.line(g, x2, legY, x2 + 16, legY, oLine);
				oLabel.color = PRES_COLOR;
				D.label(g, '氣壓變化 ΔP', x2 + 20, legY, oLabel);
				x2 += (w < 360 ? 84 : 96);
			}

			if (x2 + 78 < w) {
				oArrow.color = C.inkFaint;
				oArrow.width = 1;
				oArrow.head = 3.5;
				D.arrow(g, x2 + 7, legY, x2, legY, oArrow);
				D.arrow(g, x2 + 7, legY, x2 + 14, legY, oArrow);
				oLabel.color = C.inkFaint;
				D.label(g, '空氣分子縱向振動', x2 + 18, legY, oLabel);
			}
		}

		/* ------------------------------------------------------------- 狀態 */

		function sync() {
			updateReadouts();
			draw();
		}

		function applyMode() {
			modeSeg.btns[0].setAttribute('aria-pressed', String(!st.closed));
			modeSeg.btns[1].setAttribute('aria-pressed', String(st.closed));
			modeSeg.btns[0].classList.toggle('is-on', !st.closed);
			modeSeg.btns[1].classList.toggle('is-on', st.closed);
			nSeg.btns[0].textContent = '第1諧波';
			nSeg.btns[1].textContent = st.closed ? '第3諧波' : '第2諧波';
			nSeg.btns[2].textContent = st.closed ? '第5諧波' : '第3諧波';
		}

		function applyN() {
			for (var i = 0; i < nSeg.btns.length; i++) {
				var on = i === st.n - 1;
				nSeg.btns[i].setAttribute('aria-pressed', String(on));
				nSeg.btns[i].classList.toggle('is-on', on);
			}
		}

		function setMode(closed) {
			if (closed === st.closed) return;
			st.closed = closed;
			applyMode();
			sync();
		}

		function setN(n) {
			if (n === st.n) return;
			st.n = n;
			applyN();
			sync();
		}

		fL.input.addEventListener('input', function () {
			st.L = +fL.input.value;
			fL.out.textContent = st.L.toFixed(2) + ' m';
			sync();
		});
		fV.input.addEventListener('input', function () {
			st.v = +fV.input.value;
			fV.out.textContent = st.v.toFixed(0) + ' m/s';
			sync();
		});
		btnPres.addEventListener('click', function () {
			st.showPressure = !st.showPressure;
			btnPres.classList.toggle('is-on', st.showPressure);
			btnPres.setAttribute('aria-pressed', String(st.showPressure));
			draw();
		});

		/* ------------------------------------------------------------- 自檢 */

		(function selfCheck() {
			var Lt = 0.50;
			var vt = 340;
			var f1Open = baseFor(false, Lt, vt);
			var f1Closed = baseFor(true, Lt, vt);
			var mClosed1 = mFor(true, 1);
			var mOpen1 = mFor(false, 1);
			var dev = Math.max(
				Math.abs(f1Open - vt / (2 * Lt)),
				Math.abs(f1Closed - vt / (4 * Lt)),
				Math.abs(f1Closed / f1Open - 0.5),
				Math.abs(Math.cos(mClosed1 * Math.PI)),
				Math.abs(Math.abs(Math.sin(mClosed1 * Math.PI)) - 1),
				Math.abs(Math.sin(mOpen1 * Math.PI))
			);
			mount.setAttribute('data-ps-check', dev < 1e-10 ? 'ok' : 'err ' + dev.toExponential(2));
		})();

		/* ------------------------------------------------------------- 啟動 */

		applyMode();
		applyN();
		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });
		var offResize = ctx.onResize(draw);
		sync();

		if (!ctx.reduced) {
			ctx.raf(function (dt) {
				phaseT += dt;
				if (phaseT > 1000) phaseT -= 1000;
				draw();
			});
		}

		return {
			destroy: function () {
				offResize();
			}
		};
	});
})();
