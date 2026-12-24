/**
 * ch4-field-lines.js — 02 電場線與電場強度
 *
 * 支援最多 4 個可拖動電荷；以 RK4 從正電荷周圍（或無／淨負電荷時從負電荷反向）積分
 * 繪製電場線（線數 ∝ |Q|，帶方向箭頭），並提供等勢線（延伸）等值線切換。
 * 移動指標放置試驗電荷，即時顯示該處 E 向量與讀數。
 */
(function () {
	'use strict';

	window.DSELab.define('field-lines', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;

		var EPS0 = 8.854e-12;
		var K_E = 1 / (4 * Math.PI * EPS0);
		var POS_COL = '#c8372d';
		var NEG_COL = '#235f9e';
		var MAX_Q = 4;
		var LINES_PER_UC = 4;
		var MAX_LINES = 64;
		var MAX_STEPS = 220;
		var WORLD_W = 2.4;
		var R_SEED = 0.055;
		var R_STOP = 0.052;
		var NO_DASH = [];
		var EQ_DASH = [4, 4];
		var SUP = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };

		/* 等勢線網格（快取，僅於電荷變動或尺寸變更時重算） */
		var GW = 76;
		var GH = 48;
		var potGrid = new Float32Array(GW * GH);
		var EQ_LEVELS = [-80000, -40000, -20000, -10000, -5000, 5000, 10000, 20000, 40000, 80000];

		/* 電場線緩衝（預配置，避免每幀 new 陣列） */
		var lineX = new Float32Array(MAX_LINES * MAX_STEPS);
		var lineY = new Float32Array(MAX_LINES * MAX_STEPS);
		var lineLen = new Int16Array(MAX_LINES);
		var lineDir = new Int8Array(MAX_LINES);
		var lineCount = 0;
		var fieldDirty = true;

		/* 共用向量結果物件（避免 fieldAt 每步配置物件） */
		var tmpE = { ex: 0, ey: 0, mag: 0 };
		var tmpK1 = { ex: 0, ey: 0 };
		var tmpK2 = { ex: 0, ey: 0 };
		var tmpK3 = { ex: 0, ey: 0 };
		var tmpK4 = { ex: 0, ey: 0 };

		var PRESETS = {
			dipole: [
				{ x: -0.45, y: 0, q: 2 },
				{ x: 0.45, y: 0, q: -2 }
			],
			like: [
				{ x: -0.45, y: 0, q: 2 },
				{ x: 0.45, y: 0, q: 2 }
			],
			single: [
				{ x: 0, y: 0, q: 2 }
			],
			quad: [
				{ x: -0.42, y: 0.30, q: 2 },
				{ x: 0.42, y: 0.30, q: -2 },
				{ x: 0.42, y: -0.30, q: 2 },
				{ x: -0.42, y: -0.30, q: -2 }
			]
		};

		var charges = [];
		var state = {
			preset: 'dipole',
			selected: 0,
			showEq: false,
			probeX: 0,
			probeY: 0.32
		};
		var dragIdx = -1;
		var view = null;
		var pxPerM = 100;
		var halfW = 1.2;
		var halfH = 0.75;
		var lastTexT = -1;

		function clonePreset(key) {
			var src = PRESETS[key] || PRESETS.dipole;
			charges.length = 0;
			for (var i = 0; i < src.length; i++) {
				charges.push({ x: src[i].x, y: src[i].y, q: src[i].q });
			}
			state.selected = 0;
			if (key === 'single') {
				state.probeX = 0.52;
				state.probeY = 0;
			} else {
				state.probeX = 0;
				state.probeY = 0.32;
			}
			fieldDirty = true;
		}

		function mk(tag, cls, text) {
			var n = document.createElement(tag);
			if (cls) n.className = cls;
			if (text != null) n.textContent = text;
			return n;
		}
		function toSup(n) {
			var s = String(n);
			var out = '';
			for (var i = 0; i < s.length; i++) out += SUP[s.charAt(i)] || s.charAt(i);
			return out;
		}
		function fmtSci(v, d) {
			if (!isFinite(v)) return '—';
			if (v === 0) return '0';
			var av = Math.abs(v);
			var sign = v < 0 ? '−' : '';
			var dg = d == null ? 2 : d;
			if (av >= 1 && av < 1000) return sign + av.toFixed(av >= 100 ? 0 : dg);
			var e = Math.floor(Math.log(av) / Math.LN10);
			var m = av / Math.pow(10, e);
			if (m >= 9.995) { m /= 10; e += 1; }
			return sign + m.toFixed(dg) + ' × 10' + toSup(e);
		}
		function fmtTexSci(v, d) {
			if (!isFinite(v)) return '—';
			if (v === 0) return '0';
			var av = Math.abs(v);
			var sign = v < 0 ? '-' : '';
			var dg = d == null ? 2 : d;
			if (av >= 1 && av < 1000) return sign + av.toFixed(av >= 100 ? 0 : dg);
			var e = Math.floor(Math.log(av) / Math.LN10);
			var m = av / Math.pow(10, e);
			if (m >= 9.995) { m /= 10; e += 1; }
			return sign + m.toFixed(dg) + '\\times 10^{' + e + '}';
		}
		function renderTex(node, src, display) {
			if (ctx.katex) {
				ctx.katex(node, src, display);
				return;
			}
			if (window.katex && node) {
				try {
					window.katex.render(src, node, { throwOnError: false, displayMode: !!display });
					return;
				} catch (e) {}
			}
			if (node) node.textContent = src;
		}

		/* ------------------------------------------------------------ 物理場 */

		function evalField(x, y, list, out) {
			var ex = 0;
			var ey = 0;
			var i, dx, dy, r2, r3, c, f;
			for (i = 0; i < list.length; i++) {
				c = list[i];
				dx = x - c.x;
				dy = y - c.y;
				r2 = dx * dx + dy * dy;
				if (r2 < 1e-6) {
					out.ex = 0;
					out.ey = 0;
					out.mag = 0;
					return false;
				}
				r3 = r2 * Math.sqrt(r2);
				f = K_E * (c.q * 1e-6) / r3;
				ex += f * dx;
				ey += f * dy;
			}
			out.ex = ex;
			out.ey = ey;
			out.mag = Math.sqrt(ex * ex + ey * ey);
			return true;
		}

		function evalUnitDir(x, y, sign, out) {
			if (!evalField(x, y, charges, tmpE) || tmpE.mag < 1e-6) {
				out.ex = 0;
				out.ey = 0;
				return false;
			}
			out.ex = sign * tmpE.ex / tmpE.mag;
			out.ey = sign * tmpE.ey / tmpE.mag;
			return true;
		}

		function minDistToCharge(x, y, targetSign) {
			var dMin = 999;
			var i, c, d;
			for (i = 0; i < charges.length; i++) {
				c = charges[i];
				if (targetSign !== 0 && (c.q > 0 ? 1 : -1) !== targetSign) continue;
				d = Math.hypot(x - c.x, y - c.y);
				if (d < dMin) dMin = d;
			}
			return dMin;
		}

		function traceOneLine(x0, y0, dirSign) {
			if (lineCount >= MAX_LINES) return false;
			var base = lineCount * MAX_STEPS;
			var x = x0;
			var y = y0;
			var targetSign = -dirSign;
			var steps = 0;
			var margin = 0.25;
			var s, ds, dAny, dTgt, nx, ny, hitPos = false;

			lineX[base] = x;
			lineY[base] = y;
			steps = 1;

			for (s = 1; s < MAX_STEPS; s++) {
				dAny = minDistToCharge(x, y, 0);
				ds = clamp(dAny * 0.16, 0.008, 0.028);

				if (!evalUnitDir(x, y, dirSign, tmpK1)) break;
				if (!evalUnitDir(x + 0.5 * ds * tmpK1.ex, y + 0.5 * ds * tmpK1.ey, dirSign, tmpK2)) break;
				if (!evalUnitDir(x + 0.5 * ds * tmpK2.ex, y + 0.5 * ds * tmpK2.ey, dirSign, tmpK3)) break;
				if (!evalUnitDir(x + ds * tmpK3.ex, y + ds * tmpK3.ey, dirSign, tmpK4)) break;

				nx = x + (ds / 6) * (tmpK1.ex + 2 * tmpK2.ex + 2 * tmpK3.ex + tmpK4.ex);
				ny = y + (ds / 6) * (tmpK1.ey + 2 * tmpK2.ey + 2 * tmpK3.ey + tmpK4.ey);

				if (Math.abs(nx - x) + Math.abs(ny - y) < 1e-4) break;

				x = nx;
				y = ny;
				lineX[base + steps] = x;
				lineY[base + steps] = y;
				steps++;

				dTgt = minDistToCharge(x, y, targetSign);
				if (dTgt < R_STOP) {
					if (dirSign === -1) hitPos = true;
					break;
				}
				if (Math.abs(x) > halfW + margin || Math.abs(y) > halfH + margin) break;
			}

			/* 若反向由負電荷追出的線已接到正電荷，丟棄以免重複疊畫 */
			if (dirSign === -1 && hitPos) return false;
			if (steps < 3) return false;
			lineLen[lineCount] = steps;
			lineDir[lineCount] = dirSign;
			lineCount++;
			return true;
		}

		function rebuildFieldCache() {
			lineCount = 0;
			var sumPos = 0;
			var sumNeg = 0;
			var i, j, c, n, ang, offset;

			for (i = 0; i < charges.length; i++) {
				if (charges[i].q > 0) sumPos += charges[i].q;
				else if (charges[i].q < 0) sumNeg += -charges[i].q;
			}

			/* 正電荷出發前向積分 */
			for (i = 0; i < charges.length; i++) {
				c = charges[i];
				if (c.q <= 0) continue;
				n = Math.max(4, Math.min(16, Math.round(Math.abs(c.q) * LINES_PER_UC)));
				offset = Math.PI / n;
				for (j = 0; j < n; j++) {
					ang = offset + (j * 2 * Math.PI) / n;
					traceOneLine(c.x + Math.cos(ang) * R_SEED, c.y + Math.sin(ang) * R_SEED, 1);
				}
			}

			/* 若無正電荷或負電荷總量超過正電荷，從負電荷反向補畫由無窮遠匯入的場線 */
			if (sumPos === 0 || sumNeg > sumPos) {
				for (i = 0; i < charges.length; i++) {
					c = charges[i];
					if (c.q >= 0) continue;
					n = Math.max(4, Math.min(16, Math.round(Math.abs(c.q) * LINES_PER_UC)));
					offset = Math.PI / n;
					for (j = 0; j < n; j++) {
						ang = offset + (j * 2 * Math.PI) / n;
						traceOneLine(c.x + Math.cos(ang) * R_SEED, c.y + Math.sin(ang) * R_SEED, -1);
					}
				}
			}

			/* 更新等勢線純量電位網格 */
			if (state.showEq) {
				var ix, iy, wx, wy, v, dx, dy, r;
				for (iy = 0; iy < GH; iy++) {
					wy = halfH - (iy / (GH - 1)) * (2 * halfH);
					for (ix = 0; ix < GW; ix++) {
						wx = -halfW + (ix / (GW - 1)) * (2 * halfW);
						v = 0;
						for (i = 0; i < charges.length; i++) {
							c = charges[i];
							dx = wx - c.x;
							dy = wy - c.y;
							r = Math.sqrt(dx * dx + dy * dy);
							if (r < 0.03) r = 0.03;
							v += (K_E * c.q * 1e-6) / r;
						}
						potGrid[iy * GW + ix] = v;
					}
				}
			}

			fieldDirty = false;
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas dl-canvas--drag');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '電場線與電場強度實驗：拖動最多 4 個電荷觀察電場線與等勢線，移動指標量度該處 E 向量');
		wrap.appendChild(canvas);
		wrap.appendChild(mk('p', 'dl-hint', '拖動電荷；移動指標量度 E 向量'));
		stage.appendChild(wrap);

		var legend = mk('div', 'es-legend');
		var l1 = mk('span', 'es-legend__item');
		l1.appendChild(mk('span', 'es-swatch es-swatch--pos'));
		l1.appendChild(mk('span', '', '正電荷 (+)'));
		var l2 = mk('span', 'es-legend__item');
		l2.appendChild(mk('span', 'es-swatch es-swatch--neg'));
		l2.appendChild(mk('span', '', '負電荷 (−)'));
		var l3 = mk('span', 'es-legend__item');
		l3.appendChild(mk('span', 'es-swatch es-swatch--line'));
		l3.appendChild(mk('span', '', '電場線'));
		var l4 = mk('span', 'es-legend__item');
		l4.appendChild(mk('span', 'es-swatch es-swatch--dash'));
		l4.appendChild(mk('span', '', '等勢線（延伸）'));
		legend.appendChild(l1);
		legend.appendChild(l2);
		legend.appendChild(l3);
		legend.appendChild(l4);
		stage.appendChild(legend);

		var panel = mk('div', 'dl-lab__panel');

		function fieldGroup(labelText) {
			var g = mk('div', 'dl-panel__group');
			g.appendChild(mk('span', 'dl-panel__label', labelText));
			panel.appendChild(g);
			return g;
		}
		function makeBtn(parent, text, cls) {
			var b = mk('button', cls || 'dl-btn', text);
			b.type = 'button';
			parent.appendChild(b);
			return b;
		}

		var gPre = fieldGroup('預設組');
		var segPre = mk('div', 'dl-seg');
		var preBtns = {
			dipole: makeBtn(segPre, '偶極子'),
			like: makeBtn(segPre, '同號雙正'),
			single: makeBtn(segPre, '單點電荷'),
			quad: makeBtn(segPre, '四極子')
		};
		gPre.appendChild(segPre);

		var gAct = fieldGroup('編輯電荷（最多 4 個）');
		var segAct = mk('div', 'dl-seg');
		var btnAddPos = mk('button', 'dl-btn');
		btnAddPos.type = 'button';
		btnAddPos.appendChild(mk('span', 'es-btn-dot es-btn-dot--pos'));
		btnAddPos.appendChild(mk('span', '', '新增正電荷'));
		var btnAddNeg = mk('button', 'dl-btn');
		btnAddNeg.type = 'button';
		btnAddNeg.appendChild(mk('span', 'es-btn-dot es-btn-dot--neg'));
		btnAddNeg.appendChild(mk('span', '', '新增負電荷'));
		var btnTrim = mk('button', 'dl-btn', '重設');
		btnTrim.type = 'button';
		segAct.appendChild(btnAddPos);
		segAct.appendChild(btnAddNeg);
		segAct.appendChild(btnTrim);
		gAct.appendChild(segAct);

		var qRow = mk('div', 'dl-field');
		var qLab = mk('label', 'dl-field__label', '選中 |Q|');
		qLab.setAttribute('for', 'fl-qmag');
		var qRange = mk('input', 'dl-range');
		qRange.type = 'range';
		qRange.id = 'fl-qmag';
		qRange.min = '1';
		qRange.max = '4';
		qRange.step = '1';
		qRange.value = '2';
		var qOut = mk('output', 'dl-field__val', '2 μC');
		qOut.setAttribute('for', 'fl-qmag');
		qRow.appendChild(qLab);
		qRow.appendChild(qRange);
		qRow.appendChild(qOut);
		gAct.appendChild(qRow);

		var gOpt = fieldGroup('顯示選項');
		var segOpt = mk('div', 'dl-seg');
		var btnEq = mk('button', 'dl-btn');
		btnEq.type = 'button';
		btnEq.setAttribute('aria-pressed', 'false');
		btnEq.appendChild(mk('span', '', '等勢線'));
		btnEq.appendChild(mk('span', 'es-tag-ext', '延伸'));
		segOpt.appendChild(btnEq);
		gOpt.appendChild(segOpt);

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
		var outN = readout('電荷數', false);
		var outEmag = readout('|E| (N/C)', true);
		var outEx = readout('Eₓ (N/C)', true);
		var outEy = readout('Eᵧ (N/C)', true);

		var gLive = fieldGroup('即時公式');
		var live = mk('div', 'dl-live');
		var liveRow = mk('div', 'dl-live__row');
		var texBox = mk('span', 'dl-live__tex', '');
		var subBox = mk('p', 'dl-live__sub', '—');
		liveRow.appendChild(texBox);
		liveRow.appendChild(subBox);
		live.appendChild(liveRow);
		gLive.appendChild(live);

		var note = mk('p', 'dl-note', '線數與電荷量 |Q| 成正比（每 1 μC 4 條）；等勢線必與電場線正交。指標處 E 箭頭採對數長度示意，座標系 +y 向上。');
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ------------------------------------------------------------ 座標 */

		function layout(W, H) {
			pxPerM = Math.max(40, W / WORLD_W);
			halfW = W / (2 * pxPerM);
			halfH = H / (2 * pxPerM);
		}
		function toSX(wx) { return view.w * 0.5 + wx * pxPerM; }
		function toSY(wy) { return view.h * 0.5 - wy * pxPerM; }
		function toWX(sx) { return (sx - view.w * 0.5) / pxPerM; }
		function toWY(sy) { return (view.h * 0.5 - sy) / pxPerM; }

		/* ------------------------------------------------------------ 繪製 */

		function drawEquipotentials(g, W, H) {
			var dx = (2 * halfW) / (GW - 1);
			var dy = (2 * halfH) / (GH - 1);
			var lv, iy, ix, v0, v1, v2, v3, mask, x0, y0, x1, y1, t;
			var segA, segB;
			var px = [];
			var py = [];

			g.save();
			g.lineWidth = 0.9;
			g.setLineDash(EQ_DASH);

			for (lv = 0; lv < EQ_LEVELS.length; lv++) {
				var level = EQ_LEVELS[lv];
				g.strokeStyle = level > 0 ? 'rgba(200,55,45,0.34)' : 'rgba(35,95,158,0.34)';
				g.beginPath();
				for (iy = 0; iy < GH - 1; iy++) {
					y0 = halfH - iy * dy;
					y1 = y0 - dy;
					for (ix = 0; ix < GW - 1; ix++) {
						v0 = potGrid[iy * GW + ix];           /* TL */
						v1 = potGrid[iy * GW + ix + 1];       /* TR */
						v2 = potGrid[(iy + 1) * GW + ix + 1]; /* BR */
						v3 = potGrid[(iy + 1) * GW + ix];     /* BL */
						mask = (v0 > level ? 8 : 0) | (v1 > level ? 4 : 0) | (v2 > level ? 2 : 0) | (v3 > level ? 1 : 0);
						if (mask === 0 || mask === 15) continue;

						x0 = -halfW + ix * dx;
						x1 = x0 + dx;
						px.length = 0;
						py.length = 0;

						/* top edge (v0-v1) */
						if (((mask >> 3) & 1) !== ((mask >> 2) & 1)) {
							t = (level - v0) / (v1 - v0);
							px.push(toSX(x0 + t * dx));
							py.push(toSY(y0));
						}
						/* right edge (v1-v2) */
						if (((mask >> 2) & 1) !== ((mask >> 1) & 1)) {
							t = (level - v1) / (v2 - v1);
							px.push(toSX(x1));
							py.push(toSY(y0 - t * dy));
						}
						/* bottom edge (v3-v2) */
						if (((mask >> 1) & 1) !== (mask & 1)) {
							t = (level - v3) / (v2 - v3);
							px.push(toSX(x0 + t * dx));
							py.push(toSY(y1));
						}
						/* left edge (v0-v3) */
						if (((mask >> 3) & 1) !== (mask & 1)) {
							t = (level - v0) / (v3 - v0);
							px.push(toSX(x0));
							py.push(toSY(y0 - t * dy));
						}

						if (px.length === 2) {
							g.moveTo(px[0], py[0]);
							g.lineTo(px[1], py[1]);
						} else if (px.length === 4) {
							segA = 0; segB = 1;
							g.moveTo(px[segA], py[segA]);
							g.lineTo(px[segB], py[segB]);
							g.moveTo(px[2], py[2]);
							g.lineTo(px[3], py[3]);
						}
					}
				}
				g.stroke();
			}
			g.restore();
		}

		function drawFieldLines(g) {
			var i, j, base, len, dir, sx, sy, mid, m2, x1, y1, x2, y2, ang;
			var head = 5;

			g.save();
			g.strokeStyle = C.inkDim;
			g.lineWidth = 1.15;
			g.lineJoin = 'round';
			g.setLineDash(NO_DASH);

			for (i = 0; i < lineCount; i++) {
				base = i * MAX_STEPS;
				len = lineLen[i];
				dir = lineDir[i];
				g.beginPath();
				for (j = 0; j < len; j++) {
					sx = toSX(lineX[base + j]);
					sy = toSY(lineY[base + j]);
					if (j === 0) g.moveTo(sx, sy);
					else g.lineTo(sx, sy);
				}
				g.stroke();

				/* 方向箭頭：由 + 指向 − */
				if (len >= 12) {
					mid = Math.floor(len * 0.42);
					m2 = mid + (dir === 1 ? 1 : -1);
					if (m2 >= 0 && m2 < len) {
						x1 = toSX(lineX[base + mid]);
						y1 = toSY(lineY[base + mid]);
						x2 = toSX(lineX[base + m2]);
						y2 = toSY(lineY[base + m2]);
						if (Math.hypot(x2 - x1, y2 - y1) > 0.5) {
							ang = Math.atan2(y2 - y1, x2 - x1);
							g.beginPath();
							g.moveTo(x2, y2);
							g.lineTo(x2 - Math.cos(ang - 0.5) * head, y2 - Math.sin(ang - 0.5) * head);
							g.moveTo(x2, y2);
							g.lineTo(x2 - Math.cos(ang + 0.5) * head, y2 - Math.sin(ang + 0.5) * head);
							g.stroke();
						}
					}
				}
			}
			g.restore();
		}

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			layout(W, H);
			if (fieldDirty) rebuildFieldCache();

			g.clearRect(0, 0, W, H);
			g.setLineDash(NO_DASH);

			/* 淡網格參考 */
			D.grid(g, 0, 0, W, H, Math.max(36, pxPerM * 0.25), { color: C.line, width: 0.4 });

			if (state.showEq) drawEquipotentials(g, W, H);
			drawFieldLines(g);

			/* 試驗電荷 E 向量 */
			var ok = evalField(state.probeX, state.probeY, charges, tmpE);
			var psx = toSX(state.probeX);
			var psy = toSY(state.probeY);
			D.dot(g, psx, psy, 3.6, { color: C.accent, fill: C.paper0, stroke: C.accent, width: 1.5 });
			if (ok && tmpE.mag > 1) {
				var tLen = clamp((Math.log(tmpE.mag) / Math.LN10 - 2.5) / 3.8, 0.12, 1);
				var arrowLen = 16 + tLen * 44;
				var ax = (tmpE.ex / tmpE.mag) * arrowLen;
				var ay = -(tmpE.ey / tmpE.mag) * arrowLen;
				D.arrow(g, psx, psy, psx + ax, psy + ay, { color: C.accent, width: 1.8, head: 6.5 });
				D.label(g, 'E', clamp(psx + ax + (ax >= 0 ? 9 : -9), 12, W - 12), clamp(psy + ay, 12, H - 22), {
					size: 10.5, mono: true, color: C.accent, align: 'center', bg: C.paper0, pad: 2
				});
			}

			/* 繪製所有點電荷 */
			var i, c, sx, sy, rad, col, sym;
			for (i = 0; i < charges.length; i++) {
				c = charges[i];
				sx = toSX(c.x);
				sy = toSY(c.y);
				rad = 9 + Math.abs(c.q) * 2.2;
				col = c.q > 0 ? POS_COL : NEG_COL;
				if (i === state.selected) {
					D.dot(g, sx, sy, rad + 4, { color: C.accent, fill: false, width: 1.2 });
				}
				D.dot(g, sx, sy, rad, { color: col, fill: col, stroke: C.paper0, width: 1.5 });
				sym = c.q > 0 ? '+' : '−';
				D.label(g, sym + Math.abs(c.q), sx, sy + 0.5, {
					size: 10, mono: true, color: '#ffffff', align: 'center'
				});
			}
		}

		/* ------------------------------------------------------------ 同步 */

		function syncUI() {
			var k;
			for (k in preBtns) {
				if (Object.prototype.hasOwnProperty.call(preBtns, k)) {
					if (state.preset === k) {
						preBtns[k].classList.add('is-on');
						preBtns[k].setAttribute('aria-pressed', 'true');
					} else {
						preBtns[k].classList.remove('is-on');
						preBtns[k].setAttribute('aria-pressed', 'false');
					}
				}
			}
			var full = charges.length >= MAX_Q;
			btnAddPos.disabled = full;
			btnAddNeg.disabled = full;

			if (state.showEq) {
				btnEq.classList.add('is-on');
				btnEq.setAttribute('aria-pressed', 'true');
			} else {
				btnEq.classList.remove('is-on');
				btnEq.setAttribute('aria-pressed', 'false');
			}

			var sel = charges[state.selected];
			if (sel) {
				qRange.value = String(Math.abs(sel.q));
				qOut.textContent = (sel.q > 0 ? '+' : '−') + Math.abs(sel.q) + ' μC';
			}
		}

		function syncReadouts(forceTex) {
			outN.textContent = charges.length + ' / ' + MAX_Q;
			evalField(state.probeX, state.probeY, charges, tmpE);
			outEmag.textContent = fmtSci(tmpE.mag, 2);
			outEx.textContent = fmtSci(tmpE.ex, 2);
			outEy.textContent = fmtSci(tmpE.ey, 2);

			var now = Date.now() / 1000;
			if (forceTex !== false || now - lastTexT >= 0.1) {
				lastTexT = now;
				if (charges.length === 1) {
					var c0 = charges[0];
					var r = Math.max(0.01, Math.hypot(state.probeX - c0.x, state.probeY - c0.y));
					renderTex(texBox, 'E = \\frac{|Q|}{4\\pi\\varepsilon_0 r^2} = \\frac{' + Math.abs(c0.q) + '\\times 10^{-6}}{4\\pi\\varepsilon_0 (' + r.toFixed(2) + ')^2} = ' + fmtTexSci(tmpE.mag, 2) + '\\,\\text{N/C}', false);
					subBox.textContent = '距離點電荷 r = ' + r.toFixed(2) + ' m（單一電荷）';
				} else {
					renderTex(texBox, '\\vec{E} = \\sum_{i=1}^{' + charges.length + '} \\vec{E}_i,\\quad |\\vec{E}| = ' + fmtTexSci(tmpE.mag, 2) + '\\,\\text{N/C}', false);
					subBox.textContent = '游標位置 (' + state.probeX.toFixed(2) + ', ' + state.probeY.toFixed(2) + ') m';
				}
			}
		}

		function syncAll() {
			syncUI();
			draw();
			syncReadouts(true);
		}

		/* ------------------------------------------------------------ 事件 */

		function onPreset(key) {
			state.preset = key;
			clonePreset(key);
			syncAll();
		}
		var onPreDipole = function () { onPreset('dipole'); };
		var onPreLike = function () { onPreset('like'); };
		var onPreSingle = function () { onPreset('single'); };
		var onPreQuad = function () { onPreset('quad'); };

		function addCharge(sign) {
			if (charges.length >= MAX_Q) return;
			var angle = charges.length * 1.9;
			var rad = 0.28 + charges.length * 0.08;
			var x = clamp(Math.cos(angle) * rad, -halfW * 0.7, halfW * 0.7);
			var y = clamp(Math.sin(angle) * rad, -halfH * 0.7, halfH * 0.7);
			charges.push({ x: x, y: y, q: sign * 2 });
			state.selected = charges.length - 1;
			fieldDirty = true;
			syncAll();
		}
		var onAddPos = function () { addCharge(1); };
		var onAddNeg = function () { addCharge(-1); };
		var onReset = function () {
			clonePreset(state.preset);
			syncAll();
		};
		var onQRange = function () {
			var sel = charges[state.selected];
			if (!sel) return;
			var sign = sel.q >= 0 ? 1 : -1;
			sel.q = sign * parseInt(qRange.value, 10);
			fieldDirty = true;
			syncAll();
		};
		var onToggleEq = function () {
			state.showEq = !state.showEq;
			fieldDirty = true;
			syncAll();
		};

		preBtns.dipole.addEventListener('click', onPreDipole);
		preBtns.like.addEventListener('click', onPreLike);
		preBtns.single.addEventListener('click', onPreSingle);
		preBtns.quad.addEventListener('click', onPreQuad);
		btnAddPos.addEventListener('click', onAddPos);
		btnAddNeg.addEventListener('click', onAddNeg);
		btnTrim.addEventListener('click', onReset);
		qRange.addEventListener('input', onQRange);
		btnEq.addEventListener('click', onToggleEq);

		function pointerPos(e) {
			var rect = canvas.getBoundingClientRect();
			return {
				x: (e.clientX - rect.left) * (view.w / Math.max(1, rect.width)),
				y: (e.clientY - rect.top) * (view.h / Math.max(1, rect.height))
			};
		}
		function onDown(e) {
			if (e.button != null && e.button !== 0) return;
			var p = pointerPos(e);
			var best = -1;
			var bestD = 26;
			var i, d;
			for (i = 0; i < charges.length; i++) {
				d = Math.hypot(p.x - toSX(charges[i].x), p.y - toSY(charges[i].y));
				if (d < bestD) { bestD = d; best = i; }
			}
			if (best >= 0) {
				dragIdx = best;
				state.selected = best;
				e.preventDefault();
				if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
				syncUI();
				draw();
			} else {
				state.probeX = clamp(toWX(p.x), -halfW + 0.04, halfW - 0.04);
				state.probeY = clamp(toWY(p.y), -halfH + 0.04, halfH - 0.04);
				draw();
				syncReadouts(true);
			}
		}
		function onMove(e) {
			var p = pointerPos(e);
			var wx = clamp(toWX(p.x), -halfW + 0.06, halfW - 0.06);
			var wy = clamp(toWY(p.y), -halfH + 0.06, halfH - 0.06);
			if (dragIdx >= 0) {
				e.preventDefault();
				charges[dragIdx].x = wx;
				charges[dragIdx].y = wy;
				fieldDirty = true;
				draw();
				syncReadouts(false);
			} else {
				state.probeX = clamp(toWX(p.x), -halfW + 0.03, halfW - 0.03);
				state.probeY = clamp(toWY(p.y), -halfH + 0.03, halfH - 0.03);
				draw();
				syncReadouts(false);
			}
		}
		function onUp(e) {
			if (dragIdx < 0) return;
			dragIdx = -1;
			if (canvas.releasePointerCapture && canvas.hasPointerCapture && canvas.hasPointerCapture(e.pointerId)) {
				canvas.releasePointerCapture(e.pointerId);
			}
			syncReadouts(true);
		}

		canvas.addEventListener('pointerdown', onDown);
		canvas.addEventListener('pointermove', onMove);
		canvas.addEventListener('pointerup', onUp);
		canvas.addEventListener('pointercancel', onUp);

		var offResize = ctx.onResize(function () {
			fieldDirty = true;
			draw();
		});

		/* 自檢：單點電荷 1 μC 在 1 m 處 |E| ≈ 8987.55 N/C */
		(function selfCheck() {
			var res = { ex: 0, ey: 0, mag: 0 };
			evalField(1, 0, [{ x: 0, y: 0, q: 1 }], res);
			var drift = Math.abs(res.mag - 8987.74);
			mount.setAttribute('data-fl-check', drift < 1 ? 'ok' : 'drift ' + drift.toFixed(2));
		})();

		clonePreset('dipole');
		syncAll();

		return {
			destroy: function () {
				preBtns.dipole.removeEventListener('click', onPreDipole);
				preBtns.like.removeEventListener('click', onPreLike);
				preBtns.single.removeEventListener('click', onPreSingle);
				preBtns.quad.removeEventListener('click', onPreQuad);
				btnAddPos.removeEventListener('click', onAddPos);
				btnAddNeg.removeEventListener('click', onAddNeg);
				btnTrim.removeEventListener('click', onReset);
				qRange.removeEventListener('input', onQRange);
				btnEq.removeEventListener('click', onToggleEq);
				canvas.removeEventListener('pointerdown', onDown);
				canvas.removeEventListener('pointermove', onMove);
				canvas.removeEventListener('pointerup', onUp);
				canvas.removeEventListener('pointercancel', onUp);
				offResize();
			}
		};
	});
})();
