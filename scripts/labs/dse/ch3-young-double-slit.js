/**
 * ch3-young-double-slit.js — 楊氏雙縫（DSE 物理 · III.b · 實驗 09 · lab id: young-double-slit）
 *
 * 暗底光屏與即時光強曲線 I(y) = I₀ cos²(πay / λD) 嚴格對齊；
 * 支援單色可見光（物理準確 Bruton 分段線性光譜 RGB，滑桿色票與屏上條紋永遠同色）
 * 以及白光模式（7 個可見光波長 cos² 強度疊加，呈現中央白紋與內紫外紅彩色條紋）。
 *
 * 屏的實體高度固定代表 30 mm，水平距離不按實距比例；但 Δx 一律按 a·y/D 計算，
 * 因此探針 P 的程差與相長／相消判別始終精準對應。
 */
(function () {
	'use strict';

	var DD = window.DSEDraw;
	var SCREEN_MM = 30;            /* 屏的實體高度：固定尺標讓條紋間距有真實尺度意義 */
	var HALF_MM = SCREEN_MM / 2;
	var A_MAX = 0.60e-3;
	var TOL = 0.05;                /* 相長／相消判別容差（以 λ 計） */
	var NO_DASH = [];
	var DARK_SCREEN = '#0d1118';

	/* 物理準確 Bruton 分段線性可見光譜（380–750 nm）：
	   380–440 紫→藍；440–490 藍→青；490–510 青→綠；510–580 綠→黃；580–645 黃→紅；645–750 紅 */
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

	/* 輸出 CSS rgb()：scale = 1 用於深色光屏與色票；紙色背景上用 scale = 0.86 並抑制過亮黃青 */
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

	/* 白光模式：預先建好 7 個可見光波長（420–680 nm）與中央歸一化權重，draw() 零配置 */
	var WHITE_NMS = [420, 463, 506, 549, 592, 635, 680];
	var WHITE_SPEC = [];
	var WHITE_NORM_R = 1;
	var WHITE_NORM_G = 1;
	var WHITE_NORM_B = 1;
	(function initWhiteSpec() {
		var sr = 0, sg = 0, sb = 0, i, rgb;
		for (i = 0; i < WHITE_NMS.length; i++) {
			rgb = spectralRGB(WHITE_NMS[i], { r: 0, g: 0, b: 0 });
			WHITE_SPEC.push({ lam: WHITE_NMS[i] * 1e-9, r: rgb.r, g: rgb.g, b: rgb.b });
			sr += rgb.r;
			sg += rgb.g;
			sb += rgb.b;
		}
		WHITE_NORM_R = sr > 0 ? 255 / sr : 1;
		WHITE_NORM_G = sg > 0 ? 255 / sg : 1;
		WHITE_NORM_B = sb > 0 ? 255 / sb : 1;
	})();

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

	var seq = 0;

	function field(labelText, min, max, step, value, shown) {
		var id = 'wo-yds-' + (++seq);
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

	window.DSELab.define('young-double-slit', function (mount, ctx) {
		var C = ctx.colors;
		var st = { lambda: 600e-9, a: 0.30e-3, Dm: 1.50, pf: 0.6, white: false };
		var L = { midY: 100, halfPx: 80, sx: 60, bandW: 20, bx: 40, topY: 12, botY: 188 };
		var phys = { dy: 0, perCm: 0, ymm: 0, dx: 0, q: 0, verdict: '相長' };
		var lastT = 0;
		var curRgb = { r: 255, g: 177, b: 0 };

		/* 複用繪圖選項物件，避免每幀配置 */
		var oLine = { color: '', width: 1, dash: null };
		var oArrow = { color: '', width: 1.2, head: 5 };
		var oLbl = { mono: true, size: 10, color: '', align: 'left', baseline: 'middle', bg: null, pad: 2 };
		var oDot = { color: '', fill: '', stroke: false, width: 1 };
		var oHandle = { size: 9, color: '', fill: '' };
		var oFrame = { color: '', width: 1 };
		var DASH_MID = [3, 4];
		var DASH_P = [2, 3];

		var noteText = 'a 是雙縫間距，不是縫寬；遠屏小角度近似下 Δy = λD/a。白光時各波長在中央同相疊加成白紋，兩側紫光間距小在內、紅光間距大在外。聚焦畫布按 ↑ ↓ 可微調 P。' +
			(ctx.reduced ? ' 已依系統設定暫停動態。' : '');

		/* ---------------------------------------------------------------- 版面 */
		var grid = el('div', 'dl-lab__grid');
		var stage = el('div', 'dl-lab__stage');
		var wrapEl = el('div', 'dl-lab__canvaswrap');
		var canvas = document.createElement('canvas');
		canvas.className = 'dl-canvas dl-canvas--drag';
		canvas.tabIndex = 0;
		canvas.setAttribute('aria-label', '楊氏雙縫干涉：拖動屏上探針 P 觀察程差與光強');
		wrapEl.appendChild(canvas);
		wrapEl.appendChild(el('p', 'dl-hint', '拖動光屏上的探針 P'));
		stage.appendChild(wrapEl);

		var panel = el('div', 'dl-lab__panel');

		var gLight = el('div', 'dl-panel__group');
		gLight.appendChild(el('span', 'dl-panel__label', '光源'));
		var seg = el('div', 'dl-seg');
		var btnMono = el('button', 'dl-btn is-on', '單色光');
		var btnWhite = el('button', 'dl-btn', '白光');
		btnMono.type = 'button';
		btnWhite.type = 'button';
		btnMono.setAttribute('aria-pressed', 'true');
		btnWhite.setAttribute('aria-pressed', 'false');
		seg.appendChild(btnMono);
		seg.appendChild(btnWhite);
		gLight.appendChild(seg);

		var fLam = field('波長 λ', 380, 700, 5, 600, '600 nm');
		var swatch = el('span', 'wo-swatch');
		fLam.label.appendChild(swatch);
		gLight.appendChild(fLam.wrap);

		var gGeo = el('div', 'dl-panel__group');
		gGeo.appendChild(el('span', 'dl-panel__label', '裝置幾何'));
		var fA = field('縫間距 a', 0.10, 0.60, 0.01, 0.30, '0.30 mm');
		var fD = field('縫屏距 D', 0.50, 3.00, 0.01, 1.50, '1.50 m');
		gGeo.appendChild(fA.wrap);
		gGeo.appendChild(fD.wrap);

		var roEl = el('div', 'dl-readouts');
		var rDy = readoutRow('條紋間距 Δy', true);
		var rPer = readoutRow('每 cm 條數', true);
		var rDx = readoutRow('程差 |Δx|', true);
		var rM = readoutRow('級數 m', false);
		var rY = readoutRow('探針 y', false);
		var rV = readoutRow('干涉判別', true);
		roEl.appendChild(rDy.row);
		roEl.appendChild(rPer.row);
		roEl.appendChild(rDx.row);
		roEl.appendChild(rM.row);
		roEl.appendChild(rY.row);
		roEl.appendChild(rV.row);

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

		panel.appendChild(gLight);
		panel.appendChild(gGeo);
		panel.appendChild(roEl);
		panel.appendChild(gLive);
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		var view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ---------------------------------------------------------------- 物理 */
		function compute() {
			phys.dy = (st.lambda * st.Dm / st.a) * 1000;            /* mm */
			phys.perCm = isFinite(phys.dy) && phys.dy > 0 ? 10 / phys.dy : NaN;
			phys.ymm = st.pf * HALF_MM;                             /* 屏上高度，向上為正（mm） */
			phys.dx = st.a * (phys.ymm / 1000) / st.Dm;             /* 程差（m） */
			phys.q = phys.dx / st.lambda;                           /* 程差 / λ */
			var aq = Math.abs(phys.q);
			var frac = aq - Math.round(aq);
			phys.verdict = Math.abs(frac) <= TOL ? '相長（亮紋）' : Math.abs(frac) >= 0.5 - TOL ? '相消（暗紋）' : '中間';
		}

		function set(node, text) {
			if (node.textContent !== text) node.textContent = text;
		}

		function syncDom() {
			var lamNm = Math.round(st.lambda * 1e9);
			var aMm = st.a * 1000;
			var dxNm = Math.abs(phys.dx) * 1e9;

			swatch.style.background = st.white ? SWATCH_WHITE : spectralCss(lamNm, false);
			fLam.input.disabled = st.white;
			fLam.input.setAttribute('aria-disabled', st.white ? 'true' : 'false');

			if (st.white) {
				var dyV = (420e-9 * st.Dm / st.a) * 1000;
				var dyR = (680e-9 * st.Dm / st.a) * 1000;
				set(rDy.v, fx(dyV, 2) + '–' + fx(dyR, 2) + ' mm');
				set(rPer.v, '隨色而異');
				set(rM.v, Math.abs(phys.ymm) < 0.25 ? '0（中央白）' : '彩色重疊');
				set(rV.v, Math.abs(phys.ymm) < 0.25 ? '全波長相長' : '依波長分離');
			} else {
				set(rDy.v, fx(phys.dy, 2) + ' mm');
				set(rPer.v, fx(phys.perCm, 1));
				set(rM.v, (phys.q >= 0 ? '+' : '\u2212') + fx(Math.abs(phys.q), 2));
				set(rV.v, phys.verdict);
			}
			set(rDx.v, fx(dxNm, 0) + ' nm');
			set(rY.v, (phys.ymm >= 0 ? '+' : '\u2212') + fx(Math.abs(phys.ymm), 1) + ' mm');
			set(fLam.out, st.white ? '420–680' : lamNm + ' nm');
			set(fA.out, fx(aMm, 2) + ' mm');
			set(fD.out, fx(st.Dm, 2) + ' m');

			if (st.white) {
				var dyV2 = (420e-9 * st.Dm / st.a) * 1000;
				var dyR2 = (680e-9 * st.Dm / st.a) * 1000;
				ctx.katex(tex1, '\\Delta y = \\frac{\\lambda D}{a} \\in [' + fx(dyV2, 2) + ',\\,' + fx(dyR2, 2) + ']\\text{ mm}', false);
				sub1.textContent = '紫光 420 nm 間距 ' + fx(dyV2, 2) + ' mm（內側），紅光 680 nm 間距 ' + fx(dyR2, 2) + ' mm（外側）';
				ctx.katex(tex2, '\\Delta x = \\frac{a y}{D} = \\frac{' + fx(aMm, 2) + '\\times' + fx(Math.abs(phys.ymm), 1) + '}{' + fx(st.Dm, 2) + '} = ' + fx(dxNm, 0) + '\\text{ nm}', false);
				sub2.textContent = 'y = 0 時 Δx = 0，所有可見光皆相長，合成中央白亮紋';
			} else {
				ctx.katex(tex1, '\\Delta y = \\frac{\\lambda D}{a} = \\frac{' + lamNm + '\\text{ nm}\\times ' + fx(st.Dm, 2) + '\\text{ m}}{' + fx(aMm, 2) + '\\text{ mm}} = ' + fx(phys.dy, 2) + '\\text{ mm}', false);
				sub1.textContent = '屏上每 cm 約 ' + fx(phys.perCm, 1) + ' 條亮紋（λ = ' + lamNm + ' nm）';
				ctx.katex(tex2, '\\Delta x = \\frac{a y}{D} = ' + fx(dxNm, 0) + '\\text{ nm} = ' + fx(Math.abs(phys.q), 2) + '\\lambda', false);
				sub2.textContent = '判別：' + phys.verdict + '（整數倍 λ 相長、半整數倍 λ 相消）';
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

			var padY = Math.max(18, Math.round(h * 0.11));
			var curveW = ctx.clamp(w * 0.18, 44, 96);
			var rightPad = ctx.clamp(w * 0.055, 22, 34);
			var bandW = ctx.clamp(w * 0.062, 18, 34);
			var curveGap = 8;
			var curveX = w - rightPad - curveW;
			var sx = curveX - curveGap - bandW;
			var bx = Math.max(54, Math.round(w * 0.21));
			var topY = padY, botY = h - padY;
			var midY = (topY + botY) * 0.5;
			var halfPx = (botY - topY) * 0.5;
			var mmPerPx = SCREEN_MM / (botY - topY);

			L.midY = midY; L.halfPx = halfPx; L.sx = sx; L.bandW = bandW; L.bx = bx;
			L.topY = topY; L.botY = botY;

			var lamNm = st.lambda * 1e9;
			spectralRGB(lamNm, curRgb);
			var colBright = spectralCss(lamNm, false);
			var colPaper = spectralCss(lamNm, true);
			var colWave = st.white ? 'rgba(95, 92, 86, 0.36)' : spectralRgba(lamNm, 0.34, true);
			var colBeam = st.white ? 'rgba(130, 126, 118, 0.18)' : spectralRgba(lamNm, 0.16, false);
			var colBeamLine = st.white ? C.inkDim : colPaper;

			var sepPx = Math.max(6, (st.a / A_MAX) * (halfPx * 0.92));
			var s1y = midY - sepPx * 0.5;
			var s2y = midY + sepPx * 0.5;
			var lamPx = 9 + (lamNm - 380) / 320 * 9;
			var py = midY - (st.pf * HALF_MM) / mmPerPx;

			/* 1. 左側入射平行光束與平面波前 */
			var beamPad = Math.max(12, sepPx * 0.32);
			var beamTop = Math.max(topY + 4, s1y - beamPad);
			var beamBot = Math.min(botY - 4, s2y + beamPad);
			g.fillStyle = colBeam;
			g.fillRect(8, beamTop, bx - 8, beamBot - beamTop);

			var phase = ctx.reduced ? 0.35 : (t * 0.55) % 1;
			g.save();
			g.strokeStyle = colWave;
			g.lineWidth = 1;
			g.setLineDash(NO_DASH);
			var wfStep = Math.max(10, lamPx);
			g.beginPath();
			for (var wx = 10 + phase * wfStep; wx < bx - 2; wx += wfStep) {
				g.moveTo(wx, beamTop + 2);
				g.lineTo(wx, beamBot - 2);
			}
			g.stroke();
			g.restore();

			oArrow.color = colBeamLine; oArrow.width = 1.3; oArrow.head = 5;
			DD.arrow(g, 12, midY, Math.max(24, bx - 18), midY, oArrow);
			oLbl.mono = true; oLbl.size = 9.5; oLbl.color = colBeamLine; oLbl.align = 'left'; oLbl.bg = null;
			DD.label(g, st.white ? '白光入射' : '入射光', 12, beamTop - 8, oLbl);

			/* 2. 兩縫發出的半透明干涉波前弧（裁切在雙縫與光屏之間） */
			var farX = Math.max(sx - bx, 1);
			var farY = Math.max(midY - topY, botY - midY);
			var maxR = Math.sqrt(farX * farX + farY * farY) + 12;
			var count = Math.max(4, Math.min(14, Math.floor(maxR / lamPx)));

			g.save();
			g.beginPath();
			g.rect(bx, topY - 4, sx - bx, botY - topY + 8);
			g.clip();
			g.strokeStyle = st.white ? C.inkFaint : colPaper;
			g.lineWidth = 1.05;
			for (var k = 0; k < count; k++) {
				var r = (k + phase) * lamPx;
				if (r < 3) continue;
				g.globalAlpha = 0.42 * (1 - k / count);
				g.beginPath();
				g.arc(bx, s1y, r, -Math.PI * 0.5, Math.PI * 0.5);
				g.stroke();
				g.beginPath();
				g.arc(bx, s2y, r, -Math.PI * 0.5, Math.PI * 0.5);
				g.stroke();
			}
			g.globalAlpha = 1;
			g.restore();

			/* 3. 雙縫擋板與間距 a 標註 */
			var gap = Math.max(4, Math.min(8, sepPx * 0.18));
			g.save();
			g.fillStyle = C.ink;
			g.fillRect(bx - 2, topY, 4, Math.max(0, s1y - gap * 0.5 - topY));
			g.fillRect(bx - 2, s1y + gap * 0.5, 4, Math.max(0, (s2y - gap * 0.5) - (s1y + gap * 0.5)));
			g.fillRect(bx - 2, s2y + gap * 0.5, 4, Math.max(0, botY - (s2y + gap * 0.5)));
			g.restore();

			oDot.color = st.white ? C.ink : colPaper;
			oDot.fill = st.white ? C.ink : colBright;
			oDot.stroke = true;
			oDot.width = 1;
			DD.dot(g, bx, s1y, 2, oDot);
			DD.dot(g, bx, s2y, 2, oDot);

			if (sepPx > 14) {
				var ax = bx - 10;
				oArrow.color = C.inkDim; oArrow.width = 1; oArrow.head = 4;
				DD.arrow(g, ax, s1y, ax, s2y, oArrow);
				DD.arrow(g, ax, s2y, ax, s1y, oArrow);
				oLbl.mono = true; oLbl.size = 10; oLbl.color = C.inkDim; oLbl.align = 'right'; oLbl.bg = C.paper0; oLbl.pad = 2;
				DD.label(g, 'a', ax - 4, midY, oLbl);
			}

			/* 4. 中央軸 */
			oLine.color = C.line; oLine.width = 1; oLine.dash = DASH_MID;
			DD.line(g, bx + 2, midY, sx - 2, midY, oLine);

			/* 5. 暗底光屏：逐行渲染真實光譜干涉條紋（單色光 / 白光 7 波長疊加） */
			g.fillStyle = DARK_SCREEN;
			g.fillRect(sx, topY, bandW, botY - topY);

			var yy, ymm, c, inten, rr, gg, bb, si, sp, cw, iSum;
			var invD = st.a / (st.Dm * 1000);       /* 乘上 ymm 即為程差 Δx（m） */

			if (!st.white) {
				var r0 = curRgb.r, g0 = curRgb.g, b0 = curRgb.b;
				for (yy = topY; yy < botY; yy += 1) {
					ymm = ((midY - (yy + 0.5)) / halfPx) * HALF_MM;
					c = Math.cos(Math.PI * (invD * ymm) / st.lambda);
					inten = c * c;
					if (inten < 0.008) continue;
					/* 保留暗底對比，低亮度柔和衰減 */
					rr = Math.round(r0 * inten);
					gg = Math.round(g0 * inten);
					bb = Math.round(b0 * inten);
					g.fillStyle = 'rgb(' + rr + ',' + gg + ',' + bb + ')';
					g.fillRect(sx + 1, yy, bandW - 2, 1.2);
				}
			} else {
				var nSpec = WHITE_SPEC.length;
				for (yy = topY; yy < botY; yy += 1) {
					ymm = ((midY - (yy + 0.5)) / halfPx) * HALF_MM;
					var dxm = invD * ymm;
					rr = 0; gg = 0; bb = 0;
					for (si = 0; si < nSpec; si++) {
						sp = WHITE_SPEC[si];
						cw = Math.cos(Math.PI * dxm / sp.lam);
						inten = cw * cw;
						rr += sp.r * inten;
						gg += sp.g * inten;
						bb += sp.b * inten;
					}
					rr = Math.min(255, Math.round(rr * WHITE_NORM_R));
					gg = Math.min(255, Math.round(gg * WHITE_NORM_G));
					bb = Math.min(255, Math.round(bb * WHITE_NORM_B));
					g.fillStyle = 'rgb(' + rr + ',' + gg + ',' + bb + ')';
					g.fillRect(sx + 1, yy, bandW - 2, 1.2);
				}
			}

			oFrame.color = C.lineStrong; oFrame.width = 1;
			DD.frame(g, sx, topY, bandW, botY - topY, oFrame);

			/* 光屏頂部 30 mm 尺標 */
			oLbl.mono = true; oLbl.size = 9.5; oLbl.color = C.inkFaint; oLbl.align = 'center'; oLbl.bg = null;
			DD.label(g, SCREEN_MM + ' mm', sx + bandW * 0.5, topY - 9, oLbl);

			/* 6. 緊鄰光屏右側的即時光強曲線 I(y) = I₀ cos²(πay / λD) */
			oLine.color = C.lineStrong; oLine.width = 1; oLine.dash = null;
			DD.line(g, curveX, topY, curveX, botY, oLine);
			oLine.color = C.line; oLine.width = 1; oLine.dash = DASH_MID;
			DD.line(g, curveX + curveW, topY, curveX + curveW, botY, oLine);

			g.save();
			g.beginPath();
			g.moveTo(curveX, topY);
			for (yy = topY; yy <= botY; yy += 1.5) {
				ymm = ((midY - yy) / halfPx) * HALF_MM;
				if (!st.white) {
					c = Math.cos(Math.PI * (invD * ymm) / st.lambda);
					inten = c * c;
				} else {
					iSum = 0;
					var dxm2 = invD * ymm;
					for (si = 0; si < WHITE_SPEC.length; si++) {
						cw = Math.cos(Math.PI * dxm2 / WHITE_SPEC[si].lam);
						iSum += cw * cw;
					}
					inten = iSum / WHITE_SPEC.length;
				}
				g.lineTo(curveX + inten * curveW, yy);
			}
			g.lineTo(curveX, botY);
			g.closePath();
			g.fillStyle = st.white ? 'rgba(95, 92, 86, 0.14)' : spectralRgba(lamNm, 0.18, true);
			g.fill();

			g.beginPath();
			for (yy = topY; yy <= botY; yy += 1.5) {
				ymm = ((midY - yy) / halfPx) * HALF_MM;
				if (!st.white) {
					c = Math.cos(Math.PI * (invD * ymm) / st.lambda);
					inten = c * c;
				} else {
					iSum = 0;
					var dxm3 = invD * ymm;
					for (si = 0; si < WHITE_SPEC.length; si++) {
						cw = Math.cos(Math.PI * dxm3 / WHITE_SPEC[si].lam);
						iSum += cw * cw;
					}
					inten = iSum / WHITE_SPEC.length;
				}
				var ixPt = curveX + inten * curveW;
				if (yy === topY) g.moveTo(ixPt, yy);
				else g.lineTo(ixPt, yy);
			}
			g.strokeStyle = st.white ? C.inkDim : colPaper;
			g.lineWidth = 1.5;
			g.stroke();
			g.restore();

			oLbl.mono = true; oLbl.size = 9.5; oLbl.color = C.inkDim; oLbl.align = 'center'; oLbl.bg = null;
			DD.label(g, 'I(y)', curveX + curveW * 0.5, topY - 9, oLbl);
			oLbl.size = 9; oLbl.color = C.inkFaint;
			DD.label(g, '0', curveX, botY + 9, oLbl);
			DD.label(g, 'I\u2080', curveX + curveW, botY + 9, oLbl);

			/* 級數刻度（標在光強曲線右緣，絕不壓到光屏） */
			var dyMm = phys.dy;
			var lastLabY = -999;
			if (!st.white) {
				for (var m = 3; m >= -3; m--) {
					var ym = m * dyMm;
					var yp = midY - ym / mmPerPx;
					if (yp < topY + 5 || yp > botY - 5) continue;
					if (Math.abs(yp - lastLabY) < 11) continue;
					lastLabY = yp;
					oLine.color = C.lineStrong; oLine.width = 1; oLine.dash = null;
					DD.line(g, curveX + curveW, yp, curveX + curveW + 4, yp, oLine);
					oLbl.mono = true; oLbl.size = 9.5; oLbl.color = C.inkDim; oLbl.align = 'left'; oLbl.bg = null;
					DD.label(g, m > 0 ? '+' + m : m < 0 ? '\u2212' + (-m) : '0', curveX + curveW + 6, yp, oLbl);
				}
			} else {
				oLine.color = C.lineStrong; oLine.width = 1; oLine.dash = null;
				DD.line(g, curveX + curveW, midY, curveX + curveW + 4, midY, oLine);
				oLbl.mono = true; oLbl.size = 9.5; oLbl.color = C.inkDim; oLbl.align = 'left'; oLbl.bg = null;
				DD.label(g, '0', curveX + curveW + 6, midY, oLbl);
			}

			/* 7. 兩條光程 r₁、r₂ 與可拖動探針 P */
			oLine.color = C.inkDim; oLine.width = 1.1; oLine.dash = null;
			DD.line(g, bx + 2, s1y, sx, py, oLine);
			DD.line(g, bx + 2, s2y, sx, py, oLine);

			if (sepPx > 18) {
				var fr = 0.48;
				oLbl.mono = true; oLbl.size = 10; oLbl.color = C.inkDim; oLbl.align = 'center'; oLbl.bg = C.paper0; oLbl.pad = 2;
				DD.label(g, 'r\u2081', bx + (sx - bx) * fr, s1y + (py - s1y) * fr - 9, oLbl);
				DD.label(g, 'r\u2082', bx + (sx - bx) * fr, s2y + (py - s2y) * fr + 9, oLbl);
			}

			/* P 點連向光強曲線的水平對齊線與紅點 */
			var pInten;
			if (!st.white) {
				var cp = Math.cos(Math.PI * phys.q);
				pInten = cp * cp;
			} else {
				var ps = 0;
				for (si = 0; si < WHITE_SPEC.length; si++) {
					cw = Math.cos(Math.PI * phys.dx / WHITE_SPEC[si].lam);
					ps += cw * cw;
				}
				pInten = ps / WHITE_SPEC.length;
			}
			var pCurveX = curveX + pInten * curveW;
			oLine.color = C.accent; oLine.width = 1; oLine.dash = DASH_P;
			DD.line(g, sx + bandW, py, pCurveX, py, oLine);
			oDot.color = C.accent; oDot.fill = C.accent; oDot.stroke = false;
			DD.dot(g, pCurveX, py, 2.8, oDot);

			oHandle.size = 9; oHandle.color = C.accent; oHandle.fill = C.paper0;
			DD.handle(g, sx + bandW * 0.5, py, oHandle);

			/* 8. 探針 P 旁浮動標註：程差與相長／相消判別（避開底部提示區） */
			var tagX = sx - 7;
			var y1 = py - 14, y2 = py + 15;
			if (y1 < 14) { y1 = py + 15; y2 = py + 31; }
			if (y2 > h - 26) { y1 = py - 30; y2 = py - 14; }
			y1 = ctx.clamp(y1, 14, h - 26);
			y2 = ctx.clamp(y2, 14, h - 26);
			oLbl.mono = true; oLbl.size = 10; oLbl.align = 'right'; oLbl.bg = C.paper0; oLbl.pad = 2;
			if (st.white) {
				oLbl.color = C.accent;
				DD.label(g, 'Δx ' + fx(Math.abs(phys.dx) * 1e9, 0) + ' nm', tagX, y1, oLbl);
				oLbl.color = C.inkDim;
				DD.label(g, Math.abs(phys.ymm) < 0.25 ? '中央白紋' : '彩色干涉', tagX, y2, oLbl);
			} else {
				oLbl.color = C.accent;
				DD.label(g, 'Δx ' + fx(Math.abs(phys.q), 2) + 'λ', tagX, y1, oLbl);
				oLbl.color = phys.verdict === '中間' ? C.inkDim : C.accent;
				DD.label(g, phys.verdict, tagX, y2, oLbl);
			}
		}

		/* ---------------------------------------------------------------- 互動 */
		var dragging = false;

		function pfAt(e) {
			var rect = canvas.getBoundingClientRect();
			var y = e.clientY - rect.top;
			return ctx.clamp((L.midY - y) / (L.halfPx || 1), -1, 1);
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
			st.pf = pfAt(e);
			render();
		});
		canvas.addEventListener('pointermove', function (e) {
			if (!dragging) return;
			e.preventDefault();
			st.pf = pfAt(e);
			render();
		});
		function stopDrag() { dragging = false; }
		canvas.addEventListener('pointerup', stopDrag);
		canvas.addEventListener('pointercancel', stopDrag);

		canvas.addEventListener('keydown', function (e) {
			var step = e.shiftKey ? 0.1 : 0.02;
			var d = 0;
			if (e.key === 'ArrowUp') d = step;
			else if (e.key === 'ArrowDown') d = -step;
			else return;
			e.preventDefault();
			st.pf = ctx.clamp(st.pf + d, -1, 1);
			render();
		});

		btnMono.addEventListener('click', function () { setWhite(false); });
		btnWhite.addEventListener('click', function () { setWhite(true); });

		fLam.input.addEventListener('input', function () {
			st.lambda = Number(fLam.input.value) * 1e-9;
			render();
		});
		fA.input.addEventListener('input', function () {
			st.a = Number(fA.input.value) * 1e-3;
			render();
		});
		fD.input.addEventListener('input', function () {
			st.Dm = Number(fD.input.value);
			render();
		});

		var offResize = ctx.onResize(render);

		/* ---------------- 物理與光譜自檢 ---------------- */
		(function selfCheck() {
			var dyCheck = (600e-9 * 1.5 / 0.30e-3) * 1000;
			var c600 = spectralRGB(600, { r: 0, g: 0, b: 0 });
			var c475 = spectralRGB(475, { r: 0, g: 0, b: 0 });
			var ok = Math.abs(dyCheck - 3.0) < 1e-9 &&
				(c600.r > c600.g && c600.g > c600.b) &&
				(c475.b > c475.r);
			mount.setAttribute('data-yd-check', ok ? 'ok' : 'fail');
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
