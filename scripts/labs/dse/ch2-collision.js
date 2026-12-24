/**
 * ch2-collision.js — 碰撞與反衝 (DSE 物理 · II.e · 實驗 12)
 *
 * 為什麼一定要同時畫動量條與動能條: 「動量守恆、動能不一定」講成一句話很容易,
 * 但兩欄條並排擺著, 讀者自己就會看見 —— 左欄總動量前後永遠等長同向（完全非彈性、
 * 彈性、爆炸都一樣）, 右欄總動能在完全非彈性碰撞之後硬生生短掉一截。
 *
 * 碰撞點固定畫在氣墊軌道中央, 兩車依各自速度全程等速前進與分離: 速率比就是
 * 位移比, 同一時刻抵達接觸點並依動量守恆分離。
 */
(function () {
	'use strict';

	/* 畫面色票: 氣墊軌道與雙色動力小車 */
	var RAIL_TOP = '#cfd6db';
	var RAIL_MID = '#8f989f';
	var RAIL_DARK = '#52595f';
	var FOOT_COL = '#3d4247';
	var CART_A = '#335c7d';
	var CART_A_TOP = '#5280a5';
	var CART_B = '#9e4738';
	var CART_B_TOP = '#c26554';
	var CART_TRIM = '#d7dce0';
	var WHEEL = '#202326';
	var HUB = '#c0c6cb';
	var COL_POS = '#2f628c';
	var COL_NEG = '#a33238';
	var COL_KEEP = '#2d6a4f';
	var DASH_MID = [3, 3];

	function solveCollision(mode, m1, m2, u1, u2, energy, out) {
		var s = out || {};
		if (mode === 'explode') {
			var v1sq = 2 * energy * m2 / (m1 * (m1 + m2));
			s.v1 = -Math.sqrt(Math.max(v1sq, 0));
			s.v2 = -m1 * s.v1 / m2;
			s.pB = 0;
			s.kB = 0;
			s.closing = 0;
			s.approaching = true;
		} else {
			s.pB = m1 * u1 + m2 * u2;
			s.kB = 0.5 * m1 * u1 * u1 + 0.5 * m2 * u2 * u2;
			s.closing = u1 - u2;
			s.approaching = s.closing > 1e-9;
			if (!s.approaching) {
				s.v1 = u1;
				s.v2 = u2;
			} else if (mode === 'inelastic') {
				s.v1 = s.pB / (m1 + m2);
				s.v2 = s.v1;
			} else {
				s.v1 = ((m1 - m2) * u1 + 2 * m2 * u2) / (m1 + m2);
				s.v2 = ((m2 - m1) * u2 + 2 * m1 * u1) / (m1 + m2);
			}
		}
		s.pA = m1 * s.v1 + m2 * s.v2;
		s.kA = 0.5 * m1 * s.v1 * s.v1 + 0.5 * m2 * s.v2 * s.v2;
		if (!s.approaching) {
			s.pA = s.pB;
			s.kA = s.kB;
		}
		s.loss = s.kB - s.kA;
		if (Math.abs(s.pB) < 1e-9) s.pB = 0;
		if (Math.abs(s.pA) < 1e-9) s.pA = 0;
		if (Math.abs(s.kB) < 1e-9) s.kB = 0;
		if (Math.abs(s.kA) < 1e-9) s.kA = 0;
		if (Math.abs(s.loss) < 1e-9) s.loss = 0;
		return s;
	}

	window.DSELab.define('collision', function (mount, ctx) {
		var C = ctx.colors;
		var D = window.DSEDraw;
		var doc = document;

		/* ---------------- 狀態 ---------------- */
		var mode = 'inelastic';
		var m1 = 2;
		var m2 = 4;
		var u1 = 3;
		var u2 = 0;
		var energy = 12;          /* 爆炸釋放的動能 (J) */

		/* 全程等速時間軸 */
		var T_PRE = 1.15;         /* 碰撞前接近時間 (s) */
		var T_POST = 1.15;        /* 碰撞後分離時間 (s) */
		var T_HOLD = 0.45;        /* 尾端短暫停頓後重播 (s) */
		var T_EXP_WAIT = 0.65;    /* 爆炸前靜止待機 (s) */
		var CYCLE = T_PRE + T_POST + T_HOLD;

		var clock = T_PRE + 0.45; /* 靜態影格停在碰撞後清晰位置 */
		var view = null;
		var canvas = null;

		var hit = { ax: 0, bx: 0, cy: 0, hw: 18, hh: 14 };
		var dragWho = 0;
		var dragLast = 0;
		var dragK = 0.05;
		var dragging = false;

		var oLine = { color: '', width: 1, dash: null };
		var oArrow = { color: '', width: 1.4, head: 6, dash: null };
		var oLabel = { color: '', size: 10, align: 'left', baseline: 'middle', mono: true, bg: null, pad: 3 };
		var oDot = { color: '', fill: '', stroke: false, width: 1 };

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

		function signed(v, d) {
			if (typeof v !== 'number' || !isFinite(v)) return '—';
			if (Math.abs(v) < 5e-4) return '0.' + (d === 2 ? '00' : '0');
			return (v > 0 ? '+' : '') + v.toFixed(d);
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

		function lbl(g, text, x, y, color, size, align, mono, bg) {
			oLabel.color = color;
			oLabel.size = size == null ? 10 : size;
			oLabel.align = align || 'left';
			oLabel.baseline = 'middle';
			oLabel.mono = mono !== false;
			oLabel.bg = bg || null;
			oLabel.pad = bg ? 3 : 2;
			D.label(g, text, x, y, oLabel);
		}

		/* ---------------- 物理 ---------------- */

		var st = { v1: 0, v2: 0, pB: 0, pA: 0, kB: 0, kA: 0, loss: 0, closing: 0, approaching: true };

		function compute() {
			if (mode === 'explode') {
				u1 = 0;
				u2 = 0;
			}
			return solveCollision(mode, m1, m2, u1, u2, energy, st);
		}

		/* ---------------- DOM ---------------- */

		var grid = el('div', 'dl-lab__grid');
		var stage = el('div', 'dl-lab__stage');
		var wrap = el('div', 'dl-lab__canvaswrap');
		canvas = el('canvas', 'dl-canvas dl-canvas--drag');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '氣墊軌道碰撞與反衝實驗：兩台雙色動力小車等速碰撞與動量、動能前後雙欄比較條');
		wrap.appendChild(canvas);
		var hint = el('p', 'dl-hint', '拖動車廂左右，設定初速 u');
		wrap.appendChild(hint);
		stage.appendChild(wrap);

		var panel = el('div', 'dl-lab__panel');

		var gMode = el('div', 'dl-panel__group');
		gMode.appendChild(el('span', 'dl-panel__label', '碰撞類型'));
		var seg = el('div', 'dl-seg');
		var btnIn = el('button', 'dl-btn', '完全非彈性');
		var btnEl = el('button', 'dl-btn', '彈性');
		var btnEx = el('button', 'dl-btn', '爆炸');
		var segBtns = [btnIn, btnEl, btnEx];
		var segKeys = ['inelastic', 'elastic', 'explode'];
		for (var b = 0; b < segBtns.length; b++) {
			segBtns[b].type = 'button';
			segBtns[b].setAttribute('aria-pressed', b === 0 ? 'true' : 'false');
			if (b === 0) segBtns[b].classList.add('is-on');
			seg.appendChild(segBtns[b]);
		}
		gMode.appendChild(seg);

		function field(label) {
			var f = el('div', 'dl-field');
			var lab = el('span', 'dl-field__label', label);
			var inp = el('input', 'dl-range');
			inp.type = 'range';
			var o = el('output', 'dl-field__val', '');
			inp.setAttribute('aria-label', label);
			f.appendChild(lab);
			f.appendChild(inp);
			f.appendChild(o);
			return { root: f, lbl: lab, inp: inp, out: o };
		}

		function setRange(f, min, max, step, val, txt) {
			f.inp.min = String(min);
			f.inp.max = String(max);
			f.inp.step = String(step);
			f.inp.value = String(val);
			f.out.textContent = txt;
		}

		var gMass = el('div', 'dl-panel__group');
		gMass.appendChild(el('span', 'dl-panel__label', '質量'));
		var fM1 = field('A 車 m₁');
		var fM2 = field('B 車 m₂');
		gMass.appendChild(fM1.root);
		gMass.appendChild(fM2.root);

		var gVel = el('div', 'dl-panel__group');
		gVel.appendChild(el('span', 'dl-panel__label', '初速（右為正）'));
		var fU1 = field('u₁ (m/s)');
		var fU2 = field('u₂ (m/s)');
		var fE = field('釋放能量 E');
		gVel.appendChild(fU1.root);
		gVel.appendChild(fU2.root);
		gVel.appendChild(fE.root);

		function cell(k, derived) {
			var c = el('span', 'dl-readout');
			var kk = el('span', 'dl-readout__k', k);
			var vv = el('span', 'dl-readout__v' + (derived ? ' is-derived' : ''), '—');
			c.appendChild(kk);
			c.appendChild(vv);
			return { root: c, k: kk, v: vv };
		}

		var rds = el('div', 'dl-readouts');
		var rdPB = cell('p 前', false);
		var rdPA = cell('p 後', true);
		var rdKB = cell('E_k 前', false);
		var rdKA = cell('E_k 後', true);
		var rdLoss = cell('動能損失', false);
		rds.appendChild(rdPB.root);
		rds.appendChild(rdPA.root);
		rds.appendChild(rdKB.root);
		rds.appendChild(rdKA.root);
		rds.appendChild(rdLoss.root);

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
		panel.appendChild(gMass);
		panel.appendChild(gVel);
		panel.appendChild(rds);
		panel.appendChild(gLive);
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ---------------- 控件 ---------------- */

		function applyMode() {
			fU1.root.style.display = mode === 'explode' ? 'none' : '';
			fU2.root.style.display = mode === 'explode' ? 'none' : '';
			fE.root.style.display = mode === 'explode' ? '' : 'none';
			setRange(fM1, 0.5, 10, 0.1, m1, num(m1, 1) + ' kg');
			setRange(fM2, 0.5, 10, 0.1, m2, num(m2, 1) + ' kg');
			setRange(fU1, -5, 8, 0.1, u1, num(u1, 1));
			setRange(fU2, -5, 8, 0.1, u2, num(u2, 1));
			setRange(fE, 1, 40, 0.5, energy, num(energy, 1) + ' J');
		}

		/* ---------------- 讀數 ---------------- */

		var REDUCED = ' 已依系統設定暫停動態。';

		function noteText() {
			var base;
			if (mode !== 'explode' && !st.approaching) {
				return 'u₁ ≤ u₂：後車追不上前車，兩車不會相遇，碰撞前後動量與動能維持不變。' +
					(ctx.reduced ? REDUCED : '');
			}
			if (mode === 'explode') {
				base = '爆炸由靜止開始：總動量恆為 0（m₁v₁ = −m₂v₂），兩車反向彈開且速率與質量成反比，釋放的能量 E 轉為兩車動能。';
			} else if (mode === 'inelastic') {
				base = '完全非彈性碰撞：兩車磁吸結合並以同一速度前進，總動量守恆，但動能損失達到最大。';
			} else {
				base = '彈性碰撞：兩車經緩衝彈簧彈開，總動量與總動能同時守恆。';
			}
			return base + ' 全程以等速時間軸播放，便於直接比較碰前與碰後速率。' + (ctx.reduced ? REDUCED : '');
		}

		function syncUI() {
			var s = compute();

			rdPB.v.textContent = signed(s.pB, 2) + ' kg·m/s';
			rdPA.v.textContent = signed(s.pA, 2) + ' kg·m/s';
			rdKB.v.textContent = num(s.kB, 2) + ' J';
			rdKA.v.textContent = num(s.kA, 2) + ' J';

			if (!s.approaching) {
				rdLoss.k.textContent = '狀態';
				rdLoss.v.textContent = '不會相撞';
				rdLoss.v.classList.remove('pm-mute');
				rdLoss.v.classList.add('pm-acc');
			} else {
				var isBoom = mode === 'explode';
				rdLoss.k.textContent = isBoom ? '動能增加' : '動能損失';
				rdLoss.v.textContent = num(isBoom ? Math.abs(s.loss) : s.loss, 2) + ' J';
				rdLoss.v.classList.remove('pm-acc');
				rdLoss.v.classList.toggle('pm-mute', Math.abs(s.loss) < 0.005);
			}

			if (mode === 'explode') {
				liveTex(tex1,
					'm_1 v_1 + m_2 v_2 = ' + num(m1, 1) + '(' + num(s.v1, 2) + ') + ' + num(m2, 1) + '(' + num(s.v2, 2) + ') = 0',
					false);
				liveTex(tex2,
					'v_1 = ' + num(s.v1, 2) + ',\\quad v_2 = ' + num(s.v2, 2) + '\\ \\mathrm{m\\,s^{-1}},\\quad \\Delta E_k = +' + num(s.kA, 2) + '\\ \\mathrm{J}',
					false);
				subLive.textContent = '靜止分裂：總動量保持 0 kg·m/s，動能由 0 增加至 ' + num(s.kA, 2) + ' J';
			} else {
				liveTex(tex1,
					'p = ' + num(m1, 1) + '(' + num(u1, 1) + ') + ' + num(m2, 1) + '(' + num(u2, 1) + ') = ' + num(s.pB, 2) + '\\ \\mathrm{kg\\,m\\,s^{-1}}',
					false);
				liveTex(tex2,
					'v_1 = ' + num(s.v1, 2) + ',\\quad v_2 = ' + num(s.v2, 2) + '\\ \\mathrm{m\\,s^{-1}},\\quad \\Delta E_k = ' +
					(s.loss > 0.005 ? '-' + num(s.loss, 2) : '0.00') + '\\ \\mathrm{J}',
					false);
				subLive.textContent = s.approaching
					? (mode === 'elastic' ? '動量守恆且動能守恆' : '動量守恆 · 碰後同速 v = ' + num(s.v1, 2) + ' m/s')
					: 'u₁ ≤ u₂，兩車未發生碰撞';
			}
			note.textContent = noteText();
		}

		/* ---------------- 繪圖 ---------------- */

		function drawSpring(g, x1, x2, y, amp) {
			var len = x2 - x1;
			if (Math.abs(len) < 2) return;
			g.save();
			g.strokeStyle = '#6d757c';
			g.lineWidth = 1.25;
			g.beginPath();
			g.moveTo(x1, y);
			var coils = 5;
			for (var i = 1; i <= coils; i++) {
				var frac = (i - 0.5) / coils;
				g.lineTo(x1 + len * frac, y + (i % 2 === 0 ? -amp : amp));
			}
			g.lineTo(x2, y);
			g.stroke();
			g.restore();
		}

		function drawAirTrack(g, trackL, trackR, hy) {
			var trackW = trackR - trackL;

			/* 兩端腳座與止擋塊 */
			g.fillStyle = FOOT_COL;
			g.fillRect(trackL + 8, hy + 5, 10, 6);
			g.fillRect(trackR - 18, hy + 5, 10, 6);
			g.fillRect(trackL - 2, hy - 8, 4, 14);
			g.fillRect(trackR - 2, hy - 8, 4, 14);

			/* 金屬擠型鋁氣墊軌道 */
			var rGrad = g.createLinearGradient(0, hy - 2, 0, hy + 6);
			rGrad.addColorStop(0, RAIL_TOP);
			rGrad.addColorStop(0.45, RAIL_MID);
			rGrad.addColorStop(1, RAIL_DARK);
			g.fillStyle = rGrad;
			g.fillRect(trackL, hy - 2, trackW, 8);
			g.strokeStyle = 'rgba(20, 24, 28, 0.45)';
			g.lineWidth = 0.8;
			g.strokeRect(trackL + 0.5, hy - 1.5, trackW - 1, 7);

			/* 軌道氣孔與標尺刻度 */
			g.fillStyle = 'rgba(248, 250, 252, 0.55)';
			for (var hx = trackL + 10; hx < trackR - 8; hx += 12) {
				g.fillRect(hx, hy + 1, 2, 1.5);
			}
		}

		function drawCart(g, cx, cy, wid, hei, bodyCol, topCol, tag, massTxt, side) {
			g.save();
			/* 滾輪與金屬軸心 */
			var wr = Math.max(3.2, hei * 0.25);
			var wy = cy + hei * 0.5 + 0.5;
			for (var wi = -1; wi <= 1; wi += 2) {
				var wx = cx + wi * wid * 0.29;
				g.fillStyle = WHEEL;
				g.beginPath();
				g.arc(wx, wy, wr, 0, Math.PI * 2);
				g.fill();
				g.fillStyle = HUB;
				g.beginPath();
				g.arc(wx, wy, wr * 0.42, 0, Math.PI * 2);
				g.fill();
			}

			/* 車身雙色漸層 */
			var x0 = cx - wid * 0.5;
			var y0 = cy - hei * 0.5;
			var cGrad = g.createLinearGradient(0, y0, 0, y0 + hei);
			cGrad.addColorStop(0, topCol);
			cGrad.addColorStop(0.28, bodyCol);
			cGrad.addColorStop(1, bodyCol);
			g.fillStyle = cGrad;
			g.fillRect(x0, y0, wid, hei);

			/* 頂部反光與金屬保險桿邊條 */
			g.fillStyle = 'rgba(255, 255, 255, 0.22)';
			g.fillRect(x0 + 1, y0 + 1, wid - 2, Math.max(2, hei * 0.16));
			g.fillStyle = CART_TRIM;
			g.fillRect(x0, y0, 3, hei);
			g.fillRect(x0 + wid - 3, y0, 3, hei);

			g.strokeStyle = 'rgba(20, 20, 20, 0.55)';
			g.lineWidth = 1;
			g.strokeRect(Math.round(x0) + 0.5, Math.round(y0) + 0.5, Math.round(wid), Math.round(hei));

			/* 面對面端點的緩衝器 (彈性: 彈簧 / 非彈性: 磁吸墊) */
			var bx = side > 0 ? x0 + wid : x0;
			if (mode === 'elastic') {
				drawSpring(g, bx, bx + side * 6, cy, 3.5);
			} else if (mode === 'inelastic') {
				g.fillStyle = side > 0 ? '#c94a38' : '#3a72a6';
				g.fillRect(side > 0 ? bx : bx - 3.5, cy - hei * 0.28, 3.5, hei * 0.56);
			}
			g.restore();

			/* 車身正中清楚標示 A/B 與質量 */
			lbl(g, tag + ' ' + massTxt, cx, cy + 0.5, '#f8f6f2', wid < 46 ? 9 : 10, 'center', true, null);
		}

		/* 有向動量條: 中央零線, 正向右(普魯士藍), 負向左(勃艮第紅) */
		function signedBarRow(g, x0, x1, y, value, maxAbs, rowLabel) {
			lbl(g, rowLabel, x0, y, C.inkDim, 10, 'left', false, null);
			var bx0 = x0 + 20;
			var bx1 = x1 - 46;
			var bw = Math.max(18, bx1 - bx0);
			var mid = bx0 + bw * 0.5;
			var half = bw * 0.48;

			/* 槽底 */
			g.fillStyle = 'rgba(20, 17, 13, 0.05)';
			g.fillRect(bx0, y - 4, bw, 8);

			/* 有向條 */
			if (maxAbs > 1e-9 && Math.abs(value) > 1e-6) {
				var len = half * ctx.clamp(Math.abs(value) / maxAbs, 0, 1);
				g.fillStyle = value >= 0 ? COL_POS : COL_NEG;
				if (value >= 0) g.fillRect(mid, y - 4, Math.max(len, 1.5), 8);
				else g.fillRect(mid - Math.max(len, 1.5), y - 4, Math.max(len, 1.5), 8);
			}

			/* 中央 0 刻度 */
			ln(g, mid, y - 6, mid, y + 6, C.inkDim, 1.1, null);
			lbl(g, signed(value, 2), x1, y, Math.abs(value) < 1e-6 ? C.inkFaint : (value >= 0 ? COL_POS : COL_NEG),
				10, 'right', true, null);
		}

		/* 動能條: 左起 0, 若有損失用斜線陰影顯示「少掉的那一截」 */
		function energyBarRow(g, x0, x1, y, value, maxK, rowLabel, col, refBefore) {
			lbl(g, rowLabel, x0, y, C.inkDim, 10, 'left', false, null);
			var bx0 = x0 + 20;
			var bx1 = x1 - 44;
			var bw = Math.max(18, bx1 - bx0);

			g.fillStyle = 'rgba(20, 17, 13, 0.05)';
			g.fillRect(bx0, y - 4, bw, 8);

			if (refBefore != null && refBefore > value + 0.005 && maxK > 1e-9) {
				var wRef = bw * ctx.clamp(refBefore / maxK, 0, 1);
				var wCur = bw * ctx.clamp(value / maxK, 0, 1);
				g.fillStyle = 'rgba(163, 50, 56, 0.16)';
				g.fillRect(bx0 + wCur, y - 4, Math.max(0, wRef - wCur), 8);
			}

			var w = maxK > 1e-9 ? bw * ctx.clamp(value / maxK, 0, 1) : 0;
			if (w > 0.5) {
				g.fillStyle = col;
				g.fillRect(bx0, y - 4, Math.max(w, 1.5), 8);
			}
			ln(g, bx0, y - 6, bx0, y + 6, C.inkDim, 1.1, null);
			lbl(g, num(value, 2), x1, y, col, 10, 'right', true, null);
		}

		function draw(g, W, H) {
			if (!g || W < 60 || H < 60) return;
			var s = compute();

			var pad = ctx.clamp(W * 0.032, 8, 16);
			var trackL = pad;
			var trackR = W - pad;
			var trackW = trackR - trackL;
			var xC = trackL + trackW * 0.5;
			var hy = H * 0.45;
			var wid = ctx.clamp(trackW * 0.165, 38, 72);
			var hei = ctx.clamp(H * 0.145, 18, 34);

			g.fillStyle = C.paper0;
			g.fillRect(0, 0, W, H);

			/* 比例尺 sc (px/m): 全程統一等速使用同一把尺 */
			var sc;
			if (mode === 'explode') {
				sc = 0.34 * trackW / Math.max(Math.max(Math.abs(s.v1), Math.abs(s.v2)) * 1.15, 0.5);
			} else {
				var approach = Math.max(Math.abs(u1), Math.abs(u2)) * T_PRE;
				var post = Math.max(Math.abs(s.v1), Math.abs(s.v2)) * T_POST;
				sc = 0.38 * trackW / Math.max(approach, post, 0.5);
			}

			drawAirTrack(g, trackL, trackR, hy);

			/* ---- 全程等速計算兩車位置 (BUG-03 修復) ---- */
			var hw = wid * 0.5;
			var edge = hw + (mode === 'elastic' ? 6 : 2);
			var gap0 = Math.max(10, hw * 0.55);
			var xA, xB;
			var impactAge = -1;
			var tEvent = mode === 'explode' ? T_EXP_WAIT : T_PRE;

			if (mode === 'explode') {
				if (clock < T_EXP_WAIT) {
					xA = xC - edge;
					xB = xC + edge;
				} else {
					var te = Math.min(clock - T_EXP_WAIT, T_POST + 0.5);
					impactAge = clock - T_EXP_WAIT;
					xA = xC - edge + s.v1 * te * sc;
					xB = xC + edge + s.v2 * te * sc;
				}
			} else if (!s.approaching) {
				var tFree = Math.min(clock, T_PRE + T_POST);
				xA = xC - hw - gap0 + s.v1 * (tFree - T_PRE * 0.5) * sc;
				xB = xC + hw + gap0 + s.v2 * (tFree - T_PRE * 0.5) * sc;
			} else {
				if (clock < T_PRE) {
					var dtPre = clock - T_PRE; /* 負值 → 0, 等速接近 */
					xA = xC - edge + u1 * dtPre * sc;
					xB = xC + edge + u2 * dtPre * sc;
				} else {
					var tau = Math.min(clock - T_PRE, T_POST);
					impactAge = clock - T_PRE;
					xA = xC - edge + s.v1 * tau * sc;
					xB = xC + edge + s.v2 * tau * sc;
				}
			}

			xA = ctx.clamp(xA, trackL + hw + 3, trackR - hw - 3);
			xB = ctx.clamp(xB, trackL + hw + 3, trackR - hw - 3);
			var minGap = mode === 'elastic' ? 4 : 2;
			if (xB - hw < xA + hw + minGap) {
				var mid = (xA + xB) * 0.5;
				var half = hw + minGap * 0.5;
				xA = mid - half;
				xB = mid + half;
			}

			var cartY = hy - hei * 0.5 - Math.max(3.2, hei * 0.25) - 1.5;
			hit.ax = xA;
			hit.bx = xB;
			hit.cy = cartY;
			hit.hw = hw;
			hit.hh = hei * 0.65;
			dragK = 13 / Math.max(180, W);

			/* 碰撞中心虛線 */
			ln(g, xC, hy - hei * 2.5, xC, hy - 2, C.lineFaint || C.line, 1, DASH_MID);

			/* 爆炸前中央壓縮彈簧 */
			if (mode === 'explode' && clock < T_EXP_WAIT) {
				drawSpring(g, xA + hw, xB - hw, cartY, 4);
			}

			/* ---- 兩台雙色動力小車 ---- */
			drawCart(g, xA, cartY, wid, hei, CART_A, CART_A_TOP, 'A', num(m1, 1) + 'kg', 1);
			drawCart(g, xB, cartY, wid, hei, CART_B, CART_B_TOP, 'B', num(m2, 1) + 'kg', -1);

			/* 碰撞／爆炸瞬間閃光環 */
			if (!ctx.reduced && impactAge >= 0 && impactAge < 0.28) {
				var pRing = impactAge / 0.28;
				var rRing = 5 + pRing * 26;
				g.save();
				g.globalAlpha = (1 - pRing) * 0.85;
				g.strokeStyle = C.accent;
				g.lineWidth = 2.2 * (1 - pRing * 0.6);
				g.beginPath();
				g.arc((xA + xB) * 0.5, cartY, rRing, 0, Math.PI * 2);
				g.stroke();
				g.strokeStyle = '#d49a3a';
				g.lineWidth = 1.2;
				g.beginPath();
				g.arc((xA + xB) * 0.5, cartY, rRing * 0.6, 0, Math.PI * 2);
				g.stroke();
				g.restore();
			}

			/* 速度箭頭與數值標籤: 標於車頂, 兩車接近時自動錯層不互疊 */
			var postNow = clock >= tEvent;
			var vA = mode === 'explode' ? (postNow ? s.v1 : 0) : (postNow ? s.v1 : u1);
			var vB = mode === 'explode' ? (postNow ? s.v2 : 0) : (postNow ? s.v2 : u2);
			var scaleV = ctx.clamp(W * 0.026, 6, 20);
			var closeCarts = Math.abs(xB - xA) < wid * 1.95;
			var arrowYA = cartY - hei * 0.5 - (closeCarts ? 26 : 16);
			var arrowYB = cartY - hei * 0.5 - (closeCarts ? 12 : 16);

			function drawVel(cx, ay, v, prefix, col) {
				var L = Math.min(Math.abs(v) * scaleV, trackW * 0.20);
				var txt = prefix + ' = ' + signed(v, 1) + ' m/s';
				if (L >= 2) {
					arw(g, cx, ay, cx + (v > 0 ? L : -L), ay, col, 1.8, 6, null);
				} else {
					oDot.color = col;
					oDot.fill = col;
					D.dot(g, cx, ay, 2.2, oDot);
				}
				var lx = ctx.clamp(cx, trackL + 42, trackR - 42);
				lbl(g, txt, lx, ay - 10, col, 9.5, 'center', true, C.paper0);
			}
			var preA = postNow ? 'v₁' : 'u₁';
			var preB = postNow ? 'v₂' : 'u₂';
			drawVel(xA, arrowYA, vA, preA, CART_A);
			drawVel(xB, arrowYB, vB, preB, CART_B);

			/* 狀態角標 (右上, 呈現碰前／碰後等速階段) */
			if (mode !== 'explode' && !s.approaching) {
				lbl(g, 'u₁ ≤ u₂：兩車不會相撞', trackL + 4, pad + 6, C.accent, 10, 'left', false, C.paper0);
			} else {
				var stageTxt = mode === 'explode'
					? (postNow ? '爆炸後 · 等速反衝' : '爆炸前 · 靜止')
					: (postNow ? '碰撞後 · 等速運動' : '碰撞前 · 等速接近');
				lbl(g, stageTxt, trackR, pad + 6, postNow ? C.accent : C.inkFaint, 10, 'right', false, C.paper0);
			}

			/* ---- 下方雙欄比較條: 動量 p (含正負方向) 與 動能 E_k ---- */
			var yTop = H * 0.56;
			var yBot = H - pad - 18;
			var rowH = (yBot - yTop) / 2.6;
			var colW = (trackW - 18) / 2;
			var pX0 = trackL;
			var pX1 = trackL + colW;
			var kX0 = trackL + colW + 18;
			var kX1 = trackR;

			/* 淡底分隔框 */
			ln(g, trackL, yTop - 10, trackR, yTop - 10, C.line, 1, null);

			lbl(g, '總動量 p (kg·m/s)  ←負｜正→', pX0, yTop + 2, C.inkDim, 9.5, 'left', false, null);
			lbl(g, '總動能 E_k (J)', kX0, yTop + 2, C.inkDim, 9.5, 'left', false, null);

			var maxP = Math.max(Math.abs(s.pB), Math.abs(s.pA), 1e-9);
			var maxK = Math.max(s.kB, s.kA, 1e-9);

			signedBarRow(g, pX0, pX1, yTop + rowH * 0.95, s.pB, maxP, '前');
			signedBarRow(g, pX0, pX1, yTop + rowH * 1.90, s.pA, maxP, '後');

			energyBarRow(g, kX0, kX1, yTop + rowH * 0.95, s.kB, maxK, '前', C.inkDim, null);
			var kAfterCol = !s.approaching ? C.inkDim
				: (mode === 'inelastic' ? C.accent : (mode === 'elastic' ? COL_KEEP : '#b87333'));
			energyBarRow(g, kX0, kX1, yTop + rowH * 1.90, s.kA, maxK, '後', kAfterCol,
				mode === 'inelastic' && s.approaching ? s.kB : null);

			/* 結論小註 */
			if (s.approaching && s.loss > 0.005) {
				lbl(g, '動能損失 −' + num(s.loss, 2) + ' J', kX1, yTop + rowH * 2.62, C.accent, 9.5, 'right', true, null);
			} else if (s.approaching && mode === 'elastic') {
				lbl(g, '動能完全守恆（ΔE_k = 0）', kX1, yTop + rowH * 2.62, COL_KEEP, 9.5, 'right', false, null);
			} else if (mode === 'explode') {
				lbl(g, '釋放動能 +' + num(s.kA, 2) + ' J', kX1, yTop + rowH * 2.62, '#b87333', 9.5, 'right', true, null);
			}
			if (Math.abs(s.pB) < 1e-9) {
				lbl(g, mode === 'explode' ? 'p 前後皆為 0（等大反向）' : 'p = 0（等大反向）',
					pX0, yTop + rowH * 2.62, C.inkFaint, 9.5, 'left', false, null);
			} else {
				lbl(g, 'p 前 = p 後（動量守恆）', pX0, yTop + rowH * 2.62, COL_POS, 9.5, 'left', false, null);
			}
		}

		/* ---------------- 互動 ---------------- */

		var listeners = [];
		function on(target, type, fn) {
			target.addEventListener(type, fn);
			listeners.push([target, type, fn]);
		}

		function rerun() {
			syncUI();
			draw(view.ctx2d, view.w, view.h);
		}

		function setMode(next) {
			if (mode === next) return;
			mode = next;
			for (var i = 0; i < segKeys.length; i++) {
				var ok = segKeys[i] === mode;
				segBtns[i].classList.toggle('is-on', ok);
				segBtns[i].setAttribute('aria-pressed', ok ? 'true' : 'false');
			}
			clock = ctx.reduced ? (mode === 'explode' ? T_EXP_WAIT + 0.5 : T_PRE + 0.45) : 0;
			applyMode();
			rerun();
		}

		for (var bi = 0; bi < segBtns.length; bi++) {
			(function (i) {
				on(segBtns[i], 'click', function () { setMode(segKeys[i]); });
			})(bi);
		}

		on(fM1.inp, 'input', function () {
			var v = parseFloat(fM1.inp.value);
			if (!isFinite(v)) return;
			m1 = ctx.clamp(v, 0.5, 10);
			fM1.out.textContent = num(m1, 1) + ' kg';
			rerun();
		});

		on(fM2.inp, 'input', function () {
			var v = parseFloat(fM2.inp.value);
			if (!isFinite(v)) return;
			m2 = ctx.clamp(v, 0.5, 10);
			fM2.out.textContent = num(m2, 1) + ' kg';
			rerun();
		});

		on(fU1.inp, 'input', function () {
			var v = parseFloat(fU1.inp.value);
			if (!isFinite(v)) return;
			u1 = ctx.clamp(v, -5, 8);
			fU1.out.textContent = num(u1, 1);
			rerun();
		});

		on(fU2.inp, 'input', function () {
			var v = parseFloat(fU2.inp.value);
			if (!isFinite(v)) return;
			u2 = ctx.clamp(v, -5, 8);
			fU2.out.textContent = num(u2, 1);
			rerun();
		});

		on(fE.inp, 'input', function () {
			var v = parseFloat(fE.inp.value);
			if (!isFinite(v)) return;
			energy = ctx.clamp(v, 1, 40);
			fE.out.textContent = num(energy, 1) + ' J';
			rerun();
		});

		/* ---------------- 拖曳 ---------------- */

		function setSpeed(which, value) {
			var x = ctx.clamp(value, -5, 8);
			if (which === 1) {
				u1 = x;
				fU1.inp.value = String(x);
				fU1.out.textContent = num(u1, 1);
			} else {
				u2 = x;
				fU2.inp.value = String(x);
				fU2.out.textContent = num(u2, 1);
			}
			rerun();
		}

		on(canvas, 'pointerdown', function (e) {
			if (mode === 'explode') return;
			var r = canvas.getBoundingClientRect();
			var x = e.clientX - r.left;
			var y = e.clientY - r.top;
			var nearA = Math.abs(x - hit.ax) < hit.hw + 8 && Math.abs(y - hit.cy) < hit.hh + 8;
			var nearB = Math.abs(x - hit.bx) < hit.hw + 8 && Math.abs(y - hit.cy) < hit.hh + 8;
			if (!nearA && !nearB) return;
			dragWho = nearA ? 1 : 2;
			dragging = true;
			dragLast = x;
			clock = T_PRE * 0.45;
			try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 沒有可捕捉的指標 */ }
			e.preventDefault();
			draw(view.ctx2d, view.w, view.h);
		});

		on(canvas, 'pointermove', function (e) {
			if (!dragging) return;
			var r = canvas.getBoundingClientRect();
			var x = e.clientX - r.left;
			var dx = x - dragLast;
			dragLast = x;
			if (!dx) return;
			e.preventDefault();
			setSpeed(dragWho, (dragWho === 1 ? u1 : u2) + dx * dragK);
		});

		function endDrag(e) {
			if (!dragging) return;
			dragging = false;
			dragWho = 0;
			if (canvas.hasPointerCapture && canvas.hasPointerCapture(e.pointerId)) {
				canvas.releasePointerCapture(e.pointerId);
			}
		}
		on(canvas, 'pointerup', endDrag);
		on(canvas, 'pointercancel', endDrag);

		var offResize = ctx.onResize(function () {
			draw(view.ctx2d, view.w, view.h);
		});

		/* 自檢: 彈性碰撞動量與動能同時守恆; 完全非彈性動量守恆且動能損失 = ½(m₁m₂/(m₁+m₂))(u₁-u₂)² */
		(function selfCheck() {
			var elChk = solveCollision('elastic', 2, 4, 3, -1, 12, {});
			var inChk = solveCollision('inelastic', 2, 4, 3, -1, 12, {});
			var exChk = solveCollision('explode', 2, 4, 0, 0, 12, {});
			var expectLoss = 0.5 * (2 * 4 / (2 + 4)) * (3 - (-1)) * (3 - (-1));
			var worst = Math.max(
				Math.abs(elChk.pA - elChk.pB),
				Math.abs(elChk.kA - elChk.kB),
				Math.abs(inChk.pA - inChk.pB),
				Math.abs(inChk.loss - expectLoss),
				Math.abs(exChk.pA),
				Math.abs(exChk.kA - 12)
			);
			mount.setAttribute('data-co-check', worst < 1e-9 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		applyMode();
		syncUI();
		draw(view.ctx2d, view.w, view.h);

		if (!ctx.reduced) {
			ctx.raf(function (dt) {
				if (dragging) return;
				clock = (clock + dt) % CYCLE;
				draw(view.ctx2d, view.w, view.h);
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
