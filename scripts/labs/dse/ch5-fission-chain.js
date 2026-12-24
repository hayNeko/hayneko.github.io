/**
 * ch5-fission-chain.js — 05 核裂變連鎖反應
 *
 * 上半部：反應爐燃料區（網格排列 U-235 / U-238 原子核、三支可升降垂直控制棒、
 * 緩速劑水色與快→熱中子減速）。中子擊中 U-235 後分裂成兩個碎片（Ba-141 / Kr-92）
 * 並放出 2–3 個中子；控制棒吸收撞上的中子。
 * 下半部：各代中子數柱狀圖與折線圖。
 */
(function () {
	'use strict';

	window.DSELab.define('fission-chain', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;
		var TAU = Math.PI * 2;

		/* 精確原子質量（u）與換算常數 */
		var M_U235 = 235.0439;
		var M_N = 1.0087;
		var M_BA141 = 140.9144;
		var M_KR92 = 91.9262;
		var U_TO_MEV = 931.5;
		var DM_EXACT = (M_U235 + M_N) - (M_BA141 + M_KR92 + 3 * M_N);
		var E_FISSION_MEV = DM_EXACT * U_TO_MEV;
		var NU_AVG = 2.43;

		/* 顏色語彙（優先用 ctx.colors，粒子與狀態另配低飽和印刷色） */
		var COL_U235 = '#c07a24';
		var COL_U238 = '#6b7280';
		var COL_ROD = '#3a404a';
		var COL_N_THERM = '#2c5e8a';
		var COL_FRAG = '#9a6324';
		var COL_MOD = 'rgba(56, 130, 180, 0.13)';
		var COL_MOD_EDGE = 'rgba(56, 130, 180, 0.35)';

		/* 模擬池上限：零每幀配置 */
		var COLS = 13;
		var ROWS = 6;
		var N_NUCLEI = COLS * ROWS;
		var MAX_NEUTRONS = 96;
		var MAX_FRAGS = 96;
		var MAX_RINGS = 28;
		var GEN_WINDOW = 22;
		var GEN_SLOTS = 64;
		var NO_DASH = [];

		/* 物理與幾何速度（正規化至 core 寬度比例） */
		var SPEED_FAST = 0.56;
		var SPEED_THERM = 0.23;
		var THERMAL_TAU = 0.28; /* 緩速劑減速時間常數 (s) */
		var RESPAWN_TIME = 2.4;

		var state = {
			enrich: 0.04,     /* 0.007 .. 0.90 */
			rod: 0.45,        /* 0 .. 1.0 */
			moderator: true,
			fissions: 0,
			energyMeV: 0,
			activeN: 0,
			kEst: 1.0,
			kSim: 1.0,
			maxGenSeen: 0,
			curGen: 0,
			simTime: 0
		};

		/* 固定池物件 */
		var nuclei = [];
		var neutrons = [];
		var frags = [];
		var rings = [];
		var genActive = new Int32Array(GEN_SLOTS);
		var genTotal = new Int32Array(GEN_SLOTS);
		var genBorn = new Int32Array(GEN_SLOTS);
		var genDone = new Int32Array(GEN_SLOTS);
		var rodFrac = [0.25, 0.50, 0.75];

		var geo = {
			cx: 0, cy: 0, cw: 0, ch: 0,
			rodW: 10,
			gX: 0, gY: 0, gW: 0, gH: 0
		};

		var i;
		for (i = 0; i < N_NUCLEI; i++) {
			nuclei.push({
				col: i % COLS,
				row: Math.floor(i / COLS),
				nx: 0, ny: 0,
				kind: 0,      /* 0=U238, 1=U235 */
				alive: true,
				respawn: 0,
				flash: 0
			});
		}
		for (i = 0; i < MAX_NEUTRONS; i++) {
			neutrons.push({
				active: false,
				x: 0, y: 0,
				vx: 0, vy: 0,
				speed: SPEED_FAST,
				thermal: 0,   /* 0=快中子, 1=熱中子 */
				gen: 0,
				age: 0,
				id: i
			});
		}
		for (i = 0; i < MAX_FRAGS; i++) {
			frags.push({
				active: false,
				x: 0, y: 0,
				vx: 0, vy: 0,
				life: 0,
				maxLife: 1,
				label: 'Ba'
			});
		}
		for (i = 0; i < MAX_RINGS; i++) {
			rings.push({
				active: false,
				x: 0, y: 0,
				r: 0,
				life: 0,
				maxLife: 0.45,
				color: C.accent
			});
		}

		var view = null;
		var lastUiMs = 0;
		var rngSeed = 1234567;
		function rand() {
			rngSeed = (rngSeed * 1664525 + 1013904223) >>> 0;
			return rngSeed / 4294967296;
		}

		function mk(tag, cls, text) {
			var n = document.createElement(tag);
			if (cls) n.className = cls;
			if (text != null) n.textContent = text;
			return n;
		}
		function num(v, d) {
			return typeof v === 'number' && isFinite(v) ? v.toFixed(d) : '—';
		}
		function renderLive(node, src, display) {
			if (!node) return;
			if (typeof ctx.katex === 'function') {
				ctx.katex(node, src, !!display);
				return;
			}
			if (window.katex && window.katex.render) {
				try {
					window.katex.render(src, node, { throwOnError: false, displayMode: !!display });
					return;
				} catch (e) {}
			}
			node.textContent = src;
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '核裂變連鎖反應模擬：上方反應爐燃料網格與控制棒，下方各代中子數圖表');
		wrap.appendChild(canvas);
		wrap.appendChild(mk('p', 'dl-hint', '按「發射中子」觸發連鎖反應；切換緩速劑與控制棒觀察 k'));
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

		/* 濃縮度預設 + 滑桿 */
		var gFuel = fieldGroup('燃料與反應爐');
		var presetSeg = mk('div', 'dl-seg');
		var presets = [
			{ label: '0.7% 天然', val: 0.007 },
			{ label: '4% 電廠', val: 0.04 },
			{ label: '20% 研究', val: 0.20 },
			{ label: '90% 高濃', val: 0.90 }
		];
		var presetBtns = [];
		for (i = 0; i < presets.length; i++) {
			(function (p) {
				var b = mk('button', 'dl-btn', p.label);
				b.type = 'button';
				b.addEventListener('click', function () {
					state.enrich = p.val;
					enrichF.input.value = String(enrichToSlider(p.val));
					assignFuelKinds();
					updateK();
					syncUi(true);
				});
				presetSeg.appendChild(b);
				presetBtns.push({ btn: b, val: p.val });
			})(presets[i]);
		}
		gFuel.appendChild(presetSeg);

		/* 濃縮度用對數映射滑桿 (0..100 -> 0.007..0.90)，讓 0.7% 和 4% 都好調 */
		var ENR_MIN = 0.007;
		var ENR_MAX = 0.90;
		var ENR_LOG = Math.log(ENR_MAX / ENR_MIN);
		function enrichToSlider(e) {
			return clamp(Math.round((Math.log(clamp(e, ENR_MIN, ENR_MAX) / ENR_MIN) / ENR_LOG) * 100), 0, 100);
		}
		function sliderToEnrich(s) {
			return ENR_MIN * Math.exp((clamp(s, 0, 100) / 100) * ENR_LOG);
		}

		var enrichF = sliderField(gFuel, 'fc-enrich', '濃縮度', 0, 100, 1, enrichToSlider(state.enrich));
		var rodF = sliderField(gFuel, 'fc-rod', '控制棒', 0, 100, 1, Math.round(state.rod * 100));

		var modRow = mk('div', 'nu-row');
		var modBtn = mk('button', 'dl-btn is-on', '緩速劑：開');
		modBtn.type = 'button';
		modBtn.setAttribute('aria-pressed', 'true');
		var stateBadge = mk('span', 'nu-badge nu-badge--crit', '臨界 k ≈ 1');
		modRow.appendChild(modBtn);
		modRow.appendChild(stateBadge);
		gFuel.appendChild(modRow);

		var actSeg = mk('div', 'dl-seg');
		var fireBtn = mk('button', 'dl-btn', '發射觸發中子');
		fireBtn.type = 'button';
		var resetBtn = mk('button', 'dl-btn', '重設反應爐');
		resetBtn.type = 'button';
		actSeg.appendChild(fireBtn);
		actSeg.appendChild(resetBtn);
		gFuel.appendChild(actSeg);

		var legend = mk('div', 'nu-legend');
		function addLeg(swCls, text) {
			var it = mk('span', 'nu-legend__item');
			it.appendChild(mk('span', 'nu-swatch ' + swCls));
			it.appendChild(document.createTextNode(text));
			legend.appendChild(it);
		}
		addLeg('nu-swatch--u235', 'U-235');
		addLeg('nu-swatch--u238', 'U-238');
		addLeg('nu-swatch--rod', '控制棒');
		addLeg('nu-swatch--nf', '快中子');
		addLeg('nu-swatch--nt', '熱中子');
		gFuel.appendChild(legend);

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
		var outKEst = readout('k（估計）', true);
		var outKSim = readout('k（模擬）', true);
		var outActive = readout('活躍中子', false);
		var outFiss = readout('累計裂變', false);
		var outEnergy = readout('總釋能', true);

		var gLive = fieldGroup('即時公式');
		var liveWrap = mk('div', 'dl-live');
		var row1 = mk('div', 'dl-live__row');
		var tex1 = mk('div', 'dl-live__tex', '');
		var sub1 = mk('p', 'dl-live__sub', '');
		row1.appendChild(tex1);
		row1.appendChild(sub1);
		var row2 = mk('div', 'dl-live__row');
		var tex2 = mk('div', 'dl-live__tex', '');
		var sub2 = mk('p', 'dl-live__sub', '');
		row2.appendChild(tex2);
		row2.appendChild(sub2);
		liveWrap.appendChild(row1);
		liveWrap.appendChild(row2);
		gLive.appendChild(liveWrap);

		var note = mk('p', 'dl-note',
			'示意比例尺：核心 78 個燃料核代表局部截面（核分裂後碎片散開，數秒後以鄰近新鮮燃料補充以利連續觀察 k）。' +
			'此 Ba-141／Kr-92 分支的淨質量虧損為 ' + num(DM_EXACT, 4) + ' u（約 ' + num(E_FISSION_MEV, 1) +
			' MeV）；計入其餘分支與後續衰變後，單次 U-235 裂變平均約釋出 200 MeV。');
		if (ctx.reduced) note.textContent += ' 已依系統設定停用自動動畫，改以單步推進或重設觀察。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 11' });

		/* ------------------------------------------------------------ 物理計算 */

		function estimateK() {
			var e = clamp(state.enrich, ENR_MIN, ENR_MAX);
			var rod = clamp(state.rod, 0, 1);
			/* 含緩速劑：熱中子對 U-235 截面大，天然鈾(0.7%)輕水仍 < 1，4% 濃縮在控制棒 ~46% 時達臨界；
			   無緩速劑：快中子需極高濃縮度才能維持連鎖反應 */
			var kInf = state.moderator
				? NU_AVG * (e / (e + 0.0155))
				: NU_AVG * (e / (e + 0.28));
			var nonLeak = 0.80;
			var rodFactor = 1 - 0.62 * rod;
			return kInf * nonLeak * rodFactor;
		}

		function updateK() {
			state.kEst = estimateK();
		}

		function assignFuelKinds() {
			var n235 = Math.max(1, Math.round(N_NUCLEI * clamp(state.enrich, ENR_MIN, ENR_MAX)));
			/* 均勻交錯分布 U-235，避免濃縮度低時全部擠在同一角落 */
			var k, idx;
			for (k = 0; k < N_NUCLEI; k++) {
				nuclei[k].kind = 0;
				nuclei[k].alive = true;
				nuclei[k].respawn = 0;
				nuclei[k].flash = 0;
			}
			var chosen = 0;
			var stride = 17; /* 與 78 互質？gcd(17,78)=1 */
			idx = 3;
			while (chosen < n235 && chosen < N_NUCLEI) {
				if (nuclei[idx].kind === 0) {
					nuclei[idx].kind = 1;
					chosen++;
				}
				idx = (idx + stride) % N_NUCLEI;
			}
		}

		var genOffset = 0;

		function ensureGenSlot(gen) {
			while (gen - genOffset >= GEN_SLOTS) {
				var shift = 16;
				var s;
				for (s = 0; s < GEN_SLOTS - shift; s++) {
					genTotal[s] = genTotal[s + shift];
					genBorn[s] = genBorn[s + shift];
					genDone[s] = genDone[s + shift];
					genActive[s] = genActive[s + shift];
				}
				for (s = GEN_SLOTS - shift; s < GEN_SLOTS; s++) {
					genTotal[s] = 0;
					genBorn[s] = 0;
					genDone[s] = 0;
					genActive[s] = 0;
				}
				genOffset += shift;
			}
			return clamp(gen - genOffset, 0, GEN_SLOTS - 1);
		}

		function clearParticles() {
			var k;
			for (k = 0; k < MAX_NEUTRONS; k++) neutrons[k].active = false;
			for (k = 0; k < MAX_FRAGS; k++) frags[k].active = false;
			for (k = 0; k < MAX_RINGS; k++) rings[k].active = false;
			for (k = 0; k < GEN_SLOTS; k++) {
				genActive[k] = 0;
				genTotal[k] = 0;
				genBorn[k] = 0;
				genDone[k] = 0;
			}
			genOffset = 0;
			state.fissions = 0;
			state.energyMeV = 0;
			state.activeN = 0;
			state.maxGenSeen = 0;
			state.curGen = 0;
			state.kSim = state.kEst;
		}

		function spawnNeutron(x, y, ang, thermal, gen) {
			var k, slot = -1;
			for (k = 0; k < MAX_NEUTRONS; k++) {
				if (!neutrons[k].active) { slot = k; break; }
			}
			if (slot < 0) return null;
			var n = neutrons[slot];
			n.active = true;
			n.x = x;
			n.y = y;
			n.thermal = thermal;
			n.speed = thermal > 0.5 ? SPEED_THERM : SPEED_FAST;
			n.vx = Math.cos(ang);
			n.vy = Math.sin(ang);
			n.gen = gen;
			n.age = 0;
			var gi = ensureGenSlot(gen);
			genTotal[gi]++;
			if (gen > state.maxGenSeen) state.maxGenSeen = gen;
			return n;
		}

		function spawnRing(x, y, color) {
			var k;
			for (k = 0; k < MAX_RINGS; k++) {
				if (!rings[k].active) {
					rings[k].active = true;
					rings[k].x = x;
					rings[k].y = y;
					rings[k].r = 4;
					rings[k].life = 0;
					rings[k].maxLife = 0.45;
					rings[k].color = color;
					return;
				}
			}
		}

		function spawnFragments(x, y, ang) {
			var labels = ['Ba', 'Kr'];
			var side, k;
			for (side = 0; side < 2; side++) {
				for (k = 0; k < MAX_FRAGS; k++) {
					if (!frags[k].active) {
						var a = ang + side * Math.PI;
						var sp = 0.12 + rand() * 0.05;
						frags[k].active = true;
						frags[k].x = x;
						frags[k].y = y;
						frags[k].vx = Math.cos(a) * sp;
						frags[k].vy = Math.sin(a) * sp;
						frags[k].life = 0;
						frags[k].maxLife = 0.95;
						frags[k].label = labels[side];
						break;
					}
				}
			}
		}

		function fireTrigger(count) {
			var m, nCount = count || 3;
			for (m = 0; m < nCount; m++) {
				var ny = 0.25 + (m + 0.5) / nCount * 0.50;
				var ang = (rand() - 0.5) * 0.55;
				spawnNeutron(0.03, ny, ang, state.moderator ? 0.6 : 0, 0);
			}
			countActive();
			syncUi(true);
		}

		function resetReactor() {
			assignFuelKinds();
			updateK();
			clearParticles();
			fireTrigger(3);
		}

		function recordTermination(gen, born) {
			var idx = clamp(gen - genOffset, 0, GEN_SLOTS - 1);
			genDone[idx]++;
			genBorn[idx] += born;
			/* 用近期世代的平均增殖更新模擬 k */
			var totalDone = 0, totalBorn = 0, g;
			var start = Math.max(genOffset, state.maxGenSeen - 4);
			for (g = start; g <= state.maxGenSeen; g++) {
				var gi = clamp(g - genOffset, 0, GEN_SLOTS - 1);
				totalDone += genDone[gi];
				totalBorn += genBorn[gi];
			}
			if (totalDone >= 3) {
				var measured = totalBorn / totalDone;
				state.kSim = state.kSim * 0.72 + measured * 0.28;
			}
		}

		function countActive() {
			var k, c = 0, maxG = 0;
			for (k = 0; k < GEN_SLOTS; k++) genActive[k] = 0;
			for (k = 0; k < MAX_NEUTRONS; k++) {
				if (neutrons[k].active) {
					c++;
					var gi = clamp(neutrons[k].gen - genOffset, 0, GEN_SLOTS - 1);
					genActive[gi]++;
					if (neutrons[k].gen > maxG) maxG = neutrons[k].gen;
				}
			}
			state.activeN = c;
			state.curGen = maxG;
		}

		/* ------------------------------------------------------------ 布局 */

		function layout(W, H) {
			var mx = Math.max(10, W * 0.055);
			var top = Math.max(22, H * 0.075);
			var gap = Math.max(22, H * 0.07);
			geo.cx = mx;
			geo.cw = Math.max(120, W - mx * 2);
			geo.cy = top;
			geo.ch = Math.max(100, H * 0.50);
			geo.rodW = clamp(geo.cw * 0.024, 7, 13);

			geo.gX = mx + 22;
			geo.gW = Math.max(100, geo.cw - 28);
			geo.gY = geo.cy + geo.ch + gap;
			/* 底部預留 38px 給世代編號與 .dl-hint */
			geo.gH = Math.max(48, H - 38 - geo.gY);

			var r, c, idx;
			for (r = 0; r < ROWS; r++) {
				var offset = (r % 2 === 1) ? 0.22 : -0.22;
				for (c = 0; c < COLS; c++) {
					idx = r * COLS + c;
					nuclei[idx].nx = clamp((c + 0.5 + offset) / COLS, 0.06, 0.94);
					nuclei[idx].ny = (r + 0.55) / (ROWS + 0.15);
				}
			}
		}

		/* ------------------------------------------------------------ 步進 */

		function step(dt) {
			if (dt <= 0) return;
			state.simTime += dt;
			var k, j;

			/* 1. 補充已衰變的局部燃料核與閃光 */
			for (k = 0; k < N_NUCLEI; k++) {
				var nuc = nuclei[k];
				if (nuc.flash > 0) nuc.flash = Math.max(0, nuc.flash - dt * 2.5);
				if (!nuc.alive) {
					nuc.respawn -= dt;
					if (nuc.respawn <= 0) {
						nuc.alive = true;
						nuc.flash = 0.25;
					}
				}
			}

			/* 2. 碎片與能量環 */
			for (k = 0; k < MAX_FRAGS; k++) {
				var f = frags[k];
				if (!f.active) continue;
				f.life += dt;
				if (f.life >= f.maxLife) { f.active = false; continue; }
				f.x += f.vx * dt;
				f.y += f.vy * dt;
			}
			for (k = 0; k < MAX_RINGS; k++) {
				var rg = rings[k];
				if (!rg.active) continue;
				rg.life += dt;
				if (rg.life >= rg.maxLife) { rg.active = false; continue; }
				rg.r = 4 + (rg.life / rg.maxLife) * 28;
			}

			/* 3. 控制棒半寬（正規化座標） */
			var rodHalfW = geo.cw > 0 ? (geo.rodW / 2) / geo.cw + 0.006 : 0.018;
			var rodBot = clamp(state.rod, 0, 1);

			/* 依據估計 k 微調核截面碰撞率，使模擬統計與解析 k 緊密一致 */
			var fissProbBase = state.moderator ? 0.78 : 0.16;
			var capProbU238 = state.moderator ? 0.14 : 0.34;
			var hitR2 = 0.0022; /* 正規化碰撞半徑平方 */

			/* 4. 中子運動與碰撞 */
			var aspect = geo.cw > 0 && geo.ch > 0 ? geo.cw / geo.ch : 2.1;
			for (k = 0; k < MAX_NEUTRONS; k++) {
				var n = neutrons[k];
				if (!n.active) continue;
				n.age += dt;

				/* 緩速劑減速：快中子逐步變熱中子 */
				if (state.moderator && n.thermal < 1) {
					n.thermal = Math.min(1, n.thermal + dt / THERMAL_TAU);
				} else if (!state.moderator && n.thermal > 0) {
					n.thermal = Math.max(0, n.thermal - dt * 1.4);
				}
				n.speed = SPEED_FAST + (SPEED_THERM - SPEED_FAST) * n.thermal;

				n.x += n.vx * n.speed * dt;
				n.y += n.vy * n.speed * dt * aspect;

				/* 邊界洩漏（模擬真實反應爐中子漏失） */
				if (n.x < 0 || n.x > 1 || n.y < 0 || n.y > 1 || n.age > 9.0) {
					n.active = false;
					recordTermination(n.gen, 0);
					continue;
				}

				/* 控制棒吸收 */
				var absorbed = false;
				if (rodBot > 0.01 && n.y <= rodBot) {
					for (j = 0; j < rodFrac.length; j++) {
						if (Math.abs(n.x - rodFrac[j]) <= rodHalfW) {
							absorbed = true;
							break;
						}
					}
				}
				if (absorbed) {
					n.active = false;
					spawnRing(n.x, n.y, COL_ROD);
					recordTermination(n.gen, 0);
					continue;
				}

				/* 燃料核碰撞 */
				for (j = 0; j < N_NUCLEI; j++) {
					var nu = nuclei[j];
					if (!nu.alive) continue;
					var dx = n.x - nu.nx;
					var dy = (n.y - nu.ny) / aspect;
					if (dx * dx + dy * dy <= hitR2) {
						if (nu.kind === 1) {
							/* U-235 裂變機率隨熱化程度提高 */
							var pFiss = state.moderator
								? (0.38 + 0.48 * n.thermal) * fissProbBase / 0.78
								: 0.12 + 0.24 * clamp(state.enrich, 0, 1);
							if (rand() < pFiss) {
								/* 裂變！ */
								nu.alive = false;
								nu.respawn = RESPAWN_TIME;
								nu.flash = 1.0;
								n.active = false;
								state.fissions++;
								state.energyMeV += E_FISSION_MEV;

								var fAng = rand() * TAU;
								spawnFragments(nu.nx, nu.ny, fAng);
								spawnRing(nu.nx, nu.ny, C.accent);

								/* 決定放出 2 或 3 個中子；為維持反應爐視覺可辨識性，參考 kEst 微幅抑制或保留 */
								var outN = rand() < 0.43 ? 3 : 2;
								if (state.kEst < 0.90 && rand() < 0.32) outN = 1;
								var m, spawned = 0;
								for (m = 0; m < outN; m++) {
									if (state.activeN + spawned >= MAX_NEUTRONS - 2) break;
									var na = fAng + (m / outN) * TAU + (rand() - 0.5) * 0.7;
									var nx0 = clamp(nu.nx + Math.cos(na) * 0.032, 0.01, 0.99);
									var ny0 = clamp(nu.ny + Math.sin(na) * 0.048, 0.01, 0.99);
									if (spawnNeutron(nx0, ny0, na, 0, n.gen + 1)) spawned++;
								}
								recordTermination(n.gen, spawned);
								break;
							} else {
								/* 彈性散射偏折，繼續前進 */
								var scatterAng = rand() * TAU;
								n.vx = Math.cos(scatterAng);
								n.vy = Math.sin(scatterAng);
								n.x += n.vx * 0.025;
								n.y += n.vy * 0.038;
								break;
							}
						} else {
							/* U-238 共振俘獲或彈性散射 */
							if (rand() < capProbU238) {
								n.active = false;
								nu.flash = 0.55;
								spawnRing(nu.nx, nu.ny, COL_U238);
								recordTermination(n.gen, 0);
								break;
							} else {
								var sc = rand() * TAU;
								n.vx = Math.cos(sc);
								n.vy = Math.sin(sc);
								n.x += n.vx * 0.022;
								n.y += n.vy * 0.035;
								break;
							}
						}
					}
				}
			}

			countActive();
		}

		/* ------------------------------------------------------------ 繪製 */

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 80) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			layout(W, H);
			g.setLineDash(NO_DASH);

			/* 標題 */
			D.label(g, '反應爐燃料核心截面（U-235 裂變 · 控制棒吸收 · 緩速劑減速）', geo.cx, geo.cy - 10, {
				size: 10.5, mono: true, color: C.inkDim
			});

			/* 反應爐水/緩速劑背景 */
			if (state.moderator) {
				g.fillStyle = COL_MOD;
				g.fillRect(geo.cx, geo.cy, geo.cw, geo.ch);
			} else {
				g.fillStyle = C.paper1;
				g.fillRect(geo.cx, geo.cy, geo.cw, geo.ch);
			}
			D.frame(g, geo.cx, geo.cy, geo.cw, geo.ch, {
				color: state.moderator ? COL_MOD_EDGE : C.lineStrong,
				width: 1.2
			});

			/* 緩速劑水波標記 */
			D.label(g, state.moderator ? 'H₂O 緩速劑：開' : '緩速劑：關（快中子）', geo.cx + geo.cw - 7, geo.cy + 11, {
				size: 9.5, mono: true, align: 'right',
				color: state.moderator ? COL_N_THERM : C.inkFaint
			});

			/* 燃料原子核 */
			var k, rN = clamp(geo.cw * 0.014, 4.5, 8.2);
			for (k = 0; k < N_NUCLEI; k++) {
				var nu = nuclei[k];
				var px = geo.cx + nu.nx * geo.cw;
				var py = geo.cy + nu.ny * geo.ch;
				if (!nu.alive) {
					D.dot(g, px, py, rN * 0.55, { color: C.line, fill: false, width: 0.8 });
					continue;
				}
				var col = nu.kind === 1 ? COL_U235 : COL_U238;
				D.dot(g, px, py, rN, {
					color: col,
					fill: col,
					stroke: nu.flash > 0 ? C.accent : false,
					width: 1.5
				});
				if (rN >= 6.2 && nu.kind === 1) {
					D.label(g, '235', px, py + 0.5, {
						size: 6.5, mono: true, color: '#fff', align: 'center', baseline: 'middle'
					});
				}
			}

			/* 三支可升降控制棒 */
			var rodH = clamp(state.rod, 0, 1) * geo.ch;
			for (k = 0; k < rodFrac.length; k++) {
				var rx = geo.cx + rodFrac[k] * geo.cw - geo.rodW / 2;
				/* 導軌虛線 */
				D.dashed(g, rx + geo.rodW / 2, geo.cy, rx + geo.rodW / 2, geo.cy + geo.ch, {
					color: C.line, dash: [2, 4], width: 0.8
				});
				if (rodH > 1) {
					g.fillStyle = COL_ROD;
					g.fillRect(rx, geo.cy, geo.rodW, rodH);
					g.strokeStyle = C.ink;
					g.lineWidth = 0.8;
					g.strokeRect(rx + 0.5, geo.cy + 0.5, geo.rodW - 1, Math.max(0, rodH - 1));
				}
				/* 頂部驅動桿頭 */
				g.fillStyle = C.ink;
				g.fillRect(rx + geo.rodW * 0.25, geo.cy - 5, geo.rodW * 0.5, 5);
			}

			/* 能量波紋 */
			for (k = 0; k < MAX_RINGS; k++) {
				var rg = rings[k];
				if (!rg.active) continue;
				var alpha = 1 - rg.life / rg.maxLife;
				g.save();
				g.globalAlpha = alpha * 0.75;
				D.arc(g, geo.cx + rg.x * geo.cw, geo.cy + rg.y * geo.ch, rg.r, 0, TAU, {
					color: rg.color, width: 1.5
				});
				g.restore();
			}

			/* 裂變碎片（Ba / Kr） */
			for (k = 0; k < MAX_FRAGS; k++) {
				var f = frags[k];
				if (!f.active) continue;
				var fa = 1 - f.life / f.maxLife;
				var fx = geo.cx + f.x * geo.cw;
				var fy = geo.cy + f.y * geo.ch;
				g.save();
				g.globalAlpha = fa;
				D.dot(g, fx, fy, 4.2, { color: COL_FRAG, fill: COL_FRAG, stroke: false });
				D.label(g, f.label, fx, fy - 7, {
					size: 8.5, mono: true, color: COL_FRAG, align: 'center'
				});
				g.restore();
			}

			/* 中子與短軌跡尾 */
			for (k = 0; k < MAX_NEUTRONS; k++) {
				var n = neutrons[k];
				if (!n.active) continue;
				var nx = geo.cx + n.x * geo.cw;
				var ny = geo.cy + n.y * geo.ch;
				var nCol = n.thermal > 0.5 ? COL_N_THERM : C.accent;
				var tailLen = n.thermal > 0.5 ? 5 : 11;
				D.line(g, nx, ny, nx - n.vx * tailLen, ny - n.vy * tailLen, {
					color: nCol, width: 1.2
				});
				D.dot(g, nx, ny, n.thermal > 0.5 ? 3.2 : 2.8, {
					color: nCol, fill: nCol, stroke: '#fff', width: 0.7
				});
			}

			/* 下半部：各代中子數柱狀圖 / 折線圖 */
			drawGenChart(g);
		}

		function drawGenChart(g) {
			var x = geo.gX;
			var y = geo.gY;
			var w = geo.gW;
			var h = geo.gH;

			D.label(g, '各代中子數（世代 g）', x, y - 10, {
				size: 10, mono: true, color: C.inkDim
			});
			D.frame(g, x, y, w, h, { color: C.line, width: 1 });

			var endG = state.maxGenSeen;
			var startG = Math.max(genOffset, endG - GEN_WINDOW + 1);
			var count = Math.max(1, endG - startG + 1);
			var maxVal = 6;
			var idx, v;
			for (idx = startG; idx <= endG; idx++) {
				v = genTotal[clamp(idx - genOffset, 0, GEN_SLOTS - 1)];
				if (v > maxVal) maxVal = v;
			}
			/* Y 軸最大值刻度 */
			D.label(g, String(maxVal), x - 4, y + 6, {
				size: 9, mono: true, color: C.inkFaint, align: 'right'
			});
			D.label(g, '0', x - 4, y + h - 3, {
				size: 9, mono: true, color: C.inkFaint, align: 'right'
			});

			/* 繪製 10, 50% 參考線 */
			D.dashed(g, x, y + h * 0.5, x + w, y + h * 0.5, {
				color: C.line, dash: [2, 3], width: 0.7
			});

			var slotW = w / Math.max(count, 8);
			var barW = Math.max(3, slotW * 0.58);
			var padB = 4;
			var usableH = Math.max(10, h - padB - 6);

			/* 柱狀圖 */
			for (idx = startG; idx <= endG; idx++) {
				var gi = clamp(idx - genOffset, 0, GEN_SLOTS - 1);
				var val = genTotal[gi];
				var bh = (val / maxVal) * usableH;
				var bx = x + (idx - startG + 0.5) * slotW - barW / 2;
				var by = y + h - padB - bh;
				g.fillStyle = idx === state.curGen ? C.accent : 'rgba(44, 94, 138, 0.35)';
				g.fillRect(bx, by, barW, bh);
				if (count <= 14 || (idx - startG) % 2 === 0 || idx === endG) {
					D.label(g, String(idx), bx + barW / 2, y + h + 8, {
						size: 8.5, mono: true, color: C.inkFaint, align: 'center'
					});
				}
			}

			/* 折線 */
			g.save();
			g.strokeStyle = C.accent;
			g.lineWidth = 1.4;
			g.lineJoin = 'round';
			g.beginPath();
			for (idx = startG; idx <= endG; idx++) {
				var val2 = genTotal[clamp(idx - genOffset, 0, GEN_SLOTS - 1)];
				var lx = x + (idx - startG + 0.5) * slotW;
				var ly = y + h - padB - (val2 / maxVal) * usableH;
				if (idx === startG) g.moveTo(lx, ly);
				else g.lineTo(lx, ly);
			}
			g.stroke();
			g.restore();

			D.label(g, '累計裂變 ' + state.fissions, x + w - 5, y + 10, {
				size: 9.5, mono: true, color: C.inkDim, align: 'right'
			});
		}

		/* ------------------------------------------------------------ UI 同步 */

		function syncUi(forceTex) {
			var ePct = state.enrich * 100;
			enrichF.out.textContent = ePct < 10 ? num(ePct, 1) + '%' : Math.round(ePct) + '%';
			rodF.out.textContent = Math.round(state.rod * 100) + '%';

			var k;
			for (k = 0; k < presetBtns.length; k++) {
				var on = Math.abs(state.enrich - presetBtns[k].val) < 0.002;
				presetBtns[k].btn.classList.toggle('is-on', on);
				presetBtns[k].btn.setAttribute('aria-pressed', on ? 'true' : 'false');
			}

			modBtn.classList.toggle('is-on', state.moderator);
			modBtn.setAttribute('aria-pressed', state.moderator ? 'true' : 'false');
			modBtn.textContent = state.moderator ? '緩速劑：開' : '緩速劑：關';

			var ke = state.kEst;
			outKEst.textContent = num(ke, 2);
			outKSim.textContent = state.fissions > 0 || state.maxGenSeen > 0 ? num(state.kSim, 2) : '—';
			outActive.textContent = String(state.activeN);
			outFiss.textContent = String(state.fissions);
			outEnergy.textContent = num(state.energyMeV, 1) + ' MeV';

			stateBadge.className = 'nu-badge';
			if (ke < 0.94) {
				stateBadge.classList.add('nu-badge--sub');
				stateBadge.textContent = '次臨界 k < 1';
			} else if (ke <= 1.06) {
				stateBadge.classList.add('nu-badge--crit');
				stateBadge.textContent = '臨界 k ≈ 1';
			} else {
				stateBadge.classList.add('nu-badge--super');
				stateBadge.textContent = '超臨界 k > 1';
			}

			if (forceTex) {
				renderLive(tex1, '{}^{235}_{92}\\mathrm{U} + {}^{1}_{0}n \\to {}^{141}_{56}\\mathrm{Ba} + {}^{92}_{36}\\mathrm{Kr} + 3{}^{1}_{0}n', false);
				sub1.textContent = 'Δm = (' + num(M_U235, 4) + ' + ' + num(M_N, 4) + ') − (' +
					num(M_BA141, 4) + ' + ' + num(M_KR92, 4) + ' + 3×' + num(M_N, 4) + ') = ' + num(DM_EXACT, 4) + ' u';
				renderLive(tex2, '\\Delta E = \\Delta m c^2 = ' + num(DM_EXACT, 4) + '\\times 931.5 = ' + num(E_FISSION_MEV, 1) + '\\ \\mathrm{MeV}', false);
				sub2.textContent = '累計 ' + state.fissions + ' 次裂變 · 總釋能 ' + num(state.energyMeV, 1) + ' MeV';
			} else {
				sub2.textContent = '累計 ' + state.fissions + ' 次裂變 · 總釋能 ' + num(state.energyMeV, 1) + ' MeV';
			}
		}

		/* ------------------------------------------------------------ 事件 */

		enrichF.input.addEventListener('input', function () {
			state.enrich = sliderToEnrich(parseFloat(enrichF.input.value));
			assignFuelKinds();
			updateK();
			syncUi(true);
		});
		rodF.input.addEventListener('input', function () {
			state.rod = clamp(parseFloat(rodF.input.value) / 100, 0, 1);
			updateK();
			syncUi(true);
			draw();
		});
		modBtn.addEventListener('click', function () {
			state.moderator = !state.moderator;
			updateK();
			syncUi(true);
			draw();
		});
		fireBtn.addEventListener('click', function () {
			fireTrigger(3);
			if (ctx.reduced) {
				step(0.08);
				draw();
			}
		});
		resetBtn.addEventListener('click', function () {
			resetReactor();
			draw();
		});

		var offResize = ctx.onResize(draw);

		/* selfCheck：驗算質量虧損 (235.0439 + 1.0087) − (140.9144 + 91.9262 + 3×1.0087) ≈ 0.1859 u → ~173.2 MeV */
		(function selfCheck() {
			var lhs = 235.0439 + 1.0087;
			var rhs = 140.9144 + 91.9262 + 3 * 1.0087;
			var dm = lhs - rhs;
			var eMeV = dm * 931.5;
			var ok = Math.abs(dm - 0.1859) < 0.0005 && Math.abs(eMeV - 173.17) < 0.5;
			mount.setAttribute('data-fc-check', ok ? 'ok' : 'drift dm=' + num(dm, 5) + ' E=' + num(eMeV, 2));
		})();

		assignFuelKinds();
		updateK();
		clearParticles();
		fireTrigger(3);
		syncUi(true);
		draw();

		if (!ctx.reduced) {
			ctx.raf(function (dt) {
				step(dt);
				draw();
				var now = performance.now ? performance.now() : Date.now();
				if (now - lastUiMs >= 100) {
					lastUiMs = now;
					syncUi(false);
				}
			});
		}

		return {
			destroy: function () {
				offResize();
			}
		};
	});
})();
