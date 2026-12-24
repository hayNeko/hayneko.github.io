/**
 * ch3-single-slit.js — 單縫繞射 (lab id: single-slit)
 *
 * 左側為帶淺藍水波質感的平面入射波前，撞擊厚實擋板後自可調縫寬 a 穿出；
 * 縫後結合預計算的二維惠更斯點源波動場與連續過渡波前弧線（a ≈ λ 時近半圓展開，
 * a ≫ λ 時中央筆直、僅邊緣微彎），並在右側疊繪精確的單縫繞射相對強度曲線
 * I(θ) = sinc²(π a sinθ / λ)，將波動圖樣與遠場光強包絡同框對照。
 */
(function () {
	'use strict';

	var GW = 160;                  /* 離屏光場格線寬（至強度螢幕前） */
	var LUT_N = 1024;
	var MAX_SRC = 23;              /* 最多 23 個惠更斯點源，確保 a = 6λ 時仍無假旁瓣 */
	var HZ = 1.05;
	var PX_PER_UNIT = 8.5;
	var LAM_MIN = 0.6, LAM_MAX = 2.0, LAM_STEP = 0.05;
	var R_MIN = 0.4, R_MAX = 6.0, R_STEP = 0.05;
	var RATIO_CLEAR = 1.5;
	var RATIO_DIRECT = 3.0;
	var WALL_FRAC = 0.34;          /* 擋板位置（相對於整個畫布寬） */
	var SCREEN_FRAC = 0.79;        /* 右側強度曲線基準線位置 */
	var TWO_PI = Math.PI * 2;
	var DEG = Math.PI / 180;

	var WATER_BG = [243, 248, 252];
	var WATER_CREST = [34, 96, 152];
	var WATER_TROUGH = [216, 234, 246];
	var FRONT_LINE = 'rgba(22, 74, 124, 0.74)';
	var WALL_FILL = '#2f3a44';
	var WALL_EDGE = '#1b232a';
	var WALL_HIGHLIGHT = 'rgba(255, 255, 255, 0.22)';

	window.DSELab.define('single-slit', function (mount, ctx) {
		var C = ctx.colors;
		var D = window.DSEDraw;
		var doc = document;

		var st = { ratio: 2.0, lam: 1.0 };
		var gridH = 0;
		var buf = null, bufc = null, imgData = null;
		var amps = null, phases = null;
		var wallGX = 0, aG = 0;
		var dirty = true;
		var dragging = false;
		var lastT = ctx.reduced ? 0.35 / HZ : 0;

		var srcY = new Float32Array(MAX_SRC);
		var lut = new Float32Array(LUT_N);
		for (var li = 0; li < LUT_N; li++) lut[li] = Math.cos(li / LUT_N * TWO_PI);

		var NO_DASH = [];
		var DASH_GEO = [4, 4];
		var DASH_MIN = [3, 4];

		/* 每幀重用的繪圖選項物件 */
		var oArrow = { color: '', width: 1.2, head: 5 };
		var oDash = { color: '', width: 1, dash: DASH_GEO };
		var oLabel = { color: '', size: 10, mono: true, align: 'left', baseline: 'middle', bg: null, pad: 2 };
		var oHandle = { color: C.accent, fill: C.paper0, size: 9, width: 1.4 };

		function mk(tag, cls, text) {
			var el = doc.createElement(tag);
			if (cls) el.className = cls;
			if (text != null) el.textContent = text;
			return el;
		}
		function clampNum(v, a, b) { return v < a ? a : v > b ? b : v; }

		function sinc2(beta) {
			if (Math.abs(beta) < 1e-6) return 1;
			var s = Math.sin(beta) / beta;
			return s * s;
		}

		/* ---------------------------------------------------------------- DOM */

		mount.textContent = '';
		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas dl-canvas--drag');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '單縫繞射：左側平面波穿過可調寬度的狹縫，右側顯示連續繞射波前與單縫強度分佈曲線');
		wrap.appendChild(canvas);
		wrap.appendChild(mk('p', 'dl-hint md-hint', '拖動狹縫上下紅方塊調整縫寬 a'));
		stage.appendChild(wrap);
		grid.appendChild(stage);

		var panel = mk('div', 'dl-lab__panel');
		grid.appendChild(panel);

		var gGap = mk('div', 'dl-panel__group');
		gGap.appendChild(mk('span', 'dl-panel__label', '孔徑與波長'));
		var fR = makeField('縫寬 a / λ', R_MIN, R_MAX, R_STEP, st.ratio, '', 2, onRatio);
		var fLam = makeField('波長 λ', LAM_MIN, LAM_MAX, LAM_STEP, st.lam, '', 2, onLam);
		gGap.appendChild(fR.row);
		gGap.appendChild(fLam.row);
		panel.appendChild(gGap);

		var roA = readout('a / λ', false);
		var roV = readout('繞射程度', true);
		var roT = readout('第一暗紋 θ₁', true);
		var roBox = mk('div', 'dl-readouts');
		roBox.appendChild(roA.row);
		roBox.appendChild(roV.row);
		roT.row.classList.add('md-readout--wide');
		roBox.appendChild(roT.row);
		panel.appendChild(roBox);

		var gLive = mk('div', 'dl-panel__group');
		gLive.appendChild(mk('span', 'dl-panel__label', '即時公式'));
		var live = mk('div', 'dl-live');
		var row1 = mk('div', 'dl-live__row');
		var tex1 = mk('div', 'dl-live__tex');
		row1.appendChild(tex1);
		var row2 = mk('div', 'dl-live__row');
		var tex2 = mk('div', 'dl-live__tex');
		var liveSub = mk('p', 'dl-live__sub', '右側紅線為遠場相對強度 I(θ) = sinc²(π a sinθ / λ)');
		row2.appendChild(tex2);
		row2.appendChild(liveSub);
		live.appendChild(row1);
		live.appendChild(row2);
		gLive.appendChild(live);
		panel.appendChild(gLive);

		var note = mk('p', 'dl-note', '');
		panel.appendChild(note);

		mount.appendChild(grid);

		/* ------------------------------------------------------------ 控件 */

		function makeField(labelText, min, max, step, value, unit, digits, onInput) {
			var row = mk('div', 'dl-field');
			row.appendChild(mk('span', 'dl-field__label', labelText));
			var input = doc.createElement('input');
			input.type = 'range';
			input.className = 'dl-range';
			input.min = String(min);
			input.max = String(max);
			input.step = String(step);
			input.value = String(value);
			input.setAttribute('aria-label', labelText);
			var out = mk('output', 'dl-field__val', value.toFixed(digits) + unit);
			input.addEventListener('input', function () {
				var val = parseFloat(input.value);
				if (!isFinite(val)) return;
				onInput(val);
			});
			row.appendChild(input);
			row.appendChild(out);
			return { row: row, input: input, out: out, digits: digits, unit: unit };
		}

		function syncField(f, value) {
			var txt = String(value);
			if (f.input.value !== txt) f.input.value = txt;
			f.out.textContent = value.toFixed(f.digits) + f.unit;
		}

		function readout(k, derived) {
			var row = mk('span', 'dl-readout');
			row.appendChild(mk('span', 'dl-readout__k md-key', k));
			var val = mk('span', derived ? 'dl-readout__v is-derived' : 'dl-readout__v', '—');
			row.appendChild(val);
			return { row: row, val: val };
		}

		function onRatio(val) {
			st.ratio = clampNum(val, R_MIN, R_MAX);
			dirty = true;
			refresh();
		}

		function onLam(val) {
			st.lam = clampNum(val, LAM_MIN, LAM_MAX);
			dirty = true;
			refresh();
		}

		/* ------------------------------------------------------------ 場計算 */

		var view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		function ensureGrid(fieldW, h) {
			var gh = Math.round(GW * h / Math.max(1, fieldW));
			gh = clampNum(gh, 60, 140);
			if (gh === gridH && buf) return false;
			gridH = gh;
			buf = doc.createElement('canvas');
			buf.width = GW;
			buf.height = gridH;
			bufc = buf.getContext('2d');
			imgData = bufc.createImageData(GW, gridH);
			amps = new Float32Array(GW * gridH);
			phases = new Uint16Array(GW * gridH);
			var d = imgData.data;
			for (var i = 0; i < d.length; i += 4) {
				d[i] = WATER_BG[0];
				d[i + 1] = WATER_BG[1];
				d[i + 2] = WATER_BG[2];
				d[i + 3] = 255;
			}
			return true;
		}

		function precompute() {
			var lamPx = st.lam * PX_PER_UNIT;
			var kk = TWO_PI / lamPx;
			var soft = lamPx * 0.55;
			var yc = gridH * 0.5;
			var wallInField = WALL_FRAC / SCREEN_FRAC;
			wallGX = Math.round(GW * wallInField);
			aG = clampNum(st.ratio * lamPx, 1.4, gridH * 0.84);

			var nSrc = clampNum(Math.ceil(st.ratio * 3.5) | 1, 9, MAX_SRC);
			var s, gx, gy, ci, dx, dy, r, inv, ang, re, im, m;
			for (s = 0; s < nSrc; s++) {
				srcY[s] = yc + (s / (nSrc - 1) - 0.5) * aG;
			}

			/* 左側入射平面波：相位連續到 wallGX 為 0 */
			for (gx = 0; gx <= wallGX; gx++) {
				var phLeft = Math.round((kk * (gx - wallGX)) / TWO_PI * LUT_N) & (LUT_N - 1);
				for (gy = 0; gy < gridH; gy++) {
					ci = gy * GW + gx;
					amps[ci] = 0.62;
					phases[ci] = phLeft;
				}
			}

			/* 右側惠更斯繞射場 */
			var maxA = 0;
			for (gx = wallGX + 1; gx < GW; gx++) {
				dx = gx - wallGX;
				for (gy = 0; gy < gridH; gy++) {
					re = 0;
					im = 0;
					for (s = 0; s < nSrc; s++) {
						dy = gy - srcY[s];
						r = Math.sqrt(dx * dx + dy * dy);
						if (r < soft) r = soft;
						/* 加入簡易傾斜因子 (1 + dx/r)*0.5 消除大角度偽影 */
						inv = (0.5 + 0.5 * (dx / r)) / Math.sqrt(r);
						ang = kk * r;
						re += Math.cos(ang) * inv;
						im += Math.sin(ang) * inv;
					}
					ci = gy * GW + gx;
					m = Math.sqrt(re * re + im * im);
					amps[ci] = m;
					if (m > maxA) maxA = m;
					phases[ci] = Math.round(Math.atan2(im, re) / TWO_PI * LUT_N) & (LUT_N - 1);
				}
			}

			var inv2 = maxA > 1e-9 ? 1 / maxA : 0;
			for (gx = wallGX + 1; gx < GW; gx++) {
				for (gy = 0; gy < gridH; gy++) {
					ci = gy * GW + gx;
					amps[ci] = Math.pow(Math.min(1, amps[ci] * inv2), 0.52);
				}
			}
		}

		function paintField(t) {
			var shift = (-(t * HZ) * LUT_N) | 0;
			var d = imgData.data;
			var br = WATER_BG[0], bg = WATER_BG[1], bb = WATER_BG[2];
			var dcR = WATER_CREST[0] - br, dcG = WATER_CREST[1] - bg, dcB = WATER_CREST[2] - bb;
			var dtR = WATER_TROUGH[0] - br, dtG = WATER_TROUGH[1] - bg, dtB = WATER_TROUGH[2] - bb;
			var total = GW * gridH;
			var ci, v, p;
			for (ci = 0; ci < total; ci++) {
				v = lut[(phases[ci] + shift) & (LUT_N - 1)] * amps[ci];
				p = ci * 4;
				if (v > 0) {
					d[p] = br + dcR * v * 0.72;
					d[p + 1] = bg + dcG * v * 0.72;
					d[p + 2] = bb + dcB * v * 0.72;
				} else {
					d[p] = br - dtR * v * 0.65;
					d[p + 1] = bg - dtG * v * 0.65;
					d[p + 2] = bb - dtB * v * 0.65;
				}
			}
			bufc.putImageData(imgData, 0, 0);
		}

		/* ------------------------------------------------------------ 繪圖 */

		function draw(t) {
			var g = view.ctx2d;
			if (!g) return;
			var w = view.w, h = view.h;
			if (w < 8 || h < 8) return;

			var screenX = Math.round(w * SCREEN_FRAC);
			if (ensureGrid(screenX, h)) dirty = true;
			if (dirty) {
				precompute();
				dirty = false;
			}
			paintField(t);

			g.clearRect(0, 0, w, h);

			/* 1. 鋪設水波場（裁切到 screenX） */
			g.save();
			g.imageSmoothingEnabled = true;
			g.drawImage(buf, 0, 0, screenX, h);
			g.restore();

			var wallX = wallGX * (screenX / GW);
			var yc = h * 0.5;
			var sy = h / gridH;
			var aCss = Math.max(3, aG * sy);
			var topY = yc - aCss * 0.5;
			var botY = yc + aCss * 0.5;
			var lamCss = st.lam * PX_PER_UNIT * (screenX / GW);
			var p0 = (t * HZ) % 1;
			if (!(p0 >= 0)) p0 = 0;

			/* 2. 左側平面波前線（穩定向右推進） */
			if (lamCss > 2.5) {
				g.save();
				g.strokeStyle = FRONT_LINE;
				g.lineWidth = 1.3;
				g.setLineDash(NO_DASH);
				g.beginPath();
				for (var m = 0; m < 60; m++) {
					var fx = wallX - (m + (1 - p0)) * lamCss;
					if (fx < -2) break;
					var xx = Math.round(fx) + 0.5;
					g.moveTo(xx, 0);
					g.lineTo(xx, h);
				}
				g.stroke();
				g.restore();
			}

			/* 3. 縫後連續過渡繞射波前（a ≈ λ 呈半圓弧，a ≫ λ 中央筆直、邊緣微彎） */
			drawDiffractedFronts(g, wallX, screenX, h, yc, aCss, lamCss, p0);

			/* 4. 幾何直進參考虛線與第一暗紋角指示線 */
			oDash.color = 'rgba(28, 60, 90, 0.30)';
			oDash.width = 1;
			oDash.dash = DASH_GEO;
			D.line(g, wallX + 4, topY, screenX - 2, topY, oDash);
			D.line(g, wallX + 4, botY, screenX - 2, botY, oDash);

			if (st.ratio > 1.01) {
				var th1 = Math.asin(clampNum(1 / st.ratio, -1, 1));
				var dy1 = (screenX - wallX) * Math.tan(th1);
				oDash.color = 'rgba(' + (C.accentRgb || '158, 36, 48') + ', 0.45)';
				oDash.dash = DASH_MIN;
				if (yc - dy1 > 8) {
					D.line(g, wallX + 4, yc, screenX, yc - dy1, oDash);
				}
				if (yc + dy1 < h - 8) {
					D.line(g, wallX + 4, yc, screenX, yc + dy1, oDash);
				}
			}

			/* 5. 厚實擋板與縫口把手 */
			drawBarrier(g, wallX, topY, botY, h);

			/* 6. 入射方向標籤與縫寬標籤 */
			var arrEnd = Math.min(wallX - 10, w * 0.04 + Math.min(40, w * 0.10));
			if (arrEnd > w * 0.04 + 14) {
				oArrow.color = '#1b4f7c';
				oArrow.width = 1.4;
				oArrow.head = 5.5;
				D.arrow(g, w * 0.04, 18, arrEnd, 18, oArrow);
				oLabel.color = '#1b4f7c';
				oLabel.size = 10;
				oLabel.align = 'left';
				oLabel.baseline = 'middle';
				oLabel.bg = 'rgba(243, 248, 252, 0.85)';
				oLabel.pad = 2;
				D.label(g, '平面入射波', w * 0.04, 34, oLabel);
			}

			oLabel.color = C.ink;
			oLabel.size = 10.5;
			oLabel.align = 'left';
			oLabel.baseline = 'middle';
			oLabel.bg = C.paper0;
			oLabel.pad = 2;
			D.label(g, 'a = ' + st.ratio.toFixed(2) + 'λ',
				clampNum(wallX + 10, 10, screenX - 66),
				clampNum(topY - 14, 14, h - 14),
				oLabel);

			/* 7. 右側單縫繞射相對強度分佈曲線 I(θ) */
			drawIntensityPanel(g, wallX, screenX, w, h, yc);
		}

		function drawDiffractedFronts(g, wallX, screenX, h, yc, aCss, lamCss, p0) {
			if (lamCss < 2.5) return;
			var maxDist = Math.sqrt((screenX - wallX) * (screenX - wallX) + (h * 0.6) * (h * 0.6));
			/* 平直比例隨 a/λ 連續過渡：a/λ ≤ 0.85 為 0（純半圓）；a/λ 越大越趨近於 0.90（中央筆直） */
			var flatFrac = clampNum((st.ratio - 0.85) / (st.ratio + 1.15), 0, 0.90);
			var hFlat = aCss * 0.5 * flatFrac;
			/* 邊緣彎曲角度上限：a ≈ λ 時接近 π/2（全半圓），a ≫ λ 時漸收窄 */
			var edgeSpan = clampNum(Math.PI * 0.5 * (1.25 / Math.max(1.0, st.ratio * 0.72)), 0.36, Math.PI * 0.49);
			var edgeAlpha = clampNum(0.75 / Math.pow(Math.max(0.9, st.ratio), 0.55), 0.20, 0.72);
			var m, rad;

			g.save();
			g.beginPath();
			g.rect(wallX + 3, 0, screenX - wallX - 3, h);
			g.clip();
			g.lineCap = 'round';
			g.setLineDash(NO_DASH);

			for (m = 0; m < 45; m++) {
				rad = (m + p0) * lamCss;
				if (rad < 1.5) continue;
				if (rad > maxDist + lamCss) break;

				/* 中央平直波前段（若 hFlat > 0.5） */
				if (hFlat > 0.5) {
					g.strokeStyle = 'rgba(20, 72, 122, 0.68)';
					g.lineWidth = 1.4;
					g.beginPath();
					g.moveTo(wallX + rad, yc - hFlat);
					g.lineTo(wallX + rad, yc + hFlat);
					g.stroke();
				}

				/* 上下繞射弧線（C¹ 相切於平直段端點，無任何生硬斷口） */
				g.strokeStyle = 'rgba(24, 80, 134, ' + edgeAlpha.toFixed(3) + ')';
				g.lineWidth = 1.25;
				g.beginPath();
				g.arc(wallX, yc - hFlat, rad, -edgeSpan, 0, false);
				g.stroke();

				g.beginPath();
				g.arc(wallX, yc + hFlat, rad, 0, edgeSpan, false);
				g.stroke();
			}
			g.restore();
		}

		function drawBarrier(g, wallX, topY, botY, h) {
			var halfW = 3.5;
			var xL = Math.round(wallX - halfW);
			var wBar = halfW * 2;
			var topH = Math.max(0, topY);
			var botTop = Math.min(h, botY);

			g.save();
			g.fillStyle = WALL_FILL;
			g.strokeStyle = WALL_EDGE;
			g.lineWidth = 1;

			if (topH > 0) {
				g.fillRect(xL, 0, wBar, topH);
				g.strokeRect(xL + 0.5, -0.5, wBar, topH + 0.5);
				g.fillStyle = WALL_HIGHLIGHT;
				g.fillRect(xL + 1, 0, 1.5, topH);
				g.fillStyle = WALL_FILL;
			}
			if (botTop < h) {
				g.fillRect(xL, botTop, wBar, h - botTop);
				g.strokeRect(xL + 0.5, botTop, wBar, h - botTop + 0.5);
				g.fillStyle = WALL_HIGHLIGHT;
				g.fillRect(xL + 1, botTop, 1.5, h - botTop);
			}

			/* 縫口邊緣加強紅線 */
			g.strokeStyle = C.accent;
			g.lineWidth = 2;
			g.beginPath();
			g.moveTo(xL - 3, topY);
			g.lineTo(xL + wBar + 3, topY);
			g.moveTo(xL - 3, botY);
			g.lineTo(xL + wBar + 3, botY);
			g.stroke();
			g.restore();

			D.handle(g, wallX, topY, oHandle);
			D.handle(g, wallX, botY, oHandle);
		}

		function drawIntensityPanel(g, wallX, screenX, w, h, yc) {
			var panelW = w - screenX;
			var plotX0 = screenX + 7;
			var plotW = Math.max(12, panelW - 14);
			var dist = Math.max(20, screenX - wallX);
			var y, theta, beta, I, px;

			/* 面板底色 */
			g.save();
			g.fillStyle = C.paper0;
			g.fillRect(screenX, 0, panelW, h);

			/* 螢幕垂直光強條（4px 寬，以紅墨濃淡示意亮暗紋） */
			for (y = 2; y < h - 2; y += 2) {
				theta = Math.atan2(y - yc, dist);
				beta = Math.PI * st.ratio * Math.sin(theta);
				I = sinc2(beta);
				g.fillStyle = 'rgba(' + (C.accentRgb || '158, 36, 48') + ',' + (0.06 + 0.86 * Math.pow(I, 0.7)).toFixed(3) + ')';
				g.fillRect(screenX + 1, y, 4, 2);
			}

			/* 分隔線與光軸基準線 */
			g.strokeStyle = C.lineStrong;
			g.lineWidth = 1;
			g.beginPath();
			g.moveTo(screenX + 0.5, 0);
			g.lineTo(screenX + 0.5, h);
			g.moveTo(plotX0 + 0.5, 18);
			g.lineTo(plotX0 + 0.5, h - 8);
			g.stroke();

			/* I(θ) 曲線填充與描邊 */
			g.beginPath();
			g.moveTo(plotX0, 18);
			for (y = 18; y <= h - 8; y += 1) {
				theta = Math.atan2(y - yc, dist);
				beta = Math.PI * st.ratio * Math.sin(theta);
				I = sinc2(beta);
				px = plotX0 + I * plotW;
				g.lineTo(px, y);
			}
			g.lineTo(plotX0, h - 8);
			g.closePath();
			g.fillStyle = 'rgba(' + (C.accentRgb || '158, 36, 48') + ', 0.16)';
			g.fill();

			g.beginPath();
			for (y = 18; y <= h - 8; y += 1) {
				theta = Math.atan2(y - yc, dist);
				beta = Math.PI * st.ratio * Math.sin(theta);
				I = sinc2(beta);
				px = plotX0 + I * plotW;
				if (y === 18) g.moveTo(px, y);
				else g.lineTo(px, y);
			}
			g.strokeStyle = C.accent;
			g.lineWidth = 1.8;
			g.lineJoin = 'round';
			g.stroke();

			/* 標記第一暗紋 θ₁ 點 */
			if (st.ratio > 1.01) {
				var th1 = Math.asin(clampNum(1 / st.ratio, -1, 1));
				var dy1 = dist * Math.tan(th1);
				if (yc - dy1 > 22 && yc - dy1 < h - 14) {
					g.fillStyle = C.accent;
					g.beginPath();
					g.arc(plotX0, yc - dy1, 2.5, 0, TWO_PI);
					g.fill();
					oLabel.color = C.accent;
					oLabel.size = 9.5;
					oLabel.align = 'left';
					oLabel.baseline = 'middle';
					oLabel.bg = C.paper0;
					oLabel.pad = 1;
					D.label(g, 'θ₁', plotX0 + 5, yc - dy1, oLabel);
				}
			}
			g.restore();

			oLabel.color = C.inkDim;
			oLabel.size = 9.5;
			oLabel.align = 'center';
			oLabel.baseline = 'top';
			oLabel.bg = null;
			D.label(g, 'I(θ) 強度', screenX + panelW * 0.5, 4, oLabel);
		}

		/* ------------------------------------------------------------ 更新 */

		function verdictOf(r) {
			if (r < RATIO_CLEAR) return '明顯繞射';
			if (r <= RATIO_DIRECT) return '過渡區';
			return '近似直進';
		}

		function refresh() {
			draw(lastT);
			var vr = verdictOf(st.ratio);
			var hasMin = st.ratio > 1.0;
			var sinT1 = hasMin ? 1 / st.ratio : NaN;
			var th = hasMin ? Math.asin(clampNum(sinT1, -1, 1)) / DEG : NaN;

			roA.val.textContent = st.ratio.toFixed(2);
			roV.val.textContent = vr;
			roT.val.textContent = isFinite(th) ? ctx.fmt(th, 1) + '°' : '無暗紋 (a ≤ λ)';

			syncField(fR, st.ratio);
			syncField(fLam, st.lam);

			if (!hasMin) {
				ctx.katex(tex1,
					'\\dfrac{a}{\\lambda} = ' + st.ratio.toFixed(2) + ' \\le 1 \\quad\\Rightarrow\\quad \\text{全半圓明顯繞射（無第一暗紋）}',
					false);
			} else {
				ctx.katex(tex1,
					'\\dfrac{a}{\\lambda} = ' + st.ratio.toFixed(2) + ',\\quad \\sin\\theta_1 = \\dfrac{\\lambda}{a} = ' +
					sinT1.toFixed(3) + ' \\;(\\theta_1 = ' + th.toFixed(1) + '^\\circ)',
					false);
			}
			ctx.katex(tex2,
				'I(\\theta) = I_0\\,\\operatorname{sinc}^2\\!\\left(\\dfrac{\\pi a \\sin\\theta}{\\lambda}\\right)',
				false);
			liveSub.textContent = hasMin
				? 'a/λ 越小，第一暗紋角 θ₁ 越大，中央亮紋越寬'
				: '縫寬小於等於波長，波前展開成近似半圓弧';

			var nt = '繞射是波繞過障礙物邊緣的現象；當縫寬 a 與波長 λ 相當時繞射最明顯，右側曲線同步呈現遠場相對強度分佈。';
			if (st.ratio * st.lam * PX_PER_UNIT > gridH * 0.84) nt += ' 縫寬已達畫布上限。';
			if (ctx.reduced) nt += ' 已依系統設定停在靜態快照。';
			note.textContent = nt;
		}

		/* ------------------------------------------------------------ 拖曳 */

		function toLocal(e) {
			var r = canvas.getBoundingClientRect();
			return { x: e.clientX - r.left, y: e.clientY - r.top };
		}

		function applyDrag(p) {
			var w = view.w, h = view.h;
			var screenX = Math.round(w * SCREEN_FRAC);
			var yc = h * 0.5;
			var lamCss = st.lam * PX_PER_UNIT * (screenX / GW);
			if (!(lamCss > 0.5)) return;
			var ratio = 2 * Math.abs(p.y - yc) / lamCss;
			ratio = Math.round(ratio / R_STEP) * R_STEP;
			st.ratio = clampNum(ratio, R_MIN, R_MAX);
			dirty = true;
			refresh();
		}

		canvas.addEventListener('pointerdown', function (e) {
			var p = toLocal(e);
			var w = view.w, h = view.h;
			var screenX = Math.round(w * SCREEN_FRAC);
			var wallX = wallGX * (screenX / GW);
			var yc = h * 0.5;
			var aCss = Math.max(3, aG * (h / gridH));
			if (Math.abs(p.x - wallX) > 24) return;
			if (Math.abs(p.y - yc) > aCss * 0.5 + 28) return;
			e.preventDefault();
			dragging = true;
			try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
			applyDrag(p);
		});

		canvas.addEventListener('pointermove', function (e) {
			if (!dragging) return;
			e.preventDefault();
			applyDrag(toLocal(e));
		});

		function endDrag(e) {
			if (!dragging) return;
			dragging = false;
			try { canvas.releasePointerCapture(e.pointerId); } catch (err) {}
		}

		canvas.addEventListener('pointerup', endDrag);
		canvas.addEventListener('pointercancel', endDrag);

		var offResize = ctx.onResize(function () { draw(lastT); });

		/* ------------------------------------------------------------ 自檢 */

		(function selfCheck() {
			var ratioTest = 2.0;
			var sinT1 = 1 / ratioTest;
			var theta1Deg = Math.asin(sinT1) / DEG;
			var iCenter = sinc2(0);
			var iFirstMin = sinc2(Math.PI * ratioTest * sinT1);
			var dev = Math.max(
				Math.abs(sinT1 - 0.5),
				Math.abs(theta1Deg - 30.0),
				Math.abs(iCenter - 1.0),
				Math.abs(iFirstMin)
			);
			mount.setAttribute('data-ss-check', dev < 1e-10 ? 'ok' : 'err ' + dev.toExponential(2));
		})();

		/* ------------------------------------------------------------ 起跑 */

		refresh();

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
