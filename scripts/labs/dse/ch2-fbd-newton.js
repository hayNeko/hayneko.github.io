/**
 * ch2-fbd-newton.js — 受力圖與 F = ma (DSE 物理 · II.b · 實驗 03)
 *
 * 為什麼一定要先畫隔離體圖: 「合力」不是某一個推力, 而是把所有力搬到同一個原點
 * 之後的向量和。畫面上各支力向量以不同色碼區分、外面再框一個隔離體虛線框,
 * 學生才會一眼看見 N 與 W 抵消、F 的垂直分量如何壓小 N, 而 f 由 N 決定。
 *
 * 兩個模式共用 m 與 μ: 斜面模式沒有施力 F, a 只剩 g(sinφ − μcosφ),
 * 這正是同一條 F = ma 的另一個投影。
 */
(function () {
	'use strict';

	var G = 9.81;
	var RAD = Math.PI / 180;
	var DASH_COMP = [4, 3];
	var DASH_PROJ = [3, 3];
	var DASH_BOX = [5, 4];

	/* 彩色力向量色票: 與紙墨色系協調, 各力一眼可辨 */
	var COL_W = '#2b4c6f';       /* 重力 W: 普魯士藍 */
	var COL_N = '#2d6a4f';       /* 正向力 N: 深松綠 */
	var COL_FR = '#b5651d';      /* 摩擦力 f: 暖赭色 */
	var COL_COMP = '#8c4b52';    /* 施力分量: 淡勃艮第 */
	var COL_WCOMP = '#5b728a';   /* 重力分量 mg cosφ */
	var COL_ACC = '#9e2a2b';     /* 加速度 a: 深朱紅 */

	function solveFBD(mode, m, F, th, mu, phi, out) {
		var s = out || {};
		var W = m * G;
		s.W = W;
		if (mode === 'flat') {
			var sn = Math.sin(th * RAD);
			var cs = Math.cos(th * RAD);
			s.Fsin = F * sn;
			s.Fcos = F * cs;
			s.lift = s.Fsin >= W - 1e-9;
			s.N = s.lift ? 0 : Math.max(0, W - s.Fsin);
			s.fmax = s.lift ? 0 : mu * s.N;
			s.drive = 0;
			s.Fx = s.Fcos;
		} else {
			var p = phi * RAD;
			s.Fsin = 0;
			s.Fcos = 0;
			s.lift = false;
			s.N = W * Math.cos(p);
			s.fmax = mu * s.N;
			s.drive = W * Math.sin(p);
			s.Fx = s.drive;
		}
		s.moving = s.Fx > s.fmax + 1e-9;
		s.still = !s.moving;
		s.f = s.moving ? s.fmax : s.Fx;
		s.Fnet = s.moving ? s.Fx - s.fmax : 0;
		s.a = s.moving ? s.Fnet / m : 0;
		return s;
	}

	window.DSELab.define('fbd-newton', function (mount, ctx) {
		var C = ctx.colors;
		var D = window.DSEDraw;
		var doc = document;

		/* ---------------- 狀態 ---------------- */

		var mode = 'flat';       /* flat | incline */
		var m = 2;               /* kg */
		var F = 10;              /* N */
		var th = 0;              /* 施力角 度 */
		var mu = 0.3;            /* 摩擦係數 */
		var phi = 30;            /* 斜面角 度 */
		var phase = 0;
		var dragging = false;

		var view = null;
		var canvas = null;

		/* 每幀重算, 拖曳時要把指標位置換回 (F, θ) */
		var geo = { cx: 0, cy: 0, k: 1, mode: 'flat', bx: 0, by: 0 };

		var oLine = { color: '', width: 1, dash: null };
		var oArrow = { color: '', width: 1.4, head: 7, dash: null };
		var oLabel = { color: '', size: 10, align: 'left', baseline: 'middle', mono: true, bg: null, pad: 3 };
		var oHandle = { color: '', fill: '', size: 9, width: 1.2 };
		var oDot = { color: '', fill: '', stroke: false, width: 1 };
		var oArc = { color: '', width: 1, dash: null, ccw: false };

		/* ---------------- 小工具 ---------------- */

		function el(tag, cls, txt) {
			var n = doc.createElement(tag);
			if (cls) n.className = cls;
			if (txt != null) n.textContent = txt;
			return n;
		}

		function num(v, d) {
			if (typeof v !== 'number' || !isFinite(v)) return '—';
			if (Math.abs(v) < 5e-4) v = 0;
			return v.toFixed(d);
		}

		function liveTex(node, src, display) {
			if (!node) return;
			if (ctx.katex) {
				ctx.katex(node, src, !!display);
				return;
			}
			if (window.katex) {
				try {
					window.katex.render(src, node, { throwOnError: false, displayMode: !!display });
					return;
				} catch (e) {}
			}
			node.textContent = src;
		}

		function ln(g, x1, y1, x2, y2, color, width, dash) {
			oLine.color = color;
			oLine.width = width;
			oLine.dash = dash || null;
			D.line(g, x1, y1, x2, y2, oLine);
		}

		function arw(g, x1, y1, x2, y2, color, width, head, dash) {
			oArrow.color = color;
			oArrow.width = width;
			oArrow.head = head;
			oArrow.dash = dash || null;
			D.arrow(g, x1, y1, x2, y2, oArrow);
		}

		function lbl(g, text, x, y, color, size, align, baseline, bg) {
			oLabel.color = color;
			oLabel.size = size;
			oLabel.align = align || 'left';
			oLabel.baseline = baseline || 'middle';
			oLabel.bg = bg || null;
			oLabel.pad = bg ? 3 : 2;
			D.label(g, text, x, y, oLabel);
		}

		function dot(g, x, y, r, color) {
			oDot.color = color;
			oDot.fill = color;
			oDot.stroke = false;
			oDot.width = 1;
			D.dot(g, x, y, r, oDot);
		}

		/* ---------------- 物理 ---------------- */

		var st = {
			W: 0, N: 0, f: 0, fmax: 0, Fx: 0, Fnet: 0, a: 0,
			lift: false, still: false, moving: false, Fsin: 0, Fcos: 0, drive: 0
		};

		function compute() {
			return solveFBD(mode, m, F, th, mu, phi, st);
		}

		/* ---------------- DOM ---------------- */

		var grid = el('div', 'dl-lab__grid');
		var stage = el('div', 'dl-lab__stage');
		var wrap = el('div', 'dl-lab__canvaswrap');
		canvas = el('canvas', 'dl-canvas dl-canvas--drag');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '受力圖與牛頓第二定律實驗：顯示重力 W、正向力 N、摩擦力 f、外力 F 及分量與加速度方向');
		var hint = el('p', 'dl-hint', '拖動 F 箭頭的尖端：同時改大小與角度');
		wrap.appendChild(canvas);
		wrap.appendChild(hint);
		stage.appendChild(wrap);

		var panel = el('div', 'dl-lab__panel');

		var gMode = el('div', 'dl-panel__group');
		gMode.appendChild(el('span', 'dl-panel__label', '模式'));
		var seg = el('div', 'dl-seg');
		var btnFlat = el('button', 'dl-btn is-on', '水平面');
		var btnInc = el('button', 'dl-btn', '斜面');
		btnFlat.type = 'button';
		btnInc.type = 'button';
		btnFlat.setAttribute('aria-pressed', 'true');
		btnInc.setAttribute('aria-pressed', 'false');
		seg.appendChild(btnFlat);
		seg.appendChild(btnInc);
		gMode.appendChild(seg);

		function field(labelTxt, ariaTxt, min, max, step, val) {
			var f = el('div', 'dl-field');
			f.appendChild(el('span', 'dl-field__label', labelTxt));
			var inp = el('input', 'dl-range');
			inp.type = 'range';
			inp.min = String(min);
			inp.max = String(max);
			inp.step = String(step);
			inp.value = String(val);
			inp.setAttribute('aria-label', ariaTxt);
			var out = el('output', 'dl-field__val', '');
			f.appendChild(inp);
			f.appendChild(out);
			return { root: f, inp: inp, out: out };
		}

		var gObj = el('div', 'dl-panel__group');
		gObj.appendChild(el('span', 'dl-panel__label', '物體與摩擦'));
		var fM = field('質量 m', '質量（公斤）', 1, 10, 0.1, m);
		var fMu = field('摩擦係數 μ', '摩擦係數', 0, 0.8, 0.01, mu);
		gObj.appendChild(fM.root);
		gObj.appendChild(fMu.root);

		var gPush = el('div', 'dl-panel__group');
		gPush.appendChild(el('span', 'dl-panel__label', '施力'));
		var fF = field('施力 F', '施力（牛頓）', 0, 60, 0.5, F);
		var fTh = field('角度 θ', '施力與水平面的夾角（度）', 0, 80, 5, th);
		gPush.appendChild(fF.root);
		gPush.appendChild(fTh.root);

		var gInc = el('div', 'dl-panel__group kn-off');
		gInc.appendChild(el('span', 'dl-panel__label', '斜面'));
		var fPhi = field('傾角 φ', '斜面傾角（度）', 0, 35, 1, phi);
		gInc.appendChild(fPhi.root);

		function cell(k, derived) {
			var c = el('span', 'dl-readout');
			var kk = el('span', 'dl-readout__k', k);
			var vv = el('span', 'dl-readout__v' + (derived ? ' is-derived' : ''), '—');
			c.appendChild(kk);
			c.appendChild(vv);
			return { root: c, k: kk, v: vv };
		}

		var rds = el('div', 'dl-readouts kn-rd');
		var rdW = cell('W', false);
		var rdN = cell('N', false);
		var rdF = cell('f', false);
		var rdNet = cell('F_net', true);
		var rdA = cell('a', true);
		rdA.root.classList.add('kn-wide');
		rds.appendChild(rdW.root);
		rds.appendChild(rdN.root);
		rds.appendChild(rdF.root);
		rds.appendChild(rdNet.root);
		rds.appendChild(rdA.root);

		var gLive = el('div', 'dl-panel__group');
		gLive.appendChild(el('span', 'dl-panel__label', '即時公式'));
		var liveBox = el('div', 'dl-live');
		var row1 = el('div', 'dl-live__row');
		var tex1 = el('span', 'dl-live__tex', '');
		row1.appendChild(tex1);
		var row2 = el('div', 'dl-live__row');
		var tex2 = el('span', 'dl-live__tex', '');
		var subLive = el('p', 'dl-live__sub', '');
		row2.appendChild(tex2);
		row2.appendChild(subLive);
		liveBox.appendChild(row1);
		liveBox.appendChild(row2);
		gLive.appendChild(liveBox);

		var note = el('p', 'dl-note', '');

		panel.appendChild(gMode);
		panel.appendChild(gObj);
		panel.appendChild(gPush);
		panel.appendChild(gInc);
		panel.appendChild(rds);
		panel.appendChild(gLive);
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ---------------- 讀數 ---------------- */

		var REDUCED = ' 已依系統設定暫停動態。';

		function syncUI() {
			var s = compute();
			fM.out.textContent = num(m, 1) + ' kg';
			fMu.out.textContent = num(mu, 2);
			fF.out.textContent = num(F, 1) + ' N';
			fTh.out.textContent = num(th, 0) + '°';
			fPhi.out.textContent = num(phi, 0) + '°';

			rdW.v.textContent = num(s.W, 2) + ' N';
			rdN.v.textContent = num(s.N, 2) + ' N';
			rdF.v.textContent = num(s.f, 2) + ' N';
			rdNet.v.textContent = num(s.Fnet, 2) + ' N';
			rdA.v.textContent = (s.still ? '0.00' : num(s.a, 2)) + ' m/s²';
			rdA.v.classList.toggle('is-derived', !s.still);
			rdNet.v.classList.toggle('is-derived', !s.still);
			rdN.v.classList.toggle('kn-mute', s.lift);

			var t1, t2, sub;
			if (mode === 'flat') {
				if (s.lift) {
					t1 = 'F\\sin\\theta = ' + num(s.Fsin, 2) + ' \\ge mg = ' + num(s.W, 2) + '\\Rightarrow N = 0,\\ f = 0';
					t2 = 'F_{\\text{net}} = F\\cos\\theta = ' + num(s.Fnet, 2) + '\\ \\mathrm{N},\\quad a = \\dfrac{F_{\\text{net}}}{m} = ' + num(s.a, 2) + '\\ \\mathrm{m\\,s^{-2}}';
					sub = '向上拉力已超過重力：物體離地，接觸面正向力與摩擦力均為零';
				} else if (s.still) {
					t1 = 'N = mg - F\\sin\\theta = ' + num(s.N, 2) + '\\ \\mathrm{N},\\quad f = ' + num(s.f, 2) + '\\ \\mathrm{N}';
					t2 = 'F_{\\text{net}} = F\\cos\\theta - f = 0\\ \\mathrm{N},\\quad a = 0\\ \\mathrm{m\\,s^{-2}}';
					sub = 'F cosθ = ' + num(s.Fx, 2) + ' N ≤ μN = ' + num(s.fmax, 2) + ' N：靜摩擦足以抵消，物體靜止';
				} else {
					t1 = 'N = mg - F\\sin\\theta = ' + num(s.N, 2) + '\\ \\mathrm{N},\\quad f = \\mu N = ' + num(s.f, 2) + '\\ \\mathrm{N}';
					t2 = 'F_{\\text{net}} = ' + num(s.Fx, 2) + ' - ' + num(s.f, 2) + ' = ' + num(s.Fnet, 2) + '\\ \\mathrm{N},\\quad a = ' + num(s.a, 2) + '\\ \\mathrm{m\\,s^{-2}}';
					sub = '拉力水平分量大於最大靜摩擦：向右加速';
				}
			} else {
				t1 = 'N = mg\\cos\\phi = ' + num(s.N, 2) + '\\ \\mathrm{N},\\quad f = ' + num(s.f, 2) + '\\ \\mathrm{N}';
				if (s.still) {
					t2 = 'F_{\\text{net}} = mg\\sin\\phi - f = 0\\ \\mathrm{N},\\quad a = 0\\ \\mathrm{m\\,s^{-2}}';
					sub = 'mg sinφ = ' + num(s.drive, 2) + ' N ≤ μN = ' + num(s.fmax, 2) + ' N：靜止於斜面';
				} else {
					t2 = 'F_{\\text{net}} = ' + num(s.Fnet, 2) + '\\ \\mathrm{N},\\quad a = g(\\sin\\phi - \\mu\\cos\\phi) = ' + num(s.a, 2) + '\\ \\mathrm{m\\,s^{-2}}';
					sub = '沿斜面向下加速，驅動分量 mg sinφ = ' + num(s.drive, 2) + ' N';
				}
			}
			liveTex(tex1, t1, false);
			liveTex(tex2, t2, false);
			subLive.textContent = sub;

			var msg;
			if (mode === 'flat') {
				msg = s.lift
					? 'F sinθ ≥ mg：物體離地，N = 0，摩擦力也跟著消失；讀數 a 是水平分量 F cosθ/m。'
					: (s.still ? '靜摩擦足以抵消（未起動）：F cosθ 沒有超過 μN，摩擦力只出到這麼多。'
						: '合力 = F cosθ − f，方向向右。');
				msg += ' 正向力不一定等於 mg：F 的垂直分量會把它壓小。';
			} else {
				msg = s.still ? 'μ 夠大，物體靜止在斜面上（a = 0）。' : '下滑的驅動力是 mg sinφ，不是 mg。';
				msg += ' 斜面沒有施力 F。';
			}
			note.textContent = msg + (ctx.reduced ? REDUCED : '');
		}

		/* ---------------- 繪圖 ---------------- */

		function hatch(g, x1, x2, y, color) {
			var x;
			for (x = x1; x < x2; x += 9) {
				ln(g, x, y, x - 6, y + 6, color, 1, null);
			}
		}

		/* 木箱: 以 (cx, cy) 為中心, 邊長 b */
		function crate(g, cx, cy, b) {
			var half = b / 2;
			var grad = g.createLinearGradient(cx - half, cy - half, cx + half, cy + half);
			grad.addColorStop(0, '#d7b484');
			grad.addColorStop(1, '#ba905e');
			g.fillStyle = grad;
			g.fillRect(cx - half, cy - half, b, b);
			g.strokeStyle = 'rgba(60, 40, 20, 0.78)';
			g.lineWidth = 1.1;
			g.strokeRect(Math.round(cx - half) + 0.5, Math.round(cy - half) + 0.5, Math.round(b), Math.round(b));
			/* 木板紋與斜撐 */
			ln(g, cx - half, cy - half + b * 0.28, cx + half, cy - half + b * 0.28, 'rgba(60, 40, 20, 0.28)', 1, null);
			ln(g, cx - half, cy - half + b * 0.72, cx + half, cy - half + b * 0.72, 'rgba(60, 40, 20, 0.28)', 1, null);
			ln(g, cx - half + 2, cy - half + 2, cx + half - 2, cy + half - 2, 'rgba(60, 40, 20, 0.14)', 1, null);
		}

		function lnRect(g, x1, y1, x2, y2, color, dash) {
			ln(g, x1, y1, x2, y1, color, 1, dash);
			ln(g, x2, y1, x2, y2, color, 1, dash);
			ln(g, x2, y2, x1, y2, color, 1, dash);
			ln(g, x1, y2, x1, y1, color, 1, dash);
		}

		/* 標題膠囊: 放在虛線框正上方留白處, 紙色底墊絕不壓到框線 */
		function drawFbdTitle(g, x1, y1) {
			lbl(g, '隔離體圖 (FBD)', x1 + 2, y1 - 11, C.inkDim, 10, 'left', 'middle', C.paper0);
		}

		function drawFlat(g, W, H, m0) {
			var s = st;
			var b = ctx.clamp(Math.min(W, H) * 0.165, 24, 54);
			var yF = H * 0.67;
			var cx = W * 0.48;
			var cy = yF - b / 2;

			/* 四支箭頭都從質心出發(FBD 的慣例), 長度用同一比例 k, 所以長短可直接比較。 */
			var kCap = (H * 0.21) / Math.max(s.W, F, 1);
			var kDown = (H - m0 - 38 - cy) / Math.max(s.W, 0.6);
			var kUp = (cy - m0 - 44) / Math.max(s.N, s.Fsin, 0.6);
			var kLeft = (cx - m0 - 92) / Math.max(s.f, 0.6);
			var kRight = (W - m0 - 82 - cx) / Math.max(F * Math.cos(th * RAD), 0.6);
			var k = Math.max(0.45, Math.min(kCap, kDown, kUp, kLeft, kRight));

			geo.mode = 'flat';
			geo.cx = cx;
			geo.cy = cy;
			geo.k = k;
			geo.bx = b;

			/* 地面與微淡底條 */
			g.fillStyle = 'rgba(20, 17, 13, 0.035)';
			g.fillRect(m0, yF + 1, W - 2 * m0, 7);
			ln(g, m0, yF + 0.5, W - m0, yF + 0.5, C.inkDim, 1.3, null);
			hatch(g, m0 + 4, W - m0, yF + 1, 'rgba(20, 17, 13, 0.25)');

			/* 先算各端點, 用來決定隔離體圖外框 (留足夠上方空間給標題) */
			var tipWx = cx, tipWy = cy + s.W * k;
			var tipNx = cx, tipNy = cy - s.N * k;
			var tipFx = cx - s.f * k, tipFy = cy;
			var dirx = Math.cos(th * RAD);
			var diry = -Math.sin(th * RAD);
			var tipPx = cx + F * k * dirx;
			var tipPy = cy + F * k * diry;

			var bx1 = Math.max(m0 + 4, Math.min(tipFx - 10, cx - b / 2 - 12));
			var bx2 = Math.min(W - m0 - 4, Math.max(tipPx + 12, cx + b / 2 + 12));
			var by1 = Math.max(m0 + 22, Math.min(tipNy - 10, tipPy - 10, cy - b / 2 - 12));
			var by2 = Math.min(H - m0 - 30, Math.max(tipWy + 10, cy + b / 2 + 10));

			/* 隔離體圖虛線框先畫於底層, 標題放框外正上方留白處 */
			lnRect(g, bx1, by1, bx2, by2, 'rgba(20, 17, 13, 0.30)', DASH_BOX);
			drawFbdTitle(g, bx1, by1);

			crate(g, cx, cy, b);
			dot(g, cx, cy, 2.2, C.ink);

			/* W (重力向下) */
			arw(g, cx, cy, tipWx, tipWy, COL_W, 1.8, 7, null);
			lbl(g, 'W = ' + num(s.W, 2) + ' N', tipWx - 7, tipWy, COL_W, 10, 'right', 'middle', C.paper0);

			/* N (正向力向上) */
			if (s.N > 0.005) {
				arw(g, cx, cy, tipNx, tipNy, COL_N, 1.8, 7, null);
				lbl(g, 'N = ' + num(s.N, 2) + ' N', tipNx - 7, tipNy, COL_N, 10, 'right', 'middle', C.paper0);
			} else {
				lbl(g, 'N = 0（離地）', cx - 7, cy - b / 2 - 10, C.accent, 10, 'right', 'middle', C.paper0);
			}

			/* f (摩擦力沿接觸面反向, 箭頭與標籤清晰不撞箱) */
			if (s.f > 0.005) {
				arw(g, cx, cy, tipFx, tipFy, COL_FR, 1.8, 7, null);
				var fLabX = Math.max(m0 + 74, Math.min(tipFx - 7, cx - b / 2 - 10));
				lbl(g, 'f = ' + num(s.f, 2) + ' N', fLabX, tipFy - (tipFx > cx - b / 2 - 6 ? 12 : 0),
					COL_FR, 10, 'right', 'middle', C.paper0);
			}

			/* F 與分量: 當 θ > 0 畫虛線分量並標在箱外不重疊; 當 θ = 0 避免把 F cosθ 疊在箱子與 F 箭頭上 */
			if (F > 0.01) {
				var hasVert = th > 0 && s.Fsin > 0.15;
				var hasHoriz = th > 0 && s.Fcos > 0.15;
				if (hasVert && hasHoriz) {
					/* 角度弧 */
					oArc.color = COL_COMP;
					oArc.width = 1;
					oArc.dash = null;
					oArc.ccw = true;
					D.arc(g, cx, cy, Math.min(20, Math.max(12, F * k * 0.25)), 0, -th * RAD, oArc);

					/* 虛線分解箭頭 */
					arw(g, cx, cy, tipPx, cy, COL_COMP, 1.2, 6, DASH_COMP);
					arw(g, cx, cy, cx, tipPy, COL_COMP, 1.2, 6, DASH_COMP);
					ln(g, tipPx, cy, tipPx, tipPy, 'rgba(140, 75, 82, 0.45)', 1, DASH_PROJ);
					ln(g, cx, tipPy, tipPx, tipPy, 'rgba(140, 75, 82, 0.45)', 1, DASH_PROJ);

					/* F sinθ 標在右側垂直投影線外 */
					var sinX = Math.min(W - m0 - 66, Math.max(tipPx + 8, cx + b / 2 + 10));
					var sinY = (cy + tipPy) * 0.5;
					lbl(g, 'F sinθ = ' + num(s.Fsin, 1) + ' N', sinX, sinY, COL_COMP, 9.5, 'left', 'middle', C.paper0);

					/* F cosθ 標在箱外右側水平線下方, 用 align:'left' 絕不侵入木箱 */
					var cosX = Math.max(cx + b / 2 + 10, Math.min(tipPx - 14, (cx + b / 2 + tipPx) * 0.5));
					cosX = ctx.clamp(cosX, cx + b / 2 + 10, Math.max(cx + b / 2 + 10, W - m0 - 84));
					lbl(g, 'F cosθ = ' + num(s.Fcos, 1) + ' N', cosX, cy + 14, COL_COMP, 9.5, 'left', 'middle', C.paper0);
				}

				/* 施力主向量 F (勃艮第紅可拖動) */
				arw(g, cx, cy, tipPx, tipPy, C.accent, 2.1, 8, null);
				var fTxt = th === 0 ? ('F = ' + num(F, 1) + ' N') : ('F = ' + num(F, 1) + ' N');
				var pLabX = Math.min(W - m0 - 66, Math.max(tipPx + 8, cx + b / 2 + 10));
				var pLabY = hasVert ? Math.max(m0 + 12, tipPy - 6) : cy - 13;
				lbl(g, fTxt, pLabX, pLabY, C.accent, 10, 'left', 'middle', C.paper0);

				oHandle.color = C.accent;
				oHandle.fill = C.paper0;
				oHandle.size = 9;
				oHandle.width = 1.4;
				D.handle(g, tipPx, tipPy, oHandle);
			}

			/* 底部運動條與加速度箭頭 a */
			var stripY = Math.min(H - m0 - 17, yF + 26);
			var barX0 = m0 + 8;
			var barX1 = W - m0 - 8;
			ln(g, barX0, stripY, barX1, stripY, C.line, 1, null);
			if (s.a > 0.005) {
				var aLen = ctx.clamp(s.a * 7.5, 22, 72);
				var ax0 = cx + 8;
				var ax1 = Math.min(barX1 - 68, ax0 + aLen);
				if (ax1 - ax0 < 18) ax0 = ax1 - 18;
				arw(g, ax0, stripY, ax1, stripY, COL_ACC, 2.0, 7, null);
				lbl(g, 'a = ' + num(s.a, 2) + ' m/s² →', ax1 + 6, stripY, COL_ACC, 10, 'left', 'middle', C.paper0);
				if (!ctx.reduced) {
					for (var n = 0; n < 4; n++) {
						var tr = (phase + n * 0.25) % 1;
						var tx = barX0 + tr * (ax0 - barX0 - 12);
						if (tx > barX0 + 2) {
							g.save();
							g.globalAlpha = 0.55 * (1 - tr);
							ln(g, tx, stripY - 3, tx + 7, stripY - 3, COL_ACC, 1.2, null);
							g.restore();
						}
					}
				}
			} else {
				lbl(g, '靜止 · a = 0 m/s²', cx, stripY, C.inkFaint, 10, 'center', 'middle', C.paper0);
			}
		}

		/* 斜面: 整張圖先在「沿斜面」的座標系裡畫, 再旋轉 −φ 貼回螢幕。
		   local +x = 沿斜面向上, local +y = 垂直斜面往內。 */
		function drawIncline(g, W, H, m0) {
			var s = st;
			var b = ctx.clamp(Math.min(W, H) * 0.155, 22, 50);
			var yBase = H * 0.77;
			var p = phi * RAD;
			var tanp = Math.tan(p);
			var maxL = Math.min(W - 2 * m0 - 24, (H * 0.42) / Math.max(tanp, 1e-6));
			var L = Math.max(76, maxL);
			var xA = m0 + 10 + Math.max(0, (W - 2 * m0 - 28 - L) * 0.5);
			var xB = Math.min(W - m0 - 6, xA + L);
			var topY = yBase - (xB - xA) * tanp;

			var cs = Math.cos(p), sn = Math.sin(p);
			function toX(ox, oy, lx, ly) { return ox + lx * cs + ly * sn; }
			function toY(ox, oy, lx, ly) { return oy - lx * sn + ly * cs; }

			/* 地面 + 楔形斜面 */
			ln(g, m0, yBase + 0.5, W - m0, yBase + 0.5, C.inkDim, 1.3, null);
			hatch(g, m0 + 4, W - m0, yBase + 1, 'rgba(20, 17, 13, 0.25)');
			g.save();
			g.beginPath();
			g.moveTo(xA, yBase);
			g.lineTo(xB, yBase);
			g.lineTo(xB, topY);
			g.closePath();
			var wedgeGrad = g.createLinearGradient(xA, topY, xB, yBase);
			wedgeGrad.addColorStop(0, '#ddd5c5');
			wedgeGrad.addColorStop(1, '#c5bca9');
			g.fillStyle = wedgeGrad;
			g.fill();
			g.strokeStyle = 'rgba(20, 17, 13, 0.50)';
			g.lineWidth = 1;
			g.stroke();
			g.restore();
			ln(g, xA, yBase, xB, topY, C.inkDim, 1.6, null);

			/* 斜面角度弧 φ */
			if (phi > 1) {
				oArc.color = C.inkDim;
				oArc.width = 1;
				oArc.dash = null;
				oArc.ccw = true;
				D.arc(g, xA, yBase, Math.min(28, (xB - xA) * 0.22), 0, -p, oArc);
			}
			lbl(g, 'φ = ' + num(phi, 0) + '°', xA + 28, yBase - 10, C.inkDim, 10, 'left', 'middle', null);

			/* 木箱底面中點貼在斜面上: 質心在 local (0, −b/2) */
			var fx = xA + (xB - xA) * 0.52;
			var fy = yBase - (fx - xA) * tanp;
			var cx = toX(fx, fy, 0, -b / 2);
			var cy = toY(fx, fy, 0, -b / 2);

			var kCap = (H * 0.17) / Math.max(s.W, 1);
			var kDown = (H - m0 - 34 - cy) / Math.max(s.W, 1);
			var kUp = (cy - m0 - 44) / Math.max(s.N * Math.max(cs, 0.35), 0.6);
			var kRight = (W - m0 - 20 - cx) / Math.max(s.f * cs + 0.6, 0.6);
			var kLeft = (cx - m0 - 20) / Math.max(s.drive * cs + 0.6, 0.6);
			var k = Math.max(0.35, Math.min(kCap, kDown, kUp, kRight, kLeft));

			geo.mode = 'incline';
			geo.cx = cx;
			geo.cy = cy;
			geo.k = k;
			geo.bx = b;

			/* 計算各向量端點 (純純量, 零陣列配置) */
			var nLx = 0, nLy = -s.N * k;
			var fLx = s.f * k, fLy = 0;
			var gsLx = -s.drive * k, gsLy = 0;
			var gcLx = 0, gcLy = s.W * cs * k;
			var wLx = gsLx, wLy = gcLy;

			var nSx = toX(cx, cy, nLx, nLy), nSy = toY(cx, cy, nLx, nLy);
			var fSx = toX(cx, cy, fLx, fLy), fSy = toY(cx, cy, fLx, fLy);
			var gsSx = toX(cx, cy, gsLx, gsLy), gsSy = toY(cx, cy, gsLx, gsLy);
			var gcSx = toX(cx, cy, gcLx, gcLy), gcSy = toY(cx, cy, gcLx, gcLy);
			var wSx = toX(cx, cy, wLx, wLy), wSy = toY(cx, cy, wLx, wLy);

			/* 計算木箱四角與所有端點的包圍盒 (無暫時陣列) */
			var minX = Math.min(nSx, fSx, gsSx, gcSx, wSx);
			var maxX = Math.max(nSx, fSx, gsSx, gcSx, wSx);
			var minY = Math.min(nSy, fSy, gsSy, gcSy, wSy);
			var maxY = Math.max(nSy, fSy, gsSy, gcSy, wSy);
			var cSx, cSy;
			var hb = b * 0.5;
			cSx = toX(cx, cy, -hb, -hb); cSy = toY(cx, cy, -hb, -hb);
			if (cSx < minX) minX = cSx; if (cSx > maxX) maxX = cSx; if (cSy < minY) minY = cSy; if (cSy > maxY) maxY = cSy;
			cSx = toX(cx, cy, hb, -hb); cSy = toY(cx, cy, hb, -hb);
			if (cSx < minX) minX = cSx; if (cSx > maxX) maxX = cSx; if (cSy < minY) minY = cSy; if (cSy > maxY) maxY = cSy;
			cSx = toX(cx, cy, hb, hb); cSy = toY(cx, cy, hb, hb);
			if (cSx < minX) minX = cSx; if (cSx > maxX) maxX = cSx; if (cSy < minY) minY = cSy; if (cSy > maxY) maxY = cSy;
			cSx = toX(cx, cy, -hb, hb); cSy = toY(cx, cy, -hb, hb);
			if (cSx < minX) minX = cSx; if (cSx > maxX) maxX = cSx; if (cSy < minY) minY = cSy; if (cSy > maxY) maxY = cSy;

			var bx1 = Math.max(m0 + 4, minX - 10);
			var bx2 = Math.min(W - m0 - 4, maxX + 10);
			var by1 = Math.max(m0 + 22, minY - 10);
			var by2 = Math.min(H - m0 - 26, maxY + 10);

			/* 隔離體圖框與上方標題 */
			lnRect(g, bx1, by1, bx2, by2, 'rgba(20, 17, 13, 0.30)', DASH_BOX);
			drawFbdTitle(g, bx1, by1);

			/* --- 斜面座標系: 箱子與彩色力向量 --- */
			g.save();
			g.translate(cx, cy);
			g.rotate(-p);

			crate(g, 0, 0, b);
			dot(g, 0, 0, 2.2, C.ink);

			arw(g, 0, 0, wLx, wLy, COL_W, 1.8, 7, null);
			if (s.N > 0.005) arw(g, 0, 0, nLx, nLy, COL_N, 1.8, 7, null);
			if (s.f > 0.005) arw(g, 0, 0, fLx, fLy, COL_FR, 1.8, 7, null);
			if (s.drive > 0.005) arw(g, 0, 0, gsLx, gsLy, C.accent, 1.5, 7, DASH_COMP);
			if (s.W * cs > 0.005) {
				arw(g, 0, 0, gcLx, gcLy, COL_WCOMP, 1.3, 6, DASH_COMP);
				ln(g, gcLx, gcLy, wLx, wLy, 'rgba(91, 114, 138, 0.5)', 1, DASH_PROJ);
			}
			g.restore();

			/* --- 標籤 (一律水平、帶紙底、不重疊) --- */
			var narrow = W < 460;
			lbl(g, 'W = ' + num(s.W, 2) + ' N', wSx + 7, wSy + 2, COL_W, 10, 'left', 'middle', C.paper0);
			if (s.N > 0.005) {
				var nLeft = nSx - 84 > m0;
				lbl(g, 'N = ' + num(s.N, 2) + ' N', nLeft ? nSx - 7 : nSx + 7, nSy - 4,
					COL_N, 10, nLeft ? 'right' : 'left', 'middle', C.paper0);
			}
			if (s.f > 0.005) {
				lbl(g, 'f = ' + num(s.f, 2) + ' N', ctx.clamp(fSx + 6, m0 + 2, W - m0 - 74), fSy - 10,
					COL_FR, 10, 'left', 'middle', C.paper0);
			}
			if (s.drive > 0.005) {
				var gsTxt = narrow ? 'mg sinφ' : 'mg sinφ = ' + num(s.drive, 2) + ' N';
				var gsRight = gsSx - 5;
				if (gsRight - 72 < m0) {
					lbl(g, gsTxt, ctx.clamp(gsSx - 2, m0 + 2, W - m0 - 70), gsSy + 13, C.accent, 9.5, 'left', 'middle', C.paper0);
				} else {
					lbl(g, gsTxt, gsRight, gsSy + 11, C.accent, 9.5, 'right', 'middle', C.paper0);
				}
			}
			if (!narrow && phi > 2) {
				lbl(g, 'mg cosφ = ' + num(s.W * cs, 2) + ' N',
					ctx.clamp(gcSx + 7, m0 + 2, W - m0 - 112), gcSy + 6,
					COL_WCOMP, 9.5, 'left', 'middle', C.paper0);
			}

			/* 底部運動條 / 斜面加速度箭頭 */
			var stripY = Math.min(H - m0 - 15, yBase + 22);
			if (s.a > 0.005) {
				/* 斜面上方平行加速度箭頭 (指向斜面向下) */
				var aStartX = toX(cx, cy, -hb * 0.2, -hb - 18);
				var aStartY = toY(cx, cy, -hb * 0.2, -hb - 18);
				var aLen = ctx.clamp(s.a * 7, 22, 60);
				var aEndX = toX(cx, cy, -hb * 0.2 - aLen, -hb - 18);
				var aEndY = toY(cx, cy, -hb * 0.2 - aLen, -hb - 18);
				arw(g, aStartX, aStartY, aEndX, aEndY, COL_ACC, 2.0, 7, null);
				lbl(g, 'a = ' + num(s.a, 2) + ' m/s²', Math.max(m0 + 2, aEndX - 4), aEndY - 10, COL_ACC, 10, 'left', 'middle', C.paper0);

				if (!ctx.reduced) {
					for (var n = 0; n < 3; n++) {
						var tr = (phase + n * 0.33) % 1;
						var ox = toX(cx, cy, hb + 8 + tr * 28, -hb * 0.4);
						var oy = toY(cx, cy, hb + 8 + tr * 28, -hb * 0.4);
						var ox2 = toX(cx, cy, hb + 16 + tr * 28, -hb * 0.4);
						var oy2 = toY(cx, cy, hb + 16 + tr * 28, -hb * 0.4);
						g.save();
						g.globalAlpha = 0.55 * (1 - tr);
						ln(g, ox, oy, ox2, oy2, COL_ACC, 1.2, null);
						g.restore();
					}
				}
			} else {
				lbl(g, '靜止於斜面 · a = 0 m/s²', W * 0.5, stripY, C.inkFaint, 10, 'center', 'middle', C.paper0);
			}
		}

		function draw() {
			var g = view.ctx2d;
			var W = view.w;
			var H = view.h;
			if (!g || W < 40 || H < 40) return;

			var m0 = ctx.clamp(Math.min(W, H) * 0.045, 8, 16);
			compute();

			g.fillStyle = C.paper0;
			g.fillRect(0, 0, W, H);

			if (mode === 'flat') drawFlat(g, W, H, m0);
			else drawIncline(g, W, H, m0);
		}

		/* ---------------- 互動 ---------------- */

		function setF(v) {
			if (!isFinite(v)) return;
			var n = Math.round(ctx.clamp(v, 0, 60) * 2) / 2;
			if (n === F) return;
			F = n;
			fF.inp.value = String(n);
			syncUI();
			draw();
		}

		function setTh(v) {
			if (!isFinite(v)) return;
			var n = Math.round(ctx.clamp(v, 0, 80) / 5) * 5;
			if (n === th) return;
			th = n;
			fTh.inp.value = String(n);
			syncUI();
			draw();
		}

		function applyPointer(e) {
			var r = canvas.getBoundingClientRect();
			var px = e.clientX - r.left;
			var py = e.clientY - r.top;
			var dx = px - geo.cx;
			var dy = geo.cy - py;
			var ang = Math.atan2(dy, Math.max(dx, 0.001)) / RAD;
			if (dx <= 0.001) ang = 80;
			var len = Math.sqrt(dx * dx + dy * dy) / Math.max(geo.k, 1e-6);
			setTh(ang);
			setF(len);
		}

		var listeners = [];

		function on(target, type, fn) {
			target.addEventListener(type, fn);
			listeners.push([target, type, fn]);
		}

		on(canvas, 'pointerdown', function (e) {
			if (mode !== 'flat') return;
			dragging = true;
			try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 合成事件沒有可捕捉的指標 */ }
			e.preventDefault();
			applyPointer(e);
		});

		on(canvas, 'pointermove', function (e) {
			if (!dragging) return;
			e.preventDefault();
			applyPointer(e);
		});

		function endDrag(e) {
			if (!dragging) return;
			dragging = false;
			if (canvas.hasPointerCapture && canvas.hasPointerCapture(e.pointerId)) {
				canvas.releasePointerCapture(e.pointerId);
			}
		}
		on(canvas, 'pointerup', endDrag);
		on(canvas, 'pointercancel', endDrag);

		on(fM.inp, 'input', function () {
			var v = parseFloat(fM.inp.value);
			if (!isFinite(v)) return;
			m = Math.round(ctx.clamp(v, 1, 10) * 10) / 10;
			fM.inp.value = String(m);
			syncUI();
			draw();
		});

		on(fMu.inp, 'input', function () {
			var v = parseFloat(fMu.inp.value);
			if (!isFinite(v)) return;
			mu = Math.round(ctx.clamp(v, 0, 0.8) * 100) / 100;
			fMu.inp.value = String(mu);
			syncUI();
			draw();
		});

		on(fF.inp, 'input', function () { setF(parseFloat(fF.inp.value)); });
		on(fTh.inp, 'input', function () {
			var v = parseFloat(fTh.inp.value);
			if (!isFinite(v)) return;
			th = Math.round(ctx.clamp(v, 0, 80) / 5) * 5;
			fTh.inp.value = String(th);
			syncUI();
			draw();
		});

		on(fPhi.inp, 'input', function () {
			var v = parseFloat(fPhi.inp.value);
			if (!isFinite(v)) return;
			phi = Math.round(ctx.clamp(v, 0, 35));
			fPhi.inp.value = String(phi);
			syncUI();
			draw();
		});

		function applyMode(next) {
			mode = next;
			btnFlat.classList.toggle('is-on', mode === 'flat');
			btnInc.classList.toggle('is-on', mode === 'incline');
			btnFlat.setAttribute('aria-pressed', mode === 'flat' ? 'true' : 'false');
			btnInc.setAttribute('aria-pressed', mode === 'incline' ? 'true' : 'false');
			gPush.classList.toggle('kn-off', mode !== 'flat');
			gInc.classList.toggle('kn-off', mode !== 'incline');
			hint.textContent = mode === 'flat'
				? '拖動 F 箭頭的尖端：同時改大小與角度'
				: '斜面沒有施力 F：只剩 W、N 與 f';
			syncUI();
			draw();
		}

		on(btnFlat, 'click', function () { if (mode !== 'flat') applyMode('flat'); });
		on(btnInc, 'click', function () { if (mode !== 'incline') applyMode('incline'); });

		var offResize = ctx.onResize(draw);

		/* 自檢: 水平面 m=2, μ=0.3, F=10, θ=0° → N=19.62, f=5.886, a=2.057 */
		(function selfCheck() {
			var chk = solveFBD('flat', 2, 10, 0, 0.3, 30, {});
			var worst = Math.max(
				Math.abs(chk.N - 19.62),
				Math.abs(chk.f - 5.886),
				Math.abs(chk.a - 2.057)
			);
			var chkStill = solveFBD('flat', 2, 3, 0, 0.3, 30, {});
			worst = Math.max(worst, Math.abs(chkStill.f - 3), Math.abs(chkStill.a));
			mount.setAttribute('data-fb-check', worst < 1e-9 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		syncUI();
		draw();

		if (!ctx.reduced) {
			ctx.raf(function (dt) {
				phase = (phase + dt / 1.6) % 1;
				draw();
			});
		}

		return {
			destroy: function () {
				var i;
				for (i = 0; i < listeners.length; i++) {
					listeners[i][0].removeEventListener(listeners[i][1], listeners[i][2]);
				}
				listeners.length = 0;
				if (typeof offResize === 'function') offResize();
			}
		};
	});
})();
