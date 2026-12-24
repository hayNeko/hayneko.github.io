/**
 * ch3-ripple-interference.js — III.a 水波槽雙源干涉與波的疊加
 *
 * 模式一（水波槽 2D）：離屏低解析度 ImageData（140×88，只配置一次、零每幀 GC）
 * 即時繪製雙點波源干涉場，可疊繪理論腹線／節線雙曲線與拖動探針 P 量度程差 Δx = |r₁ − r₂|。
 * 模式二（脈衝疊加）：兩列高斯脈衝相向行進，展示疊加原理與彼此穿過互不干擾。
 */
(function () {
	'use strict';

	window.DSELab.define('ripple-interference', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;
		var TAU = Math.PI * 2;

		/* 2D 水波槽參數（cm） */
		var TANK_W = 16.0;
		var TANK_H = 10.0;
		var SRC_X = 2.4;
		var SRC_CY = 5.0;
		var FREQ_TANK = 1.2; /* 示意頻率 1.2 Hz，便於肉眼觀察波峰推進 */
		var D_MIN = 2.0;
		var D_MAX = 7.6;
		var LAM_MIN = 0.8;
		var LAM_MAX = 2.8;

		/* 離屏場緩衝：全程僅配置一次，每幀零陣列配置 */
		var IMG_W = 140;
		var IMG_H = 88;
		var IMG_N = IMG_W * IMG_H;
		var offCanvas = document.createElement('canvas');
		offCanvas.width = IMG_W;
		offCanvas.height = IMG_H;
		var offCtx = offCanvas.getContext('2d');
		var imgData = offCtx.createImageData(IMG_W, IMG_H);
		var pixels = imgData.data;
		var r1Grid = new Float32Array(IMG_N);
		var r2Grid = new Float32Array(IMG_N);
		var cachedD = -1;

		/* 脈衝疊加參數（m, s） */
		var P_SPAN = 12.0;
		var P_V = 2.4;
		var P_W = 0.72;
		var P_X1_0 = 2.0;
		var P_X2_0 = 10.0;
		var P_TMAX = 3.4;

		/* 預配置虛線陣列，避免每幀配置 */
		var NO_DASH = [];
		var DASH_NODAL = [5, 4];
		var DASH_RAY = [4, 3];
		var DASH_PULSE = [5, 4];
		var DASH_CENTER = [2, 3];

		var state = {
			mode: 'tank',       /* 'tank' | 'pulse' */
			d: 4.8,
			lam: 1.6,
			antiPhase: false,
			showLines: true,
			px: 10.6,
			py: 2.9,
			playing: true,
			pulseSame: true,
			pt: 1.0
		};

		var tankTime = 0;
		var dragging = false;
		var view = null;
		var lastLiveMs = 0;
		var geo = {
			tx: 0, ty: 0, tw: 1, th: 1, scale: 1,
			pl: 0, pr: 1, pw: 1, pcy: 1, pamp: 1
		};

		function mk(tag, cls, text) {
			var n = document.createElement(tag);
			if (cls) n.className = cls;
			if (text != null) n.textContent = text;
			return n;
		}
		function num(v, d) {
			return typeof v === 'number' && isFinite(v) ? v.toFixed(d) : '—';
		}
		function renderTex(node, src) {
			if (!node) return;
			if (ctx.katex) {
				ctx.katex(node, src, false);
				return;
			}
			if (node.__tex === src) return;
			node.__tex = src;
			if (window.katex) {
				try {
					window.katex.render(src, node, { throwOnError: false, displayMode: false });
					return;
				} catch (e) {}
			}
			node.textContent = src;
		}

		/* ---------------------------------------------------------------- 物理工具 */

		function classifyInterference(ratio, antiPhase) {
			var eff = antiPhase ? ratio + 0.5 : ratio;
			var distInt = Math.abs(eff - Math.round(eff));
			if (distInt <= 0.12) return 'constructive';
			if (distInt >= 0.38) return 'destructive';
			return 'intermediate';
		}

		function rebuildDistGrid(d) {
			if (Math.abs(d - cachedD) < 1e-6) return;
			cachedD = d;
			var y1 = SRC_CY - d * 0.5;
			var y2 = SRC_CY + d * 0.5;
			var idx = 0;
			var j, i, x, y, dx, dy1, dy2;
			for (j = 0; j < IMG_H; j++) {
				y = ((j + 0.5) / IMG_H) * TANK_H;
				dy1 = y - y1;
				dy2 = y - y2;
				for (i = 0; i < IMG_W; i++) {
					x = ((i + 0.5) / IMG_W) * TANK_W;
					dx = x - SRC_X;
					r1Grid[idx] = Math.sqrt(dx * dx + dy1 * dy1);
					r2Grid[idx] = Math.sqrt(dx * dx + dy2 * dy2);
					idx++;
				}
			}
		}

		function pulseVal(x, center, amp) {
			var u = (x - center) / P_W;
			return amp * Math.exp(-u * u);
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas dl-canvas--drag');
		canvas.style.touchAction = 'none';
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '水波槽雙源干涉圖樣與一維脈衝疊加互動模擬');
		var hint = mk('p', 'dl-hint', '拖動探針 P 量度程差 Δx = |r₁ − r₂|');
		wrap.appendChild(canvas);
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
		function makeBtn(parent, text, pressed) {
			var b = mk('button', 'dl-btn' + (pressed ? ' is-on' : ''), text);
			b.type = 'button';
			b.setAttribute('aria-pressed', pressed ? 'true' : 'false');
			parent.appendChild(b);
			return b;
		}
		function setBtn(btn, on) {
			btn.setAttribute('aria-pressed', on ? 'true' : 'false');
			if (on) btn.classList.add('is-on');
			else btn.classList.remove('is-on');
		}
		function addReadout(parent, key, derived) {
			var box = mk('span', 'dl-readout');
			box.appendChild(mk('span', 'dl-readout__k', key));
			var val = mk('span', 'dl-readout__v' + (derived ? ' is-derived' : ''), '—');
			box.appendChild(val);
			parent.appendChild(box);
			return val;
		}

		/* 模式切換 */
		var gMode = fieldGroup('實驗模式');
		var modeSeg = mk('div', 'dl-seg');
		var btnTank = makeBtn(modeSeg, '水波槽雙源干涉', true);
		var btnPulse = makeBtn(modeSeg, '脈衝疊加原理', false);
		gMode.appendChild(modeSeg);

		/* 模式一控制項 */
		var gTankCtrl = fieldGroup('波源與波長');
		var dF = sliderField(gTankCtrl, 'ri-d', '波源間距 d', D_MIN, D_MAX, 0.1, state.d);
		var lamF = sliderField(gTankCtrl, 'ri-lam', '波長 λ', LAM_MIN, LAM_MAX, 0.05, state.lam);

		var gPhase = fieldGroup('相位與輔助線');
		var phaseSeg = mk('div', 'dl-seg');
		var btnInPhase = makeBtn(phaseSeg, '同相 (Δφ = 0)', true);
		var btnAntiPhase = makeBtn(phaseSeg, '反相 (Δφ = π)', false);
		gPhase.appendChild(phaseSeg);
		var optSeg = mk('div', 'dl-seg');
		var btnLines = makeBtn(optSeg, '腹線／節線', true);
		var btnPlayTank = makeBtn(optSeg, ctx.reduced ? '播放' : '暫停', !ctx.reduced);
		gPhase.appendChild(optSeg);

		/* 模式二控制項 */
		var gPulseCtrl = fieldGroup('脈衝設定');
		var polSeg = mk('div', 'dl-seg');
		var btnSame = makeBtn(polSeg, '同側相長 (+/+)', true);
		var btnOpp = makeBtn(polSeg, '異側相消 (+/−)', false);
		gPulseCtrl.appendChild(polSeg);
		var ptF = sliderField(gPulseCtrl, 'ri-pt', '時間 t', 0, P_TMAX, 0.01, state.pt);
		var pActSeg = mk('div', 'dl-seg');
		var btnPlayPulse = makeBtn(pActSeg, ctx.reduced ? '播放' : '暫停', !ctx.reduced);
		var btnResetPulse = mk('button', 'dl-btn', '重設');
		btnResetPulse.type = 'button';
		pActSeg.appendChild(btnResetPulse);
		gPulseCtrl.appendChild(pActSeg);

		if (ctx.reduced) state.playing = false;

		/* 讀數區（兩組獨立容器避免奇數跨欄受隱藏元素影響） */
		var readoutsTank = mk('div', 'dl-readouts');
		var outDx = addReadout(readoutsTank, '程差 Δx', true);
		var outRatio = addReadout(readoutsTank, 'Δx / λ', true);
		var outKind = addReadout(readoutsTank, '干涉判別', true);
		var outPhase = addReadout(readoutsTank, '波源相位', false);
		panel.appendChild(readoutsTank);

		var readoutsPulse = mk('div', 'dl-readouts c3x-hidden');
		var outPt = addReadout(readoutsPulse, '時間 t', false);
		var outY1 = addReadout(readoutsPulse, '中點 y₁', false);
		var outY2 = addReadout(readoutsPulse, '中點 y₂', false);
		var outYSum = addReadout(readoutsPulse, '合成 y₁+y₂', true);
		panel.appendChild(readoutsPulse);

		/* 即時公式 */
		var gLive = fieldGroup('即時公式');
		var liveBox = mk('div', 'dl-live');
		var liveRow = mk('div', 'dl-live__row');
		var liveTex = mk('div', 'dl-live__tex');
		var liveSub = mk('p', 'dl-live__sub', '—');
		liveRow.appendChild(liveTex);
		liveRow.appendChild(liveSub);
		liveBox.appendChild(liveRow);
		gLive.appendChild(liveBox);

		var note = mk('p', 'dl-note', '示意比例尺：水波槽視野 16.0 cm × 10.0 cm，波源以 1.2 Hz 振動以利辨識波峰與節線；脈衝模式繩長 12.0 m、波速 2.4 m/s。');
		if (ctx.reduced) note.textContent += ' 已依系統設定暫停動態，仍可拖動探針或滑桿觀察。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ---------------------------------------------------------------- 幾何 */

		function layout(W, H) {
			var padX = Math.max(8, W * 0.025);
			var padTop = Math.max(8, H * 0.03);
			var padBot = 24;
			var availW = Math.max(60, W - padX * 2);
			var availH = Math.max(48, H - padTop - padBot);
			var s = Math.min(availW / TANK_W, availH / TANK_H);
			geo.scale = s;
			geo.tw = TANK_W * s;
			geo.th = TANK_H * s;
			geo.tx = (W - geo.tw) * 0.5;
			geo.ty = padTop + (availH - geo.th) * 0.5;

			geo.pl = Math.max(16, W * 0.06);
			geo.pr = W - geo.pl;
			geo.pw = Math.max(40, geo.pr - geo.pl);
			geo.pcy = (H - 22) * 0.52;
			geo.pamp = Math.max(18, Math.min((H - 56) * 0.21, 56));
		}

		function tankToPxX(cm) { return geo.tx + cm * geo.scale; }
		function tankToPxY(cm) { return geo.ty + cm * geo.scale; }

		/* ---------------------------------------------------------------- 繪製：水波槽 */

		function renderWaveField() {
			rebuildDistGrid(state.d);
			var k = TAU / state.lam;
			var wt = TAU * FREQ_TANK * tankTime;
			var phi = state.antiPhase ? Math.PI : 0;
			var i, z, p, tPos, tNeg;
			for (i = 0; i < IMG_N; i++) {
				z = 0.5 * (Math.sin(k * r1Grid[i] - wt) + Math.sin(k * r2Grid[i] - wt + phi));
				p = i << 2;
				if (z >= 0) {
					tPos = z;
					pixels[p] = (38 + tPos * 116) | 0;
					pixels[p + 1] = (78 + tPos * 162) | 0;
					pixels[p + 2] = (106 + tPos * 144) | 0;
				} else {
					tNeg = -z;
					pixels[p] = (38 - tNeg * 30) | 0;
					pixels[p + 1] = (78 - tNeg * 54) | 0;
					pixels[p + 2] = (106 - tNeg * 60) | 0;
				}
				pixels[p + 3] = 255;
			}
			offCtx.putImageData(imgData, 0, 0);
		}

		function drawHyperbolas(g) {
			var d = state.d;
			var lam = state.lam;
			var c = d * 0.5;
			var maxOrder = Math.floor(d / lam) + 1;
			var typeIdx, m, delta, a, b, sign, step, u, xcm, ycm, px, py;

			g.save();
			g.beginPath();
			g.rect(geo.tx, geo.ty, geo.tw, geo.th);
			g.clip();

			/* typeIdx 0 = 相長腹線(實線), 1 = 相消節線(虛線) */
			for (typeIdx = 0; typeIdx < 2; typeIdx++) {
				var isConstructive = typeIdx === 0;
				var useHalf = state.antiPhase ? isConstructive : !isConstructive;
				g.strokeStyle = isConstructive ? 'rgba(255, 224, 130, 0.72)' : 'rgba(215, 232, 245, 0.52)';
				g.lineWidth = isConstructive ? 1.35 : 1.05;
				g.setLineDash(isConstructive ? NO_DASH : DASH_NODAL);

				for (m = 0; m <= maxOrder; m++) {
					delta = useHalf ? (m + 0.5) * lam : m * lam;
					a = delta * 0.5;
					if (a >= c - 0.02) break;

					if (a < 1e-6) {
						g.beginPath();
						g.moveTo(geo.tx, tankToPxY(SRC_CY));
						g.lineTo(geo.tx + geo.tw, tankToPxY(SRC_CY));
						g.stroke();
					} else {
						b = Math.sqrt(c * c - a * a);
						for (sign = -1; sign <= 1; sign += 2) {
							g.beginPath();
							for (step = 0; step <= 64; step++) {
								u = -3.0 + (step / 64) * 6.0;
								xcm = SRC_X + b * Math.sinh(u);
								ycm = SRC_CY + sign * a * Math.cosh(u);
								px = tankToPxX(xcm);
								py = tankToPxY(ycm);
								if (step === 0) g.moveTo(px, py);
								else g.lineTo(px, py);
							}
							g.stroke();
						}
					}
				}
			}
			g.restore();
		}

		function drawTank(g, W, H) {
			renderWaveField();
			g.save();
			g.imageSmoothingEnabled = true;
			g.drawImage(offCanvas, geo.tx, geo.ty, geo.tw, geo.th);
			g.restore();

			if (state.showLines) drawHyperbolas(g);

			D.frame(g, geo.tx, geo.ty, geo.tw, geo.th, { color: C.lineStrong, width: 1 });

			var s1x = tankToPxX(SRC_X);
			var s1y = tankToPxY(SRC_CY - state.d * 0.5);
			var s2x = s1x;
			var s2y = tankToPxY(SRC_CY + state.d * 0.5);
			var ppx = tankToPxX(state.px);
			var ppy = tankToPxY(state.py);

			/* r1 / r2 連線 */
			D.dashed(g, s1x, s1y, ppx, ppy, { color: 'rgba(255,255,255,0.82)', width: 1.2, dash: DASH_RAY });
			D.dashed(g, s2x, s2y, ppx, ppy, { color: 'rgba(255,255,255,0.82)', width: 1.2, dash: DASH_RAY });

			var r1 = Math.hypot(state.px - SRC_X, state.py - (SRC_CY - state.d * 0.5));
			var r2 = Math.hypot(state.px - SRC_X, state.py - (SRC_CY + state.d * 0.5));
			var dx = Math.abs(r1 - r2);
			var ratio = dx / state.lam;
			var kind = classifyInterference(ratio, state.antiPhase);

			D.label(g, 'r₁=' + num(r1, 2), (s1x + ppx) * 0.5, (s1y + ppy) * 0.5 - 8, {
				size: 10, mono: true, color: '#ffffff', align: 'center', bg: 'rgba(12, 24, 38, 0.72)', pad: 3
			});
			D.label(g, 'r₂=' + num(r2, 2), (s2x + ppx) * 0.5, (s2y + ppy) * 0.5 + 10, {
				size: 10, mono: true, color: '#ffffff', align: 'center', bg: 'rgba(12, 24, 38, 0.72)', pad: 3
			});

			/* 波源點 S1, S2 */
			D.dot(g, s1x, s1y, 5, { color: '#ffffff', fill: C.accent, width: 1.6 });
			D.dot(g, s2x, s2y, 5, { color: '#ffffff', fill: state.antiPhase ? '#3ab8d4' : C.accent, width: 1.6 });
			D.label(g, 'S₁', s1x - 10, s1y, { size: 10.5, mono: true, color: '#ffffff', align: 'right', bg: 'rgba(12,24,38,0.68)', pad: 2 });
			D.label(g, 'S₂', s2x - 10, s2y, { size: 10.5, mono: true, color: '#ffffff', align: 'right', bg: 'rgba(12,24,38,0.68)', pad: 2 });

			/* 探針 P */
			var probeCol = kind === 'constructive' ? '#ffd966' : kind === 'destructive' ? '#9ed0e6' : '#ffffff';
			D.dot(g, ppx, ppy, 8, { color: probeCol, fill: 'rgba(10,20,34,0.35)', width: 1.8 });
			D.handle(g, ppx, ppy, { size: 8, color: probeCol, fill: '#0e1d30' });
			var pLabelAlign = ppx > geo.tx + geo.tw - 60 ? 'right' : 'left';
			var pLabelOff = pLabelAlign === 'right' ? -12 : 12;
			D.label(g, 'P (' + num(ratio, 2) + 'λ)', ppx + pLabelOff, ppy - 10, {
				size: 10.5, mono: true, color: probeCol, align: pLabelAlign, bg: 'rgba(10,20,34,0.78)', pad: 3
			});

			/* 右上圖例 */
			if (state.showLines && W >= 300) {
				var lx = geo.tx + geo.tw - 8;
				var ly = geo.ty + 14;
				D.label(g, '— 腹線(相長)   --- 節線(相消)', lx, ly, {
					size: 9.5, mono: true, color: '#eef7fc', align: 'right', bg: 'rgba(10,22,36,0.72)', pad: 3
				});
			}
		}

		/* ---------------------------------------------------------------- 繪製：脈衝疊加 */

		function drawPulse(g, W, H) {
			var pl = geo.pl;
			var pr = geo.pr;
			var pw = geo.pw;
			var cy = geo.pcy;
			var ampPx = geo.pamp;
			var c1 = P_X1_0 + P_V * state.pt;
			var c2 = P_X2_0 - P_V * state.pt;
			var a1 = 1.0;
			var a2 = state.pulseSame ? 1.0 : -1.0;

			/* 背景格線與基準線 */
			D.frame(g, pl, 12, pw, H - 38, { color: C.line, width: 1 });
			D.line(g, pl, cy, pr, cy, { color: C.lineStrong, width: 1 });
			D.dashed(g, pl + pw * 0.5, 16, pl + pw * 0.5, H - 30, { color: C.line, width: 1, dash: DASH_CENTER });
			D.label(g, 'x₀ = 6.0 m', pl + pw * 0.5, 22, {
				size: 10, mono: true, color: C.inkFaint, align: 'center', bg: C.paper0, pad: 2
			});

			var steps = Math.max(80, Math.ceil(pw / 2));
			var i, x, px, y1, y2, ys;

			/* 原波 y1（淡藍虛線） */
			g.save();
			g.strokeStyle = '#3b82c4';
			g.lineWidth = 1.4;
			g.setLineDash(DASH_PULSE);
			g.beginPath();
			for (i = 0; i <= steps; i++) {
				x = (i / steps) * P_SPAN;
				px = pl + (i / steps) * pw;
				y1 = pulseVal(x, c1, a1);
				if (i === 0) g.moveTo(px, cy - y1 * ampPx);
				else g.lineTo(px, cy - y1 * ampPx);
			}
			g.stroke();

			/* 原波 y2（淡綠虛線） */
			g.strokeStyle = '#2d936c';
			g.beginPath();
			for (i = 0; i <= steps; i++) {
				x = (i / steps) * P_SPAN;
				px = pl + (i / steps) * pw;
				y2 = pulseVal(x, c2, a2);
				if (i === 0) g.moveTo(px, cy - y2 * ampPx);
				else g.lineTo(px, cy - y2 * ampPx);
			}
			g.stroke();

			/* 合成波 y = y1 + y2（粗實線） */
			g.setLineDash(NO_DASH);
			g.strokeStyle = C.accent;
			g.lineWidth = 2.4;
			g.lineJoin = 'round';
			g.beginPath();
			for (i = 0; i <= steps; i++) {
				x = (i / steps) * P_SPAN;
				px = pl + (i / steps) * pw;
				ys = pulseVal(x, c1, a1) + pulseVal(x, c2, a2);
				if (i === 0) g.moveTo(px, cy - ys * ampPx);
				else g.lineTo(px, cy - ys * ampPx);
			}
			g.stroke();
			g.restore();

			/* 行進方向箭頭 */
			if (c1 > 0.6 && c1 < P_SPAN - 0.6) {
				var p1x = pl + (c1 / P_SPAN) * pw;
				D.arrow(g, p1x - 14, cy - ampPx - 14, p1x + 14, cy - ampPx - 14, { color: '#3b82c4', width: 1.2, head: 5 });
				D.label(g, 'y₁', p1x, cy - ampPx - 24, { size: 10, mono: true, color: '#3b82c4', align: 'center' });
			}
			if (c2 > 0.6 && c2 < P_SPAN - 0.6) {
				var p2x = pl + (c2 / P_SPAN) * pw;
				var a2Y = state.pulseSame ? (cy - ampPx - 14) : (cy + ampPx + 14);
				var lbl2Y = state.pulseSame ? (cy - ampPx - 24) : (cy + ampPx + 24);
				if (Math.abs(c1 - c2) > 1.2 || !state.pulseSame) {
					D.arrow(g, p2x + 14, a2Y, p2x - 14, a2Y, { color: '#2d936c', width: 1.2, head: 5 });
					D.label(g, 'y₂', p2x, lbl2Y, { size: 10, mono: true, color: '#2d936c', align: 'center' });
				}
			}

			/* 中點合成點 */
			var midY1 = pulseVal(6.0, c1, a1);
			var midY2 = pulseVal(6.0, c2, a2);
			var midSum = midY1 + midY2;
			D.dot(g, pl + pw * 0.5, cy - midSum * ampPx, 4.2, { color: C.accent, fill: C.accent, stroke: false });

			/* 重疊提示 */
			if (Math.abs(c1 - c2) < 0.45) {
				var msg = state.pulseSame ? '完全重疊：相長疊加 (y = 2A)' : '完全重疊：瞬間相消 (y = 0)';
				D.label(g, msg, pl + pw * 0.5, H - 38, {
					size: 11, mono: true, color: C.accent, align: 'center', bg: C.paper0, pad: 4
				});
			}

			/* 左上圖例 */
			D.label(g, '— 合成 y₁+y₂   --- y₁   --- y₂', pl + 8, 22, {
				size: 10, mono: true, color: C.inkDim, align: 'left', bg: C.paper0, pad: 2
			});
		}

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			layout(W, H);
			if (state.mode === 'tank') drawTank(g, W, H);
			else drawPulse(g, W, H);
		}

		/* ---------------------------------------------------------------- 讀數與即時公式 */

		function updateReadoutsAndLive(forceLive) {
			var now = performance.now ? performance.now() : Date.now();
			var doLive = forceLive || (now - lastLiveMs >= 110);

			if (state.mode === 'tank') {
				dF.out.textContent = num(state.d, 1) + ' cm';
				lamF.out.textContent = num(state.lam, 2) + ' cm';

				var r1 = Math.hypot(state.px - SRC_X, state.py - (SRC_CY - state.d * 0.5));
				var r2 = Math.hypot(state.px - SRC_X, state.py - (SRC_CY + state.d * 0.5));
				var dx = Math.abs(r1 - r2);
				var ratio = dx / state.lam;
				var kind = classifyInterference(ratio, state.antiPhase);
				var kindText = kind === 'constructive' ? '相長干涉' : kind === 'destructive' ? '相消干涉' : '過渡區';

				outDx.textContent = num(dx, 2) + ' cm';
				outRatio.textContent = num(ratio, 2) + ' λ';
				outKind.textContent = kindText;
				outPhase.textContent = state.antiPhase ? '反相 (Δφ=π)' : '同相 (Δφ=0)';

				if (doLive) {
					lastLiveMs = now;
					var tex = '\\Delta x = |r_1 - r_2| = |' + num(r1, 2) + ' - ' + num(r2, 2) + '| = ' + num(dx, 2) + '\\ \\text{cm} = ' + num(ratio, 2) + '\\lambda';
					renderTex(liveTex, tex);
					liveSub.textContent = state.antiPhase
						? '反相條件：相長 Δx = (m + ½)λ，相消 Δx = mλ → ' + kindText
						: '同相條件：相長 Δx = mλ，相消 Δx = (m + ½)λ → ' + kindText;
				}
			} else {
				ptF.out.textContent = num(state.pt, 2) + ' s';
				var c1 = P_X1_0 + P_V * state.pt;
				var c2 = P_X2_0 - P_V * state.pt;
				var y1 = pulseVal(6.0, c1, 1.0);
				var y2 = pulseVal(6.0, c2, state.pulseSame ? 1.0 : -1.0);
				var ys = y1 + y2;

				outPt.textContent = num(state.pt, 2) + ' s';
				outY1.textContent = (y1 >= 0 ? '+' : '') + num(y1, 2) + ' A';
				outY2.textContent = (y2 >= 0 ? '+' : '') + num(y2, 2) + ' A';
				outYSum.textContent = (ys >= 0 ? '+' : '') + num(ys, 2) + ' A';

				if (doLive) {
					lastLiveMs = now;
					var sign2 = y2 >= 0 ? ' + ' : ' - ';
					var texP = 'y(x_0, t) = y_1 + y_2 = ' + num(y1, 2) + sign2 + num(Math.abs(y2), 2) + ' = ' + num(ys, 2) + '\\,A';
					renderTex(liveTex, texP);
					liveSub.textContent = '中點 x₀ = 6.0 m 處即時合位移；兩脈衝重疊後彼此穿過、形狀與波速不變';
				}
			}
		}

		function syncModeUI() {
			var isTank = state.mode === 'tank';
			setBtn(btnTank, isTank);
			setBtn(btnPulse, !isTank);
			gTankCtrl.classList.toggle('c3x-hidden', !isTank);
			gPhase.classList.toggle('c3x-hidden', !isTank);
			readoutsTank.classList.toggle('c3x-hidden', !isTank);
			gPulseCtrl.classList.toggle('c3x-hidden', isTank);
			readoutsPulse.classList.toggle('c3x-hidden', isTank);
			hint.textContent = isTank ? '拖動探針 P 量度程差 Δx = |r₁ − r₂|' : '左右拖動畫布可拉動時間 t 觀察重疊過程';
			updateReadoutsAndLive(true);
			draw();
		}

		function syncPlayButtons() {
			var label = state.playing ? '暫停' : '播放';
			btnPlayTank.textContent = label;
			btnPlayPulse.textContent = label;
			setBtn(btnPlayTank, state.playing);
			setBtn(btnPlayPulse, state.playing);
		}

		/* ---------------------------------------------------------------- 事件 */

		btnTank.addEventListener('click', function () {
			if (state.mode === 'tank') return;
			state.mode = 'tank';
			syncModeUI();
		});
		btnPulse.addEventListener('click', function () {
			if (state.mode === 'pulse') return;
			state.mode = 'pulse';
			syncModeUI();
		});

		dF.input.addEventListener('input', function () {
			state.d = clamp(parseFloat(dF.input.value), D_MIN, D_MAX);
			updateReadoutsAndLive(true);
			draw();
		});
		lamF.input.addEventListener('input', function () {
			state.lam = clamp(parseFloat(lamF.input.value), LAM_MIN, LAM_MAX);
			updateReadoutsAndLive(true);
			draw();
		});
		btnInPhase.addEventListener('click', function () {
			state.antiPhase = false;
			setBtn(btnInPhase, true);
			setBtn(btnAntiPhase, false);
			updateReadoutsAndLive(true);
			draw();
		});
		btnAntiPhase.addEventListener('click', function () {
			state.antiPhase = true;
			setBtn(btnInPhase, false);
			setBtn(btnAntiPhase, true);
			updateReadoutsAndLive(true);
			draw();
		});
		btnLines.addEventListener('click', function () {
			state.showLines = !state.showLines;
			setBtn(btnLines, state.showLines);
			draw();
		});

		function togglePlay() {
			state.playing = !state.playing;
			syncPlayButtons();
		}
		btnPlayTank.addEventListener('click', togglePlay);
		btnPlayPulse.addEventListener('click', togglePlay);

		btnSame.addEventListener('click', function () {
			state.pulseSame = true;
			setBtn(btnSame, true);
			setBtn(btnOpp, false);
			updateReadoutsAndLive(true);
			draw();
		});
		btnOpp.addEventListener('click', function () {
			state.pulseSame = false;
			setBtn(btnSame, false);
			setBtn(btnOpp, true);
			updateReadoutsAndLive(true);
			draw();
		});
		ptF.input.addEventListener('input', function () {
			state.pt = clamp(parseFloat(ptF.input.value), 0, P_TMAX);
			updateReadoutsAndLive(true);
			draw();
		});
		btnResetPulse.addEventListener('click', function () {
			state.pt = 0;
			ptF.input.value = '0';
			updateReadoutsAndLive(true);
			draw();
		});

		function applyPointer(e) {
			var r = canvas.getBoundingClientRect();
			var xpx = (e.clientX - r.left) * (view.w / Math.max(1, r.width));
			var ypx = (e.clientY - r.top) * (view.h / Math.max(1, r.height));
			if (state.mode === 'tank') {
				state.px = clamp((xpx - geo.tx) / Math.max(1e-4, geo.scale), SRC_X + 0.3, TANK_W - 0.3);
				state.py = clamp((ypx - geo.ty) / Math.max(1e-4, geo.scale), 0.3, TANK_H - 0.3);
			} else {
				var frac = clamp((xpx - geo.pl) / Math.max(1, geo.pw), 0, 1);
				state.pt = frac * P_TMAX;
				ptF.input.value = String(state.pt);
			}
			updateReadoutsAndLive(true);
			draw();
		}
		function onDown(e) {
			if (e.button != null && e.button !== 0) return;
			e.preventDefault();
			if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
			dragging = true;
			applyPointer(e);
		}
		function onMove(e) {
			if (!dragging) return;
			e.preventDefault();
			applyPointer(e);
		}
		function onUp(e) {
			if (!dragging) return;
			dragging = false;
			if (canvas.releasePointerCapture && canvas.hasPointerCapture && canvas.hasPointerCapture(e.pointerId)) {
				canvas.releasePointerCapture(e.pointerId);
			}
		}

		canvas.addEventListener('pointerdown', onDown);
		canvas.addEventListener('pointermove', onMove);
		canvas.addEventListener('pointerup', onUp);
		canvas.addEventListener('pointercancel', onUp);

		var offResize = ctx.onResize(draw);

		/* 自檢：同相 Δx = 2λ 相長、1.5λ 相消；反相時對調 */
		(function selfCheck() {
			var ok = classifyInterference(2.0, false) === 'constructive' &&
				classifyInterference(1.5, false) === 'destructive' &&
				classifyInterference(2.0, true) === 'destructive' &&
				classifyInterference(1.5, true) === 'constructive';
			mount.setAttribute('data-ri-check', ok ? 'ok' : 'fail');
		})();

		syncPlayButtons();
		syncModeUI();

		ctx.raf(function (dt) {
			if (!state.playing) return;
			if (state.mode === 'tank') {
				tankTime += dt;
				draw();
			} else {
				state.pt += dt;
				if (state.pt > P_TMAX) state.pt -= P_TMAX;
				ptF.input.value = String(state.pt);
				updateReadoutsAndLive(false);
				draw();
			}
		});

		return {
			destroy: function () {
				canvas.removeEventListener('pointerdown', onDown);
				canvas.removeEventListener('pointermove', onMove);
				canvas.removeEventListener('pointerup', onUp);
				canvas.removeEventListener('pointercancel', onUp);
				offResize();
			}
		};
	});
})();
