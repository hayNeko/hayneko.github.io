/**
 * ch3-ripple-refraction.js — 水波跨介質：f 不變 (lab id: ripple-refraction)
 *
 * 兩區的波前以同一個相位分數 p = (t·f) mod 1 推進：因頻率由波源決定、跨介質不變，
 * 且 Snell 定律保證 sin i / λ₁ = sin r / λ₂，因此每條波前在深淺水交界處嚴格連續不裂開。
 * 上方深水為淡普魯士藍，下方淺水為較暖淡青色並以水底台階邊界標示。
 */
(function () {
	'use strict';

	var I_MIN = 0, I_MAX = 75, I_STEP = 1;
	var V1_MIN = 0.8, V1_MAX = 1.4, V1_STEP = 0.02;
	var V2_MIN = 0.3, V2_MAX = 1.2, V2_STEP = 0.02;
	var F_HZ = 1.2;          /* 波源頻率：跨介質不變 */
	var DEG = Math.PI / 180;

	var DEEP_TOP = 'rgba(28, 78, 128, 0.07)';
	var DEEP_BOT = 'rgba(28, 78, 128, 0.14)';
	var SHALLOW_TOP = 'rgba(72, 148, 136, 0.18)';
	var SHALLOW_BOT = 'rgba(176, 154, 108, 0.14)';
	var FRONT_DEEP = 'rgba(22, 72, 122, 0.72)';
	var FRONT_DEEP_GLOW = 'rgba(28, 86, 142, 0.14)';
	var FRONT_SHALLOW = 'rgba(20, 102, 92, 0.80)';
	var FRONT_SHALLOW_GLOW = 'rgba(28, 120, 108, 0.15)';
	var STEP_LINE = 'rgba(34, 68, 84, 0.78)';
	var STEP_HATCH = 'rgba(46, 86, 94, 0.28)';
	var SECTOR_I = 'rgba(28, 78, 128, 0.12)';
	var SECTOR_R = 'rgba(20, 112, 100, 0.15)';

	window.DSELab.define('ripple-refraction', function (mount, ctx) {
		var C = ctx.colors;
		var D = window.DSEDraw;
		var doc = document;

		var st = { i: 30, v1: 1.2, v2: 0.6 };
		var lastT = ctx.reduced ? 0.22 / F_HZ : 0;
		var dragging = false;

		var NO_DASH = [];
		/* 每幀重用的選項物件 */
		var oDash = { color: C.inkFaint, width: 1, dash: [4, 4] };
		var oArrow = { color: '', width: 1.2, head: 6 };
		var oLine = { color: '', width: 1 };
		var oArc = { color: '', width: 1.2, ccw: true };
		var oLabel = { color: '', size: 10.5, mono: true, align: 'center', baseline: 'middle', bg: null, pad: 2 };
		var oTag = { color: '', fill: '', size: 10 };
		var oHandle = { color: C.accent, fill: C.paper0, size: 10, width: 1.4 };

		function mk(tag, cls, text) {
			var el = doc.createElement(tag);
			if (cls) el.className = cls;
			if (text != null) el.textContent = text;
			return el;
		}
		function clampNum(v, a, b) { return v < a ? a : v > b ? b : v; }
		function round2(v) { return Math.round(v * 100) / 100; }

		/* ---------------------------------------------------------------- DOM */

		mount.textContent = '';
		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas dl-canvas--drag');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '水波由深水斜射進淺水：波前折向法線，跨介質處連續且頻率不變');
		wrap.appendChild(canvas);
		wrap.appendChild(mk('p', 'dl-hint md-hint', '拖動上方紅方塊把手調整入射角 i'));
		stage.appendChild(wrap);
		grid.appendChild(stage);

		var panel = mk('div', 'dl-lab__panel');
		grid.appendChild(panel);

		var gMed = mk('div', 'dl-panel__group');
		gMed.appendChild(mk('span', 'dl-panel__label', '兩種介質波速'));
		var fV1 = makeField('深水 v₁', V1_MIN, V1_MAX, V1_STEP, st.v1, 'm/s', 2, onV1);
		var fV2 = makeField('淺水 v₂', V2_MIN, V2_MAX, V2_STEP, st.v2, 'm/s', 2, onV2);
		gMed.appendChild(fV1.row);
		gMed.appendChild(fV2.row);
		panel.appendChild(gMed);

		var gGeo = mk('div', 'dl-panel__group');
		gGeo.appendChild(mk('span', 'dl-panel__label', '入射方向'));
		var fI = makeField('入射角 i', I_MIN, I_MAX, I_STEP, st.i, '°', 0, onAngle);
		gGeo.appendChild(fI.row);
		panel.appendChild(gGeo);

		var roF = readout('頻率 f', false);
		var roL1 = readout('λ₁ = v₁/f', true);
		var roL2 = readout('λ₂ = v₂/f', true);
		var roR = readout('折射角 r', true);
		var roBox = mk('div', 'dl-readouts');
		roBox.appendChild(roF.row);
		roBox.appendChild(roL1.row);
		roBox.appendChild(roL2.row);
		roBox.appendChild(roR.row);
		panel.appendChild(roBox);

		var gLive = mk('div', 'dl-panel__group');
		gLive.appendChild(mk('span', 'dl-panel__label', '折射關係式'));
		var live = mk('div', 'dl-live');
		var row1 = mk('div', 'dl-live__row');
		var tex1 = mk('div', 'dl-live__tex');
		row1.appendChild(tex1);
		var row2 = mk('div', 'dl-live__row');
		var tex2 = mk('div', 'dl-live__tex');
		var liveSub = mk('p', 'dl-live__sub', '波源頻率 f 恆定，波速減慢使波長縮短');
		row2.appendChild(tex2);
		row2.appendChild(liveSub);
		live.appendChild(row1);
		live.appendChild(row2);
		gLive.appendChild(live);
		panel.appendChild(gLive);

		var note = mk('p', 'dl-note', '');
		panel.appendChild(note);

		mount.appendChild(grid);

		/* ------------------------------------------------------------ 控件 */

		function makeField(labelText, min, max, step, value, unit, digits, onInput) {
			var row = mk('div', 'dl-field md-field');
			row.appendChild(mk('span', 'dl-field__label', labelText));
			var input = doc.createElement('input');
			input.type = 'range';
			input.className = 'dl-range';
			input.min = String(min);
			input.max = String(max);
			input.step = String(step);
			input.value = String(value);
			input.setAttribute('aria-label', labelText);
			var out = mk('output', 'dl-field__val', value.toFixed(digits) + joinUnit(unit));
			input.addEventListener('input', function () {
				var val = parseFloat(input.value);
				if (!isFinite(val)) return;
				onInput(val);
			});
			row.appendChild(input);
			row.appendChild(out);
			return { row: row, input: input, out: out, digits: digits, unit: unit };
		}

		function joinUnit(unit) { return unit === '°' ? unit : ' ' + unit; }

		function syncField(f, value) {
			var txt = String(value);
			if (f.input.value !== txt) f.input.value = txt;
			f.out.textContent = value.toFixed(f.digits) + joinUnit(f.unit);
		}

		function readout(k, derived) {
			var row = mk('span', 'dl-readout');
			row.appendChild(mk('span', 'dl-readout__k md-key', k));
			var val = mk('span', derived ? 'dl-readout__v is-derived' : 'dl-readout__v', '—');
			row.appendChild(val);
			return { row: row, val: val };
		}

		function onV1(val) {
			st.v1 = clampNum(val, V1_MIN, V1_MAX);
			if (st.v2 > st.v1 - 0.019) st.v2 = Math.max(V2_MIN, round2(st.v1 - 0.02));
			refresh();
		}

		function onV2(val) {
			st.v2 = clampNum(Math.min(val, round2(st.v1 - 0.02)), V2_MIN, V2_MAX);
			refresh();
		}

		function onAngle(val) {
			st.i = clampNum(Math.round(val), I_MIN, I_MAX);
			refresh();
		}

		/* ------------------------------------------------------------ 幾何 */

		var view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		function refrAngleFor(v1, v2, iDeg) {
			var s = (v2 / v1) * Math.sin(iDeg * DEG);
			if (!isFinite(s)) return 0;
			return Math.asin(clampNum(s, -1, 1));
		}

		function refrAngle() {
			return refrAngleFor(st.v1, st.v2, st.i);
		}

		function handleRadius(h, py, px) {
			return Math.max(32, Math.min(h * 0.35, px * 0.88, py - 22));
		}

		/* ------------------------------------------------------------ 繪圖 */

		function draw(t) {
			var g = view.ctx2d;
			if (!g) return;
			var w = view.w, h = view.h;
			if (w < 4 || h < 4) return;

			var yi = Math.round(h * 0.46);
			var px = Math.round(w * 0.38);
			var py = yi;
			var iRad = st.i * DEG;
			var rRad = refrAngle();
			var s1 = Math.sin(iRad), c1 = Math.cos(iRad);
			var s2 = Math.sin(rRad), c2 = Math.cos(rRad);
			var pxPerM = h * 0.185;
			var lam1 = (st.v1 / F_HZ) * pxPerM;
			var lam2 = (st.v2 / F_HZ) * pxPerM;
			var p = (t * F_HZ) % 1;
			if (!(p >= 0)) p = 0;
			var R = handleRadius(h, py, px);

			g.clearRect(0, 0, w, h);

			/* 1. 深水區（上方淡普魯士藍）與淺水區（下方較暖淡青色）背景 */
			var grDeep = g.createLinearGradient(0, 0, 0, yi);
			grDeep.addColorStop(0, DEEP_TOP);
			grDeep.addColorStop(1, DEEP_BOT);
			g.fillStyle = grDeep;
			g.fillRect(0, 0, w, yi);

			var grShallow = g.createLinearGradient(0, yi, 0, h);
			grShallow.addColorStop(0, SHALLOW_TOP);
			grShallow.addColorStop(1, SHALLOW_BOT);
			g.fillStyle = grShallow;
			g.fillRect(0, yi, w, h - yi);

			/* 2. 動態推進波前線（跨介面處嚴格連續不裂開） */
			drawFronts(g, w, h, px, py, s1, c1, lam1, p, 0, yi, FRONT_DEEP, FRONT_DEEP_GLOW);
			drawFronts(g, w, h, px, py, s2, c2, lam2, p, yi, h, FRONT_SHALLOW, FRONT_SHALLOW_GLOW);

			/* 3. 水底台階邊界（深→淺交界線與斜紋台階帶） */
			drawStepBoundary(g, w, yi);

			/* 4. 法線（垂直介面虛線） */
			var normTop = Math.max(6, py - R - 18);
			var normBot = Math.min(h - 6, py + R * 0.96);
			oDash.color = C.inkDim;
			oDash.width = 1.1;
			D.line(g, px + 0.5, normTop, px + 0.5, normBot, oDash);
			oLabel.color = C.inkFaint;
			oLabel.size = 9.5;
			oLabel.align = 'left';
			oLabel.baseline = 'top';
			oLabel.bg = null;
			D.label(g, '法線', px + 5, normTop, oLabel);

			/* 5. 入射角與折射角扇形填充與弧線 */
			var ra = Math.max(22, Math.min(R * 0.48, 44));
			var rb = Math.max(18, Math.min(R * 0.38, 34));
			if (st.i > 1.5) {
				g.save();
				g.beginPath();
				g.moveTo(px, py);
				g.arc(px, py, ra, -Math.PI / 2, -Math.PI / 2 - iRad, true);
				g.closePath();
				g.fillStyle = SECTOR_I;
				g.fill();
				g.restore();
				oArc.color = C.ink;
				oArc.width = 1.2;
				oArc.ccw = true;
				D.arc(g, px, py, ra, -Math.PI / 2, -Math.PI / 2 - iRad, oArc);
			}
			if (rRad > 0.02) {
				g.save();
				g.beginPath();
				g.moveTo(px, py);
				g.arc(px, py, rb, Math.PI / 2, Math.PI / 2 - rRad, true);
				g.closePath();
				g.fillStyle = SECTOR_R;
				g.fill();
				g.restore();
				oArc.color = C.accent;
				oArc.width = 1.2;
				oArc.ccw = true;
				D.arc(g, px, py, rb, Math.PI / 2, Math.PI / 2 - rRad, oArc);
			}

			/* 6. 垂直波前的射線箭頭（主射線＋兩條輔助平行射線） */
			var off = Math.min(0.10 * w, 44);
			for (var kk = -1; kk <= 1; kk++) {
				var ox = c1 * off * kk, oy = -s1 * off * kk;
				var qx = px + ox, qy = py + oy;
				var tt = c1 > 1e-6 ? (py - qy) / c1 : 0;
				var ex = qx + s1 * tt;
				var ey = py;
				var isMain = kk === 0;
				if (c1 > 1e-6) {
					var L1 = ey / c1;
					if (L1 > 6 && ex > -40 && ex < w + 40) {
						oArrow.color = isMain ? C.ink : 'rgba(40, 62, 82, 0.36)';
						oArrow.width = isMain ? 1.8 : 1.0;
						oArrow.head = isMain ? 6.5 : 4.5;
						D.arrow(g, ex - s1 * L1, ey - c1 * L1, ex, ey, oArrow);
					}
				}
				var remY = c2 > 1e-6 ? (h - 6 - ey) / c2 : 0;
				var remX = s2 > 1e-6 ? (w - 6 - ex) / s2 : 1e9;
				var L2 = Math.min(remY, remX);
				if (L2 > 8 && ex > -20 && ex < w - 4) {
					oArrow.color = isMain ? C.accent : 'rgba(26, 94, 86, 0.42)';
					oArrow.width = isMain ? 1.8 : 1.0;
					oArrow.head = isMain ? 6.5 : 4.5;
					D.arrow(g, ex, ey, ex + s2 * L2, ey + c2 * L2, oArrow);
				}
			}

			/* 7. 波長尺寸線 λ₁、λ₂（沿相鄰波前精確對齊，擺在右側輔助射線旁不與角標重疊） */
			var shift1 = Math.min(w * 0.24, 96);
			var base1x = clampNum(px + shift1, px + 46, w - 58);
			var base1y = yi * 0.56;
			var p1x = base1x - s1 * (lam1 * 0.5), p1y = base1y - c1 * (lam1 * 0.5);
			var q1x = base1x + s1 * (lam1 * 0.5), q1y = base1y + c1 * (lam1 * 0.5);
			if (p1y > 14 && q1y < yi - 10) {
				dimMark(g, w, h, p1x, p1y, q1x, q1y,
					chipLam('λ₁', st.v1 / F_HZ, w), C.paper0, FRONT_DEEP);
			}

			var base2x = clampNum(px + s2 * ((h - yi) * 0.54) + Math.min(w * 0.18, 72), px + 48, w - 58);
			var base2y = yi + (h - yi) * 0.54;
			var p2x = base2x - s2 * (lam2 * 0.5), p2y = base2y - c2 * (lam2 * 0.5);
			var q2x = base2x + s2 * (lam2 * 0.5), q2y = base2y + c2 * (lam2 * 0.5);
			if (p2y > yi + 12 && q2y < h - 12) {
				dimMark(g, w, h, p2x, p2y, q2x, q2y,
					chipLam('λ₂', st.v2 / F_HZ, w), C.paper0, FRONT_SHALLOW);
			}

			/* 8. 角度標籤 i、r */
			var mi = -Math.PI / 2 - iRad / 2;
			oTag.color = C.ink;
			oTag.fill = C.paper0;
			oTag.size = 10;
			D.tag(g, 'i ' + st.i.toFixed(0) + '°',
				clampNum(px + Math.cos(mi) * (ra + 18), 28, w - 28),
				clampNum(py + Math.sin(mi) * (ra + 18), 14, yi - 14),
				oTag);

			var mr = Math.PI / 2 - rRad / 2;
			oTag.color = C.accent;
			oTag.fill = C.paper0;
			D.tag(g, 'r ' + (rRad / DEG).toFixed(1) + '°',
				clampNum(px + Math.cos(mr) * (rb + 18), 28, w - 28),
				clampNum(py + Math.sin(mr) * (rb + 18), yi + 16, h - 14),
				oTag);

			/* 9. 可拖動入射角把手 */
			var hx = px - s1 * R;
			var hy = py - c1 * R;
			D.handle(g, hx, hy, oHandle);

			/* 10. 區域與不變量標籤 */
			oLabel.size = 10.5;
			oLabel.align = 'left';
			oLabel.baseline = 'middle';
			oLabel.bg = C.paper0;
			oLabel.pad = 3;
			oLabel.color = '#1b4f7c';
			D.label(g, '深水區  v₁ = ' + st.v1.toFixed(2) + ' m/s', 10, Math.max(14, h * 0.08), oLabel);
			oLabel.color = '#16665c';
			D.label(g, '淺水區  v₂ = ' + st.v2.toFixed(2) + ' m/s', 10, Math.min(h - 14, yi + 20), oLabel);

			oTag.color = C.accent;
			oTag.fill = C.paper0;
			D.tag(g, 'f 不變 = ' + F_HZ.toFixed(2) + ' Hz',
				clampNum(w - 72, 62, w - 62), Math.max(15, h * 0.08),
				oTag);
		}

		function drawStepBoundary(g, w, yi) {
			var bandH = 6;
			var x;
			g.save();
			g.beginPath();
			g.rect(0, yi, w, bandH);
			g.clip();
			g.strokeStyle = STEP_HATCH;
			g.lineWidth = 1;
			g.beginPath();
			for (x = -bandH; x < w + bandH; x += 8) {
				g.moveTo(x, yi + bandH);
				g.lineTo(x + bandH, yi);
			}
			g.stroke();
			g.restore();

			oLine.color = STEP_LINE;
			oLine.width = 1.6;
			D.line(g, 0, yi + 0.5, w, yi + 0.5, oLine);

			if (w >= 340) {
				oLabel.color = STEP_LINE;
				oLabel.size = 9.5;
				oLabel.align = 'right';
				oLabel.baseline = 'bottom';
				oLabel.bg = C.paper0;
				oLabel.pad = 2;
				D.label(g, '水底台階邊界', w - 8, yi - 4, oLabel);
			}
		}

		function drawFronts(g, w, h, px, py, sd, cd, lam, p, top, bot, strokeCol, glowCol) {
			if (!(lam > 0.5)) return;
			var nx = cd, ny = -sd;                  /* 垂直於傳播方向 */
			var len = (w + h) * 1.5;
			var mx = Math.min(80, Math.ceil((w + h) / lam) + 2);
			var m, d, cx, cy;
			g.save();
			g.beginPath();
			g.rect(0, top, w, bot - top);
			g.clip();
			g.setLineDash(NO_DASH);
			g.lineCap = 'butt';

			/* 波峰微暈帶 */
			g.strokeStyle = glowCol;
			g.lineWidth = Math.max(3, Math.min(7, lam * 0.22));
			g.beginPath();
			for (m = -mx; m <= mx; m++) {
				d = (m + p) * lam;
				cx = px + sd * d;
				cy = py + cd * d;
				if (cy < top - len || cy > bot + len) continue;
				g.moveTo(cx - nx * len, cy - ny * len);
				g.lineTo(cx + nx * len, cy + ny * len);
			}
			g.stroke();

			/* 主波前線 */
			g.strokeStyle = strokeCol;
			g.lineWidth = 1.5;
			g.stroke();
			g.restore();
		}

		function chipLam(sym, metres, w) {
			return w < 440 ? sym : sym + ' ' + ctx.fmt(metres, 2) + ' m';
		}

		function dimMark(g, w, h, ax, ay, bx, by, text, bg, col) {
			var dx = bx - ax, dy = by - ay;
			var len = Math.sqrt(dx * dx + dy * dy);
			if (!(len > 16)) return;
			var nx = -dy / len, ny = dx / len;
			oLine.color = col;
			oLine.width = 1.1;
			D.line(g, ax - nx * 4.5, ay - ny * 4.5, ax + nx * 4.5, ay + ny * 4.5, oLine);
			D.line(g, bx - nx * 4.5, by - ny * 4.5, bx + nx * 4.5, by + ny * 4.5, oLine);
			oArrow.color = col;
			oArrow.width = 1.1;
			oArrow.head = 4;
			D.arrow(g, ax, ay, bx, by, oArrow);
			D.arrow(g, bx, by, ax, ay, oArrow);
			var lx = clampNum((ax + bx) * 0.5 + nx * 15, 36, w - 36);
			var ly = (ay + by) * 0.5 + ny * 15;
			if (!(ly > 12) || ly > h - 12) return;
			oLabel.color = col;
			oLabel.size = 10;
			oLabel.align = 'center';
			oLabel.baseline = 'middle';
			oLabel.bg = bg;
			oLabel.pad = 2;
			D.label(g, text, lx, ly, oLabel);
		}

		/* ------------------------------------------------------------ 更新 */

		function refresh() {
			var rRad = refrAngle();
			var rDeg = rRad / DEG;
			var lam1 = st.v1 / F_HZ;
			var lam2 = st.v2 / F_HZ;
			var ratio = st.v1 / st.v2;

			roF.val.textContent = F_HZ.toFixed(2) + ' Hz';
			roL1.val.textContent = ctx.fmt(lam1, 3) + ' m';
			roL2.val.textContent = ctx.fmt(lam2, 3) + ' m';
			roR.val.textContent = ctx.fmt(rDeg, 1) + '°';

			syncField(fV1, st.v1);
			syncField(fV2, st.v2);
			syncField(fI, st.i);

			ctx.katex(tex1,
				'\\dfrac{\\sin i}{\\sin r} = \\dfrac{v_1}{v_2} = \\dfrac{\\lambda_1}{\\lambda_2}',
				false);

			if (st.i < 0.5 || rDeg < 0.05) {
				ctx.katex(tex2,
					'i = 0^\\circ \\Rightarrow r = 0^\\circ,\\quad \\dfrac{v_1}{v_2} = \\dfrac{' +
					st.v1.toFixed(2) + '}{' + st.v2.toFixed(2) + '} = ' + ratio.toFixed(2),
					false);
			} else {
				ctx.katex(tex2,
					'\\dfrac{\\sin ' + st.i.toFixed(0) + '^\\circ}{\\sin ' + rDeg.toFixed(1) + '^\\circ} = ' +
					'\\dfrac{' + st.v1.toFixed(2) + '}{' + st.v2.toFixed(2) + '} = ' +
					'\\dfrac{' + lam1.toFixed(2) + '}{' + lam2.toFixed(2) + '} = ' + ratio.toFixed(2),
					false);
			}
			liveSub.textContent = 'f = ' + F_HZ.toFixed(2) + ' Hz 跨介質恆定，λ₁ / λ₂ = ' + ratio.toFixed(2);

			var nt = '頻率由波源決定，跨介質不變；水變淺時波速變小、波長變短，波前在台階處連續折向法線。';
			if (st.v2 >= round2(st.v1 - 0.02)) nt += ' v₂ 必須小於 v₁，已收在 ' + st.v2.toFixed(2) + ' m/s。';
			if (st.i < 1) nt += ' i = 0°：垂直入射不偏折，r = 0°。';
			if (ctx.reduced) nt += ' 已依系統設定停在靜態快照。';
			note.textContent = nt;

			draw(lastT);
		}

		/* ------------------------------------------------------------ 拖曳 */

		function toLocal(e) {
			var r = canvas.getBoundingClientRect();
			return { x: e.clientX - r.left, y: e.clientY - r.top };
		}

		function applyDrag(pp) {
			var w = view.w, h = view.h;
			var px = Math.round(w * 0.38), py = Math.round(h * 0.46);
			var vx = pp.x - px, vy = pp.y - py;
			var ang = Math.atan2(-vx, -vy) / DEG;
			if (!isFinite(ang)) ang = 0;
			st.i = clampNum(Math.round(ang), I_MIN, I_MAX);
			refresh();
		}

		canvas.addEventListener('pointerdown', function (e) {
			var pp = toLocal(e);
			var w = view.w, h = view.h;
			var px = Math.round(w * 0.38), py = Math.round(h * 0.46);
			var R = handleRadius(h, py, px);
			var iRad = st.i * DEG;
			var hx = px - Math.sin(iRad) * R;
			var hy = py - Math.cos(iRad) * R;
			if (Math.abs(pp.x - hx) > 28 || Math.abs(pp.y - hy) > 28) return;
			e.preventDefault();
			dragging = true;
			try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
			applyDrag(pp);
		});

		canvas.addEventListener('pointermove', function (e) {
			if (!dragging) return;
			e.preventDefault();
			applyDrag(toLocal(e));
		});

		function endDrag(e) {
			if (!dragging) return;
			dragging = false;
			try { canvas.releasePointerCapture(e.pointerId); } catch (err) {}
		}

		canvas.addEventListener('pointerup', endDrag);
		canvas.addEventListener('pointercancel', endDrag);

		var offResize = ctx.onResize(function () { draw(lastT); });

		/* ------------------------------------------------------------ 自檢 */

		(function selfCheck() {
			var v1t = 1.2, v2t = 0.6, iDeg = 30;
			var rRad = refrAngleFor(v1t, v2t, iDeg);
			var expectedR = Math.asin(0.25);
			var rDeg = rRad / DEG;
			var lam1 = v1t / F_HZ;
			var lam2 = v2t / F_HZ;
			var dev = Math.max(
				Math.abs(rRad - expectedR),
				Math.abs(rDeg - 14.477512185929925),
				Math.abs((lam1 / lam2) - 2.0),
				Math.abs(Math.sin(iDeg * DEG) / lam1 - Math.sin(rRad) / lam2)
			);
			mount.setAttribute('data-rr-check', dev < 1e-10 ? 'ok' : 'err ' + dev.toExponential(2));
		})();

		/* ------------------------------------------------------------ 起跑 */

		refresh();

		if (!ctx.reduced) {
			ctx.raf(function (dt, t) {
				lastT = t;
				draw(t);
			});
		}

		return {
			destroy: function () {
				dragging = false;
				offResize();
			}
		};
	});
})();
