/**
 * ch2-kepler-escape.js — 橢圓軌道與逃逸速度 (DSE 物理 · II.g · 延伸)
 *
 * 在無因次天文單位（GM = 1, R = 1, v₁ = √(GM/R) = 1）下由近日點 r = R
 * 切向發射太空船：
 *   - v₀ < √2 v₁：封閉圓／橢圓軌道，以等時間間隔 Δt 繪製近日點短胖扇形
 *     與遠日點細長扇形並即時印出面積比 A₁/A₂ = 1.00（開普勒第二定律）。
 *   - v₀ ≥ √2 v₁：拋物線或雙曲線逃逸軌道，顯示脫離引力束縛（E ≥ 0）。
 */
(function () {
	'use strict';

	var TAU = Math.PI * 2;
	var SQRT2 = Math.SQRT2;
	var U_MIN = 0.85;
	var U_MAX = 1.55;
	var V1_EARTH = 7.91;   /* km/s 近地第一宇宙速度 */
	var VESC_EARTH = 11.19; /* km/s 近地逃逸速度 √2 · v₁ */
	var STAR_N = 64;
	var ORBIT_N = 240;
	var SEC_N = 28;
	var SUB_DT = 0.01;

	/* 深空高對比天文圖色票（集中宣告，避免散落硬編碼） */
	var SKY_BG = '#0d1524';
	var SKY_LINE = 'rgba(182, 200, 224, 0.24)';
	var SKY_ORBIT = 'rgba(218, 232, 250, 0.65)';
	var SKY_TEXT = '#e6edf8';
	var SKY_DIM = '#9db0c9';
	var SKY_BODY = '#f0b85c';
	var SKY_BODY_RIM = '#ffdca0';
	var SKY_VEL = '#6dd6ff';
	var SKY_FORCE = '#f06a6a';
	var SKY_SEC1_FILL = 'rgba(240, 184, 92, 0.28)';
	var SKY_SEC1_STROKE = 'rgba(240, 184, 92, 0.82)';
	var SKY_SEC2_FILL = 'rgba(109, 214, 255, 0.24)';
	var SKY_SEC2_STROKE = 'rgba(109, 214, 255, 0.78)';
	var SKY_ESC_BG = 'rgba(240, 106, 106, 0.16)';

	window.DSELab.define('kepler-escape', function (mount, ctx) {
		var D = window.DSEDraw;
		var clamp = ctx.clamp;
		var doc = document;

		var state = {
			u: 1.20,          /* 發射速率比 v₀ / v₁ */
			showSectors: true,
			playing: !ctx.reduced,
			theta: 0.35,      /* 初始真近點角（rad） */
			escaped: false
		};

		var view = null;
		var stopRaf = null;
		var uiAcc = 0;

		/* 預配置星點與扇形／軌道頂點，每幀不配置陣列 */
		var starX = new Float32Array(STAR_N);
		var starY = new Float32Array(STAR_N);
		var starR = new Float32Array(STAR_N);
		var starA = new Float32Array(STAR_N);

		var sec1Th = new Float32Array(SEC_N);
		var sec2Th = new Float32Array(SEC_N);
		var secCache = { u: -1, valid: false, area1: 0, area2: 0, dt: 0 };

		var NO_DASH = [];
		var DASH_4 = [4, 4];

		var oLine = { color: '', width: 1, dash: null };
		var oArrow = { color: '', width: 1.5, head: 6.5, dash: null };
		var oLabel = { color: '', size: 10, align: 'left', baseline: 'middle', mono: true, bg: null, pad: 3 };
		var oDot = { color: '', fill: '', stroke: false, width: 1 };

		(function initStars() {
			var i, s = 137;
			for (i = 0; i < STAR_N; i++) {
				s = (s * 1664525 + 1013904223) >>> 0;
				starX[i] = (s & 0xffff) / 65535;
				s = (s * 1664525 + 1013904223) >>> 0;
				starY[i] = (s & 0xffff) / 65535;
				starR[i] = (i % 7 === 0) ? 1.4 : 0.85;
				starA[i] = 0.22 + ((i * 37) % 10) * 0.055;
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
			oArrow.head = head == null ? 6.5 : head;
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

		function dot(g, x, y, r, color) {
			oDot.color = color;
			oDot.fill = color;
			oDot.stroke = false;
			D.dot(g, x, y, r, oDot);
		}

		/* ---------------------------------------------------------------- 軌道力學 */

		/* r(θ) = u² / (1 + e_s cos θ)，其中 e_s = u² − 1，θ = 0 為發射點 r = 1 */
		function radiusAt(u, th) {
			var p = u * u;
			var es = p - 1;
			var denom = 1 + es * Math.cos(th);
			if (denom <= 1e-6) return 1e6;
			return p / denom;
		}

		/* 無因次切向速度分量（物理 y 向上）：vx = -(sin θ)/u，vy = (cos θ + e_s)/u */
		function speedAt(u, th) {
			var es = u * u - 1;
			var vx = -Math.sin(th) / u;
			var vy = (Math.cos(th) + es) / u;
			return Math.sqrt(vx * vx + vy * vy);
		}

		function dThetaDt(u, th) {
			var r = radiusAt(u, th);
			return u / (r * r);
		}

		function rk4Theta(u, th, dt) {
			var k1 = dThetaDt(u, th);
			var k2 = dThetaDt(u, th + 0.5 * dt * k1);
			var k3 = dThetaDt(u, th + 0.5 * dt * k2);
			var k4 = dThetaDt(u, th + dt * k3);
			return th + (dt / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
		}

		function orbitInfo(u, out) {
			var u2 = u * u;
			var es = u2 - 1;
			var e = Math.abs(es);
			var bound = u < SQRT2 - 1e-5;
			out.u = u;
			out.es = es;
			out.e = e;
			out.bound = bound;
			if (bound) {
				var r0 = 1;
				var rPi = u2 / (2 - u2);
				out.rp = Math.min(r0, rPi);
				out.ra = Math.max(r0, rPi);
				out.a = 0.5 * (out.rp + out.ra);
				out.b = out.a * Math.sqrt(Math.max(0, 1 - e * e));
				out.vp = u / out.rp;
				out.va = u / out.ra;
				out.periTheta = es >= 0 ? 0 : Math.PI;
				out.apoTheta = es >= 0 ? Math.PI : 0;
				out.asymp = Math.PI;
			} else {
				out.rp = 1;
				out.ra = Infinity;
				out.a = Infinity;
				out.b = Infinity;
				out.vp = u;
				out.va = 0;
				out.periTheta = 0;
				out.apoTheta = Math.PI;
				out.asymp = es > 1 + 1e-6 ? Math.acos(-1 / es) : Math.PI;
			}
			if (Math.abs(u - 1) < 0.005) out.kind = '圓軌道';
			else if (u < SQRT2 - 0.004) out.kind = '橢圓軌道';
			else if (Math.abs(u - SQRT2) <= 0.004) out.kind = '拋物線逃逸';
			else out.kind = '雙曲線逃逸';
			return out;
		}

		var infoBuf = {};

		/* 預計算兩個相同時間間隔 Δt 掃過的扇形（近日點 vs 遠日點），面積比恆為 1.00 */
		function computeSectors(u) {
			if (secCache.u === u) return;
			secCache.u = u;
			var info = orbitInfo(u, infoBuf);
			if (!info.bound || info.e > 0.94) {
				secCache.valid = false;
				return;
			}
			/* 依近日點角速度選 Δt，令近日點扇形展開約 48°–58°（既清晰又不自交） */
			var targetArc = info.e > 0.45 ? 1.0 : 0.78;
			var omegaP = u / (info.rp * info.rp);
			var T = TAU * Math.pow(info.a, 1.5);
			var dtSec = Math.min(targetArc / omegaP, T * 0.16);
			secCache.dt = dtSec;

			function fillSector(centerTh, arr) {
				var halfSteps = 16;
				var h = (0.5 * dtSec) / halfSteps;
				var thStart = centerTh;
				var i;
				for (i = 0; i < halfSteps; i++) {
					thStart = rk4Theta(u, thStart, -h);
				}
				var stepDt = dtSec / (SEC_N - 1);
				var th = thStart;
				arr[0] = th;
				for (i = 1; i < SEC_N; i++) {
					th = rk4Theta(u, th, stepDt);
					arr[i] = th;
				}
				/* 以梯形法驗算掃過面積 ∫ ½ r² dθ */
				var area = 0;
				for (i = 0; i < SEC_N - 1; i++) {
					var r1 = radiusAt(u, arr[i]);
					var r2 = radiusAt(u, arr[i + 1]);
					var dth = arr[i + 1] - arr[i];
					area += 0.25 * (r1 * r1 + r2 * r2) * dth;
				}
				return Math.abs(area);
			}

			secCache.area1 = fillSector(info.periTheta, sec1Th);
			secCache.area2 = fillSector(info.apoTheta, sec2Th);
			secCache.valid = true;
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas c2x-canvas--space');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '橢圓軌道與逃逸速度天文圖：顯示行星繞中心天體的圓、橢圓、拋物線或雙曲線軌道、等面積扇形、速度與引力箭頭');
		wrap.appendChild(canvas);
		wrap.appendChild(mk('p', 'dl-hint c2x-hint--dark', '調整發射速率比 v₀/v₁，比較束縛橢圓與逃逸軌道'));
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

		var gLaunch = fieldGroup('發射條件');
		var uF = sliderField(gLaunch, 'ke-u', '速率比 v₀/v₁', U_MIN, U_MAX, 0.01, state.u);

		var presets = mk('div', 'c2x-presets');
		var btnP1 = mk('button', 'dl-btn', '圓軌道 1.00');
		var btnP2 = mk('button', 'dl-btn', '橢圓 1.20');
		var btnP3 = mk('button', 'dl-btn', '高橢圓 1.32');
		var btnP4 = mk('button', 'dl-btn', '逃逸 1.42');
		var presetBtns = [btnP1, btnP2, btnP3, btnP4];
		var presetVals = [1.00, 1.20, 1.32, 1.42];
		var pi;
		for (pi = 0; pi < presetBtns.length; pi++) {
			presetBtns[pi].type = 'button';
			presets.appendChild(presetBtns[pi]);
		}
		gLaunch.appendChild(presets);

		var gCtrl = fieldGroup('檢視與控制');
		var segCtrl = mk('div', 'dl-seg');
		var secBtn = mk('button', 'dl-btn is-on', '等面積扇形');
		secBtn.type = 'button';
		secBtn.setAttribute('aria-pressed', 'true');
		var playBtn = mk('button', 'dl-btn', '暫停');
		playBtn.type = 'button';
		var resetBtn = mk('button', 'dl-btn', '重設');
		resetBtn.type = 'button';
		segCtrl.appendChild(secBtn);
		segCtrl.appendChild(playBtn);
		segCtrl.appendChild(resetBtn);
		gCtrl.appendChild(segCtrl);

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
		var outE = readout('離心率 e', true);
		var outKind = readout('軌道類型', true);
		var outV = readout('即時速率 v/v₁', true);
		var outRatio = readout('遠／近日點比', true);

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

		var note = mk('p', 'dl-note', '軌道幾何與開普勒面積律嚴格按萬有引力求解，時間採天文縮放比例（圓軌道週期對應 6.28 s 畫面時間）；速度 v 與引力 F_G 箭頭採示意比例尺，公式代入近地參考值 v₁ = 7.91 km/s、v_esc = 11.19 km/s。');
		if (ctx.reduced) note.textContent += ' 已依系統減少動態設定暫停運動，按「播放」可手動觀察。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ---------------------------------------------------------------- 座標映射與繪製 */

		var cam = { fx: 0, fy: 0, scale: 40 };

		function computeCamera(W, H, info) {
			var padX = Math.max(24, W * 0.08);
			var padT = Math.max(24, H * 0.11);
			var padB = 34;
			var availW = Math.max(80, W - padX * 2);
			var availH = Math.max(60, H - padT - padB);

			if (info.bound) {
				var rRight = 1;
				var rLeft = Math.min(info.es >= 0 ? info.ra : info.rp, 8.2);
				var halfY = Math.min(info.b, 4.4);
				var spanX = rRight + rLeft;
				var spanY = Math.max(2 * halfY, 1.8);
				cam.scale = Math.min(availW / spanX, availH / spanY);
				var cxBox = padX + availW * 0.5;
				var midOffset = (rRight - rLeft) * 0.5 * cam.scale;
				cam.fx = cxBox - midOffset;
				cam.fy = padT + availH * 0.5;
			} else {
				/* 逃逸軌道：焦點置於右偏中下方，讓出左側與上方顯示拋物線／雙曲線開口 */
				cam.scale = Math.min(availW / 5.4, availH / 3.8);
				cam.fx = padX + availW * 0.64;
				cam.fy = padT + availH * 0.54;
			}
		}

		function drawSector(g, u, arr, fillCol, strokeCol) {
			var i, th, r, px, py;
			g.save();
			g.beginPath();
			g.moveTo(cam.fx, cam.fy);
			for (i = 0; i < SEC_N; i++) {
				th = arr[i];
				r = radiusAt(u, th);
				px = cam.fx + r * Math.cos(th) * cam.scale;
				py = cam.fy - r * Math.sin(th) * cam.scale;
				g.lineTo(px, py);
			}
			g.closePath();
			g.fillStyle = fillCol;
			g.fill();
			g.strokeStyle = strokeCol;
			g.lineWidth = 1.1;
			g.stroke();
			g.restore();
		}

		function drawOrbitCurve(g, u, info) {
			var i, th, r, px, py;
			g.save();
			g.strokeStyle = info.bound ? SKY_ORBIT : SKY_FORCE;
			g.lineWidth = 1.4;
			g.setLineDash(info.bound ? NO_DASH : DASH_4);
			g.beginPath();
			if (info.bound) {
				for (i = 0; i <= ORBIT_N; i++) {
					th = (i / ORBIT_N) * TAU;
					r = radiusAt(u, th);
					px = cam.fx + r * Math.cos(th) * cam.scale;
					py = cam.fy - r * Math.sin(th) * cam.scale;
					if (i === 0) g.moveTo(px, py);
					else g.lineTo(px, py);
				}
			} else {
				var lim = Math.min(info.asymp - 0.14, Math.PI * 0.88);
				var started = false;
				for (i = 0; i <= ORBIT_N; i++) {
					th = -lim + (i / ORBIT_N) * (2 * lim);
					r = radiusAt(u, th);
					if (r > 18) continue;
					px = cam.fx + r * Math.cos(th) * cam.scale;
					py = cam.fy - r * Math.sin(th) * cam.scale;
					if (!started) {
						g.moveTo(px, py);
						started = true;
					} else {
						g.lineTo(px, py);
					}
				}
			}
			g.stroke();
			g.restore();
		}

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			var u = state.u;
			var info = orbitInfo(u, infoBuf);

			/* 深空背景 */
			g.fillStyle = SKY_BG;
			g.fillRect(0, 0, W, H);

			/* 靜態星空背景點 */
			var i;
			for (i = 0; i < STAR_N; i++) {
				g.fillStyle = 'rgba(226, 236, 250, ' + starA[i].toFixed(2) + ')';
				g.fillRect(starX[i] * W, starY[i] * H, starR[i], starR[i]);
			}

			computeCamera(W, H, info);

			/* 焦點淡十字座標線 */
			ln(g, cam.fx - 12, cam.fy, cam.fx + 12, cam.fy, SKY_LINE, 1, NO_DASH);
			ln(g, cam.fx, cam.fy - 12, cam.fx, cam.fy + 12, SKY_LINE, 1, NO_DASH);

			/* 基準圓軌道（虛線參考圈 r = R） */
			if (Math.abs(u - 1) >= 0.008) {
				g.save();
				g.strokeStyle = SKY_LINE;
				g.lineWidth = 1;
				g.setLineDash(DASH_4);
				g.beginPath();
				g.arc(cam.fx, cam.fy, cam.scale, 0, TAU);
				g.stroke();
				g.restore();
			}

			/* 開普勒第二定律：等時間間隔 Δt 兩塊等面積扇形 */
			if (state.showSectors && info.bound) {
				computeSectors(u);
				if (secCache.valid) {
					drawSector(g, u, sec1Th, SKY_SEC1_FILL, SKY_SEC1_STROKE);
					drawSector(g, u, sec2Th, SKY_SEC2_FILL, SKY_SEC2_STROKE);
				}
			}

			/* 軌道本體 */
			drawOrbitCurve(g, u, info);

			/* 發射點 r = R 標記 */
			var launchX = cam.fx + cam.scale;
			var launchY = cam.fy;
			dot(g, launchX, launchY, 2.5, SKY_DIM);
			lbl(g, info.es < -0.005 ? '發射點 (r_a=R)' : '發射點 (r_p=R)', launchX + 6, launchY + 12, SKY_DIM, 9, 'left', 'middle');

			/* 中心天體 */
			var bodyR = clamp(cam.scale * 0.16, 7, 15);
			g.save();
			g.fillStyle = SKY_BODY;
			g.strokeStyle = SKY_BODY_RIM;
			g.lineWidth = 1.4;
			g.beginPath();
			g.arc(cam.fx, cam.fy, bodyR, 0, TAU);
			g.fill();
			g.stroke();
			g.restore();
			lbl(g, 'M', cam.fx, cam.fy, '#1c1408', 9.5, 'center', 'middle');

			/* 行星／太空船位置 */
			var th = state.theta;
			var r = radiusAt(u, th);
			var sx = cam.fx + r * Math.cos(th) * cam.scale;
			var sy = cam.fy - r * Math.sin(th) * cam.scale;

			/* 引力箭頭 F_G（指向焦點，大小正比 1/r²） */
			var dxF = cam.fx - sx;
			var dyF = cam.fy - sy;
			var distPx = Math.sqrt(dxF * dxF + dyF * dyF);
			if (distPx > bodyR + 8) {
				var fMag = 1 / (r * r);
				var fLen = clamp(fMag * 32, 10, Math.min(48, distPx - bodyR - 4));
				var fx2 = sx + (dxF / distPx) * fLen;
				var fy2 = sy + (dyF / distPx) * fLen;
				arw(g, sx, sy, fx2, fy2, SKY_FORCE, 1.7, 6.5);
				lbl(g, 'F_G', fx2 + (dxF / distPx) * 8, fy2 + (dyF / distPx) * 8, SKY_FORCE, 9.5, 'center', 'middle');
			}

			/* 切線速度箭頭 v（物理 y 向上 → canvas y 向下取負） */
			var vx = -Math.sin(th) / u;
			var vy = (Math.cos(th) + info.es) / u;
			var vMag = Math.sqrt(vx * vx + vy * vy);
			if (vMag > 1e-4) {
				var vLen = clamp(vMag * 30, 12, 54);
				var vx2 = sx + (vx / vMag) * vLen;
				var vy2 = sy - (vy / vMag) * vLen;
				arw(g, sx, sy, vx2, vy2, SKY_VEL, 1.7, 6.5);
				lbl(g, 'v', vx2 + (vx / vMag) * 9, vy2 - (vy / vMag) * 9, SKY_VEL, 9.5, 'center', 'middle');
			}

			/* 太空船本體 */
			dot(g, sx, sy, 4.4, SKY_TEXT);
			dot(g, sx, sy, 2.2, SKY_VEL);

			/* 頂部資訊列：等面積比或逃逸狀態 */
			if (info.bound) {
				if (state.showSectors && secCache.valid) {
					var ratio = secCache.area2 > 0 ? secCache.area1 / secCache.area2 : 1;
					lbl(g, '等時 Δt 兩扇形面積比 A₁/A₂ = ' + num(ratio, 2), 10, 14, SKY_BODY_RIM, 10, 'left', 'middle');
				} else {
					lbl(g, info.kind + ' · E < 0（引力束縛）', 10, 14, SKY_TEXT, 10, 'left', 'middle');
				}
				if (info.ra > 8.2) {
					lbl(g, '遠日點 r_a = ' + num(info.ra, 1) + ' R（超出畫框）', W - 10, 14, SKY_DIM, 9, 'right', 'middle');
				}
			} else {
				lbl(
					g,
					'脫離引力束縛（E ≥ 0）· ' + info.kind,
					10,
					14,
					SKY_FORCE,
					10.5,
					'left',
					'middle',
					SKY_ESC_BG
				);
				if (state.escaped) {
					lbl(g, '太空船已遠離視窗，按「播放」或「重設」重新發射', W * 0.5, H - 30, SKY_TEXT, 9.5, 'center', 'middle');
				}
			}
		}

		/* ---------------------------------------------------------------- 讀數與公式 */

		function syncControls() {
			uF.out.textContent = num(state.u, 2) + ' v₁';
			var i;
			for (i = 0; i < presetBtns.length; i++) {
				var on = Math.abs(state.u - presetVals[i]) < 0.006;
				presetBtns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
				if (on) presetBtns[i].classList.add('is-on');
				else presetBtns[i].classList.remove('is-on');
			}
			secBtn.setAttribute('aria-pressed', state.showSectors ? 'true' : 'false');
			if (state.showSectors) secBtn.classList.add('is-on');
			else secBtn.classList.remove('is-on');

			playBtn.textContent = state.playing ? '暫停' : '播放';
			playBtn.setAttribute('aria-pressed', state.playing ? 'true' : 'false');
			if (state.playing) playBtn.classList.add('is-on');
			else playBtn.classList.remove('is-on');
		}

		function syncLive() {
			var u = state.u;
			var info = orbitInfo(u, infoBuf);
			var vCur = speedAt(u, state.theta);

			outE.textContent = num(info.e, 3);
			outKind.textContent = info.kind;
			outV.textContent = num(vCur, 2) + ' v₁';
			outRatio.textContent = info.bound ? (num(info.ra / info.rp, 2) + ' : 1') : '∞（無界）';

			renderTex(
				tex1,
				'v_1 = \\sqrt{\\frac{GM}{R}} = ' + num(V1_EARTH, 2) + '\\ \\text{km/s},\\quad v_{\\text{esc}} = \\sqrt{2}\\,v_1 = ' + num(VESC_EARTH, 2) + '\\ \\text{km/s}'
			);
			sub1.textContent = '目前發射 v₀ = ' + num(u, 2) + ' v₁ = ' + num(u * V1_EARTH, 2) + ' km/s（即時 v = ' + num(vCur * V1_EARTH, 2) + ' km/s）';

			renderTex(
				tex2,
				'e = \\left|(v_0/v_1)^2 - 1\\right| = \\left|(' + num(u, 2) + ')^2 - 1\\right| = ' + num(info.e, 3)
			);
			if (info.bound) {
				sub2.textContent = '角動量守恆 r_p v_p = r_a v_a = ' + num(u, 2) + ' R v₁（r_p=' + num(info.rp, 2) + 'R, r_a=' + num(info.ra, 2) + 'R）';
			} else {
				sub2.textContent = '總機械能 E = ½mv₀² − GMm/R ≥ 0，太空船永不返回';
			}
		}

		/* ---------------------------------------------------------------- 步進與事件 */

		function resetOrbit(keepPlay) {
			state.theta = state.u < SQRT2 - 1e-5 ? 0.35 : 0.0;
			state.escaped = false;
			if (!keepPlay) state.playing = !ctx.reduced;
			syncControls();
			syncLive();
			draw();
		}

		function step(dt) {
			if (!state.playing || dt <= 0) return;
			var u = state.u;
			var info = orbitInfo(u, infoBuf);
			var rem = dt;
			while (rem > 0) {
				var h = rem > SUB_DT ? SUB_DT : rem;
				state.theta = rk4Theta(u, state.theta, h);
				rem -= h;
				if (info.bound) {
					if (state.theta >= TAU) state.theta -= TAU;
				} else {
					var lim = Math.min(info.asymp - 0.16, Math.PI * 0.85);
					var rCur = radiusAt(u, state.theta);
					if (state.theta >= lim || rCur > 6.2) {
						state.escaped = true;
						state.playing = false;
						break;
					}
				}
			}

			uiAcc += dt;
			if (uiAcc >= 0.1 || !state.playing) {
				uiAcc = 0;
				syncControls();
				syncLive();
			}
			draw();
		}

		function applyU(nextU) {
			state.u = clamp(nextU, U_MIN, U_MAX);
			uF.input.value = String(state.u);
			secCache.u = -1;
			state.theta = state.u < SQRT2 - 1e-5 ? 0.35 : 0.0;
			state.escaped = false;
			syncControls();
			syncLive();
			draw();
		}

		function onUInput() {
			applyU(parseFloat(uF.input.value));
		}

		function onP1() { applyU(1.00); }
		function onP2() { applyU(1.20); }
		function onP3() { applyU(1.32); }
		function onP4() { applyU(1.42); }

		function onSecClick() {
			state.showSectors = !state.showSectors;
			syncControls();
			draw();
		}

		function onPlayClick() {
			if (state.escaped) {
				state.theta = 0;
				state.escaped = false;
				state.playing = true;
			} else {
				state.playing = !state.playing;
			}
			syncControls();
			draw();
		}

		function onResetClick() {
			resetOrbit(false);
		}

		uF.input.addEventListener('input', onUInput);
		btnP1.addEventListener('click', onP1);
		btnP2.addEventListener('click', onP2);
		btnP3.addEventListener('click', onP3);
		btnP4.addEventListener('click', onP4);
		secBtn.addEventListener('click', onSecClick);
		playBtn.addEventListener('click', onPlayClick);
		resetBtn.addEventListener('click', onResetClick);

		var offResize = ctx.onResize(draw);

		/* 自檢：v₀/v₁=1 → e=0；v₀/v₁=√2 → e=1；近日與遠日角動量 r_p v_p = r_a v_a */
		(function selfCheck() {
			var worst = 0;
			var tmp = {};
			orbitInfo(1, tmp);
			worst = Math.max(worst, Math.abs(tmp.e));

			orbitInfo(SQRT2, tmp);
			worst = Math.max(worst, Math.abs(tmp.e - 1));

			var testUs = [0.85, 1.20, 1.32];
			var i, Lp, La;
			for (i = 0; i < testUs.length; i++) {
				orbitInfo(testUs[i], tmp);
				Lp = tmp.rp * tmp.vp;
				La = tmp.ra * tmp.va;
				worst = Math.max(worst, Math.abs(Lp - La));
				worst = Math.max(worst, Math.abs(Lp - testUs[i]));
			}
			mount.setAttribute('data-ke-check', worst < 1e-12 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		resetOrbit(false);
		stopRaf = ctx.raf(function (dt) {
			step(dt);
		});

		return {
			destroy: function () {
				if (stopRaf) stopRaf();
				uF.input.removeEventListener('input', onUInput);
				btnP1.removeEventListener('click', onP1);
				btnP2.removeEventListener('click', onP2);
				btnP3.removeEventListener('click', onP3);
				btnP4.removeEventListener('click', onP4);
				secBtn.removeEventListener('click', onSecClick);
				playBtn.removeEventListener('click', onPlayClick);
				resetBtn.removeEventListener('click', onResetClick);
				offResize();
			}
		};
	});
})();
