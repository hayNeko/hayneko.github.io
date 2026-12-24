/**
 * ch3-thin-lens.js — 薄透鏡成像（DSE 物理 · III.b · 實驗 08）
 *
 * 真實光學實驗台：中央為半透明玻璃剖面透鏡（凸透鏡外凸、凹透鏡內凹），
 * 左側可拖動物體為點燃蠟燭，像依放大率與虛實呈現倒立實像蠟燭或正立半透明虛線蠟燭。
 * 三條主光線各用清晰色系並附行進方向箭頭，讓學生直接從幾何交點看懂實像、虛像與無窮遠。
 *
 * 符號慣例（全檔一致）：實像 v > 0、虛像 v < 0、凹透鏡 f < 0。
 * 水平尺度固定（左側軸長 64 cm），確保拖動蠟燭時手眼位移線性對應。
 */
(function () {
	'use strict';

	var DASH_EXT = [4, 4];
	var DASH_PLANE = [3, 4];
	var NO_DASH = [];
	var AXIS_CM = 64;          /* 左側要容納 u 上限 60 cm 並保留邊距 */

	/* 三條主光線色系：勃艮第紅、普魯士藍、松石青 */
	var COL_RAY1 = '#a62639';
	var COL_RAY2 = '#1f4e79';
	var COL_RAY3 = '#187a7a';

	/* 玻璃透鏡與蠟燭固定色（光學材質本色） */
	var COL_GLASS_FILL = 'rgba(118, 178, 224, 0.24)';
	var COL_GLASS_EDGE = '#3a729e';
	var COL_GLASS_HI = 'rgba(255, 255, 255, 0.68)';
	var COL_WAX = '#f5eedc';
	var COL_WAX_SHADE = '#ddd0b4';
	var COL_WAX_STROKE = '#5b4f3d';
	var COL_FLAME_OUT = '#e86f1c';
	var COL_FLAME_IN = '#ffd54a';
	var COL_HOLDER = '#6b655c';
	var COL_RAIL = 'rgba(90, 86, 78, 0.14)';

	/* 純物理求解器：供即時渲染與自檢共用 */
	function solveLens(u, f, out) {
		var o = out || { u: 0, f: 0, v: NaN, M: NaN, real: false, inf: false };
		o.u = u;
		o.f = f;
		if (Math.abs(u - f) < 0.04) {
			o.v = NaN;
			o.M = NaN;
			o.real = false;
			o.inf = true;
		} else {
			o.v = (f * u) / (u - f);
			o.M = Math.abs(o.v / u);
			o.real = o.v > 0;
			o.inf = false;
		}
		return o;
	}

	window.DSELab.define('thin-lens', function (mount, ctx) {
		var C = ctx.colors;
		var D = window.DSEDraw;
		var doc = document;

		/* ---------------- 狀態 ---------------- */
		var uCm = 30;
		var fMag = 10;
		var concave = false;
		var phase = 0;
		var flickerT = 0;
		var PULSE = 3.2;
		var dragging = false;
		var sPx = 4;               /* px / cm，每幀依畫布寬重算 */
		var lxPx = 0;

		/* 三條作圖光線（欄位固定，每幀原地覆寫，零配置） */
		var R = [
			{ on: false, col: COL_RAY1, ax: 0, ay: 0, bx: 0, by: 0, ex: 0, ey: 0, gx: 0, gy: 0, hasExt: false },
			{ on: false, col: COL_RAY2, ax: 0, ay: 0, bx: 0, by: 0, ex: 0, ey: 0, gx: 0, gy: 0, hasExt: false },
			{ on: false, col: COL_RAY3, ax: 0, ay: 0, bx: 0, by: 0, ex: 0, ey: 0, gx: 0, gy: 0, hasExt: false }
		];

		var oLine = { color: '', width: 1, dash: null };
		var oLabel = { color: '', size: 10, align: 'left', baseline: 'middle', mono: true, bg: null, pad: 3 };
		var oDot = { color: '', fill: '', stroke: false, width: 1 };

		var view = null;
		var canvas = null;

		var uTxt = 'u = 30.0 cm';
		var vTxt = 'v = 15.0 cm';
		var mTxt = 'M = 0.50';
		var st = { u: 0, f: 0, v: NaN, M: NaN, real: false, inf: false };

		/* ---------------- 小工具 ---------------- */

		function el(tag, cls, txt) {
			var n = doc.createElement(tag);
			if (cls) n.className = cls;
			if (txt != null) n.textContent = txt;
			return n;
		}

		function num(v, d) {
			if (typeof v !== 'number' || !isFinite(v)) return '—';
			var s = v.toFixed(d);
			return s === '-0.0' || s === '-0.00' ? s.slice(1) : s;
		}

		function ln(g, x1, y1, x2, y2, color, width, dash) {
			oLine.color = color;
			oLine.width = width;
			oLine.dash = dash || null;
			D.line(g, x1, y1, x2, y2, oLine);
		}

		function lbl(g, text, x, y, color, size, align, baseline, mono, bg, pad) {
			oLabel.color = color;
			oLabel.size = size;
			oLabel.align = align || 'left';
			oLabel.baseline = baseline || 'middle';
			oLabel.mono = mono !== false;
			oLabel.bg = bg || null;
			oLabel.pad = pad == null ? 3 : pad;
			D.label(g, text, x, y, oLabel);
		}

		/* 在線段比例 frac 處畫一顆行進方向小箭頭（V 形 chevron） */
		function chevron(g, x1, y1, x2, y2, frac, color, head) {
			var dx = x2 - x1;
			var dy = y2 - y1;
			var len = Math.sqrt(dx * dx + dy * dy);
			if (len < head * 2.2) return;
			var ang = Math.atan2(dy, dx);
			var mx = x1 + dx * frac;
			var my = y1 + dy * frac;
			g.save();
			g.strokeStyle = color;
			g.lineWidth = 1.35;
			g.lineCap = 'round';
			g.lineJoin = 'round';
			g.setLineDash(NO_DASH);
			g.beginPath();
			g.moveTo(mx - Math.cos(ang - 0.5) * head, my - Math.sin(ang - 0.5) * head);
			g.lineTo(mx, my);
			g.lineTo(mx - Math.cos(ang + 0.5) * head, my - Math.sin(ang + 0.5) * head);
			g.stroke();
			g.restore();
		}

		/* 沿 (dx, dy) 走到畫布安全框邊的參數距離 */
		function reach(ox, oy, dx, dy, x0, y0, x1, y1) {
			var t = Infinity;
			var k;
			if (dx > 1e-9) { k = (x1 - ox) / dx; if (k < t) t = k; }
			else if (dx < -1e-9) { k = (x0 - ox) / dx; if (k < t) t = k; }
			if (dy > 1e-9) { k = (y1 - oy) / dy; if (k < t) t = k; }
			else if (dy < -1e-9) { k = (y0 - oy) / dy; if (k < t) t = k; }
			return t > 0 && isFinite(t) ? t : 0;
		}

		/* 畫真實透鏡剖面（凸透鏡雙凸 / 凹透鏡雙凹玻璃體＋高光邊） */
		function drawLensBody(g, lx, cy, lh, isConcave, fSize) {
			var yTop = cy - lh;
			var yBot = cy + lh;
			/* 焦距越短透鏡曲率越大、剖面略厚 */
			var tFactor = ctx.clamp(14 / Math.max(fSize, 4), 0.72, 1.42);
			g.save();
			g.setLineDash(NO_DASH);

			if (!isConcave) {
				var bulge = ctx.clamp(11 * tFactor, 8, 17);
				g.beginPath();
				g.moveTo(lx, yTop);
				g.quadraticCurveTo(lx + bulge * 1.45, cy, lx, yBot);
				g.quadraticCurveTo(lx - bulge * 1.45, cy, lx, yTop);
				g.closePath();
				g.fillStyle = COL_GLASS_FILL;
				g.fill();
				g.strokeStyle = COL_GLASS_EDGE;
				g.lineWidth = 1.4;
				g.stroke();

				/* 左側曲面玻璃高光條 */
				g.beginPath();
				g.moveTo(lx - bulge * 0.28, yTop + lh * 0.24);
				g.quadraticCurveTo(lx - bulge * 0.85, cy - lh * 0.14, lx - bulge * 0.45, cy + lh * 0.18);
				g.strokeStyle = COL_GLASS_HI;
				g.lineWidth = 2.0;
				g.lineCap = 'round';
				g.stroke();
			} else {
				var rimHalf = ctx.clamp(11.5 * tFactor, 9, 16);
				var waist = ctx.clamp(3.2 * tFactor, 2.5, 4.8);
				g.beginPath();
				g.moveTo(lx - rimHalf, yTop);
				g.lineTo(lx + rimHalf, yTop);
				g.quadraticCurveTo(lx + waist, cy, lx + rimHalf, yBot);
				g.lineTo(lx - rimHalf, yBot);
				g.quadraticCurveTo(lx - waist, cy, lx - rimHalf, yTop);
				g.closePath();
				g.fillStyle = COL_GLASS_FILL;
				g.fill();
				g.strokeStyle = COL_GLASS_EDGE;
				g.lineWidth = 1.4;
				g.stroke();

				/* 凹面左側高光 */
				g.beginPath();
				g.moveTo(lx - rimHalf * 0.62, yTop + lh * 0.22);
				g.quadraticCurveTo(lx - waist - 1.5, cy - lh * 0.12, lx - rimHalf * 0.52, cy + lh * 0.20);
				g.strokeStyle = COL_GLASS_HI;
				g.lineWidth = 1.8;
				g.lineCap = 'round';
				g.stroke();
			}

			/* 中央主平面虛線，清楚標出薄透鏡折射面 */
			g.strokeStyle = 'rgba(58, 114, 158, 0.36)';
			g.lineWidth = 1;
			g.setLineDash(DASH_PLANE);
			g.beginPath();
			g.moveTo(lx, yTop - 4);
			g.lineTo(lx, yBot + 4);
			g.stroke();
			g.restore();
		}

		/* 畫點燃蠟燭（baseY 在主軸上，dir = -1 朝上正立、+1 朝下倒立） */
		function drawCandle(g, x, baseY, heightPx, dir, virtualMode, isObject) {
			var h = Math.max(8, heightPx);
			var flameH = ctx.clamp(h * 0.36, 5, 22);
			var wickH = Math.max(2, h * 0.07);
			var bodyH = Math.max(3, h - flameH - wickH);
			var halfW = ctx.clamp(h * 0.13, 2.6, 8.5);
			var sway = (!ctx.reduced && !virtualMode) ? Math.sin(flickerT * 6.5 + (isObject ? 0 : 1.4)) * Math.min(1.4, flameH * 0.08) : 0;

			var bodyY0 = baseY;
			var bodyY1 = baseY + dir * bodyH;
			var wickY1 = bodyY1 + dir * wickH;
			var tipY = baseY + dir * h;
			var flameMidY = wickY1 + dir * flameH * 0.42;

			g.save();
			if (virtualMode) {
				g.globalAlpha = 0.56;
			}

			/* 蠟燭底座滑塊（物體時較顯眼，提示可拖動） */
			if (isObject) {
				var bw = Math.max(12, halfW * 2.2);
				g.fillStyle = COL_HOLDER;
				g.fillRect(x - bw * 0.5, baseY - 2, bw, 6);
				g.strokeStyle = C.ink;
				g.lineWidth = 1;
				g.setLineDash(NO_DASH);
				g.strokeRect(x - bw * 0.5, baseY - 2, bw, 6);
			}

			/* 蠟身 */
			var rectY = dir < 0 ? bodyY1 : bodyY0;
			g.fillStyle = virtualMode ? 'rgba(245, 238, 220, 0.75)' : COL_WAX;
			g.fillRect(x - halfW, rectY, halfW * 2, bodyH);
			if (!virtualMode) {
				g.fillStyle = COL_WAX_SHADE;
				g.fillRect(x + halfW * 0.15, rectY, halfW * 0.85, bodyH);
			}
			g.strokeStyle = virtualMode ? C.accent : COL_WAX_STROKE;
			g.lineWidth = virtualMode ? 1.1 : 1.05;
			g.setLineDash(virtualMode ? DASH_EXT : NO_DASH);
			g.strokeRect(x - halfW, rectY, halfW * 2, bodyH);

			/* 燭芯 */
			g.setLineDash(NO_DASH);
			g.strokeStyle = virtualMode ? C.accent : '#2f2923';
			g.lineWidth = 1.1;
			g.beginPath();
			g.moveTo(x, bodyY1);
			g.lineTo(x, wickY1);
			g.stroke();

			/* 外層橙紅火焰 */
			var fw = Math.max(2.4, halfW * 0.92);
			g.beginPath();
			g.moveTo(x, wickY1);
			g.quadraticCurveTo(x - fw, flameMidY, x + sway, tipY);
			g.quadraticCurveTo(x + fw, flameMidY, x, wickY1);
			g.closePath();
			g.fillStyle = COL_FLAME_OUT;
			g.fill();
			if (virtualMode) {
				g.strokeStyle = C.accent;
				g.lineWidth = 1;
				g.setLineDash(DASH_EXT);
				g.stroke();
			}

			/* 內層亮黃焰芯 */
			var iw = fw * 0.52;
			var inTipY = wickY1 + dir * flameH * 0.68;
			var inMidY = wickY1 + dir * flameH * 0.30;
			g.beginPath();
			g.moveTo(x, wickY1 + dir * 0.5);
			g.quadraticCurveTo(x - iw, inMidY, x + sway * 0.5, inTipY);
			g.quadraticCurveTo(x + iw, inMidY, x, wickY1 + dir * 0.5);
			g.closePath();
			g.fillStyle = COL_FLAME_IN;
			g.fill();

			g.restore();
		}

		/* ---------------- DOM ---------------- */

		var grid = el('div', 'dl-lab__grid');
		var stage = el('div', 'dl-lab__stage');
		var wrap = el('div', 'dl-lab__canvaswrap');
		canvas = el('canvas', 'dl-canvas dl-canvas--drag');
		canvas.setAttribute('aria-label', '薄透鏡成像光學台：拖動左側點燃蠟燭改變物距 u');
		var hint = el('p', 'dl-hint', '拖動左側蠟燭，改物距 u');
		wrap.appendChild(canvas);
		wrap.appendChild(hint);
		stage.appendChild(wrap);

		var panel = el('div', 'dl-lab__panel ry-panel');

		var gType = el('div', 'dl-panel__group');
		gType.appendChild(el('span', 'dl-panel__label', '透鏡與物體'));
		var seg = el('div', 'dl-seg');
		var btnConvex = el('button', 'dl-btn is-on', '凸透鏡');
		var btnConcave = el('button', 'dl-btn', '凹透鏡');
		btnConvex.type = 'button';
		btnConcave.type = 'button';
		btnConvex.setAttribute('aria-pressed', 'true');
		btnConcave.setAttribute('aria-pressed', 'false');
		seg.appendChild(btnConvex);
		seg.appendChild(btnConcave);
		gType.appendChild(seg);

		var fU = el('div', 'dl-field');
		fU.appendChild(el('span', 'dl-field__label', '物距 u'));
		var inU = el('input', 'dl-range');
		inU.type = 'range';
		inU.min = '2';
		inU.max = '60';
		inU.step = '0.1';
		inU.value = '30';
		inU.setAttribute('aria-label', '物距 u（厘米）');
		var outU = el('output', 'dl-field__val', '30.0 cm');
		fU.appendChild(inU);
		fU.appendChild(outU);
		gType.appendChild(fU);

		var gF = el('div', 'dl-panel__group');
		gF.appendChild(el('span', 'dl-panel__label', '焦距'));
		var fF = el('div', 'dl-field');
		fF.appendChild(el('span', 'dl-field__label', '焦距 |f|'));
		var inF = el('input', 'dl-range');
		inF.type = 'range';
		inF.min = '4';
		inF.max = '20';
		inF.step = '0.5';
		inF.value = '10';
		inF.setAttribute('aria-label', '焦距大小（厘米）');
		var outF = el('output', 'dl-field__val', '10.0 cm');
		fF.appendChild(inF);
		fF.appendChild(outF);
		gF.appendChild(fF);

		function cell(k, derived) {
			var c = el('span', 'dl-readout');
			var kk = el('span', 'dl-readout__k', k);
			var vv = el('span', derived ? 'dl-readout__v is-derived' : 'dl-readout__v', '—');
			c.appendChild(kk);
			c.appendChild(vv);
			return { root: c, k: kk, v: vv };
		}
		var rds = el('div', 'dl-readouts ry-rd');
		var rdU = cell('物距 u', false);
		var rdV = cell('像距 v', true);
		var rdF = cell('焦距 f', false);
		var rdM = cell('放大率 M', true);
		var rdK = cell('成像性質', false);
		rdK.root.classList.add('ry-wide');
		rds.appendChild(rdU.root);
		rds.appendChild(rdV.root);
		rds.appendChild(rdF.root);
		rds.appendChild(rdM.root);
		rds.appendChild(rdK.root);

		/* 即時公式（使用共用 .dl-live + ctx.katex） */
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

		var note = el('p', 'dl-note', '');

		panel.appendChild(gType);
		panel.appendChild(gF);
		panel.appendChild(rds);
		panel.appendChild(gLive);
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ---------------- 讀數與即時 KaTeX ---------------- */

		var NOTE = '三色主光線交點即為像的位置：紅（平行→過 F′）、藍（過光心 O）、青（過 F→平行）。DSE 慣例：實像 v > 0、虛像 v < 0、凹透鏡 f < 0。';
		var REDUCED = ' 已依系統設定暫停動態。';

		function syncUI() {
			var f = concave ? -fMag : fMag;
			var s = solveLens(uCm, f, st);
			var fTxt = (s.f < 0 ? '-' : '') + num(Math.abs(s.f), 1);

			outU.textContent = num(uCm, 1) + ' cm';
			outF.textContent = fTxt + ' cm';
			uTxt = 'u = ' + num(uCm, 1) + ' cm';
			vTxt = s.inf ? 'v → ∞' : 'v = ' + num(s.v, 1) + ' cm';
			mTxt = s.inf ? 'M → ∞' : 'M = ' + num(s.M, 2);

			rdU.v.textContent = num(uCm, 1) + ' cm';
			rdF.v.textContent = fTxt + ' cm';
			rdM.v.textContent = s.inf ? '∞' : num(s.M, 2);
			rdM.v.classList.toggle('ry-mute', s.inf);

			if (s.inf) {
				rdV.v.textContent = '∞';
				rdV.v.classList.add('ry-mute');
				rdK.v.textContent = '成像於無窮遠（平行光束）';
				rdK.v.classList.add('ry-acc');
			} else {
				rdV.v.textContent = num(s.v, 1) + ' cm';
				rdV.v.classList.remove('ry-mute');
				var kind = s.v > 0 ? '實像 · 倒立' : '虛像 · 正立';
				if (s.M > 1.001) kind += ' · 放大';
				else if (s.M < 0.999) kind += ' · 縮小';
				else kind += ' · 等大';
				rdK.v.textContent = kind;
				rdK.v.classList.toggle('ry-acc', s.v < 0);
			}

			if (s.inf) {
				ctx.katex(tex1, '\\frac{1}{u} + \\frac{1}{v} = \\frac{1}{f} \\;\\Rightarrow\\; \\frac{1}{' + num(uCm, 1) + '} + 0 = \\frac{1}{' + fTxt + '}', false);
				sub1.textContent = '物在焦點（u = f）：出射光互相平行，不交於有限處';
				ctx.katex(tex2, 'M = \\left|\\frac{v}{u}\\right| \\to \\infty', false);
				sub2.textContent = '像在無窮遠，無法以屏幕接收';
			} else {
				var vStr = num(s.v, 1);
				var vTerm = s.v < 0 ? ' - \\frac{1}{' + num(Math.abs(s.v), 1) + '}' : ' + \\frac{1}{' + vStr + '}';
				ctx.katex(tex1, '\\frac{1}{u} + \\frac{1}{v} = \\frac{1}{f} \\;\\Rightarrow\\; \\frac{1}{' + num(uCm, 1) + '}' + vTerm + ' = \\frac{1}{' + fTxt + '}', false);
				sub1.textContent = s.v > 0
					? 'v = +' + vStr + ' cm（正值：像在透鏡右側，為實像）'
					: 'v = ' + vStr + ' cm（負值：像與物同側，為虛像）';
				ctx.katex(tex2, 'M = \\left|\\frac{v}{u}\\right| = \\frac{' + num(Math.abs(s.v), 1) + '}{' + num(uCm, 1) + '} = ' + num(s.M, 2), false);
				sub2.textContent = s.M > 1.001 ? 'M > 1：放大像' : s.M < 0.999 ? 'M < 1：縮小像' : 'M = 1：等大像（u = 2f）';
			}

			note.textContent = NOTE + (ctx.reduced ? REDUCED : '');
		}

		/* ---------------- 繪圖 ---------------- */

		function tick(g, cy, left, right, x, text, strong) {
			if (x < left + 8 || x > right - 8) return;
			ln(g, x, cy - 5, x, cy + 5, strong ? C.inkDim : C.inkFaint, strong ? 1.2 : 1, null);
			if (text) lbl(g, text, x, cy + 16, strong ? C.inkDim : C.inkFaint, 10, 'center', 'middle', true, C.paper0, 2);
		}

		function draw() {
			var g = view.ctx2d;
			var W = view.w;
			var H = view.h;
			if (!g || W < 40 || H < 40) return;

			var f = concave ? -fMag : fMag;
			var s = solveLens(uCm, f, st);
			var m = Math.max(10, Math.min(W, H) * 0.045);
			var cy = Math.round(H * 0.50);
			var left = m;
			var right = W - m;
			var top = m + 12;
			var bot = H - m;
			var lx = Math.round(W * 0.50);
			var head = Math.max(5.5, Math.min(7.5, W * 0.012));

			sPx = Math.max(1.2, (lx - left - 6) / AXIS_CM);
			lxPx = lx;

			g.fillStyle = C.paper0;
			g.fillRect(0, 0, W, H);

			/* 光學台底座軌道條（淡淡鋪在主軸下方） */
			var railY = cy + 3;
			g.fillStyle = COL_RAIL;
			g.fillRect(left, railY, right - left, 4);

			/* 光學主軸 */
			ln(g, left, cy + 0.5, right, cy + 0.5, C.lineStrong, 1.1, null);

			/* 焦距刻度：2F、F、O、F′、2F′ */
			var fPx = Math.abs(f) * sPx;
			var xF = lx - f * sPx;
			var xFp = lx + f * sPx;
			var x2F = lx - 2 * f * sPx;
			var x2Fp = lx + 2 * f * sPx;

			/* 先畫光學尺小刻度（每 5 cm 一細紋） */
			g.save();
			g.strokeStyle = C.line;
			g.lineWidth = 1;
			g.beginPath();
			var cmStep = 10;
			var kcm;
			for (kcm = -60; kcm <= 60; kcm += cmStep) {
				if (kcm === 0) continue;
				var tx = lx + kcm * sPx;
				if (tx <= left + 4 || tx >= right - 4) continue;
				g.moveTo(tx, cy + 3);
				g.lineTo(tx, cy + 7);
			}
			g.stroke();
			g.restore();

			tick(g, cy, left, right, xF, 'F', true);
			tick(g, cy, left, right, xFp, 'F\u2032', true);
			if (fPx > 24) {
				tick(g, cy, left, right, x2F, '2F', false);
				tick(g, cy, left, right, x2Fp, '2F\u2032', false);
			}

			var objH = ctx.clamp(H * 0.16, 28, 52);
			var ox = lx - uCm * sPx;
			var oy = cy - objH;
			var ix = lx + s.v * sPx;
			var iy = isFinite(s.v) ? cy + (s.v > 0 ? objH * s.M : -objH * s.M) : NaN;

			/* 透鏡剖面 */
			var lh = ctx.clamp(H * 0.41, 74, 165);
			drawLensBody(g, lx, cy, lh, concave, fMag);

			/* 光心 O 標籤（略移至透鏡右下側避免與主軸、焦點重疊） */
			lbl(g, 'O', lx + 10, cy + 16, COL_GLASS_EDGE, 10, 'left', 'middle', true, C.paper0, 2);

			/* 計算三條主光線 */
			var i;
			for (i = 0; i < 3; i++) { R[i].on = false; R[i].hasExt = false; }

			/* 光線 1（紅）：平行主軸 → 折射後過 F′（凹透鏡則似由 F′ 發散） */
			var d1x = Math.abs(f) * sPx;
			var d1y = f > 0 ? objH : -objH;
			var n1 = Math.sqrt(d1x * d1x + d1y * d1y) || 1;
			d1x /= n1; d1y /= n1;
			var t1 = reach(lx, oy, d1x, d1y, left, top, right, bot);
			R[0].on = true;
			R[0].ax = ox; R[0].ay = oy;
			R[0].bx = lx; R[0].by = oy;
			R[0].ex = lx + d1x * t1; R[0].ey = oy + d1y * t1;
			if (s.v < 0) {
				var te1 = reach(lx, oy, -d1x, -d1y, left, top, lx, bot);
				R[0].gx = lx - d1x * te1; R[0].gy = oy - d1y * te1;
				R[0].hasExt = true;
			}

			/* 光線 2（藍）：過光心 O，直線不偏折 */
			var d2x = lx - ox;
			var d2y = cy - oy;
			var n2 = Math.sqrt(d2x * d2x + d2y * d2y) || 1;
			d2x /= n2; d2y /= n2;
			var t2 = reach(lx, cy, d2x, d2y, left, top, right, bot);
			R[1].on = true;
			R[1].ax = ox; R[1].ay = oy;
			R[1].bx = lx; R[1].by = cy;
			R[1].ex = lx + d2x * t2; R[1].ey = cy + d2y * t2;
			/* 凸透鏡 u < f 成放大虛像在物體後方：將光線 2 反向延長過物頂直指虛像頂點 */
			if (s.v < 0 && !concave) {
				var te2 = reach(ox, oy, -d2x, -d2y, left, top, lx, bot);
				R[1].gx = ox - d2x * te2; R[1].gy = oy - d2y * te2;
				R[1].hasExt = true;
			}

			/* 光線 3（青）：過物方焦點 F → 折射後平行主軸（u = f 時跳過） */
			var den = ox - xF;
			if (!s.inf && Math.abs(den) > 1.2) {
				var y3 = cy + ((oy - cy) / den) * (lx - xF);
				if (y3 > cy - lh + 2 && y3 < cy + lh - 2) {
					R[2].on = true;
					R[2].ax = ox; R[2].ay = oy;
					R[2].bx = lx; R[2].by = y3;
					R[2].ex = right; R[2].ey = y3;
					if (s.v < 0) {
						R[2].gx = left; R[2].gy = y3;
						R[2].hasExt = true;
					}
				}
			}

			/* 虛像反向延長線（先畫在底層，採對應光線色虛線） */
			if (s.v < 0) {
				g.save();
				g.globalAlpha = 0.62;
				for (i = 0; i < 3; i++) {
					if (!R[i].on || !R[i].hasExt) continue;
					var extStartX = (i === 1 && !concave) ? R[i].ax : R[i].bx;
					var extStartY = (i === 1 && !concave) ? R[i].ay : R[i].by;
					/* 若虛像頂點在畫布內：凹透鏡光線 1 延長至焦點 F′（途中穿過虛像頂點），其餘收束至虛像頂點 */
					var gxEnd = R[i].gx;
					var gyEnd = R[i].gy;
					if (i === 0 && concave && xFp > left && xFp < lx) {
						gxEnd = xFp;
						gyEnd = cy;
					} else if (isFinite(ix) && isFinite(iy) && ix > left && ix < lx && iy > top && iy < bot) {
						gxEnd = ix;
						gyEnd = iy;
					}
					ln(g, extStartX, extStartY, gxEnd, gyEnd, R[i].col, 1.15, DASH_EXT);
				}
				g.restore();
			}

			/* 繪製三條主光線與雙段方向箭頭 */
			for (i = 0; i < 3; i++) {
				if (!R[i].on) continue;
				ln(g, R[i].ax, R[i].ay, R[i].bx, R[i].by, R[i].col, 1.35, null);
				chevron(g, R[i].ax, R[i].ay, R[i].bx, R[i].by, 0.52, R[i].col, head * 0.85);
				ln(g, R[i].bx, R[i].by, R[i].ex, R[i].ey, R[i].col, 1.35, null);
				chevron(g, R[i].bx, R[i].by, R[i].ex, R[i].ey, 0.48, R[i].col, head * 0.85);
			}

			/* 繪製像（實像倒立蠟燭 / 虛像半透明虛線正立蠟燭） */
			var onCanvas = isFinite(s.v) && ix > left + 6 && ix < right - 6;
			var maxLen = s.v > 0 ? Math.max(16, bot - 34 - cy) : Math.max(16, cy - top - 8);
			var imgLen = isFinite(s.v) ? objH * s.M : 0;
			var clamped = false;
			if (onCanvas) {
				if (imgLen > maxLen) { imgLen = maxLen; clamped = true; }
				var dir = s.v > 0 ? 1 : -1;
				drawCandle(g, ix, cy, imgLen, dir, s.v < 0, false);

				var tipY = cy + dir * imgLen;
				var imgLbl = s.v > 0 ? '實像' : '虛像';
				var lxOff = ix > right - 44 ? -12 : 11;
				var lAlign = lxOff > 0 ? 'left' : 'right';
				lbl(g, imgLbl, ix + lxOff, tipY + (s.v > 0 ? 4 : -4), C.accent, 10, lAlign, 'middle', false, C.paper0, 2);
				if (clamped) {
					lbl(g, mTxt, ix + lxOff, cy + (s.v > 0 ? -12 : 12), C.accent, 9.5, lAlign, 'middle', true, C.paper0, 2);
				}
			}

			/* 繪製左側可拖動點燃蠟燭（畫在像與光線之上，方便識別與抓取） */
			drawCandle(g, ox, cy, objH, -1, false, true);
			lbl(g, '蠟燭', ox, oy - 11, C.inkDim, 10, 'center', 'middle', false, C.paper0, 2);

			/* 焦點標記圓點（在主軸上清晰可見） */
			oDot.stroke = false;
			if (xF > left + 4 && xF < right - 4) {
				oDot.color = C.inkDim; oDot.fill = C.inkDim;
				D.dot(g, xF, cy, 2.4, oDot);
			}
			if (xFp > left + 4 && xFp < right - 4) {
				oDot.color = C.inkDim; oDot.fill = C.inkDim;
				D.dot(g, xFp, cy, 2.4, oDot);
			}

			/* 頂部光線色系圖例（左）與無窮遠／畫布外狀態（右） */
			var legY = m + 1;
			if (W >= 360) {
				ln(g, left, legY, left + 12, legY, COL_RAY1, 1.5, null);
				lbl(g, '平行→F\u2032', left + 15, legY, COL_RAY1, 9.5, 'left', 'middle', true, null, 1);
				ln(g, left + 68, legY, left + 80, legY, COL_RAY2, 1.5, null);
				lbl(g, '過光心O', left + 83, legY, COL_RAY2, 9.5, 'left', 'middle', true, null, 1);
				ln(g, left + 136, legY, left + 148, legY, COL_RAY3, 1.5, null);
				lbl(g, '過F→平行', left + 151, legY, COL_RAY3, 9.5, 'left', 'middle', true, null, 1);
			}

			var status = '';
			if (s.inf) status = '成像於無窮遠（平行出射光束）';
			else if (!onCanvas) status = s.v > 0 ? '實像在畫布右側外' : '虛像在畫布左側外';
			if (status) {
				lbl(g, status, right - 2, legY, C.accent, 10, 'right', 'middle', false, C.paper0, 3);
			}

			/* 底部 u / v 標尺（自動錯層絕不重疊） */
			var cxU = (ox + lx) * 0.5;
			var cxV = (lx + ix) * 0.5;
			var showU = lx - ox > 14;
			var showV = onCanvas && Math.abs(ix - lx) > 14;
			var sameSide = s.v < 0;
			var clash = showU && showV && (sameSide || Math.abs(cxU - cxV) < (uTxt.length + vTxt.length) * 3.2 + 12);
			var dyU = bot - 16;
			var dyV = clash ? dyU - 20 : dyU;

			if (showU) {
				ln(g, ox, dyU, lx, dyU, C.inkDim, 1, null);
				ln(g, ox, dyU - 4, ox, dyU + 4, C.inkDim, 1, null);
				ln(g, lx, dyU - 4, lx, dyU + 4, C.inkDim, 1, null);
				lbl(g, uTxt, cxU, dyU - 9, C.inkDim, 10, 'center', 'middle', true, C.paper0, 2);
			}
			if (showV) {
				ln(g, lx, dyV, ix, dyV, C.accent, 1, null);
				ln(g, lx, dyV - 4, lx, dyV + 4, C.accent, 1, null);
				ln(g, ix, dyV - 4, ix, dyV + 4, C.accent, 1, null);
				lbl(g, vTxt, cxV, dyV - 9, C.accent, 10, 'center', 'middle', true, C.paper0, 2);
			}

			/* 光脈衝（三條各用本色，錯開相位） */
			if (!ctx.reduced) {
				oDot.stroke = false;
				for (i = 0; i < 3; i++) {
					if (!R[i].on) continue;
					var tt = (phase + i * 0.21) % 1;
					var px;
					var py;
					if (tt < 0.45) {
						var k0 = tt / 0.45;
						px = R[i].ax + (R[i].bx - R[i].ax) * k0;
						py = R[i].ay + (R[i].by - R[i].ay) * k0;
					} else {
						var k1 = (tt - 0.45) / 0.55;
						px = R[i].bx + (R[i].ex - R[i].bx) * k1;
						py = R[i].by + (R[i].ey - R[i].by) * k1;
					}
					oDot.color = R[i].col;
					oDot.fill = R[i].col;
					D.dot(g, px, py, 2.5, oDot);
				}
			}
		}

		/* ---------------- 互動 ---------------- */

		function setU(v) {
			if (!isFinite(v)) return;
			var n = Math.round(ctx.clamp(v, 2, 60) * 10) / 10;
			if (n === uCm) return;
			uCm = n;
			inU.value = String(n);
			syncUI();
			draw();
		}

		function uFromPointer(e) {
			var r = canvas.getBoundingClientRect();
			var lx = lxPx || (view.w || r.width) * 0.50;
			return (lx - (e.clientX - r.left)) / sPx;
		}

		canvas.addEventListener('pointerdown', function (e) {
			dragging = true;
			try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 舊指標無捕獲支援 */ }
			e.preventDefault();
			setU(uFromPointer(e));
		});

		canvas.addEventListener('pointermove', function (e) {
			if (!dragging) return;
			e.preventDefault();
			setU(uFromPointer(e));
		});

		function endDrag(e) {
			if (!dragging) return;
			dragging = false;
			if (canvas.hasPointerCapture && canvas.hasPointerCapture(e.pointerId)) {
				canvas.releasePointerCapture(e.pointerId);
			}
		}
		canvas.addEventListener('pointerup', endDrag);
		canvas.addEventListener('pointercancel', endDrag);

		inU.addEventListener('input', function () {
			setU(parseFloat(inU.value));
		});

		inF.addEventListener('input', function () {
			var v = parseFloat(inF.value);
			if (!isFinite(v)) return;
			fMag = ctx.clamp(v, 4, 20);
			inF.value = String(fMag);
			syncUI();
			draw();
		});

		function setType(nextConcave) {
			concave = nextConcave;
			btnConvex.classList.toggle('is-on', !concave);
			btnConcave.classList.toggle('is-on', concave);
			btnConvex.setAttribute('aria-pressed', concave ? 'false' : 'true');
			btnConcave.setAttribute('aria-pressed', concave ? 'true' : 'false');
			hint.textContent = concave
				? '凹透鏡：拖動蠟燭，觀察正立縮小虛像'
				: '拖動左側蠟燭，改物距 u';
			syncUI();
			draw();
		}

		btnConvex.addEventListener('click', function () { setType(false); });
		btnConcave.addEventListener('click', function () { setType(true); });

		var offResize = ctx.onResize(draw);

		/* ---------------- 物理自檢 ---------------- */
		(function selfCheck() {
			var c1 = solveLens(30, 10);
			var c2 = solveLens(6, 10);
			var c3 = solveLens(20, -10);
			var err = 0;
			err = Math.max(err, Math.abs(c1.v - 15), Math.abs(c1.M - 0.5));
			err = Math.max(err, Math.abs(c2.v - (-15)), Math.abs(c2.M - 2.5));
			err = Math.max(err, Math.abs(c3.v - (-20 / 3)), Math.abs(c3.M - (1 / 3)));
			err = Math.max(err, Math.abs((1 / 30 + 1 / c1.v) - 1 / 10));
			err = Math.max(err, Math.abs((1 / 6 + 1 / c2.v) - 1 / 10));
			err = Math.max(err, Math.abs((1 / 20 + 1 / c3.v) - 1 / (-10)));
			mount.setAttribute('data-ln-check', err < 1e-9 ? 'ok' : 'err ' + err.toExponential(2));
		})();

		syncUI();
		draw();

		if (!ctx.reduced) {
			ctx.raf(function (dt) {
				phase = (phase + dt / PULSE) % 1;
				flickerT += dt;
				draw();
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
