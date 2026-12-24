/**
 * ch3-doppler-effect.js — III.c · 延伸 多普勒效應與音爆
 *
 * 移動聲源沿水平線持續發射圓形波前（固定長度 48 槽環形緩衝區、零每幀 GC）。
 * 亞音速（M < 1）展示前方波長壓縮、後方拉長與可拖動觀察者測得之角度多普勒視在頻率 f'；
 * 音障與超音速（M ≥ 1）繪出相切於所有波前之馬赫錐激波前緣並標示 sin α = v / v_s。
 */
(function () {
	'use strict';

	window.DSELab.define('doppler-effect', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;
		var RAD = 180 / Math.PI;

		/* 示意世界座標（16:10 等比例，確保圓形波前與馬赫錐切線幾何完全精確） */
		var WORLD_W = 100.0;
		var WORLD_H = 62.5;
		var SRC_Y = WORLD_H * 0.5;
		var V_VIS = 16.5;       /* 畫布波前展開速率（世界單位/s），比例 v_s / v = M 嚴格精確 */

		var MAX_WAVES = 48;
		var wx = new Float32Array(MAX_WAVES);
		var wt = new Float32Array(MAX_WAVES);
		var wGen = new Uint16Array(MAX_WAVES);
		var wActive = new Uint8Array(MAX_WAVES);
		var head = 0;
		var curGen = 1;

		var M_MIN = 0.0;
		var M_MAX = 1.6;
		var F0_MIN = 200;
		var F0_MAX = 1000;
		var V_MIN = 300;
		var V_MAX = 380;

		var PRESETS = [
			{ label: '靜止 0', m: 0.0 },
			{ label: '救護車 0.3', m: 0.3 },
			{ label: '高亞音速 0.7', m: 0.7 },
			{ label: '音障 1.0', m: 1.0 },
			{ label: '超音速 1.4', m: 1.4 }
		];

		var NO_DASH = [];
		var DASH_PATH = [5, 4];
		var DASH_SIGHT = [3, 3];

		var state = {
			mach: 0.30,
			f0: 500,
			v: 340,
			playing: !ctx.reduced,
			ox: 76.0,
			oy: 44.0
		};

		var simTime = 0;
		var srcX = 52.0;
		var emitAcc = 0;
		var dragging = false;
		var view = null;
		var lastLiveMs = 0;
		var geo = { ox: 0, oy: 0, w: 1, h: 1, s: 1 };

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

		/* ---------------------------------------------------------------- 物理計算 */

		function emitPeriodVis() {
			/* 發射週期反比於 f0，限制在易於計數波前環的區間 */
			return clamp(0.36 * (500 / state.f0), 0.18, 0.56);
		}

		function dopplerApproach(f0, v, vs) {
			return vs < v - 1e-9 ? f0 * v / (v - vs) : Infinity;
		}
		function dopplerRecede(f0, v, vs) {
			return f0 * v / (v + vs);
		}
		function machSinAlpha(mach) {
			return mach >= 1 ? (1 / mach) : NaN;
		}

		function observerReading() {
			var v = state.v;
			var vs = state.mach * v;
			var dx = state.ox - srcX;
			var dy = state.oy - SRC_Y;
			var dist = Math.sqrt(dx * dx + dy * dy);
			var cosTh = dist > 1e-4 ? (dx / dist) : 1;
			var thetaDeg = Math.acos(clamp(cosTh, -1, 1)) * RAD;

			if (state.mach >= 1) {
				var sinA = 1 / state.mach;
				var alpha = Math.asin(clamp(sinA, 0, 1));
				var tanA = state.mach === 1 ? 1e6 : Math.tan(alpha);
				/* 只有在馬赫錐內（聲源後方且 |dy| ≤ (-dx) tan α）才接收到波前 */
				if (dx >= 0 || Math.abs(dy) > (-dx) * tanA + 1.2) {
					return { status: 'ahead', fObs: NaN, cosTh: cosTh, thetaDeg: thetaDeg };
				}
				if (Math.abs(Math.abs(dy) - (-dx) * tanA) <= 1.2) {
					return { status: 'shock', fObs: Infinity, cosTh: cosTh, thetaDeg: thetaDeg };
				}
				var fIn = state.f0 * v / (v - vs * cosTh);
				return { status: 'inside', fObs: fIn, cosTh: cosTh, thetaDeg: thetaDeg };
			}

			var denom = v - vs * cosTh;
			var fObs = denom > 1e-6 ? (state.f0 * v / denom) : Infinity;
			return { status: 'ok', fObs: fObs, cosTh: cosTh, thetaDeg: thetaDeg };
		}

		/* ---------------------------------------------------------------- 環形緩衝區管理 */

		function pushWave(x, tEmit, gen) {
			wx[head] = x;
			wt[head] = tEmit;
			wGen[head] = gen;
			wActive[head] = 1;
			head = (head + 1) % MAX_WAVES;
		}

		function clearWaves() {
			for (var i = 0; i < MAX_WAVES; i++) wActive[i] = 0;
			head = 0;
		}

		/* 預填入歷史波前，確保首幀與 reduced-motion 立即呈現完整多普勒圖樣或馬赫錐 */
		function seedWaves() {
			clearWaves();
			curGen = (curGen + 1) & 0xffff;
			if (curGen === 0) curGen = 1;
			simTime = 0;
			emitAcc = 0;
			srcX = state.mach < 0.01 ? 50.0 : (state.mach >= 1.0 ? 64.0 : 54.0);
			var dtEmit = emitPeriodVis();
			var vsVis = state.mach * V_VIS;
			var nSeed = 14;
			for (var k = nSeed; k >= 1; k--) {
				var age = k * dtEmit;
				var xEmit = srcX - vsVis * age;
				if (xEmit >= 4 && xEmit <= WORLD_W - 4) {
					pushWave(xEmit, -age, curGen);
				}
			}
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas dl-canvas--drag');
		canvas.style.touchAction = 'none';
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '多普勒效應移動波源波前與超音速馬赫錐互動模擬');
		var hint = mk('p', 'dl-hint', '拖動觀察者 O 比較不同方位接收頻率 f′');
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
		function makeBtn(parent, text, pressed, extraCls) {
			var b = mk('button', 'dl-btn' + (extraCls ? ' ' + extraCls : '') + (pressed ? ' is-on' : ''), text);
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

		/* 馬赫預設與滑桿 */
		var gMach = fieldGroup('聲源速率比 M = v_s / v');
		var mSlider = sliderField(gMach, 'dp-m', '馬赫數 M', M_MIN, M_MAX, 0.05, state.mach);
		var preSeg = mk('div', 'dl-seg c3x-seg--tight');
		var preBtns = [];
		for (var pi = 0; pi < PRESETS.length; pi++) {
			(function (p) {
				var b = makeBtn(preSeg, p.label, Math.abs(p.m - state.mach) < 0.01, 'c3x-chip');
				b.addEventListener('click', function () {
					state.mach = p.m;
					mSlider.input.value = String(p.m);
					seedWaves();
					sync(true);
				});
				preBtns.push({ m: p.m, btn: b });
			})(PRESETS[pi]);
		}
		gMach.appendChild(preSeg);

		var gParams = fieldGroup('聲波參數與控制');
		var f0Slider = sliderField(gParams, 'dp-f0', '原頻率 f₀', F0_MIN, F0_MAX, 10, state.f0);
		var vSlider = sliderField(gParams, 'dp-v', '聲速 v', V_MIN, V_MAX, 5, state.v);
		var actSeg = mk('div', 'dl-seg');
		var btnPlay = makeBtn(actSeg, state.playing ? '暫停' : '播放', state.playing);
		var btnReset = mk('button', 'dl-btn', '重設');
		btnReset.type = 'button';
		actSeg.appendChild(btnReset);
		gParams.appendChild(actSeg);

		/* 讀數區（5 格，第 5 格自動跨兩欄） */
		var readouts = mk('div', 'dl-readouts');
		var outNear = addReadout(readouts, '前方 f′_近', true);
		var outFar = addReadout(readouts, '後方 f′_遠', true);
		var outObs = addReadout(readouts, '觀察者 f′', true);
		var outMach = addReadout(readouts, '馬赫數 M', false);
		var outAlpha = addReadout(readouts, '馬赫角 α', true);
		panel.appendChild(readouts);

		/* 即時公式 */
		var gLive = fieldGroup('即時公式');
		var liveBox = mk('div', 'dl-live');
		var liveRow1 = mk('div', 'dl-live__row');
		var liveTex1 = mk('div', 'dl-live__tex');
		var liveSub1 = mk('p', 'dl-live__sub', '—');
		liveRow1.appendChild(liveTex1);
		liveRow1.appendChild(liveSub1);
		var liveRow2 = mk('div', 'dl-live__row');
		var liveTex2 = mk('div', 'dl-live__tex');
		var liveSub2 = mk('p', 'dl-live__sub', '—');
		liveRow2.appendChild(liveTex2);
		liveRow2.appendChild(liveSub2);
		liveBox.appendChild(liveRow1);
		liveBox.appendChild(liveRow2);
		gLive.appendChild(liveBox);

		var note = mk('p', 'dl-note', '示意比例尺：畫布波前展開速率為示意值，但聲源與波速之比 v_s / v = M 嚴格精確，故前後波長壓縮比例 (1 ∓ M) 及馬赫錐半角 sin α = v / v_s 與真實物理完全一致。');
		if (ctx.reduced) note.textContent += ' 已依系統設定暫停動畫，仍可切換預設或拖動觀察者。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ---------------------------------------------------------------- 幾何與繪製 */

		function layout(W, H) {
			var pad = 6;
			var padBot = 22;
			var aw = Math.max(60, W - pad * 2);
			var ah = Math.max(48, H - pad - padBot);
			var s = Math.min(aw / WORLD_W, ah / WORLD_H);
			geo.s = s;
			geo.w = WORLD_W * s;
			geo.h = WORLD_H * s;
			geo.ox = (W - geo.w) * 0.5;
			geo.oy = pad + (ah - geo.h) * 0.5;
		}
		function wx2px(x) { return geo.ox + x * geo.s; }
		function wy2px(y) { return geo.oy + y * geo.s; }

		function drawSourceIcon(g, sx, sy) {
			g.save();
			g.translate(sx, sy);
			g.setLineDash(NO_DASH);
			if (state.mach < 0.85) {
				/* 救護車小圖示 */
				g.fillStyle = '#ffffff';
				g.strokeStyle = C.ink;
				g.lineWidth = 1.4;
				g.beginPath();
				g.rect(-13, -7, 22, 13);
				g.fill();
				g.stroke();
				/* 車頭 */
				g.beginPath();
				g.moveTo(9, -5);
				g.lineTo(14, -1);
				g.lineTo(14, 6);
				g.lineTo(9, 6);
				g.closePath();
				g.fill();
				g.stroke();
				/* 紅十字 */
				g.fillStyle = '#d93c36';
				g.fillRect(-5, -4, 3, 7);
				g.fillRect(-7, -2, 7, 3);
				/* 警燈 */
				g.fillStyle = '#2c73c4';
				g.fillRect(-2, -10, 5, 3);
				/* 車輪 */
				g.fillStyle = C.ink;
				g.beginPath();
				g.arc(-7, 7, 2.8, 0, Math.PI * 2);
				g.arc(7, 7, 2.8, 0, Math.PI * 2);
				g.fill();
			} else {
				/* 超音速噴射機輪廓（向右飛） */
				g.fillStyle = C.ink;
				g.strokeStyle = C.paper0;
				g.lineWidth = 1;
				g.beginPath();
				g.moveTo(15, 0);
				g.lineTo(2, -3);
				g.lineTo(-7, -11);
				g.lineTo(-10, -11);
				g.lineTo(-5, -3);
				g.lineTo(-13, -2);
				g.lineTo(-15, -6);
				g.lineTo(-16, -6);
				g.lineTo(-15, 0);
				g.lineTo(-16, 6);
				g.lineTo(-15, 6);
				g.lineTo(-13, 2);
				g.lineTo(-5, 3);
				g.lineTo(-10, 11);
				g.lineTo(-7, 11);
				g.lineTo(2, 3);
				g.closePath();
				g.fill();
				g.stroke();
			}
			g.restore();
		}

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			layout(W, H);

			D.frame(g, geo.ox, geo.oy, geo.w, geo.h, { color: C.line, width: 1 });

			/* 裁剪波前於視野框內 */
			g.save();
			g.beginPath();
			g.rect(geo.ox + 1, geo.oy + 1, geo.w - 2, geo.h - 2);
			g.clip();

			/* 飛行／行進軌跡線 */
			var sy = wy2px(SRC_Y);
			D.dashed(g, geo.ox, sy, geo.ox + geo.w, sy, { color: C.line, width: 1, dash: DASH_PATH });

			/* 繪製環形緩衝區內所有波前 */
			var i, age, radW, radPx, alphaFade, cxPx;
			var maxRad = WORLD_W * 0.9;
			for (i = 0; i < MAX_WAVES; i++) {
				if (!wActive[i]) continue;
				age = simTime - wt[i];
				if (age < 0) continue;
				radW = age * V_VIS;
				if (radW > maxRad) {
					wActive[i] = 0;
					continue;
				}
				radPx = radW * geo.s;
				cxPx = wx2px(wx[i]);
				alphaFade = clamp(1 - radW / (WORLD_W * 0.78), 0.08, 0.88);
				g.beginPath();
				g.arc(cxPx, sy, radPx, 0, Math.PI * 2);
				g.strokeStyle = state.mach >= 1
					? 'rgba(54, 118, 178, ' + (alphaFade * 0.75).toFixed(3) + ')'
					: 'rgba(42, 108, 162, ' + (alphaFade * 0.8).toFixed(3) + ')';
				g.lineWidth = 1.25;
				g.setLineDash(NO_DASH);
				g.stroke();
			}

			var sx = wx2px(srcX);

			/* 亞音速：標示前方壓縮波長 λ_前（暖紅）與後方拉長波長 λ_後（冷藍） */
			if (state.mach < 0.98) {
				var dtE = emitPeriodVis();
				var lam0W = V_VIS * dtE;
				var lamFrontW = lam0W * (1 - state.mach);
				var lamBackW = lam0W * (1 + state.mach);

				/* 找聲源前方最近兩條波前交點 */
				var f1 = Infinity, f2 = Infinity;
				var b1 = -Infinity, b2 = -Infinity;
				for (i = 0; i < MAX_WAVES; i++) {
					if (!wActive[i] || wGen[i] !== curGen) continue;
					age = simTime - wt[i];
					if (age <= 0.01) continue;
					radW = age * V_VIS;
					var rightEdge = wx[i] + radW;
					var leftEdge = wx[i] - radW;
					if (rightEdge > srcX + 0.5) {
						if (rightEdge < f1) { f2 = f1; f1 = rightEdge; }
						else if (rightEdge < f2) { f2 = rightEdge; }
					}
					if (leftEdge < srcX - 0.5) {
						if (leftEdge > b1) { b2 = b1; b1 = leftEdge; }
						else if (leftEdge > b2) { b2 = leftEdge; }
					}
				}
				var calY = sy - 20;
				if (isFinite(f2) && f2 < WORLD_W - 2) {
					var fx1 = wx2px(f1);
					var fx2 = wx2px(f2);
					D.line(g, fx1, sy, fx1, calY - 4, { color: '#d9483b', width: 1 });
					D.line(g, fx2, sy, fx2, calY - 4, { color: '#d9483b', width: 1 });
					D.line(g, fx1, calY, fx2, calY, { color: '#d9483b', width: 1.8 });
					D.label(g, 'λ_前', (fx1 + fx2) * 0.5, calY - 10, {
						size: 10, mono: true, color: '#d9483b', align: 'center', bg: C.paper0, pad: 2
					});
				}
				if (isFinite(b2) && b2 > 2) {
					var bx1 = wx2px(b1);
					var bx2 = wx2px(b2);
					D.line(g, bx1, sy, bx1, calY - 4, { color: '#2b73c4', width: 1 });
					D.line(g, bx2, sy, bx2, calY - 4, { color: '#2b73c4', width: 1 });
					D.line(g, bx2, calY, bx1, calY, { color: '#2b73c4', width: 1.8 });
					D.label(g, 'λ_後', (bx1 + bx2) * 0.5, calY - 10, {
						size: 10, mono: true, color: '#2b73c4', align: 'center', bg: C.paper0, pad: 2
					});
				}
				/* 靜止時補充說明 lamFrontW === lamBackW */
				if (state.mach < 0.01 && Math.abs(lamFrontW - lamBackW) < 1e-6) {
					D.label(g, '波源靜止：前後波長相等 (λ_前 = λ_後)', wx2px(50), geo.oy + 14, {
						size: 10, mono: true, color: C.inkDim, align: 'center', bg: C.paper0, pad: 2
					});
				}
			} else {
				/* 音障 (M = 1) 或超音速馬赫錐 (M > 1) */
				var sinA = 1 / state.mach;
				var alpha = Math.asin(clamp(sinA, 0, 1));
				var coneLen = geo.w * 1.1;
				var angUp = Math.PI + alpha;   /* 左上方（canvas y 向上為負，sin(π+α) < 0） */
				var angDn = Math.PI - alpha;   /* 左下方（sin(π-α) > 0） */

				g.save();
				g.strokeStyle = C.accent;
				g.lineWidth = 2.2;
				g.setLineDash(NO_DASH);
				g.beginPath();
				g.moveTo(sx + Math.cos(angUp) * coneLen, sy + Math.sin(angUp) * coneLen);
				g.lineTo(sx, sy);
				g.lineTo(sx + Math.cos(angDn) * coneLen, sy + Math.sin(angDn) * coneLen);
				g.stroke();

				/* 馬赫錐內淡色陰影 */
				g.fillStyle = 'rgba(180, 42, 42, 0.06)';
				g.beginPath();
				g.moveTo(sx, sy);
				g.lineTo(sx + Math.cos(angUp) * coneLen, sy + Math.sin(angUp) * coneLen);
				g.lineTo(sx + Math.cos(angDn) * coneLen, sy + Math.sin(angDn) * coneLen);
				g.closePath();
				g.fill();
				g.restore();

				if (state.mach > 1.01) {
					var arcR = Math.min(44, geo.w * 0.12);
					D.arc(g, sx, sy, arcR, Math.PI, Math.PI + alpha, { color: C.accent, width: 1.5 });
					var midAng = Math.PI + alpha * 0.5;
					D.label(g, 'α=' + num(alpha * RAD, 1) + '°', sx + Math.cos(midAng) * (arcR + 18), sy + Math.sin(midAng) * (arcR + 12), {
						size: 10, mono: true, color: C.accent, align: 'right', bg: C.paper0, pad: 2
					});
					D.label(g, '馬赫錐（音爆激波前緣）', geo.ox + 10, geo.oy + 14, {
						size: 10, mono: true, color: C.accent, bg: C.paper0, pad: 2
					});
				} else {
					D.label(g, '音障 (M = 1.0)：波前在機頭疊加', geo.ox + 10, geo.oy + 14, {
						size: 10, mono: true, color: C.accent, bg: C.paper0, pad: 2
					});
				}
			}

			/* 觀察者 O 與視線 */
			var oxPx = wx2px(state.ox);
			var oyPx = wy2px(state.oy);
			var obs = observerReading();
			D.dashed(g, sx, sy, oxPx, oyPx, { color: C.inkFaint, width: 1, dash: DASH_SIGHT });
			D.dot(g, oxPx, oyPx, 8.5, { color: C.accent, fill: C.paper0, width: 1.6 });
			D.handle(g, oxPx, oyPx, { size: 7, color: C.accent, fill: C.accent });

			var obsTag = obs.status === 'ahead' ? 'O (未達)' :
				obs.status === 'shock' ? 'O (音爆!)' :
				('O: ' + num(obs.fObs, 0) + ' Hz');
			var oAlign = oxPx > geo.ox + geo.w - 72 ? 'right' : 'left';
			var oOff = oAlign === 'right' ? -12 : 12;
			D.label(g, obsTag, oxPx + oOff, oyPx - 10, {
				size: 10, mono: true, color: C.ink, align: oAlign, bg: C.paper0, pad: 3
			});

			/* 聲源圖示置頂繪製 */
			drawSourceIcon(g, sx, sy);

			g.restore();

			/* 右上狀態標記 */
			var reg = state.mach < 0.01 ? '靜止' :
				state.mach < 0.99 ? '亞音速' :
				state.mach <= 1.01 ? '音障' : '超音速';
			D.label(g, reg + ' · M = ' + num(state.mach, 2), geo.ox + geo.w - 8, geo.oy + 14, {
				size: 10, mono: true, color: C.inkDim, align: 'right', bg: C.paper0, pad: 2
			});
		}

		/* ---------------------------------------------------------------- 讀數與即時公式 */

		function sync(forceLive) {
			var now = performance.now ? performance.now() : Date.now();
			var doLive = forceLive || (now - lastLiveMs >= 110);

			var v = state.v;
			var vs = state.mach * v;
			var fNear = dopplerApproach(state.f0, v, vs);
			var fFar = dopplerRecede(state.f0, v, vs);
			var obs = observerReading();

			mSlider.out.textContent = num(state.mach, 2);
			f0Slider.out.textContent = state.f0 + ' Hz';
			vSlider.out.textContent = state.v + ' m/s';

			outNear.textContent = isFinite(fNear) ? (num(fNear, 1) + ' Hz') : '— (超音速)';
			outFar.textContent = num(fFar, 1) + ' Hz';
			outObs.textContent = obs.status === 'ahead' ? '未達激波面' :
				obs.status === 'shock' ? '音爆激波!' :
				(num(obs.fObs, 1) + ' Hz');
			outMach.textContent = num(state.mach, 2) + ' (' + num(vs, 0) + ' m/s)';

			if (state.mach >= 1) {
				var sinA = machSinAlpha(state.mach);
				var aDeg = Math.asin(clamp(sinA, 0, 1)) * RAD;
				outAlpha.textContent = num(aDeg, 1) + '° (sin α = ' + num(sinA, 3) + ')';
			} else {
				outAlpha.textContent = '亞音速（無馬赫錐）';
			}

			for (var i = 0; i < preBtns.length; i++) {
				setBtn(preBtns[i].btn, Math.abs(preBtns[i].m - state.mach) < 0.015);
			}

			if (doLive) {
				lastLiveMs = now;
				if (state.mach < 1) {
					renderTex(liveTex1, "f' = f_0\\frac{v}{v \\mp v_s} = " + state.f0 + '\\frac{' + v + '}{' + v + ' \\mp ' + num(vs, 0) + '} = ' + num(fNear, 1) + '\\ /\\ ' + num(fFar, 1) + '\\ \\text{Hz}');
					liveSub1.textContent = '接近取減號（波長壓縮、頻率升高），遠離取加號（波長拉長、頻率降低）';
					renderTex(liveTex2, "f'_{\\text{觀}} = f_0\\frac{v}{v - v_s\\cos\\theta} = " + state.f0 + '\\frac{' + v + '}{' + v + ' - ' + num(vs * obs.cosTh, 1) + '} = ' + num(obs.fObs, 1) + '\\ \\text{Hz}');
					liveSub2.textContent = '觀察者夾角 θ = ' + num(obs.thetaDeg, 0) + '°（聲源速率沿視線分量 v_s cos θ）';
				} else {
					var sA = 1 / state.mach;
					var angD = Math.asin(clamp(sA, 0, 1)) * RAD;
					renderTex(liveTex1, "f'_{\\text{遠}} = f_0\\frac{v}{v + v_s} = " + state.f0 + '\\frac{' + v + '}{' + v + ' + ' + num(vs, 0) + '} = ' + num(fFar, 1) + '\\ \\text{Hz}');
					liveSub1.textContent = '聲源追過自己發出的聲波，前方在激波面到達前聽不見聲音';
					renderTex(liveTex2, '\\sin\\alpha = \\frac{v}{v_s} = \\frac{1}{' + num(state.mach, 2) + '} = ' + num(sA, 3) + '\\;\\Rightarrow\\;\\alpha = ' + num(angD, 1) + '^\\circ');
					liveSub2.textContent = '馬赫數 M 愈大，馬赫錐半頂角 α 愈尖銳';
				}
			}

			draw();
		}

		/* ---------------------------------------------------------------- 事件 */

		mSlider.input.addEventListener('input', function () {
			state.mach = clamp(parseFloat(mSlider.input.value), M_MIN, M_MAX);
			if (!state.playing) seedWaves();
			sync(true);
		});
		f0Slider.input.addEventListener('input', function () {
			state.f0 = clamp(Math.round(parseFloat(f0Slider.input.value)), F0_MIN, F0_MAX);
			if (!state.playing) seedWaves();
			sync(true);
		});
		vSlider.input.addEventListener('input', function () {
			state.v = clamp(Math.round(parseFloat(vSlider.input.value)), V_MIN, V_MAX);
			sync(true);
		});
		btnPlay.addEventListener('click', function () {
			state.playing = !state.playing;
			btnPlay.textContent = state.playing ? '暫停' : '播放';
			setBtn(btnPlay, state.playing);
		});
		btnReset.addEventListener('click', function () {
			seedWaves();
			sync(true);
		});

		function applyPointer(e) {
			var r = canvas.getBoundingClientRect();
			var xpx = (e.clientX - r.left) * (view.w / Math.max(1, r.width));
			var ypx = (e.clientY - r.top) * (view.h / Math.max(1, r.height));
			state.ox = clamp((xpx - geo.ox) / Math.max(1e-4, geo.s), 3, WORLD_W - 3);
			state.oy = clamp((ypx - geo.oy) / Math.max(1e-4, geo.s), 4, WORLD_H - 4);
			sync(true);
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

		/* 自檢：f0=500, v=340, vs=170 (M=0.5) → 1000 / 333.33 Hz；M=1.4 → sin α = 1/1.4 */
		(function selfCheck() {
			var fa = dopplerApproach(500, 340, 170);
			var fr = dopplerRecede(500, 340, 170);
			var sa = machSinAlpha(1.4);
			var ok = Math.abs(fa - 1000) < 1e-9 &&
				Math.abs(fr - 1000 / 3) < 1e-9 &&
				Math.abs(sa - 1 / 1.4) < 1e-12;
			mount.setAttribute('data-dp-check', ok ? 'ok' : 'fail');
		})();

		seedWaves();
		sync(true);

		ctx.raf(function (dt) {
			if (!state.playing) return;
			simTime += dt;
			var vsVis = state.mach * V_VIS;
			srcX += vsVis * dt;
			if (srcX > WORLD_W - 8) {
				srcX = 10.0;
				curGen = (curGen + 1) & 0xffff;
				if (curGen === 0) curGen = 1;
				emitAcc = 0;
				pushWave(srcX, simTime, curGen);
			} else {
				emitAcc += dt;
				var dtEmit = emitPeriodVis();
				while (emitAcc >= dtEmit) {
					emitAcc -= dtEmit;
					pushWave(srcX - vsVis * emitAcc, simTime - emitAcc, curGen);
				}
			}
			sync(false);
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
