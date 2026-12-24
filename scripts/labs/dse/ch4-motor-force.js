/**
 * ch4-motor-force.js — 08 磁力與直流電動機 (IV.c)
 *
 * 分頁 A（佛林明左手定則）：偽 3D 磁極 N→S 與磁場線、可調夾角 θ 的載流導線，
 *       同時畫出互相垂直的三向量（B 磁場、I 電流、F 磁力），即時算 F = BIl sinθ。
 * 分頁 B（直流電動機）：偽 3D 旋轉線圈 + 雙半環換向器與電刷，每半圈自動翻轉電流
 *       維持同向力偶；另一側畫即時 τ–φ 曲線（實線含換向器 |cosφ|、虛線無換向器 cosφ）。
 */
(function () {
	'use strict';

	window.DSELab.define('motor-force', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;

		var COIL_A = 0.01; /* 固定線圈面積 0.01 m² */
		var DEG = Math.PI / 180;

		var COL_B = '#2b70b0';     /* 藍：磁場 B */
		var COL_I = '#d18815';     /* 琥珀：電流 I */
		var COL_F = '#c0392b';     /* 紅：磁力 F */
		var COL_N = '#c04438';     /* N 極 */
		var COL_S = '#2e64a3';     /* S 極 */
		var COL_AB = '#d46a2c';    /* 導線邊 AB（橘銅） */
		var COL_CD = '#2b8a8a';    /* 導線邊 CD（青藍） */

		var state = {
			tab: 'flh',       /* 'flh' | 'motor' */
			B: 0.8,
			I: 4.0,
			l: 0.25,
			theta: 90,        /* 0–180° */
			N: 50,            /* 10–200 */
			phi: 25,          /* 0–360° (線圈平面與 B 的夾角) */
			playing: !ctx.reduced
		};

		var view = null;
		var NO_DASH = [];
		var beadPhase = 0;
		var lastTexMs = 0;
		var pOut = { x: 0, y: 0 };
		var _p0 = { x: 0, y: 0 }, _p1 = { x: 0, y: 0 }, _p2 = { x: 0, y: 0 }, _p3 = { x: 0, y: 0 };
		var _p4 = { x: 0, y: 0 }, _p5 = { x: 0, y: 0 }, _p6 = { x: 0, y: 0 }, _p7 = { x: 0, y: 0 };

		function mk(tag, cls, text) {
			var n = document.createElement(tag);
			if (cls) n.className = cls;
			if (text != null) n.textContent = text;
			return n;
		}
		function num(v, d) {
			return typeof v === 'number' && isFinite(v) ? v.toFixed(d) : '—';
		}

		function calcF(B, I, l, thetaDeg) {
			return B * I * l * Math.sin(thetaDeg * DEG);
		}
		function calcTau(B, I, A, N, phiDeg) {
			return B * I * A * N * Math.abs(Math.cos(phiDeg * DEG));
		}

		/* 簡易偽 3D 正交等軸投影: +X 右, +Y 上, +Z 朝向觀眾 */
		function proj(x, y, z, cx, cy, sc, out) {
			out.x = cx + (x - z * 0.48) * sc;
			out.y = cy + (-y + z * 0.30) * sc;
			return out;
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '佛林明左手定則與直流電動機互動實驗');
		wrap.appendChild(canvas);
		var hint = mk('p', 'dl-hint', '藍＝磁場 B　黃＝電流 I　紅＝磁力 F');
		wrap.appendChild(hint);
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

		var gTab = fieldGroup('實驗分頁');
		var segTab = mk('div', 'dl-seg');
		var btnFlh = mk('button', 'dl-btn is-on', '左手定則');
		var btnMot = mk('button', 'dl-btn', '直流電動機');
		btnFlh.type = 'button';
		btnMot.type = 'button';
		btnFlh.setAttribute('aria-pressed', 'true');
		btnMot.setAttribute('aria-pressed', 'false');
		segTab.appendChild(btnFlh);
		segTab.appendChild(btnMot);
		gTab.appendChild(segTab);

		var gShared = fieldGroup('共同參數');
		var fB = sliderField(gShared, 'mo-b', '磁場 B', 0.1, 2.0, 0.1, state.B);
		var fI = sliderField(gShared, 'mo-i', '電流 I', 0.5, 10, 0.5, state.I);

		var gFlh = fieldGroup('導線幾何（左手定則）');
		var fL = sliderField(gFlh, 'mo-l', '長度 l', 0.05, 0.5, 0.01, state.l);
		var fTh = sliderField(gFlh, 'mo-th', '夾角 θ', 0, 180, 1, state.theta);

		var gMot = fieldGroup('電動機控制（延伸）');
		var fN = sliderField(gMot, 'mo-n', '匝數 N', 10, 200, 10, state.N);
		var fPhi = sliderField(gMot, 'mo-phi', '轉角 φ', 0, 360, 1, state.phi);
		var segPlay = mk('div', 'dl-seg');
		var btnPlay = mk('button', 'dl-btn', state.playing ? '暫停' : '播放');
		btnPlay.type = 'button';
		segPlay.appendChild(btnPlay);
		gMot.appendChild(segPlay);

		var readouts = mk('div', 'dl-readouts');
		panel.appendChild(readouts);
		function readout(key, derived, extraCls) {
			var box = mk('span', 'dl-readout' + (extraCls ? ' ' + extraCls : ''));
			var kEl = mk('span', 'dl-readout__k', key);
			var vEl = mk('span', 'dl-readout__v' + (derived ? ' is-derived' : ''), '—');
			box.appendChild(kEl);
			box.appendChild(vEl);
			readouts.appendChild(box);
			return { k: kEl, v: vEl };
		}
		var outMain = readout('磁力 F', true);
		var outAng = readout('夾角 θ', false);
		var outDir = readout('方向／狀態', true, 'ci-wide');

		var gLive = fieldGroup('即時公式');
		var live = mk('div', 'dl-live');
		var texMain = mk('div', 'dl-live__tex');
		var liveSub = mk('p', 'dl-live__sub', '—');
		var r1 = mk('div', 'dl-live__row'); r1.appendChild(texMain); live.appendChild(r1);
		live.appendChild(liveSub);
		gLive.appendChild(live);

		var note = mk('p', 'dl-note', '左手定則：食指指磁場 B（N→S）、中指指電流 I，拇指即磁力 F。電動機（延伸）線圈面積固定 A = 0.01 m²，換向器於 φ = 90°、270° 翻轉電流方向。');
		if (ctx.reduced) note.textContent += ' 已依系統設定預設暫停動態。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		function renderTex(node, src) {
			if (ctx.katex) ctx.katex(node, src, false);
			else if (window.katex) {
				try { window.katex.render(src, node, { throwOnError: false, displayMode: false }); }
				catch (e) { node.textContent = src; }
			} else node.textContent = src;
		}

		/* ------------------------------------------------------------- 繪製 */

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 100 || H < 80) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			g.setLineDash(NO_DASH);

			if (state.tab === 'flh') drawFLH(g, W, H);
			else drawMotor(g, W, H);
		}

		/* 分頁 A：佛林明左手定則 */
		function drawFLH(g, W, H) {
			var cx = W * 0.5;
			var cy = H * 0.54;
			var sc = Math.min(W, H) * 0.25;
			var F = calcF(state.B, state.I, state.l, state.theta);
			var Fmax = state.B * state.I * state.l;

			D.label(g, '佛林明左手定則（偽 3D 視角）', 10, 12, { size: 10.5, mono: true, color: C.inkDim });

			/* N / S 磁極塊 */
			var pW = Math.max(26, Math.min(44, W * 0.08));
			var pH = Math.max(58, Math.min(110, H * 0.34));
			var nX = cx - sc * 1.48 - pW;
			var sX = cx + sc * 1.48;
			g.save();
			g.fillStyle = COL_N;
			g.fillRect(nX, cy - pH / 2, pW, pH);
			g.fillStyle = COL_S;
			g.fillRect(sX, cy - pH / 2, pW, pH);
			g.restore();
			D.label(g, 'N', nX + pW / 2, cy, { size: 16, mono: true, color: '#fff', align: 'center' });
			D.label(g, 'S', sX + pW / 2, cy, { size: 16, mono: true, color: '#fff', align: 'center' });

			/* 平行磁場線 B (N → S, +X 方向) */
			var fyOff = [-0.55, 0, 0.55];
			var k;
			for (k = 0; k < fyOff.length; k++) {
				var yy = cy + fyOff[k] * sc * 0.85;
				D.line(g, nX + pW, yy, sX, yy, { color: COL_B, width: k === 1 ? 1.3 : 0.9, dash: [5, 4] });
				D.arrow(g, cx + sc * 0.9, yy, cx + sc * 1.15, yy, { color: COL_B, width: 1.2, head: 5.5 });
			}

			/* 磁場 B 主向量 */
			var b0 = proj(0, 0, 0, cx, cy, sc, _p0);
			var b1 = proj(1.15, 0, 0, cx, cy, sc, _p1);
			D.arrow(g, b0.x, b0.y, b1.x, b1.y, { color: COL_B, width: 2.2, head: 7 });
			D.label(g, 'B', b1.x + 8, b1.y, { size: 12, mono: true, color: COL_B, bg: C.paper0, pad: 2 });

			/* 載流導線: 水平 XZ 平面內與 B 夾角 θ (0°=+X, 90°=+Z 朝觀眾) */
			var thRad = state.theta * DEG;
			var ux = Math.cos(thRad);
			var uz = Math.sin(thRad);
			var rodHalf = clamp(0.55 + (state.l / 0.5) * 0.72, 0.65, 1.25);

			var rA = proj(-ux * rodHalf, 0, -uz * rodHalf, cx, cy, sc, _p2);
			var rB = proj(ux * rodHalf, 0, uz * rodHalf, cx, cy, sc, _p3);

			/* 導線陰影 (幫助辨識 3D 方向) */
			var shA = proj(-ux * rodHalf, -0.58, -uz * rodHalf, cx, cy, sc, _p4);
			var shB = proj(ux * rodHalf, -0.58, uz * rodHalf, cx, cy, sc, _p5);
			D.line(g, shA.x, shA.y, shB.x, shB.y, { color: C.lineStrong, width: 2, dash: [3, 3] });

			/* 夾角 θ 弧 (投影於 XZ 平面) */
			if (state.theta > 4) {
				g.save();
				g.strokeStyle = C.inkDim;
				g.lineWidth = 1.1;
				g.beginPath();
				var steps = 16;
				for (var s = 0; s <= steps; s++) {
					var aa = (s / steps) * thRad;
					proj(Math.cos(aa) * 0.48, 0, Math.sin(aa) * 0.48, cx, cy, sc, pOut);
					if (s === 0) g.moveTo(pOut.x, pOut.y);
					else g.lineTo(pOut.x, pOut.y);
				}
				g.stroke();
				g.restore();
				proj(Math.cos(thRad * 0.5) * 0.68, 0, Math.sin(thRad * 0.5) * 0.68, cx, cy, sc, pOut);
				D.label(g, 'θ=' + Math.round(state.theta) + '°', pOut.x, pOut.y, {
					size: 9.5, mono: true, color: C.inkDim, align: 'center', bg: C.paper0, pad: 1
				});
			}

			/* 導線本體 */
			D.line(g, rA.x, rA.y, rB.x, rB.y, { color: '#7a5230', width: 6 });
			D.line(g, rA.x, rA.y, rB.x, rB.y, { color: '#d49a6a', width: 3.2 });

			/* 電流方向箭頭 I */
			var iTip = proj(ux * (rodHalf + 0.25), 0, uz * (rodHalf + 0.25), cx, cy, sc, _p6);
			D.arrow(g, rA.x, rA.y, iTip.x, iTip.y, { color: COL_I, width: 2.3, head: 7 });
			D.label(g, 'I', iTip.x + (ux >= 0 ? 10 : -10), iTip.y + 4, {
				size: 12, mono: true, color: COL_I, align: 'center', bg: C.paper0, pad: 2
			});

			/* 電流載流點 */
			if (!ctx.reduced) {
				g.save();
				g.fillStyle = '#fff3c4';
				for (k = 0; k < 4; k++) {
					var u = (k / 4 + beadPhase) % 1;
					var bx = rA.x + (rB.x - rA.x) * u;
					var by = rA.y + (rB.y - rA.y) * u;
					g.beginPath();
					g.arc(bx, by, 2.2, 0, Math.PI * 2);
					g.fill();
				}
				g.restore();
			}

			/* 磁力向量 F: Î × B̂ = (cosθ,0,sinθ) × (1,0,0) = (0, +sinθ, 0) 永遠垂直向上 */
			if (F > 1e-4) {
				var fLen = clamp(0.32 + (F / Math.max(Fmax, 0.01)) * 0.95 * clamp(Fmax / 2.5, 0.45, 1.35), 0.25, 1.38);
				var fTip = proj(0, fLen, 0, cx, cy, sc, _p7);
				D.arrow(g, b0.x, b0.y, fTip.x, fTip.y, { color: COL_F, width: 2.8, head: 8 });
				D.label(g, 'F = ' + num(F, 2) + ' N', fTip.x + 8, fTip.y - 2, {
					size: 11, mono: true, color: COL_F, align: 'left', bg: C.paper0, pad: 2
				});

				/* 直角符號: F ⊥ B */
				var sq = 10;
				D.line(g, b0.x, b0.y - sq, b0.x + sq, b0.y - sq, { color: C.inkFaint, width: 0.9 });
				D.line(g, b0.x + sq, b0.y - sq, b0.x + sq, b0.y, { color: C.inkFaint, width: 0.9 });
			} else {
				D.dot(g, b0.x, b0.y, 4.5, { color: COL_F, fill: C.paper0, width: 1.8 });
				D.label(g, 'F = 0 N（I ∥ B）', b0.x, b0.y - 22, {
					size: 10.5, mono: true, color: COL_F, align: 'center', bg: C.paper0, pad: 2
				});
			}

			/* 右上角三向量說明 */
			D.label(g, 'B ⊥ F，I ⊥ F', W - 12, 12, { size: 9.5, mono: true, color: C.inkFaint, align: 'right' });
		}

		/* 分頁 B：直流電動機 + 右/下側 τ–φ 圖 */
		function drawMotor(g, W, H) {
			var wide = W >= 460;
			var mW = wide ? W * 0.56 : W;
			var mH = wide ? H - 22 : H * 0.56;
			var cx = mW * 0.5;
			var cy = mH * 0.49;
			var sc = Math.min(mW, mH) * 0.25;

			var phi = ((state.phi % 360) + 360) % 360;
			var phiRad = phi * DEG;
			var cp = Math.cos(phiRad);
			var sp = Math.sin(phiRad);
			var tauMax = state.B * state.I * COIL_A * state.N;
			var tau = tauMax * Math.abs(cp);
			var flipped = (phi >= 90 && phi < 270);
			var atDead = Math.abs(cp) < 0.06;

			D.label(g, '直流電動機（含雙半環換向器）', 10, 12, { size: 10.5, mono: true, color: C.inkDim });

			/* N / S 磁極 */
			var pW = Math.max(20, Math.min(30, mW * 0.075));
			var pH = Math.max(54, Math.min(92, mH * 0.34));
			var nX = cx - sc * 1.48 - pW;
			var sX = cx + sc * 1.48;
			g.save();
			g.fillStyle = COL_N;
			g.fillRect(nX, cy - pH / 2, pW, pH);
			g.fillStyle = COL_S;
			g.fillRect(sX, cy - pH / 2, pW, pH);
			g.restore();
			D.label(g, 'N', nX + pW / 2, cy, { size: 13, mono: true, color: '#fff', align: 'center' });
			D.label(g, 'S', sX + pW / 2, cy, { size: 13, mono: true, color: '#fff', align: 'center' });

			/* 磁場線 B */
			var ys = [-0.45, 0, 0.45];
			var k;
			for (k = 0; k < ys.length; k++) {
				var yy = cy + ys[k] * sc * 0.9;
				D.line(g, nX + pW, yy, sX, yy, { color: COL_B, width: 0.9, dash: [4, 4] });
			}

			/* 線圈四個角: A(前左/轉), B(後左/轉), C(後右/轉), D(前右/轉) */
			var rw = 0.88;
			var rz = 0.95;
			/* phi=0 時 AB 在左側(-X), CD 在右側(+X); 隨 phi 逆時針轉: x = -rw*cp, y = -rw*sp */
			var abX = -rw * cp;
			var abY = -rw * sp;
			var cdX = rw * cp;
			var cdY = rw * sp;

			var pA = proj(abX, abY, rz, cx, cy, sc, _p0);
			var pB = proj(abX, abY, -rz, cx, cy, sc, _p1);
			var pC = proj(cdX, cdY, -rz, cx, cy, sc, _p2);
			var pD = proj(cdX, cdY, rz, cx, cy, sc, _p3);

			/* 轉軸虛線 */
			var axF = proj(0, 0, 1.55, cx, cy, sc, _p4);
			var axB = proj(0, 0, -1.25, cx, cy, sc, _p5);
			D.dashed(g, axB.x, axB.y, axF.x, axF.y, { color: C.lineStrong, width: 1, dash: [3, 3] });

			/* 後邊 BC 與 AB / CD */
			D.line(g, pB.x, pB.y, pC.x, pC.y, { color: C.inkDim, width: 2.8 });
			D.line(g, pA.x, pA.y, pB.x, pB.y, { color: COL_AB, width: 3.8 });
			D.line(g, pC.x, pC.y, pD.x, pD.y, { color: COL_CD, width: 3.8 });

			/* 引線至前端換向器 */
			var cFrontZ = rz + 0.36;
			var lead1 = proj(abX * 0.28, abY * 0.28, rz, cx, cy, sc, _p6);
			var lead2 = proj(cdX * 0.28, cdY * 0.28, rz, cx, cy, sc, _p7);
			D.line(g, pA.x, pA.y, lead1.x, lead1.y, { color: COL_AB, width: 2.4 });
			D.line(g, pD.x, pD.y, lead2.x, lead2.y, { color: COL_CD, width: 2.4 });

			/* 電流方向箭頭 (換向器在 90°, 270° 翻轉電流方向) */
			var dirAB = flipped ? 1 : -1; /* -1: A→B (-Z 進紙); +1: B→A (+Z 出紙) */
			if (!atDead) {
				var abMidX = (pA.x + pB.x) / 2;
				var abMidY = (pA.y + pB.y) / 2;
				var ddx = (pA.x - pB.x) * 0.26 * dirAB;
				var ddy = (pA.y - pB.y) * 0.26 * dirAB;
				D.arrow(g, abMidX - ddx, abMidY - ddy, abMidX + ddx, abMidY + ddy, { color: '#fff3c4', width: 1.5, head: 5 });

				var cdMidX = (pC.x + pD.x) / 2;
				var cdMidY = (pC.y + pD.y) / 2;
				var cdx = (pD.x - pC.x) * 0.26 * (-dirAB);
				var cdy = (pD.y - pC.y) * 0.26 * (-dirAB);
				D.arrow(g, cdMidX - cdx, cdMidY - cdy, cdMidX + cdx, cdMidY + cdy, { color: '#fff3c4', width: 1.5, head: 5 });
			}

			/* 磁力箭頭: 左側邊向下、右側邊向上 → 同向逆時針力偶 */
			var fMag = clamp(0.45 + (state.B * state.I / 12) * 0.55, 0.42, 0.92);
			var leftSideIsAB = cp >= 0;
			var fABy = leftSideIsAB ? -fMag : fMag;
			var fCDy = -fABy;
			var abF0 = proj(abX, abY, 0, cx, cy, sc, _p4);
			var abF1 = proj(abX, abY + fABy, 0, cx, cy, sc, _p5);
			var cdF0 = proj(cdX, cdY, 0, cx, cy, sc, _p6);
			var cdF1 = proj(cdX, cdY + fCDy, 0, cx, cy, sc, _p7);
			D.arrow(g, abF0.x, abF0.y, abF1.x, abF1.y, { color: COL_F, width: 2.3, head: 6.5 });
			D.arrow(g, cdF0.x, cdF0.y, cdF1.x, cdF1.y, { color: COL_F, width: 2.3, head: 6.5 });

			D.label(g, 'AB', pA.x - 10, pA.y + 10, { size: 9.5, mono: true, color: COL_AB, align: 'center', bg: C.paper0, pad: 1 });
			D.label(g, 'CD', pD.x + 10, pD.y - 8, { size: 9.5, mono: true, color: COL_CD, align: 'center', bg: C.paper0, pad: 1 });

			/* 雙半環換向器 + 固定電刷 (y 軸向下, 故取 -phiRad 隨線圈逆時針同步轉動) */
			var comC = proj(0, 0, cFrontZ, cx, cy, sc, _p4);
			var comR = clamp(sc * 0.28, 11, 16);
			g.save();
			g.lineWidth = 4.2;
			g.strokeStyle = COL_AB;
			g.beginPath();
			g.arc(comC.x, comC.y, comR, -phiRad + Math.PI * 0.58, -phiRad + Math.PI * 1.42);
			g.stroke();
			g.strokeStyle = COL_CD;
			g.beginPath();
			g.arc(comC.x, comC.y, comR, -phiRad - Math.PI * 0.42, -phiRad + Math.PI * 0.42);
			g.stroke();
			g.restore();

			/* 電刷 (− 左 / + 右) */
			g.save();
			g.fillStyle = C.ink;
			g.fillRect(comC.x - comR - 10, comC.y - 4, 8, 8);
			g.fillRect(comC.x + comR + 2, comC.y - 4, 8, 8);
			g.restore();
			D.label(g, '−', comC.x - comR - 16, comC.y, { size: 10, mono: true, color: C.inkDim, align: 'center' });
			D.label(g, '+', comC.x + comR + 16, comC.y, { size: 10, mono: true, color: COL_I, align: 'center' });

			if (atDead) {
				D.label(g, '換向！τ = 0', comC.x, comC.y + comR + 13, {
					size: 9.5, mono: true, color: COL_F, align: 'center', bg: C.paper0, pad: 2
				});
			}

			/* τ–φ 曲線圖 */
			var gx, gy, gw, gh;
			if (wide) {
				gx = mW + 26;
				gy = 30;
				gw = W - gx - 16;
				gh = H - 64;
			} else {
				gx = 38;
				gy = mH + 18;
				gw = W - gx - 16;
				gh = H - gy - 34;
			}
			var midY = gy + gh * 0.62;
			var ampY = gh * 0.48;
			var topY = midY - ampY;
			var botY = gy + gh;

			D.label(g, '力偶矩 τ–φ（實線：有換向器）', gx, gy - 12, { size: 9.5, mono: true, color: C.inkDim });
			D.line(g, gx, topY, gx + gw, topY, { color: C.line, width: 0.7 });
			D.arrow(g, gx, midY, gx + gw + 6, midY, { color: C.ink, width: 1.1, head: 5 });
			D.arrow(g, gx, botY, gx, topY - 8, { color: C.ink, width: 1.1, head: 5 });

			var ticks = [0, 90, 180, 270, 360];
			for (k = 0; k < ticks.length; k++) {
				var tx = gx + (ticks[k] / 360) * gw;
				D.line(g, tx, topY, tx, botY, { color: C.line, width: 0.6 });
				D.label(g, ticks[k] + '°', tx, botY + 8, { size: 8.5, mono: true, color: C.inkFaint, align: 'center' });
			}
			D.label(g, 'τ_max', gx - 4, topY, { size: 8, mono: true, color: C.inkFaint, align: 'right' });
			D.label(g, '0', gx - 4, midY, { size: 8, mono: true, color: C.inkFaint, align: 'right' });

			/* 無換向器虛線 (cos φ) */
			var steps = 90;
			var s, fDeg, xx, yy;
			g.save();
			g.strokeStyle = C.inkFaint;
			g.lineWidth = 1;
			g.setLineDash([3, 3]);
			g.beginPath();
			for (s = 0; s <= steps; s++) {
				fDeg = (s / steps) * 360;
				xx = gx + (fDeg / 360) * gw;
				yy = midY - Math.cos(fDeg * DEG) * ampY;
				if (s === 0) g.moveTo(xx, yy);
				else g.lineTo(xx, yy);
			}
			g.stroke();
			g.restore();

			/* 有換向器實線 (|cos φ|) */
			g.save();
			g.strokeStyle = COL_F;
			g.lineWidth = 1.9;
			g.setLineDash(NO_DASH);
			g.beginPath();
			for (s = 0; s <= steps; s++) {
				fDeg = (s / steps) * 360;
				xx = gx + (fDeg / 360) * gw;
				yy = midY - Math.abs(Math.cos(fDeg * DEG)) * ampY;
				if (s === 0) g.moveTo(xx, yy);
				else g.lineTo(xx, yy);
			}
			g.stroke();
			g.restore();

			/* 當前轉角點 */
			var curX = gx + (phi / 360) * gw;
			var curY = midY - Math.abs(cp) * ampY;
			D.dashed(g, curX, curY, curX, midY, { color: COL_F, width: 1, dash: [2, 2] });
			D.dot(g, curX, curY, 4, { color: COL_F, fill: COL_F, stroke: false });
		}

		/* ------------------------------------------------------------ 同步 */

		function sync(redraw, forceTex) {
			var isFlh = state.tab === 'flh';
			gFlh.classList.toggle('ci-hidden', !isFlh);
			gMot.classList.toggle('ci-hidden', isFlh);
			btnFlh.classList.toggle('is-on', isFlh);
			btnMot.classList.toggle('is-on', !isFlh);
			btnFlh.setAttribute('aria-pressed', isFlh ? 'true' : 'false');
			btnMot.setAttribute('aria-pressed', !isFlh ? 'true' : 'false');

			fB.out.textContent = num(state.B, 1) + ' T';
			fI.out.textContent = num(state.I, 1) + ' A';
			fL.out.textContent = num(state.l, 2) + ' m';
			fTh.out.textContent = Math.round(state.theta) + '°';
			fN.out.textContent = state.N + ' 匝';
			var phi = ((state.phi % 360) + 360) % 360;
			fPhi.out.textContent = Math.round(phi) + '°';
			fPhi.input.value = String(Math.round(phi));
			btnPlay.textContent = state.playing ? '暫停' : '播放';

			var now = performance.now ? performance.now() : Date.now();
			var doTex = forceTex || (now - lastTexMs > 100);

			if (isFlh) {
				var F = calcF(state.B, state.I, state.l, state.theta);
				outMain.k.textContent = '磁力 F';
				outMain.v.textContent = num(F, 3) + ' N';
				outAng.k.textContent = '夾角 θ';
				outAng.v.textContent = Math.round(state.theta) + '°';
				outDir.v.textContent = F > 1e-4 ? '垂直向上 (+y)' : '不受磁力（I ∥ B）';
				hint.textContent = '藍＝磁場 B　黃＝電流 I　紅＝磁力 F';
				if (doTex) {
					lastTexMs = now;
					renderTex(texMain, 'F = BIl\\sin\\theta = ' + num(state.B, 1) + '\\times ' + num(state.I, 1) + '\\times ' + num(state.l, 2) + '\\times\\sin ' + Math.round(state.theta) + '^\\circ = ' + num(F, 3) + '\\,\\mathrm{N}');
					liveSub.textContent = 'sin ' + Math.round(state.theta) + '° = ' + num(Math.sin(state.theta * DEG), 3) + ' · θ = 90° 時磁力最大';
				}
			} else {
				var tauMax = state.B * state.I * COIL_A * state.N;
				var tau = calcTau(state.B, state.I, COIL_A, state.N, phi);
				var flipped = (phi >= 90 && phi < 270);
				var dead = Math.abs(Math.cos(phi * DEG)) < 0.06;
				outMain.k.textContent = '力偶矩 τ';
				outMain.v.textContent = num(tau, 3) + ' N·m';
				outAng.k.textContent = '轉角 φ';
				outAng.v.textContent = Math.round(phi) + '°';
				outDir.v.textContent = dead
					? '換向點（τ = 0，電流反轉）'
					: (flipped ? 'B→A 出紙 · 逆時針力偶' : 'A→B 進紙 · 逆時針力偶');
				hint.textContent = '紅實線：有換向器 |cos φ|　虛線：無換向器 cos φ';
				if (doTex) {
					lastTexMs = now;
					renderTex(texMain, '\\tau = BIAN|\\cos\\phi| = ' + num(tauMax, 3) + '\\times |\\cos ' + Math.round(phi) + '^\\circ| = ' + num(tau, 3) + '\\,\\mathrm{N\\cdot m}');
					liveSub.textContent = '延伸課題 · A = 0.01 m² · 最大力偶矩 τ_max = ' + num(tauMax, 3) + ' N·m';
				}
			}

			if (redraw !== false) draw();
		}

		/* ------------------------------------------------------------ 事件 */

		btnFlh.addEventListener('click', function () {
			if (state.tab === 'flh') return;
			state.tab = 'flh';
			sync(true, true);
		});
		btnMot.addEventListener('click', function () {
			if (state.tab === 'motor') return;
			state.tab = 'motor';
			sync(true, true);
		});
		fB.input.addEventListener('input', function () {
			state.B = clamp(parseFloat(fB.input.value), 0.1, 2.0);
			sync(true, true);
		});
		fI.input.addEventListener('input', function () {
			state.I = clamp(parseFloat(fI.input.value), 0.5, 10);
			sync(true, true);
		});
		fL.input.addEventListener('input', function () {
			state.l = clamp(parseFloat(fL.input.value), 0.05, 0.5);
			sync(true, true);
		});
		fTh.input.addEventListener('input', function () {
			state.theta = clamp(parseFloat(fTh.input.value), 0, 180);
			sync(true, true);
		});
		fN.input.addEventListener('input', function () {
			state.N = Math.round(clamp(parseFloat(fN.input.value), 10, 200));
			sync(true, true);
		});
		fPhi.input.addEventListener('input', function () {
			state.playing = false;
			state.phi = clamp(parseFloat(fPhi.input.value), 0, 360);
			sync(true, true);
		});
		btnPlay.addEventListener('click', function () {
			state.playing = !state.playing;
			sync(true, true);
		});

		var offResize = ctx.onResize(draw);

		/* 自檢: θ=90° 與 θ=30° 的 F 值比例為 2:1 */
		(function selfCheck() {
			var f90 = calcF(1.0, 2.0, 0.2, 90);
			var f30 = calcF(1.0, 2.0, 0.2, 30);
			var f0 = calcF(1.0, 2.0, 0.2, 0);
			var worst = Math.max(
				Math.abs(f90 / f30 - 2.0),
				Math.abs(f0),
				Math.abs(calcTau(1, 2, COIL_A, 100, 0) - 2.0)
			);
			mount.setAttribute('data-mo-check', worst < 1e-12 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		sync(false, true);
		if (ctx.reduced) {
			draw();
		} else {
			ctx.raf(function (dt) {
				beadPhase = (beadPhase + dt * (0.25 + 0.08 * state.I)) % 1;
				if (state.tab === 'motor' && state.playing) {
					var omegaDeg = 38 + state.B * state.I * 6;
					state.phi = (state.phi + dt * omegaDeg) % 360;
					sync(false, false);
				}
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
