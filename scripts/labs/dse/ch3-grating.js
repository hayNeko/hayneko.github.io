/**
 * ch3-grating.js — 衍射光柵（DSE 物理 · III.b · 實驗 10 · lab id: grating）
 *
 * 亮點與連續光譜帶繪製在固定半徑的暗底半圓光屏弧上，使角度與量角器臂嚴格對應。
 * 單色模式採物理準確 Bruton 分段線性光譜色（入射光、衍射光線與亮點同步變色）；
 * 白光模式中央 0 級呈帶框白光，各非零級展開完整的紫→紅扇形光譜帶，直觀展示
 * 「紫光偏折小在內、紅光偏折大在外、高級次紅光先被 90° 截斷」。
 */
(function () {
	'use strict';

	var DD = window.DSEDraw;
	var LAM_MIN = 380e-9;
	var LAM_MAX = 700e-9;
	var SNAP = 1.5;                 /* 量角器臂吸附容差（度） */
	var NO_DASH = [];
	var DASH_ZERO = [3, 4];
	var DASH_ARM = [5, 4];
	var DARK_ARC = '#121822';
	var SPEC_STEPS = 28;            /* 白光每一級連續光譜扇形取樣段數 */

	/* 物理準確 Bruton 分段線性可見光譜（380–750 nm） */
	function spectralRGB(nm, out) {
		var o = out || { r: 0, g: 0, b: 0 };
		var w = nm;
		if (!(w >= 380)) w = 380;
		if (w > 750) w = 750;
		var r = 0, g = 0, b = 0;
		if (w < 440) {
			r = (440 - w) / 60; g = 0; b = 1;
		} else if (w < 490) {
			r = 0; g = (w - 440) / 50; b = 1;
		} else if (w < 510) {
			r = 0; g = 1; b = (510 - w) / 20;
		} else if (w < 580) {
			r = (w - 510) / 70; g = 1; b = 0;
		} else if (w < 645) {
			r = 1; g = (645 - w) / 65; b = 0;
		} else {
			r = 1; g = 0; b = 0;
		}
		var atten = 1;
		if (w < 420) atten = 0.38 + 0.62 * (w - 380) / 40;
		else if (w > 700) atten = 0.38 + 0.62 * (750 - w) / 50;
		o.r = Math.round(255 * r * atten);
		o.g = Math.round(255 * g * atten);
		o.b = Math.round(255 * b * atten);
		return o;
	}

	var tmpRgb = { r: 0, g: 0, b: 0 };
	function spectralCss(nm, onPaper) {
		spectralRGB(nm, tmpRgb);
		var k = onPaper ? 0.86 : 1;
		if (onPaper) {
			var luma = (0.299 * tmpRgb.r + 0.587 * tmpRgb.g + 0.114 * tmpRgb.b) / 255;
			if (luma > 0.66) k *= 0.66 / luma;
		}
		return 'rgb(' + Math.round(tmpRgb.r * k) + ',' + Math.round(tmpRgb.g * k) + ',' + Math.round(tmpRgb.b * k) + ')';
	}

	function spectralRgba(nm, alpha, onPaper) {
		spectralRGB(nm, tmpRgb);
		var k = onPaper ? 0.86 : 1;
		if (onPaper) {
			var luma = (0.299 * tmpRgb.r + 0.587 * tmpRgb.g + 0.114 * tmpRgb.b) / 255;
			if (luma > 0.66) k *= 0.66 / luma;
		}
		return 'rgba(' + Math.round(tmpRgb.r * k) + ',' + Math.round(tmpRgb.g * k) + ',' + Math.round(tmpRgb.b * k) + ',' + alpha + ')';
	}

	var SWATCH_WHITE = 'linear-gradient(90deg, rgb(128,0,255), rgb(0,160,255), rgb(0,220,80), rgb(255,215,0), rgb(255,60,0))';

	function el(tag, cls, text) {
		var n = document.createElement(tag);
		if (cls) n.className = cls;
		if (text != null) n.textContent = text;
		return n;
	}

	function fx(n, d) {
		return isFinite(n) ? n.toFixed(d) : '—';
	}

	/* 純物理工具：供即時計算與自檢共用 */
	function calcD(lpm) {
		return 1 / (lpm * 1000);
	}

	function calcNmax(d, lam) {
		return Math.max(0, Math.floor(d / lam + 1e-9));
	}

	function calcThetaDeg(n, lam, d) {
		var x = (n * lam) / d;
		if (!(x >= 0)) x = 0;
		if (x > 1) return NaN;
		return Math.asin(x) * 180 / Math.PI;
	}

	var seq = 0;

	function field(labelText, min, max, step, value, shown) {
		var id = 'wo-gr-' + (++seq);
		var wrap = el('div', 'dl-field');
		var lab = el('label', 'dl-field__label', labelText);
		lab.htmlFor = id;
		var inp = document.createElement('input');
		inp.type = 'range';
		inp.className = 'dl-range';
		inp.id = id;
		inp.min = String(min);
		inp.max = String(max);
		inp.step = String(step);
		inp.value = String(value);
		inp.setAttribute('aria-valuetext', shown);
		var out = el('output', 'dl-field__val', shown);
		out.htmlFor = id;
		wrap.appendChild(lab);
		wrap.appendChild(inp);
		wrap.appendChild(out);
		return { wrap: wrap, input: inp, out: out, label: lab };
	}

	function readoutRow(key, derived) {
		var row = el('span', 'dl-readout');
		row.appendChild(el('span', 'dl-readout__k', key));
		var v = el('span', derived ? 'dl-readout__v is-derived' : 'dl-readout__v', '—');
		row.appendChild(v);
		return { row: row, v: v };
	}

	window.DSELab.define('grating', function (mount, ctx) {
		var C = ctx.colors;
		var st = { lpm: 500, lambda: 600e-9, white: false, arm: 0 };
		var L = { gx: 100, cy: 100, R: 80 };
		var phys = { d: 2e-6, nmax: 3, th1: 0, th2: 0, seen: 5 };
		var snapOut = { deg: 0, n: 0, hit: false };
		var lastT = 0;

		/* 複用繪圖選項物件，零每幀配置 */
		var oLine = { color: '', width: 1, dash: null };
		var oArrow = { color: '', width: 1.3, head: 5.5 };
		var oDot = { color: '', fill: '', stroke: true, width: 1 };
		var oLbl = { mono: true, size: 10, color: '', align: 'left', baseline: 'middle', bg: null, pad: 2 };
		var oHandle = { size: 9, color: '', fill: '' };
		var oArc = { color: '', width: 1.1, ccw: false };

		var noteText = '每毫米刻線數須先換算成每米（ℓ 每 mm ＝ 1000ℓ 每 m）；光柵條紋極窄且間距非等距，不能套楊氏雙縫 Δy 公式。白光時紫光偏折小在內、紅光偏折大在外，高級次紅光先超過 90° 被截斷。' +
			(ctx.reduced ? ' 已依系統設定暫停動態。' : '');

		/* ---------------------------------------------------------------- 版面 */
		var grid = el('div', 'dl-lab__grid');
		var stage = el('div', 'dl-lab__stage');
		var wrapEl = el('div', 'dl-lab__canvaswrap');
		var canvas = document.createElement('canvas');
		canvas.className = 'dl-canvas dl-canvas--drag';
		canvas.tabIndex = 0;
		canvas.setAttribute('aria-label', '衍射光柵：拖動量角器探測臂量度各級衍射角');
		wrapEl.appendChild(canvas);
		wrapEl.appendChild(el('p', 'dl-hint', '拖動量角器探測臂'));
		stage.appendChild(wrapEl);

		var panel = el('div', 'dl-lab__panel');

		var gGrating = el('div', 'dl-panel__group');
		gGrating.appendChild(el('span', 'dl-panel__label', '光柵與光源'));
		var segEl = el('div', 'dl-seg');
		var btnMono = el('button', 'dl-btn is-on', '單色光');
		var btnWhite = el('button', 'dl-btn', '白光');
		btnMono.type = 'button';
		btnWhite.type = 'button';
		btnMono.setAttribute('aria-pressed', 'true');
		btnWhite.setAttribute('aria-pressed', 'false');
		segEl.appendChild(btnMono);
		segEl.appendChild(btnWhite);
		gGrating.appendChild(segEl);

		var fL = field('刻線 ℓ (/mm)', 100, 600, 10, 500, '500');
		var fLam = field('波長 λ', 380, 700, 5, 600, '600 nm');
		var swatch = el('span', 'wo-swatch');
		fLam.label.appendChild(swatch);
		gGrating.appendChild(fL.wrap);
		gGrating.appendChild(fLam.wrap);

		var roEl = el('div', 'dl-readouts');
		var rDnm = readoutRow('刻線距 d (nm)', true);
		var rDum = readoutRow('刻線距 d (μm)', true);
		var rNmax = readoutRow('級數上限 n_max', true);
		var rSeen = readoutRow('可見最高級數', false);
		var rT1 = readoutRow('一級角 θ₁', true);
		var rT2 = readoutRow('二級角 θ₂', true);
		roEl.appendChild(rDnm.row);
		roEl.appendChild(rDum.row);
		roEl.appendChild(rNmax.row);
		roEl.appendChild(rSeen.row);
		roEl.appendChild(rT1.row);
		roEl.appendChild(rT2.row);

		var gLive = el('div', 'dl-panel__group');
		gLive.appendChild(el('span', 'dl-panel__label', '即時公式'));
		var live = el('div', 'dl-live');
		var row1 = el('div', 'dl-live__row');
		var tex1 = el('span', 'dl-live__tex', '');
		var sub1 = el('p', 'dl-live__sub', '');
		row1.appendChild(tex1);
		row1.appendChild(sub1);
		var row2 = el('div', 'dl-live__row');
		var tex2 = el('span', 'dl-live__tex', '');
		var sub2 = el('p', 'dl-live__sub', '');
		row2.appendChild(tex2);
		row2.appendChild(sub2);
		live.appendChild(row1);
		live.appendChild(row2);
		gLive.appendChild(live);

		var note = el('p', 'dl-note', noteText);

		panel.appendChild(gGrating);
		panel.appendChild(roEl);
		panel.appendChild(gLive);
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		var view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ---------------------------------------------------------------- 物理 */
		function compute() {
			var d = calcD(st.lpm);
			phys.d = d;
			phys.nmax = calcNmax(d, st.lambda);
			phys.th1 = phys.nmax >= 1 ? calcThetaDeg(1, st.lambda, d) : NaN;
			phys.th2 = phys.nmax >= 2 ? calcThetaDeg(2, st.lambda, d) : NaN;
			/* 白光下最高可見級數由最短可見波長（紫端 380 nm）決定；紅端會先超過 90° 被截斷 */
			phys.seen = st.white ? calcNmax(d, LAM_MIN) : phys.nmax;
		}

		function snapped() {
			var best = st.arm;
			var hit = 0;
			var bestDiff = SNAP;
			if (Math.abs(st.arm) < bestDiff) {
				best = 0;
				hit = 0;
				bestDiff = Math.abs(st.arm);
			}
			if (!st.white) {
				var top = Math.min(phys.nmax, 8);
				for (var n = 1; n <= top; n++) {
					var th = calcThetaDeg(n, st.lambda, phys.d);
					if (!isFinite(th)) continue;
					var dd1 = Math.abs(st.arm - th);
					if (dd1 < bestDiff) { bestDiff = dd1; best = th; hit = n; }
					var dd2 = Math.abs(st.arm + th);
					if (dd2 < bestDiff) { bestDiff = dd2; best = -th; hit = -n; }
				}
			}
			snapOut.deg = best;
			snapOut.n = hit;
			snapOut.hit = bestDiff < SNAP;
			return snapOut;
		}

		function set(node, text) {
			if (node.textContent !== text) node.textContent = text;
		}

		function syncDom() {
			var d = phys.d;
			var dNm = d * 1e9;
			var lamNm = Math.round(st.lambda * 1e9);

			swatch.style.background = st.white ? SWATCH_WHITE : spectralCss(lamNm, false);
			fLam.input.disabled = st.white;
			fLam.input.setAttribute('aria-disabled', st.white ? 'true' : 'false');

			set(rDnm.v, fx(dNm, 0) + ' nm');
			set(rDum.v, fx(d * 1e6, 3) + ' μm');
			set(rNmax.v, st.white ? '紫 ' + phys.seen + ' / 紅 ' + calcNmax(d, LAM_MAX) : String(phys.nmax));
			set(rSeen.v, String(phys.seen));
			if (st.white) {
				var v1 = calcThetaDeg(1, LAM_MIN, d);
				var r1 = calcThetaDeg(1, LAM_MAX, d);
				var v2 = calcThetaDeg(2, LAM_MIN, d);
				var r2 = calcThetaDeg(2, LAM_MAX, d);
				set(rT1.v, isFinite(v1) ? fx(v1, 1) + '°–' + (isFinite(r1) ? fx(r1, 1) + '°' : '90°截斷') : '—');
				set(rT2.v, isFinite(v2) ? fx(v2, 1) + '°–' + (isFinite(r2) ? fx(r2, 1) + '°' : '90°截斷') : '—');
			} else {
				set(rT1.v, isFinite(phys.th1) ? fx(phys.th1, 2) + '°' : '—');
				set(rT2.v, isFinite(phys.th2) ? fx(phys.th2, 2) + '°' : '—');
			}
			set(fL.out, String(st.lpm));
			set(fLam.out, st.white ? '380–700' : lamNm + ' nm');

			var sn = snapped();
			ctx.katex(tex1, 'd = \\frac{1}{\\ell} = \\frac{1}{' + st.lpm + '\\times 10^3} = ' + fx(dNm, 0) + '\\text{ nm}', false);
			if (st.white) {
				var nRed = calcNmax(d, LAM_MAX);
				sub1.textContent = '紫端 n_max = ⌊d/380⌋ = ' + phys.seen + '；紅端 n_max = ⌊d/700⌋ = ' + nRed + '（紅光先截斷）';
				ctx.katex(tex2, 'd\\sin\\theta = n\\lambda \\quad (380\\text{ nm} \\le \\lambda \\le 700\\text{ nm})', false);
				sub2.textContent = '探測臂 θ = ' + fx(sn.deg, 1) + '°' + (sn.hit && sn.n === 0 ? '（吸附中央 0 級白光）' : '');
			} else {
				sub1.textContent = 'd / λ = ' + fx(d / st.lambda, 2) + ' → 單側最多 ' + phys.nmax + ' 級（連 0 級共 ' + (2 * phys.nmax + 1) + ' 條亮紋）';
				var orderUse = (sn.hit && sn.n !== 0) ? Math.abs(sn.n) : 1;
				var thUse = calcThetaDeg(orderUse, st.lambda, d);
				if (isFinite(thUse)) {
					ctx.katex(tex2, 'd\\sin\\theta = n\\lambda,\\; n_{\\max} = \\left\\lfloor\\frac{d}{\\lambda}\\right\\rfloor = ' + phys.nmax + ',\\; \\theta_{' + orderUse + '} = ' + fx(thUse, 2) + '^\\circ', false);
				} else {
					ctx.katex(tex2, 'd\\sin\\theta = n\\lambda,\\; n_{\\max} = \\left\\lfloor\\frac{d}{\\lambda}\\right\\rfloor = 0', false);
				}
				sub2.textContent = '探測臂 θ = ' + fx(sn.deg, 1) + '°' +
					(sn.hit ? (sn.n === 0 ? '（吸附 0 級）' : '（吸附 ' + (sn.n > 0 ? '+' : '\u2212') + Math.abs(sn.n) + ' 級）') : '');
			}
		}

		/* ---------------------------------------------------------------- 繪圖 */
		function draw(t) {
			var g = view.ctx2d;
			var w = view.w, h = view.h;
			if (!g || w < 40 || h < 40) return;
			g.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
			g.fillStyle = C.paper0;
			g.fillRect(0, 0, w, h);

			var cy = Math.round(h * 0.50);
			var gx = Math.max(54, Math.round(w * 0.23));
			/* 右側留出外標與 0 級標籤空間，上下留出 ±90° 邊界 */
			var R = Math.max(24, Math.min(h * 0.435, w - gx - 64));
			L.gx = gx; L.cy = cy; L.R = R;

			var d = phys.d;
			var lamNm = st.lambda * 1e9;
			var colBright = spectralCss(lamNm, false);
			var colPaper = spectralCss(lamNm, true);
			var colSoft = spectralRgba(lamNm, 0.25, true);
			var nshow = Math.min(phys.nmax, 7);
			var topN = Math.min(phys.seen, 6);

			/* 1. 量角器角度參考網格與刻度（每 15° 一刻線，±30°/±60°/±90° 淡字標註） */
			g.save();
			g.strokeStyle = C.line;
			g.lineWidth = 0.8;
			g.beginPath();
			g.arc(gx, cy, R * 0.55, -Math.PI * 0.5, Math.PI * 0.5);
			g.stroke();
			for (var deg = -90; deg <= 90; deg += 15) {
				var rad = deg * Math.PI / 180;
				var major = (deg % 30 === 0);
				var r0 = R - (major ? 10 : 6);
				var r1 = R - 3;
				g.strokeStyle = major ? C.lineStrong : C.line;
				g.lineWidth = major ? 1 : 0.8;
				g.beginPath();
				g.moveTo(gx + r0 * Math.cos(rad), cy - r0 * Math.sin(rad));
				g.lineTo(gx + r1 * Math.cos(rad), cy - r1 * Math.sin(rad));
				g.stroke();
				if (major && deg !== 0 && R > 72) {
					var lr = R - 20;
					oLbl.mono = true; oLbl.size = 8.5; oLbl.color = C.inkFaint; oLbl.align = 'center'; oLbl.bg = null;
					DD.label(g, (deg > 0 ? '+' : '\u2212') + Math.abs(deg) + '°',
						gx + lr * Math.cos(rad), cy - lr * Math.sin(rad), oLbl);
				}
			}
			g.restore();

			/* 2. 暗底半圓光屏弧（突顯單色亮點與白光連續彩色光譜帶） */
			g.save();
			g.strokeStyle = DARK_ARC;
			g.lineWidth = 8;
			g.lineCap = 'butt';
			g.beginPath();
			g.arc(gx, cy, R, -Math.PI * 0.5, Math.PI * 0.5);
			g.stroke();
			g.strokeStyle = C.lineStrong;
			g.lineWidth = 1;
			g.beginPath();
			g.arc(gx, cy, R + 4, -Math.PI * 0.5, Math.PI * 0.5);
			g.stroke();
			g.restore();

			/* 零級光軸虛線 */
			oLine.color = C.line; oLine.width = 1; oLine.dash = DASH_ZERO;
			DD.line(g, gx, cy, gx + R - 4, cy, oLine);

			/* 3. 白光模式：各非零級展開完整的紫→紅扇形連續光譜帶 */
			var n, sg, k;
			if (st.white) {
				for (n = 1; n <= topN; n++) {
					var lamHi = Math.min(LAM_MAX, d / n);
					if (lamHi <= LAM_MIN) continue;
					var thMinRad = calcThetaDeg(n, LAM_MIN, d) * Math.PI / 180;
					var thMaxRad = Math.asin(Math.min(1, (n * lamHi) / d));
					for (sg = 0; sg < 2; sg++) {
						var sign = sg ? -1 : 1;
						for (k = 0; k < SPEC_STEPS; k++) {
							var f0 = k / SPEC_STEPS;
							var f1 = (k + 1) / SPEC_STEPS;
							var lamMid = LAM_MIN + (lamHi - LAM_MIN) * ((f0 + f1) * 0.5);
							var a0 = sign * (thMinRad + (thMaxRad - thMinRad) * f0);
							var a1 = sign * (thMinRad + (thMaxRad - thMinRad) * f1);
							/* 淡色扇形衍射光束 */
							g.save();
							g.beginPath();
							g.moveTo(gx, cy);
							g.lineTo(gx + (R - 4) * Math.cos(a0), cy - (R - 4) * Math.sin(a0));
							g.lineTo(gx + (R - 4) * Math.cos(a1), cy - (R - 4) * Math.sin(a1));
							g.closePath();
							g.fillStyle = spectralRgba(lamMid * 1e9, 0.14, false);
							g.fill();
							/* 暗底半圓屏上的高飽和連續光譜帶 */
							g.strokeStyle = spectralCss(lamMid * 1e9, false);
							g.lineWidth = 6.5;
							g.beginPath();
							g.arc(gx, cy, R, -Math.max(a0, a1), -Math.min(a0, a1));
							g.stroke();
							g.restore();
						}
					}
				}
			} else {
				/* 4. 單色模式：各級衍射光線與光屏亮點皆隨 λ 變色 */
				for (n = 1; n <= nshow; n++) {
					var th = calcThetaDeg(n, st.lambda, d);
					if (!isFinite(th)) continue;
					for (sg = 0; sg < 2; sg++) {
						var a = (sg ? -1 : 1) * th * Math.PI / 180;
						var px = gx + R * Math.cos(a);
						var py = cy - R * Math.sin(a);
						var rx1 = gx + (R - 5) * Math.cos(a);
						var ry1 = cy - (R - 5) * Math.sin(a);
						oArrow.color = colPaper; oArrow.width = 1.3; oArrow.head = 5;
						DD.arrow(g, gx + 4 * Math.cos(a), cy - 4 * Math.sin(a), rx1, ry1, oArrow);
						/* 暗底屏上亮點（柔和光暈＋亮芯） */
						oDot.color = colSoft; oDot.fill = colSoft; oDot.stroke = false;
						DD.dot(g, px, py, 5.2, oDot);
						oDot.color = colBright; oDot.fill = colBright; oDot.stroke = false;
						DD.dot(g, px, py, 3.0, oDot);
					}
				}
				/* 0 級單色主光線 */
				oArrow.color = colPaper; oArrow.width = 1.4; oArrow.head = 5.5;
				DD.arrow(g, gx + 4, cy, gx + R - 5, cy, oArrow);
			}

			/* 5. 入射光束（單色隨 λ 變色；白光為白底黑框光束） */
			var bx0 = Math.max(10, gx - Math.min(R * 0.55, gx - 12));
			if (st.white) {
				g.save();
				g.fillStyle = '#ffffff';
				g.strokeStyle = C.inkDim;
				g.lineWidth = 1;
				g.fillRect(bx0, cy - 3.5, gx - bx0 - 4, 7);
				g.strokeRect(bx0, cy - 3.5, gx - bx0 - 4, 7);
				g.restore();
				oArrow.color = C.ink; oArrow.width = 1.2; oArrow.head = 5.5;
				DD.arrow(g, bx0 + 2, cy, gx - 5, cy, oArrow);
			} else {
				g.fillStyle = spectralRgba(lamNm, 0.22, false);
				g.fillRect(bx0, cy - 4, gx - bx0 - 4, 8);
				oArrow.color = colPaper; oArrow.width = 1.6; oArrow.head = 6;
				DD.arrow(g, bx0, cy, gx - 5, cy, oArrow);
			}
			oLbl.mono = true; oLbl.size = 10; oLbl.color = st.white ? C.inkDim : colPaper; oLbl.align = 'left'; oLbl.bg = null;
			DD.label(g, st.white ? '白光' : Math.round(lamNm) + ' nm', bx0, cy - 12, oLbl);

			/* 6. 光柵片（細刻線密度隨 ℓ 變化） */
			var gHalf = Math.min(R * 0.56, 68);
			var gTop = cy - gHalf;
			var gBot = cy + gHalf;
			g.save();
			g.fillStyle = 'rgba(120, 165, 200, 0.16)';
			g.fillRect(gx - 3, gTop, 6, gBot - gTop);
			g.strokeStyle = C.ink;
			g.lineWidth = 1.2;
			g.strokeRect(gx - 3, gTop, 6, gBot - gTop);
			var ticks = Math.round(9 + ((st.lpm - 100) / 500) * 14);
			var tStep = (gBot - gTop) / (ticks + 1);
			g.strokeStyle = C.inkDim;
			g.lineWidth = 0.9;
			g.beginPath();
			for (var i = 1; i <= ticks; i++) {
				var ty = gTop + i * tStep;
				g.moveTo(gx - 3, ty);
				g.lineTo(gx + 3, ty);
			}
			g.stroke();
			g.restore();

			/* 7. 中央 0 級亮點（白光帶深框純白；單色為光譜亮點） */
			if (st.white) {
				oDot.color = C.ink; oDot.fill = '#ffffff'; oDot.stroke = true; oDot.width = 1.4;
				DD.dot(g, gx + R, cy, 4.0, oDot);
			} else {
				oDot.color = colSoft; oDot.fill = colSoft; oDot.stroke = false;
				DD.dot(g, gx + R, cy, 5.8, oDot);
				oDot.color = colBright; oDot.fill = colBright; oDot.stroke = false;
				DD.dot(g, gx + R, cy, 3.4, oDot);
			}

			/* 0 級標籤固定於弧正右外側，與探測臂 HUD 徹底分離不重疊 */
			oLbl.mono = true; oLbl.size = 10; oLbl.color = C.ink; oLbl.align = 'left'; oLbl.bg = C.paper0; oLbl.pad = 2;
			DD.label(g, st.white ? '0 白' : '0', gx + R + 10, cy, oLbl);

			/* 8. 波前脈衝（單色模式各級同步以同速向外傳播） */
			if (!ctx.reduced) {
				var frac = (t * 0.24) % 1;
				if (!st.white) {
					var rd = R * (0.18 + 0.74 * frac);
					oDot.color = colBright; oDot.fill = colBright; oDot.stroke = false;
					for (var pn = 0; pn <= nshow; pn++) {
						var pth = (pn === 0 ? 0 : calcThetaDeg(pn, st.lambda, d)) * Math.PI / 180;
						if (!isFinite(pth)) continue;
						DD.dot(g, gx + rd * Math.cos(pth), cy - rd * Math.sin(pth), 2.1, oDot);
						if (pn > 0) {
							DD.dot(g, gx + rd * Math.cos(pth), cy + rd * Math.sin(pth), 2.1, oDot);
						}
					}
				}
				oDot.color = st.white ? C.inkDim : colPaper;
				oDot.fill = st.white ? C.inkDim : colPaper;
				oDot.stroke = false;
				DD.dot(g, bx0 + (gx - 6 - bx0) * (0.15 + 0.80 * frac), cy, 2.0, oDot);
			}

			/* 9. 各級標籤（依角度錯開留白，上下兩半各自避讓，絕不重疊） */
			var labelCount = st.white ? topN : nshow;
			var lastTopY = cy - 13;
			var lastBotY = cy + 13;
			for (n = 1; n <= labelCount; n++) {
				var thLab;
				var cutTag = '';
				if (st.white) {
					var thV = calcThetaDeg(n, LAM_MIN, d);
					var thR = calcThetaDeg(n, LAM_MAX, d);
					if (!isFinite(thV)) continue;
					if (isFinite(thR)) {
						thLab = (thV + thR) * 0.5;
					} else {
						thLab = (thV + 88) * 0.5;
						cutTag = ' 截斷';
					}
				} else {
					thLab = calcThetaDeg(n, st.lambda, d);
					if (!isFinite(thLab)) continue;
				}
				var al = thLab * Math.PI / 180;
				var outR = R + 12;
				var lx = gx + outR * Math.cos(al);
				var lyTop = cy - outR * Math.sin(al);
				var lyBot = cy + outR * Math.sin(al);

				/* 避開上一個標籤的垂直區間（至少留 13px 間距） */
				if (lyTop > lastTopY - 13) lyTop = lastTopY - 13;
				if (lyTop < 12) lyTop = 12;
				lastTopY = lyTop;

				if (lyBot < lastBotY + 13) lyBot = lastBotY + 13;
				if (lyBot > h - 22) lyBot = h - 22;
				lastBotY = lyBot;

				var cosA = Math.cos(al);
				var align = cosA > 0.30 ? 'left' : 'center';
				var txtPos = st.white ? ('+' + n + cutTag) : ('+' + n + ' ' + fx(thLab, 1) + '°');
				var txtNeg = st.white ? ('\u2212' + n + cutTag) : ('\u2212' + n + ' ' + fx(thLab, 1) + '°');

				oLbl.mono = true; oLbl.size = 9.5; oLbl.color = C.inkDim; oLbl.align = align; oLbl.bg = C.paper0; oLbl.pad = 2;
				DD.label(g, txtPos, ctx.clamp(lx, gx + 6, w - 42), lyTop, oLbl);
				DD.label(g, txtNeg, ctx.clamp(lx, gx + 6, w - 42), lyBot, oLbl);
			}

			/* 10. 可拖動量角器探測臂 */
			var sn = snapped();
			var aa = sn.deg * Math.PI / 180;
			var armL = R * 0.74;
			var hx = gx + armL * Math.cos(aa);
			var hy = cy - armL * Math.sin(aa);
			oLine.color = sn.hit ? C.accent : C.inkDim;
			oLine.width = 1.25;
			oLine.dash = DASH_ARM;
			DD.line(g, gx, cy, hx, hy, oLine);
			if (Math.abs(sn.deg) > 1) {
				oArc.color = sn.hit ? C.accent : C.inkFaint;
				oArc.width = 1.1;
				oArc.ccw = aa > 0;
				DD.arc(g, gx, cy, Math.max(16, R * 0.28), 0, -aa, oArc);
			}
			oHandle.size = 9; oHandle.color = C.accent; oHandle.fill = C.paper0;
			DD.handle(g, hx, hy, oHandle);

			if (sn.hit) {
				oDot.color = C.accent; oDot.fill = false; oDot.stroke = true; oDot.width = 1.4;
				DD.dot(g, gx + R * Math.cos(aa), cy - R * Math.sin(aa), 7.2, oDot);
			}

			/* 11. 探測臂角讀數固定在畫布右上角，永不與 0 級、圓弧或任何級次標籤重疊 */
			var hudTxt = '臂角 θ = ' + fx(sn.deg, 1) + '°' +
				(sn.hit ? (sn.n === 0 ? ' · 0 級' : ' · ' + (sn.n > 0 ? '+' : '\u2212') + Math.abs(sn.n) + ' 級') : '');
			oLbl.mono = true; oLbl.size = 10; oLbl.color = sn.hit ? C.accent : C.inkDim; oLbl.align = 'right'; oLbl.bg = C.paper0; oLbl.pad = 3;
			DD.label(g, hudTxt, w - 8, 13, oLbl);

			if (st.white) {
				oLbl.mono = false; oLbl.size = 9.5; oLbl.color = C.inkFaint; oLbl.align = 'right'; oLbl.bg = C.paper0; oLbl.pad = 2;
				DD.label(g, '紫內紅外 · 紅端先於 90° 截斷', w - 8, h - 11, oLbl);
			}
		}

		/* ---------------------------------------------------------------- 互動 */
		var dragging = false;

		function armAt(e) {
			var rect = canvas.getBoundingClientRect();
			var dx = Math.max(2, e.clientX - rect.left - L.gx);
			var dy = L.cy - (e.clientY - rect.top);
			var deg = Math.atan2(dy, dx) * 180 / Math.PI;
			return ctx.clamp(deg, -90, 90);
		}

		function render() {
			compute();
			syncDom();
			draw(lastT);
		}

		function setWhite(isWhite) {
			st.white = !!isWhite;
			btnMono.classList.toggle('is-on', !st.white);
			btnWhite.classList.toggle('is-on', st.white);
			btnMono.setAttribute('aria-pressed', st.white ? 'false' : 'true');
			btnWhite.setAttribute('aria-pressed', st.white ? 'true' : 'false');
			render();
		}

		canvas.addEventListener('pointerdown', function (e) {
			e.preventDefault();
			dragging = true;
			try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 舊瀏覽器回退 */ }
			st.arm = armAt(e);
			render();
		});
		canvas.addEventListener('pointermove', function (e) {
			if (!dragging) return;
			e.preventDefault();
			st.arm = armAt(e);
			render();
		});
		function stopDrag() { dragging = false; }
		canvas.addEventListener('pointerup', stopDrag);
		canvas.addEventListener('pointercancel', stopDrag);

		canvas.addEventListener('keydown', function (e) {
			var stepv = e.shiftKey ? 5 : 1;
			var dlt = 0;
			if (e.key === 'ArrowUp' || e.key === 'ArrowRight') dlt = stepv;
			else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') dlt = -stepv;
			else return;
			e.preventDefault();
			st.arm = ctx.clamp(st.arm + dlt, -90, 90);
			render();
		});

		fL.input.addEventListener('input', function () {
			st.lpm = Number(fL.input.value);
			render();
		});
		fLam.input.addEventListener('input', function () {
			st.lambda = Number(fLam.input.value) * 1e-9;
			render();
		});
		btnMono.addEventListener('click', function () { setWhite(false); });
		btnWhite.addEventListener('click', function () { setWhite(true); });

		var offResize = ctx.onResize(render);

		/* ---------------- 物理與光譜自檢 ---------------- */
		(function selfCheck() {
			var d500 = calcD(500);
			var nMax = calcNmax(d500, 600e-9);
			var th1 = calcThetaDeg(1, 600e-9, d500);
			var expectTh1 = Math.asin(0.3) * 180 / Math.PI;
			var c600 = spectralRGB(600, { r: 0, g: 0, b: 0 });
			var c475 = spectralRGB(475, { r: 0, g: 0, b: 0 });
			var ok = Math.abs(d500 * 1e9 - 2000) < 1e-9 &&
				nMax === 3 &&
				Math.abs(th1 - expectTh1) < 1e-9 &&
				(c600.r > c600.g && c600.g > c600.b) &&
				(c475.b > c475.r);
			mount.setAttribute('data-gr-check', ok ? 'ok' : 'fail');
		})();

		render();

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
