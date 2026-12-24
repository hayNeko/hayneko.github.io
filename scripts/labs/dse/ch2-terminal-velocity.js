/**
 * ch2-terminal-velocity.js — 自由落體與終端速度 (DSE 物理 · II.b)
 *
 * 左側以高空跳傘動畫同步顯示恆定重力 W = mg（向下）與隨速率平方增長的
 * 空氣阻力 F_d = k_d v²（向上）；右側上下並列 v–t 與 a–t 即時曲線。
 * 開傘瞬間有效阻力係數切為 12 倍，F_d 劇增至遠大於 W，加速度驟跳為負值，
 * 速率隨即急降至新的較低終端速度 v_T。
 */
(function () {
	'use strict';

	var G = 9.81;
	var CHUTE_MULT = 12;
	var M_MIN = 40;
	var M_MAX = 110;
	var KD_MIN = 0.15;
	var KD_MAX = 0.60;
	var SUB_DT = 0.005;
	var WIN_T = 24;
	var HIST_CAP = 320;
	var SAMPLE_DT = 0.08;
	var CLOUD_N = 7;
	var STREAK_N = 10;

	window.DSELab.define('terminal-velocity', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;
		var doc = document;

		var state = {
			m: 70,
			kd: 0.25,
			chute: false,
			playing: !ctx.reduced,
			t: 0,
			v: 0,
			a: G,
			yDrop: 0,
			chuteAnim: 0,
			minASeen: 0
		};

		var view = null;
		var stopRaf = null;
		var sampleAcc = 0;
		var uiAcc = 0;
		var simStepAcc = 0;

		/* 預配置歷史環形緩衝區與背景粒子，每幀不配置任何陣列 */
		var histT = new Float32Array(HIST_CAP);
		var histV = new Float32Array(HIST_CAP);
		var histA = new Float32Array(HIST_CAP);
		var histVt = new Float32Array(HIST_CAP);
		var histCount = 0;
		var histHead = 0;

		var cloudX = new Float32Array(CLOUD_N);
		var cloudY = new Float32Array(CLOUD_N);
		var cloudS = new Float32Array(CLOUD_N);
		var streakX = new Float32Array(STREAK_N);
		var streakY = new Float32Array(STREAK_N);
		var streakL = new Float32Array(STREAK_N);

		var NO_DASH = [];
		var DASH_4 = [4, 4];
		var DASH_2 = [2, 3];

		var geo = {
			animX: 0, animY: 0, animW: 0, animH: 0,
			plotX: 0, plotW: 0,
			vTop: 0, vH: 0,
			aTop: 0, aH: 0
		};

		var oLine = { color: '', width: 1, dash: null };
		var oArrow = { color: '', width: 1.5, head: 7, dash: null };
		var oLabel = { color: '', size: 10, align: 'left', baseline: 'middle', mono: true, bg: null, pad: 3 };
		var oFrame = { color: '', width: 1, dash: null };
		var oDot = { color: '', fill: '', stroke: false, width: 1 };

		(function initParticles() {
			var i;
			for (i = 0; i < CLOUD_N; i++) {
				cloudX[i] = ((i * 0.37 + 0.14) % 0.84) + 0.08;
				cloudY[i] = (i + 0.3) / CLOUD_N;
				cloudS[i] = 0.72 + ((i * 29) % 10) * 0.055;
			}
			for (i = 0; i < STREAK_N; i++) {
				streakX[i] = ((i * 0.29 + 0.09) % 0.88) + 0.06;
				streakY[i] = (i + 0.17) / STREAK_N;
				streakL[i] = 0.65 + ((i * 17) % 10) * 0.07;
			}
		})();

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
			oArrow.head = head == null ? 7 : head;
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

		function frm(g, x, y, w, h, color) {
			oFrame.color = color;
			oFrame.width = 1;
			oFrame.dash = NO_DASH;
			D.frame(g, x, y, w, h, oFrame);
		}

		function dot(g, x, y, r, color) {
			oDot.color = color;
			oDot.fill = color;
			oDot.stroke = false;
			D.dot(g, x, y, r, oDot);
		}

		/* ---------------------------------------------------------------- 物理 */

		function kEff(kd, chute) {
			return chute ? kd * CHUTE_MULT : kd;
		}

		function accelAt(v, m, ke) {
			return G - (ke / m) * v * v;
		}

		function termV(m, ke) {
			return Math.sqrt((m * G) / ke);
		}

		function rk4Step(v, m, ke, h) {
			var k1 = accelAt(v, m, ke);
			var v2 = Math.max(0, v + 0.5 * h * k1);
			var k2 = accelAt(v2, m, ke);
			var v3 = Math.max(0, v + 0.5 * h * k2);
			var k3 = accelAt(v3, m, ke);
			var v4 = Math.max(0, v + h * k3);
			var k4 = accelAt(v4, m, ke);
			var next = v + (h / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
			return next < 0 ? 0 : next;
		}

		function pushSample() {
			var ke = kEff(state.kd, state.chute);
			histT[histHead] = state.t;
			histV[histHead] = state.v;
			histA[histHead] = state.a;
			histVt[histHead] = termV(state.m, ke);
			histHead = (histHead + 1) % HIST_CAP;
			if (histCount < HIST_CAP) histCount++;
		}

		function resetSim(keepPlay) {
			state.t = 0;
			state.v = 0;
			state.yDrop = 0;
			state.chute = false;
			state.chuteAnim = 0;
			state.minASeen = 0;
			state.a = G;
			histCount = 0;
			histHead = 0;
			sampleAcc = 0;
			simStepAcc = 0;
			if (!keepPlay) state.playing = !ctx.reduced;
			pushSample();
			if (ctx.reduced) {
				/* 減少動態模式下預先計算 10 s 軌跡，靜態即呈現完整的趨近終端速度曲線 */
				var i, steps = 2000;
				var ke = kEff(state.kd, false);
				for (i = 0; i < steps; i++) {
					state.v = rk4Step(state.v, state.m, ke, SUB_DT);
					state.t += SUB_DT;
					state.a = accelAt(state.v, state.m, ke);
					sampleAcc += SUB_DT;
					if (sampleAcc >= SAMPLE_DT) {
						sampleAcc -= SAMPLE_DT;
						pushSample();
					}
				}
			}
			syncControls();
			syncLive();
			draw();
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '自由落體與終端速度模擬：左側顯示跳傘員重力與空氣阻力箭頭，右側顯示即時 v–t 與 a–t 曲線');
		wrap.appendChild(canvas);
		wrap.appendChild(mk('p', 'dl-hint', '降落途中按「開傘」觀察阻力暴增與負加速度'));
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

		var gParam = fieldGroup('物體與空氣阻力');
		var mF = sliderField(gParam, 'tv-m', '質量 m', M_MIN, M_MAX, 1, state.m);
		var kdF = sliderField(gParam, 'tv-kd', '阻力係數 k_d', KD_MIN, KD_MAX, 0.01, state.kd);

		var gCtrl = fieldGroup('控制');
		var segCtrl = mk('div', 'dl-seg');
		var chuteBtn = mk('button', 'dl-btn c2x-btn--accent', '開傘');
		chuteBtn.type = 'button';
		chuteBtn.setAttribute('aria-pressed', 'false');
		var playBtn = mk('button', 'dl-btn', '暫停');
		playBtn.type = 'button';
		var resetBtn = mk('button', 'dl-btn', '重設');
		resetBtn.type = 'button';
		segCtrl.appendChild(chuteBtn);
		segCtrl.appendChild(playBtn);
		segCtrl.appendChild(resetBtn);
		gCtrl.appendChild(segCtrl);

		var metaRow = mk('div', 'c2x-meta');
		var chuteBadge = mk('span', 'dl-badge', '自由落體 · 1× k_d');
		metaRow.appendChild(chuteBadge);
		gCtrl.appendChild(metaRow);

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
		var outV = readout('目前速率 v', true);
		var outA = readout('加速度 a', true);
		var outFd = readout('空氣阻力 F_d', true);
		var outVt = readout('終端速度 v_T', true);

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

		var note = mk('p', 'dl-note', '取向下為正（g = 9.81 m/s²），時間與速率均按實時 1:1 積分；左側氣流與力箭頭採示意比例尺（開傘瞬間阻力遠大於重力，上指箭頭依畫框上限裁切並標示實值）。');
		if (ctx.reduced) note.textContent += ' 已依系統減少動態設定預先繪出靜態 10 s 軌跡，可按「播放」手動啟動。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ---------------------------------------------------------------- 版面 */

		function layout(W, H) {
			var pad = Math.max(8, Math.round(W * 0.02));
			var botPad = 24;
			var gap = Math.max(8, Math.round(W * 0.022));
			var usableW = Math.max(120, W - pad * 2);
			var usableH = Math.max(80, H - pad - botPad);

			geo.animX = pad;
			geo.animY = pad;
			geo.animW = Math.max(92, Math.round(usableW * 0.39));
			geo.animH = usableH;

			geo.plotX = geo.animX + geo.animW + gap;
			geo.plotW = Math.max(92, usableW - geo.animW - gap);

			var pGap = Math.max(6, Math.round(usableH * 0.04));
			geo.vTop = pad;
			geo.vH = Math.max(36, Math.round((usableH - pGap) * 0.52));
			geo.aTop = geo.vTop + geo.vH + pGap;
			geo.aH = Math.max(36, usableH - geo.vH - pGap);
		}

		/* ---------------------------------------------------------------- 繪製 */

		function drawSkydiver(g, cx, cy, openFrac, vRatio) {
			g.save();
			g.strokeStyle = C.ink;
			g.fillStyle = C.ink;
			g.lineCap = 'round';
			g.lineJoin = 'round';

			var sway = openFrac > 0.05 ? Math.sin(state.t * 2.2) * 2.5 * openFrac : 0;

			/* 降落傘 */
			if (openFrac > 0.02) {
				var canopyR = (18 + 14 * openFrac) * (geo.animW < 130 ? 0.78 : 1);
				var canopyY = cy - (26 + 24 * openFrac);
				var cxC = cx + sway;
				var leftX = cxC - canopyR;
				var rightX = cxC + canopyR;

				/* 傘繩 */
				g.strokeStyle = C.inkDim;
				g.lineWidth = 0.9;
				g.beginPath();
				g.moveTo(leftX + 2, canopyY);
				g.lineTo(cx, cy - 8);
				g.moveTo(cxC - canopyR * 0.38, canopyY - canopyR * 0.12);
				g.lineTo(cx, cy - 8);
				g.moveTo(cxC + canopyR * 0.38, canopyY - canopyR * 0.12);
				g.lineTo(cx, cy - 8);
				g.moveTo(rightX - 2, canopyY);
				g.lineTo(cx, cy - 8);
				g.stroke();

				/* 傘衣半弧 */
				g.beginPath();
				g.arc(cxC, canopyY, canopyR, Math.PI, 0, false);
				g.quadraticCurveTo(cxC + canopyR * 0.5, canopyY - canopyR * 0.22, cxC, canopyY);
				g.quadraticCurveTo(cxC - canopyR * 0.5, canopyY - canopyR * 0.22, leftX, canopyY);
				g.closePath();
				g.fillStyle = C.accentSoft || 'rgba(154, 42, 42, 0.14)';
				g.fill();
				g.strokeStyle = C.accent;
				g.lineWidth = 1.5;
				g.stroke();
			}

			/* 跳傘員：自由落體為俯姿，開傘後轉直立懸吊姿態 */
			var bodyScale = geo.animW < 130 ? 0.78 : 1;
			g.strokeStyle = C.ink;
			g.fillStyle = C.ink;
			g.lineWidth = 2 * bodyScale;

			if (openFrac < 0.45) {
				/* 自由落體大字姿態 */
				var flutter = Math.sin(state.t * 14) * 1.4 * clamp(vRatio, 0, 1);
				/* 軀幹 */
				g.beginPath();
				g.moveTo(cx - 10 * bodyScale, cy);
				g.quadraticCurveTo(cx, cy + 3 * bodyScale, cx + 10 * bodyScale, cy);
				g.stroke();
				/* 頭盔 */
				g.beginPath();
				g.arc(cx + 13 * bodyScale, cy - 2 * bodyScale, 3.8 * bodyScale, 0, Math.PI * 2);
				g.fill();
				/* 手臂上揚 */
				g.lineWidth = 1.6 * bodyScale;
				g.beginPath();
				g.moveTo(cx + 7 * bodyScale, cy);
				g.lineTo(cx + 14 * bodyScale, cy - (8 + flutter) * bodyScale);
				g.moveTo(cx + 4 * bodyScale, cy + 1 * bodyScale);
				g.lineTo(cx + 9 * bodyScale, cy - (7 - flutter) * bodyScale);
				/* 雙腿彎曲上揚 */
				g.moveTo(cx - 9 * bodyScale, cy);
				g.lineTo(cx - 16 * bodyScale, cy - (7 - flutter) * bodyScale);
				g.moveTo(cx - 7 * bodyScale, cy + 1 * bodyScale);
				g.lineTo(cx - 13 * bodyScale, cy - (6 + flutter) * bodyScale);
				g.stroke();
			} else {
				/* 開傘後直立懸吊 */
				g.beginPath();
				g.arc(cx, cy - 11 * bodyScale, 3.6 * bodyScale, 0, Math.PI * 2);
				g.fill();
				g.beginPath();
				g.moveTo(cx, cy - 7 * bodyScale);
				g.lineTo(cx, cy + 5 * bodyScale);
				/* 手抓傘帶 */
				g.lineWidth = 1.5 * bodyScale;
				g.moveTo(cx, cy - 5 * bodyScale);
				g.lineTo(cx - 6 * bodyScale, cy - 10 * bodyScale);
				g.moveTo(cx, cy - 5 * bodyScale);
				g.lineTo(cx + 6 * bodyScale, cy - 10 * bodyScale);
				/* 腿 */
				g.moveTo(cx, cy + 5 * bodyScale);
				g.lineTo(cx - 4 * bodyScale, cy + 14 * bodyScale);
				g.moveTo(cx, cy + 5 * bodyScale);
				g.lineTo(cx + 4 * bodyScale, cy + 14 * bodyScale);
				g.stroke();
			}
			g.restore();
		}

		function drawAnimPane(g) {
			var x = geo.animX;
			var y = geo.animY;
			var w = geo.animW;
			var h = geo.animH;
			var ke = kEff(state.kd, state.chute);
			var Wf = state.m * G;
			var Fd = ke * state.v * state.v;
			var vtCur = termV(state.m, ke);
			var vRatio = vtCur > 0 ? state.v / vtCur : 0;
			var i;

			g.save();
			g.beginPath();
			g.rect(x, y, w, h);
			g.clip();

			/* 淡天紙底 */
			g.fillStyle = C.paper1 || C.paper0;
			g.fillRect(x, y, w, h);

			/* 流動雲層（隨速率向上滑過） */
			g.strokeStyle = C.line;
			g.fillStyle = C.paper0;
			g.lineWidth = 1;
			for (i = 0; i < CLOUD_N; i++) {
				var cyP = y + cloudY[i] * h;
				var cxP = x + cloudX[i] * w;
				var cw = 16 * cloudS[i];
				var ch = 6.5 * cloudS[i];
				g.beginPath();
				g.ellipse(cxP, cyP, cw, ch, 0, 0, Math.PI * 2);
				g.fill();
				g.stroke();
			}

			/* 向上氣流線 */
			if (state.v > 0.5) {
				var lenBoost = clamp(state.v / 55, 0.15, 1.4);
				g.strokeStyle = C.lineStrong || C.line;
				g.lineWidth = 1;
				g.beginPath();
				for (i = 0; i < STREAK_N; i++) {
					var sx = x + streakX[i] * w;
					var sy = y + streakY[i] * h;
					var sl = (10 + 22 * lenBoost) * streakL[i];
					g.moveTo(sx, sy);
					g.lineTo(sx, sy + sl);
				}
				g.stroke();
			}

			var cx = x + w * 0.5;
			var cy = y + h * (state.chuteAnim > 0.3 ? 0.56 : 0.48);

			/* 力箭頭比例：同比例尺繪製 W（向下）與 F_d（向上） */
			var maxUp = Math.max(18, cy - (y + 24));
			var maxDn = Math.max(18, (y + h - 22) - cy);
			var refLen = Math.min(maxDn * 0.72, 48);
			var pxPerN = refLen / (70 * G);
			var lenW = clamp(Wf * pxPerN, 16, maxDn - 4);
			var rawFdLen = Fd * pxPerN;
			var fdClipped = rawFdLen > maxUp - 4;
			var lenFd = Fd > 0.5 ? Math.min(rawFdLen, maxUp - 4) : 0;

			/* 先畫跳傘員，再畫清晰力箭頭（略偏水平免擋身影） */
			drawSkydiver(g, cx, cy, state.chuteAnim, vRatio);

			/* 向下重力 W = mg */
			var wx = cx - 4;
			arw(g, wx, cy + 4, wx, cy + 4 + lenW, C.ink, 1.8, 7);
			lbl(g, 'W ' + num(Wf, 0) + 'N', wx - 5, cy + 4 + lenW * 0.65, C.ink, 9.5, 'right', 'middle', C.paper0);

			/* 向上空氣阻力 F_d */
			if (lenFd >= 4) {
				var fx = cx + 4;
				arw(g, fx, cy - 4, fx, cy - 4 - lenFd, C.accent, fdClipped ? 2.2 : 1.8, 7);
				if (fdClipped) {
					/* 開傘瞬間 F_d >> W 雙箭頭尖端提示超出比例尺 */
					arw(g, fx, cy - 12, fx, cy - 4 - lenFd + 8, C.accent, 1.8, 6);
				}
				var fdTag = 'F_d ' + num(Fd, 0) + 'N' + (fdClipped ? ' ↑' : '');
				lbl(g, fdTag, fx + 6, Math.max(y + 24, cy - 4 - lenFd * 0.65), C.accent, 9.5, 'left', 'middle', C.paper0);
			}

			/* 左上標題 */
			lbl(g, state.chute ? '開傘減速' : '高空自由落體', x + 7, y + 11, C.inkDim, 10, 'left', 'middle', C.paper0);
			/* 底部即時狀態 */
			var statusTxt = Math.abs(state.a) < 0.08 && state.v > 1
				? '達終端速度 a ≈ 0'
				: (state.a < -0.1 ? 'F_d > W（減速）' : 'W > F_d（加速）');
			lbl(g, statusTxt, cx, y + h - 10, state.a < -0.1 ? C.accent : C.inkDim, 9.5, 'center', 'middle', C.paper0);

			g.restore();
			frm(g, x, y, w, h, C.line);
		}

		function drawVTGraph(g) {
			var x = geo.plotX;
			var y = geo.vTop;
			var w = geo.plotW;
			var h = geo.vH;
			var pL = x + 32;
			var pR = x + w - 10;
			var pT = y + 18;
			var pB = y + h - 18;
			var pW = Math.max(20, pR - pL);
			var pH = Math.max(18, pB - pT);

			frm(g, x, y, w, h, C.line);
			lbl(g, 'v–t 曲線', x + 6, y + 9, C.inkDim, 10, 'left', 'middle');

			var ke = kEff(state.kd, state.chute);
			var vtNow = termV(state.m, ke);
			var vtFree = termV(state.m, state.kd);
			var vMax = Math.max(20, Math.ceil(Math.max(vtFree, state.v) * 1.18 / 10) * 10);

			var tEnd = state.t > WIN_T ? state.t : WIN_T;
			var tStart = tEnd - WIN_T;

			/* 網格與軸 */
			ln(g, pL, pT, pL, pB, C.lineStrong, 1, NO_DASH);
			ln(g, pL, pB, pR, pB, C.lineStrong, 1, NO_DASH);
			lbl(g, '0', pL - 4, pB, C.inkFaint, 9, 'right', 'middle');
			lbl(g, num(vMax, 0), pL - 4, pT + 2, C.inkFaint, 9, 'right', 'middle');
			lbl(g, 'm/s', pL - 4, (pT + pB) * 0.5, C.inkFaint, 8.5, 'right', 'middle');
			lbl(g, num(tStart, 0) + 's', pL, pB + 9, C.inkFaint, 8.5, 'left', 'middle');
			lbl(g, num(tEnd, 0) + 's', pR, pB + 9, C.inkFaint, 8.5, 'right', 'middle');

			/* 終端速度水平虛線 */
			var vtY = pB - (vtNow / vMax) * pH;
			if (vtY >= pT && vtY <= pB) {
				ln(g, pL, vtY, pR, vtY, C.accent, 1.1, DASH_4);
				lbl(g, 'v_T=' + num(vtNow, 1), pR - 2, Math.max(pT + 7, vtY - 7), C.accent, 9, 'right', 'middle', C.paper0);
			}

			/* v(t) 曲線 */
			if (histCount > 1) {
				g.save();
				g.beginPath();
				g.rect(pL, pT, pW, pH);
				g.clip();
				g.strokeStyle = C.ink;
				g.lineWidth = 1.6;
				g.lineJoin = 'round';
				g.setLineDash(NO_DASH);
				g.beginPath();
				var started = false;
				var startIdx = (histHead - histCount + HIST_CAP) % HIST_CAP;
				var i, idx, px, py, lastX = pL, lastY = pB;
				for (i = 0; i < histCount; i++) {
					idx = (startIdx + i) % HIST_CAP;
					px = pL + ((histT[idx] - tStart) / WIN_T) * pW;
					py = pB - (histV[idx] / vMax) * pH;
					if (!started) {
						g.moveTo(px, py);
						started = true;
					} else {
						g.lineTo(px, py);
					}
					lastX = px;
					lastY = py;
				}
				g.stroke();
				g.restore();
				dot(g, clamp(lastX, pL, pR), clamp(lastY, pT, pB), 2.8, C.accent);
			}
		}

		function drawATGraph(g) {
			var x = geo.plotX;
			var y = geo.aTop;
			var w = geo.plotW;
			var h = geo.aH;
			var pL = x + 32;
			var pR = x + w - 10;
			var pT = y + 18;
			var pB = y + h - 18;
			var pW = Math.max(20, pR - pL);
			var pH = Math.max(18, pB - pT);

			frm(g, x, y, w, h, C.line);
			lbl(g, 'a–t 曲線', x + 6, y + 9, C.inkDim, 10, 'left', 'middle');

			var aMax = 12;
			var aMin = -28;
			var spanA = aMax - aMin;
			var zeroY = pT + (aMax / spanA) * pH;
			var gY = pT + ((aMax - G) / spanA) * pH;

			var tEnd = state.t > WIN_T ? state.t : WIN_T;
			var tStart = tEnd - WIN_T;

			/* 座標軸與參考線 */
			ln(g, pL, pT, pL, pB, C.lineStrong, 1, NO_DASH);
			ln(g, pL, zeroY, pR, zeroY, C.lineStrong, 1, NO_DASH);
			ln(g, pL, gY, pR, gY, C.line, 1, DASH_2);
			lbl(g, '+g', pL - 4, gY, C.inkFaint, 8.5, 'right', 'middle');
			lbl(g, '0', pL - 4, zeroY, C.inkDim, 9, 'right', 'middle');
			lbl(g, num(aMin, 0), pL - 4, pB - 2, C.inkFaint, 8.5, 'right', 'middle');
			lbl(g, num(tStart, 0) + 's', pL, pB + 9, C.inkFaint, 8.5, 'left', 'middle');
			lbl(g, num(tEnd, 0) + 's', pR, pB + 9, C.inkFaint, 8.5, 'right', 'middle');

			if (state.minASeen < aMin) {
				lbl(g, '尖峰 ' + num(state.minASeen, 1) + ' m/s²', pR - 2, pB - 8, C.accent, 8.5, 'right', 'middle', C.paper0);
			}

			if (histCount > 1) {
				g.save();
				g.beginPath();
				g.rect(pL, pT, pW, pH);
				g.clip();
				g.strokeStyle = C.accent;
				g.lineWidth = 1.5;
				g.lineJoin = 'round';
				g.setLineDash(NO_DASH);
				g.beginPath();
				var started = false;
				var startIdx = (histHead - histCount + HIST_CAP) % HIST_CAP;
				var i, idx, px, py, lastX = pL, lastY = zeroY;
				for (i = 0; i < histCount; i++) {
					idx = (startIdx + i) % HIST_CAP;
					px = pL + ((histT[idx] - tStart) / WIN_T) * pW;
					py = pT + ((aMax - histA[idx]) / spanA) * pH;
					if (!started) {
						g.moveTo(px, py);
						started = true;
					} else {
						g.lineTo(px, py);
					}
					lastX = px;
					lastY = py;
				}
				g.stroke();
				g.restore();
				dot(g, clamp(lastX, pL, pR), clamp(lastY, pT, pB), 2.6, C.accent);
			}
		}

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			layout(W, H);
			drawAnimPane(g);
			drawVTGraph(g);
			drawATGraph(g);
		}

		/* ---------------------------------------------------------------- 讀數與公式 */

		function syncControls() {
			mF.out.textContent = num(state.m, 0) + ' kg';
			kdF.out.textContent = num(state.kd, 2) + ' kg/m';
			chuteBtn.textContent = state.chute ? '收傘' : '開傘';
			chuteBtn.setAttribute('aria-pressed', state.chute ? 'true' : 'false');
			if (state.chute) {
				chuteBtn.classList.add('is-on');
				chuteBadge.classList.add('c2x-badge--accent');
				chuteBadge.textContent = '已開傘 · 12× k_d = ' + num(kEff(state.kd, true), 2) + ' kg/m';
			} else {
				chuteBtn.classList.remove('is-on');
				chuteBadge.classList.remove('c2x-badge--accent');
				chuteBadge.textContent = '自由落體 · k_d = ' + num(state.kd, 2) + ' kg/m';
			}
			playBtn.textContent = state.playing ? '暫停' : '播放';
			playBtn.setAttribute('aria-pressed', state.playing ? 'true' : 'false');
			if (state.playing) playBtn.classList.add('is-on');
			else playBtn.classList.remove('is-on');
		}

		function syncLive() {
			var ke = kEff(state.kd, state.chute);
			var Wf = state.m * G;
			var Fd = ke * state.v * state.v;
			var Fnet = Wf - Fd;
			var a = Fnet / state.m;
			var vt = termV(state.m, ke);

			outV.textContent = num(state.v, 2) + ' m/s';
			outA.textContent = num(a, 2) + ' m/s²';
			outFd.textContent = num(Fd, 1) + ' N';
			outVt.textContent = num(vt, 2) + ' m/s';

			var kSym = state.chute ? '12k_d' : 'k_d';
			renderTex(
				tex1,
				'F_{\\text{net}} = mg - F_d = ' + num(Wf, 1) + ' - ' + num(Fd, 1) + ' = ' + num(Fnet, 1) + '\\ \\text{N}'
			);
			sub1.textContent = 'a = F_net / m = ' + num(a, 2) + ' m/s²  (W = ' + num(Wf, 1) + ' N)';

			renderTex(
				tex2,
				'v_T = \\sqrt{\\frac{mg}{' + kSym + '}} = \\sqrt{\\frac{' + num(state.m, 0) + '\\times 9.81}{' + num(ke, 2) + '}} = ' + num(vt, 2) + '\\ \\text{m/s}'
			);
			sub2.textContent = state.chute
				? '開傘阻力 12×：v_T 降為自由落體的 1/√12 ≈ 28.9%'
				: '當 F_d = mg 時合力為零，進入等速終端狀態';
		}

		/* ---------------------------------------------------------------- 步進 */

		function step(dt) {
			var ke = kEff(state.kd, state.chute);
			if (state.playing && dt > 0) {
				simStepAcc += dt;
				while (simStepAcc >= SUB_DT) {
					state.v = rk4Step(state.v, state.m, ke, SUB_DT);
					state.t += SUB_DT;
					state.yDrop += state.v * SUB_DT;
					state.a = accelAt(state.v, state.m, ke);
					if (state.a < state.minASeen) state.minASeen = state.a;
					simStepAcc -= SUB_DT;
					sampleAcc += SUB_DT;
					if (sampleAcc >= SAMPLE_DT) {
						sampleAcc -= SAMPLE_DT;
						pushSample();
					}
				}

				/* 雲與氣流線依目前速率向上捲動 */
				var scrollCloud = state.v * dt * 0.0085;
				var scrollStreak = state.v * dt * 0.028;
				var i;
				for (i = 0; i < CLOUD_N; i++) {
					cloudY[i] -= scrollCloud * cloudS[i];
					if (cloudY[i] < -0.1) cloudY[i] += 1.2;
				}
				for (i = 0; i < STREAK_N; i++) {
					streakY[i] -= scrollStreak * streakL[i];
					if (streakY[i] < -0.15) streakY[i] += 1.3;
				}

				/* 傘衣張開／收起平滑過渡 */
				var targetAnim = state.chute ? 1 : 0;
				if (state.chuteAnim !== targetAnim) {
					var rate = dt / 0.28;
					if (state.chuteAnim < targetAnim) state.chuteAnim = Math.min(1, state.chuteAnim + rate);
					else state.chuteAnim = Math.max(0, state.chuteAnim - rate);
				}

				uiAcc += dt;
				if (uiAcc >= 0.1) {
					uiAcc = 0;
					syncLive();
				}
				draw();
			}
		}

		/* ---------------------------------------------------------------- 事件 */

		function onMInput() {
			state.m = clamp(parseFloat(mF.input.value), M_MIN, M_MAX);
			state.a = accelAt(state.v, state.m, kEff(state.kd, state.chute));
			syncControls();
			syncLive();
			draw();
		}

		function onKdInput() {
			state.kd = clamp(parseFloat(kdF.input.value), KD_MIN, KD_MAX);
			state.a = accelAt(state.v, state.m, kEff(state.kd, state.chute));
			syncControls();
			syncLive();
			draw();
		}

		function onChuteClick() {
			state.chute = !state.chute;
			if (ctx.reduced) state.chuteAnim = state.chute ? 1 : 0;
			state.a = accelAt(state.v, state.m, kEff(state.kd, state.chute));
			if (state.a < state.minASeen) state.minASeen = state.a;
			pushSample();
			syncControls();
			syncLive();
			draw();
		}

		function onPlayClick() {
			state.playing = !state.playing;
			syncControls();
			if (state.playing) draw();
		}

		function onResetClick() {
			resetSim(false);
		}

		mF.input.addEventListener('input', onMInput);
		kdF.input.addEventListener('input', onKdInput);
		chuteBtn.addEventListener('click', onChuteClick);
		playBtn.addEventListener('click', onPlayClick);
		resetBtn.addEventListener('click', onResetClick);

		var offResize = ctx.onResize(draw);

		/* 自檢：m=70, k_d=0.25 → v_T = sqrt(70*9.81/0.25) ≈ 52.41 m/s 且 v=v_T 時 a=0 */
		(function selfCheck() {
			var worst = 0;
			var vt = termV(70, 0.25);
			var expectedVt = Math.sqrt((70 * G) / 0.25);
			worst = Math.max(worst, Math.abs(vt - expectedVt));
			worst = Math.max(worst, Math.abs(vt - 52.40992272461485));
			worst = Math.max(worst, Math.abs(accelAt(vt, 70, 0.25)));
			var vtChute = termV(70, kEff(0.25, true));
			worst = Math.max(worst, Math.abs(vtChute - vt / Math.sqrt(CHUTE_MULT)));
			mount.setAttribute('data-tv-check', worst < 1e-9 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		resetSim(false);
		stopRaf = ctx.raf(function (dt) {
			step(dt);
		});

		return {
			destroy: function () {
				if (stopRaf) stopRaf();
				mF.input.removeEventListener('input', onMInput);
				kdF.input.removeEventListener('input', onKdInput);
				chuteBtn.removeEventListener('click', onChuteClick);
				playBtn.removeEventListener('click', onPlayClick);
				resetBtn.removeEventListener('click', onResetClick);
				offResize();
			}
		};
	});
})();
