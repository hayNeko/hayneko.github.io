/**
 * smear-engine.js — 杂志叠印风动态涂抹与微动画引擎 (Directional Smear & Micro-Motion Engine)
 *
 * 三层协同机制:
 *   1. SVG 轴向动态高斯模糊池 (<feGaussianBlur stdDeviation="bx, by">):
 *      严格沿真实运动速度向量 (vx, vy) 施加单轴/双轴方向模糊, 停稳瞬间彻底卸除 filter,
 *      确保衬线体与等宽字在静止态保持 100% 原生亚像素级印刷锐度。
 *   2. 速度驱动的弹性拉伸与斜切 (Velocity Stretch, Squash & Skew):
 *      配合 cubic-bezier(0, 1, 0.15, 1) 初段极高加速度产生明显拉伸涂抹, 长尾减速平滑归零。
 *   3. 叠印双色油墨连续残影画布 (#smear-canvas):
 *      在高速位移控件(分段滑块、Range 游标、拨动开关、飞入浮层、拖拽试件)身后绘制连续插值的
 *      主题色油墨拖尾带, 高速峰值触发微妙的「勃艮第红 × 初音青」套印错位残影。
 */
(function (global) {
	'use strict';

	var doc = global.document;
	var mq = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;

	var state = {
		gain: 1.0,
		canvas: null,
		ctx: null,
		dpr: 1,
		trails: [],
		rafId: 0,
		filterPool: [],
		activeTrackers: new WeakMap()
	};

	function isReduced() {
		return !!(mq && mq.matches) || state.gain <= 0.01;
	}

	function readCssRgb(varName, fallback) {
		if (!global.getComputedStyle) return fallback;
		var val = global.getComputedStyle(doc.documentElement).getPropertyValue(varName).trim();
		return val || fallback;
	}

	/* =========================================================================
	   1. SVG 方向性模糊滤镜池 (8 路复用, 零残留)
	   ======================================================================= */
	function ensureFilterPool() {
		if (state.filterPool.length) return;
		var ns = 'http://www.w3.org/2000/svg';
		var svg = doc.createElementNS(ns, 'svg');
		svg.setAttribute('aria-hidden', 'true');
		svg.style.cssText = 'position:fixed;width:0;height:0;pointer-events:none;overflow:hidden;';
		var defs = doc.createElementNS(ns, 'defs');

		for (var i = 0; i < 8; i++) {
			var filter = doc.createElementNS(ns, 'filter');
			var id = 'ed-smear-filter-' + i;
			filter.setAttribute('id', id);
			filter.setAttribute('x', '-65%');
			filter.setAttribute('y', '-65%');
			filter.setAttribute('width', '230%');
			filter.setAttribute('height', '230%');
			filter.setAttribute('color-interpolation-filters', 'sRGB');

			var blur = doc.createElementNS(ns, 'feGaussianBlur');
			blur.setAttribute('in', 'SourceGraphic');
			blur.setAttribute('stdDeviation', '0 0');
			filter.appendChild(blur);
			defs.appendChild(filter);

			state.filterPool.push({ id: id, blurNode: blur, busy: false });
		}
		svg.appendChild(defs);
		doc.body.appendChild(svg);
	}

	function acquireFilter() {
		ensureFilterPool();
		for (var i = 0; i < state.filterPool.length; i++) {
			if (!state.filterPool[i].busy) {
				state.filterPool[i].busy = true;
				state.filterPool[i].blurNode.setAttribute('stdDeviation', '0 0');
				return state.filterPool[i];
			}
		}
		return null;
	}

	function releaseFilter(slot, el) {
		if (el) el.style.filter = '';
		if (slot) {
			slot.blurNode.setAttribute('stdDeviation', '0 0');
			slot.busy = false;
		}
	}

	/* =========================================================================
	   2. 连续叠印油墨拖尾 Canvas (#smear-canvas)
	   ======================================================================= */
	function ensureCanvas() {
		if (state.canvas && state.canvas.isConnected) return;
		var c = doc.getElementById('smear-canvas');
		if (!c) {
			c = doc.createElement('canvas');
			c.id = 'smear-canvas';
			c.setAttribute('aria-hidden', 'true');
			doc.body.appendChild(c);
		}
		state.canvas = c;
		state.ctx = c.getContext('2d');
		resizeCanvas();
	}

	function resizeCanvas() {
		if (!state.canvas) return;
		var dpr = Math.min(global.devicePixelRatio || 1, 2);
		state.dpr = dpr;
		var w = global.innerWidth;
		var h = global.innerHeight;
		state.canvas.width = Math.round(w * dpr);
		state.canvas.height = Math.round(h * dpr);
		if (state.ctx) state.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	}

	/**
	 * 在上一帧矩形与当前帧矩形之间生成一条锥形油墨涂抹四边形 (Swept Ink Polygon)
	 */
	function emitInkRibbon(prevRect, currRect, opts) {
		if (isReduced()) return;
		ensureCanvas();

		var dx = (currRect.left + currRect.width * 0.5) - (prevRect.left + prevRect.width * 0.5);
		var dy = (currRect.top + currRect.height * 0.5) - (prevRect.top + prevRect.height * 0.5);
		var dist = Math.hypot(dx, dy);
		if (dist < 1.8) return;

		var gain = state.gain;
		var rgbPrimary = (opts && opts.rgb) || readCssRgb('--accent-rgb', '128, 0, 32');
		var rgbSecondary = readCssRgb('--accent-2-rgb', '19, 122, 119');
		var alpha = Math.min(0.36, (0.09 + dist * 0.0055) * gain);

		state.trails.push({
			x0: prevRect.left,
			y0: prevRect.top,
			w0: prevRect.width,
			h0: prevRect.height,
			x1: currRect.left,
			y1: currRect.top,
			w1: currRect.width,
			h1: currRect.height,
			dx: dx,
			dy: dy,
			dist: dist,
			rgb: rgbPrimary,
			rgb2: rgbSecondary,
			dual: dist > 11,
			born: performance.now(),
			life: Math.min(240, (125 + dist * 1.4) * Math.max(0.75, gain * 0.85)),
			alpha: alpha
		});

		startTrailLoop();
	}

	function drawSweptBox(ctx, x0, y0, w0, h0, x1, y1, w1, h1, dx, dy) {
		/* 根据运动象限连接前后矩形包络角点, 形成顺滑连续的斜向油墨扫掠带 */
		ctx.beginPath();
		if (Math.abs(dx) >= Math.abs(dy)) {
			if (dx >= 0) {
				ctx.moveTo(x0, y0 + h0 * 0.12);
				ctx.lineTo(x1 + w1 * 0.85, y1);
				ctx.lineTo(x1 + w1 * 0.85, y1 + h1);
				ctx.lineTo(x0, y0 + h0 * 0.88);
			} else {
				ctx.moveTo(x0 + w0, y0 + h0 * 0.12);
				ctx.lineTo(x1 + w1 * 0.15, y1);
				ctx.lineTo(x1 + w1 * 0.15, y1 + h1);
				ctx.lineTo(x0 + w0, y0 + h0 * 0.88);
			}
		} else {
			if (dy >= 0) {
				ctx.moveTo(x0 + w0 * 0.12, y0);
				ctx.lineTo(x1, y1 + h1 * 0.85);
				ctx.lineTo(x1 + w1, y1 + h1 * 0.85);
				ctx.lineTo(x0 + w0 * 0.88, y0);
			} else {
				ctx.moveTo(x0 + w0 * 0.12, y0 + h0);
				ctx.lineTo(x1, y1 + h1 * 0.15);
				ctx.lineTo(x1 + w1, y1 + h1 * 0.15);
				ctx.lineTo(x0 + w0 * 0.88, y0 + h0);
			}
		}
		ctx.closePath();
		ctx.fill();
	}

	function startTrailLoop() {
		if (state.rafId) return;
		var tick = function (now) {
			var ctx = state.ctx;
			if (!ctx || !state.canvas) {
				state.rafId = 0;
				return;
			}
			ctx.clearRect(0, 0, global.innerWidth, global.innerHeight);
			var alive = [];

			for (var i = 0; i < state.trails.length; i++) {
				var t = state.trails[i];
				var age = now - t.born;
				if (age >= t.life) continue;
				var p = 1 - age / t.life;
				var easeP = p * p;

				/* 高速峰值时附加第二主题色微错位套印层 (Risograph Dual-Ink Registration Split) */
				if (t.dual) {
					ctx.fillStyle = 'rgba(' + t.rgb2 + ',' + (t.alpha * easeP * 0.58).toFixed(3) + ')';
					drawSweptBox(
						ctx,
						t.x0 - t.dx * 0.14, t.y0 - t.dy * 0.14 + 2,
						t.w0, t.h0,
						t.x1, t.y1 + 1,
						t.w1, t.h1,
						t.dx, t.dy
					);
				}

				var grad = ctx.createLinearGradient(
					t.x0 + t.w0 * 0.5, t.y0 + t.h0 * 0.5,
					t.x1 + t.w1 * 0.5, t.y1 + t.h1 * 0.5
				);
				grad.addColorStop(0, 'rgba(' + t.rgb + ', 0)');
				grad.addColorStop(0.45, 'rgba(' + t.rgb + ',' + (t.alpha * easeP * 0.65).toFixed(3) + ')');
				grad.addColorStop(1, 'rgba(' + t.rgb + ',' + (t.alpha * easeP).toFixed(3) + ')');
				ctx.fillStyle = grad;

				drawSweptBox(ctx, t.x0, t.y0, t.w0, t.h0, t.x1, t.y1, t.w1, t.h1, t.dx, t.dy);
				alive.push(t);
			}

			state.trails = alive;
			if (alive.length > 0) {
				state.rafId = global.requestAnimationFrame(tick);
			} else {
				state.rafId = 0;
			}
		};
		state.rafId = global.requestAnimationFrame(tick);
	}

	/* =========================================================================
	   3. FLIP 滑块/指示器爆发弹射动画 — cubic-bezier(0, 1, 0.15, 1) + Smear
	   ======================================================================= */
	/**
	 * cubic-bezier(0, 1, 0.15, 1) 的高精度解析采样器:
	 * 初段斜率极大(瞬间启动), 后 75% 时间做极其优雅的阻尼滑行。
	 */
	function sampleCubicBezier(p1x, p1y, p2x, p2y, t) {
		if (t <= 0) return 0;
		if (t >= 1) return 1;
		var cx = 3 * p1x;
		var bx = 3 * (p2x - p1x) - cx;
		var ax = 1 - cx - bx;
		var cy = 3 * p1y;
		var by = 3 * (p2y - p1y) - cy;
		var ay = 1 - cy - by;

		function sampleX(u) { return ((ax * u + bx) * u + cx) * u; }
		function sampleY(u) { return ((ay * u + by) * u + cy) * u; }
		function sampleDerivX(u) { return (3 * ax * u + 2 * bx) * u + cx; }

		/* 二分 + 牛顿迭代求 u 使得 X(u) = t (处理 p1x=0 时初段导数为 0 的情形) */
		var lo = 0, hi = 1, u = t;
		for (var i = 0; i < 10; i++) {
			var x = sampleX(u) - t;
			if (Math.abs(x) < 1e-5) break;
			var d = sampleDerivX(u);
			if (Math.abs(d) > 1e-4) {
				var next = u - x / d;
				if (next > lo && next < hi) {
					if (x > 0) hi = u; else lo = u;
					u = next;
					continue;
				}
			}
			if (x > 0) hi = u; else lo = u;
			u = (lo + hi) * 0.5;
		}
		return sampleY(u);
	}

	function easeLaunch(t) {
		return sampleCubicBezier(0, 1, 0.15, 1, t);
	}

	/**
	 * 让一个指示块从旧布局位置 FLIP 弹射到新布局位置, 全程施加实时方向拉伸、SVG 轴向模糊与油墨拖尾
	 */
	function glideBetween(el, fromRect, toRect, options) {
		if (!el || !fromRect || !toRect) return;
		var prevJob = state.activeTrackers.get(el);
		if (prevJob && prevJob.cancel) prevJob.cancel();

		if (isReduced()) {
			el.style.transform = '';
			el.style.filter = '';
			return;
		}

		var opts = options || {};
		var duration = opts.duration || 480;
		var dxTotal = fromRect.left - toRect.left;
		var dyTotal = fromRect.top - toRect.top;
		var sxTotal = toRect.width > 0 ? fromRect.width / toRect.width : 1;
		var syTotal = toRect.height > 0 ? fromRect.height / toRect.height : 1;

		if (Math.hypot(dxTotal, dyTotal) < 1 && Math.abs(sxTotal - 1) < 0.02) {
			el.style.transform = '';
			el.style.filter = '';
			return;
		}

		var filterSlot = acquireFilter();
		if (filterSlot) {
			el.style.filter = 'url(#' + filterSlot.id + ')';
		}

		var start = performance.now();
		var lastRect = {
			left: fromRect.left,
			top: fromRect.top,
			width: fromRect.width,
			height: fromRect.height
		};
		var lastAt = start;
		var raf = 0;
		var cancelled = false;

		function cleanup() {
			if (cancelled) return;
			cancelled = true;
			if (raf) global.cancelAnimationFrame(raf);
			releaseFilter(filterSlot, el);
			el.style.transform = '';
			el.style.transformOrigin = '';
			state.activeTrackers.delete(el);
		}

		el.style.transformOrigin = 'left top';

		function step(now) {
			if (cancelled) return;
			var rawT = Math.min(1, (now - start) / duration);
			var p = easeLaunch(rawT);
			var inv = 1 - p;

			var curX = dxTotal * inv;
			var curY = dyTotal * inv;
			var curSx = 1 + (sxTotal - 1) * inv;
			var curSy = 1 + (syTotal - 1) * inv;

			var liveRect = {
				left: toRect.left + curX,
				top: toRect.top + curY,
				width: toRect.width * curSx,
				height: toRect.height * curSy
			};

			var dt = Math.max(8, now - lastAt);
			var vx = (liveRect.left - lastRect.left) / dt; // px / ms
			var vy = (liveRect.top - lastRect.top) / dt;
			var speed = Math.hypot(vx, vy);
			var gain = state.gain;

			/* 速度驱动的方向性弹性拉伸与斜切 */
			var stretchAmt = opts.noDeform ? 0 : Math.min(0.42, Math.abs(vx) * 0.16 * gain);
			var stretchY = opts.noDeform ? 0 : Math.min(0.32, Math.abs(vy) * 0.14 * gain);
			var skewDeg = opts.noDeform ? 0 : Math.max(-14, Math.min(14, -vx * 5.2 * gain));

			var finalSx = curSx * (1 + stretchAmt - stretchY * 0.25);
			var finalSy = curSy * (1 + stretchY - stretchAmt * 0.26);

			el.style.transform =
				'translate3d(' + curX.toFixed(2) + 'px,' + curY.toFixed(2) + 'px,0) ' +
				'skewX(' + skewDeg.toFixed(2) + 'deg) ' +
				'scale(' + finalSx.toFixed(3) + ',' + finalSy.toFixed(3) + ')';

			if (filterSlot) {
				var bx = speed < 0.03 ? 0 : Math.min(16, Math.abs(vx) * 6.2 * gain);
				var by = speed < 0.03 ? 0 : Math.min(12, Math.abs(vy) * 6.2 * gain);
				filterSlot.blurNode.setAttribute('stdDeviation', bx.toFixed(2) + ' ' + by.toFixed(2));
			}

			if (opts.trail !== false && speed > 0.15) {
				emitInkRibbon(lastRect, liveRect, opts);
			}

			lastRect = liveRect;
			lastAt = now;

			if (rawT < 1) {
				raf = global.requestAnimationFrame(step);
			} else {
				cleanup();
			}
		}

		state.activeTrackers.set(el, { cancel: cleanup });
		raf = global.requestAnimationFrame(step);
	}

	/* =========================================================================
	   4. 连续拖拽 / 滑块游标瞬时速度追踪器 (Live Drag Velocity Smear)
	   ======================================================================= */
	function createDragSmear(targetEl, options) {
		var opts = options || {};
		var filterSlot = null;
		var lastPos = null;
		var lastRect = null;
		var settleTimer = 0;

		function pulse(clientX, clientY) {
			if (!targetEl || isReduced()) return;
			var now = performance.now();
			var rect = targetEl.getBoundingClientRect();

			if (!filterSlot) {
				filterSlot = acquireFilter();
				if (filterSlot) targetEl.style.filter = 'url(#' + filterSlot.id + ')';
			}

			if (lastPos && lastRect) {
				var dt = Math.max(8, now - lastPos.t);
				var vx = (rect.left - lastRect.left) / dt;
				var vy = (rect.top - lastRect.top) / dt;
				var gain = state.gain;

				var stretchX = Math.min(0.45, Math.abs(vx) * 0.19 * gain);
				var stretchY = Math.min(0.35, Math.abs(vy) * 0.16 * gain);
				var skewX = Math.max(-18, Math.min(18, -vx * 7.5 * gain));

				if (opts.deformTarget) {
					opts.deformTarget.style.transform =
						'skewX(' + skewX.toFixed(2) + 'deg) ' +
						'scale(' + (1 + stretchX - stretchY * 0.2).toFixed(3) + ',' + (1 + stretchY - stretchX * 0.22).toFixed(3) + ')';
				}

				if (filterSlot) {
					var bx = Math.min(14, Math.abs(vx) * 5.8 * gain);
					var by = Math.min(10, Math.abs(vy) * 5.8 * gain);
					filterSlot.blurNode.setAttribute('stdDeviation', bx.toFixed(2) + ' ' + by.toFixed(2));
				}

				if (Math.hypot(vx, vy) > 0.12) {
					emitInkRibbon(lastRect, rect, opts);
				}
			}

			lastPos = { x: clientX, y: clientY, t: now };
			lastRect = rect;

			clearTimeout(settleTimer);
			settleTimer = setTimeout(rest, 75);
		}

		function rest() {
			clearTimeout(settleTimer);
			releaseFilter(filterSlot, targetEl);
			filterSlot = null;
			lastPos = null;
			lastRect = null;
			if (opts.deformTarget) {
				opts.deformTarget.style.transform = '';
			}
		}

		return { pulse: pulse, rest: rest };
	}

	/* =========================================================================
	   5. 面板 / 浮层 / 元素爆发入场动画 (Transient Smear Entrance)
	   ======================================================================= */
	function launchIn(el, direction, options) {
		if (!el || !el.animate || isReduced()) return;
		var opts = options || {};
		var dur = opts.duration || 520;
		var delay = opts.delay || 0;
		var gain = Math.max(0.4, state.gain);
		var kfs;

		if (direction === 'up') {
			kfs = [
				{ offset: 0, opacity: 0, transform: 'translate3d(0, 34px, 0) scaleY(' + (1 + 0.22 * gain).toFixed(2) + ') skewY(1.4deg)', filter: 'blur(' + (7 * gain).toFixed(1) + 'px)' },
				{ offset: 0.45, opacity: 1, transform: 'translate3d(0, -2px, 0) scaleY(0.99)', filter: 'blur(' + (1.4 * gain).toFixed(1) + 'px)' },
				{ offset: 1, opacity: 1, transform: 'none', filter: 'none' }
			];
		} else if (direction === 'down') {
			kfs = [
				{ offset: 0, opacity: 0, transform: 'translate3d(0, -26px, 0) scaleY(' + (1 + 0.24 * gain).toFixed(2) + ')', filter: 'blur(' + (6.5 * gain).toFixed(1) + 'px)' },
				{ offset: 0.48, opacity: 1, transform: 'translate3d(0, 2px, 0) scaleY(0.99)', filter: 'blur(1px)' },
				{ offset: 1, opacity: 1, transform: 'none', filter: 'none' }
			];
		} else if (direction === 'right') {
			kfs = [
				{ offset: 0, opacity: 0, transform: 'translate3d(42px, 0, 0) scaleX(' + (1 + 0.26 * gain).toFixed(2) + ') skewX(-8deg)', filter: 'blur(' + (8 * gain).toFixed(1) + 'px)' },
				{ offset: 0.46, opacity: 1, transform: 'translate3d(-3px, 0, 0) scaleX(0.99) skewX(1.2deg)', filter: 'blur(1.2px)' },
				{ offset: 1, opacity: 1, transform: 'none', filter: 'none' }
			];
		} else {
			kfs = [
				{ offset: 0, opacity: 0, transform: 'translate3d(-34px, 0, 0) scaleX(' + (1 + 0.22 * gain).toFixed(2) + ') skewX(-7deg)', filter: 'blur(' + (7 * gain).toFixed(1) + 'px)' },
				{ offset: 0.48, opacity: 1, transform: 'translate3d(2px, 0, 0) scaleX(0.995)', filter: 'blur(1px)' },
				{ offset: 1, opacity: 1, transform: 'none', filter: 'none' }
			];
		}

		var anim = el.animate(kfs, {
			duration: dur,
			delay: delay,
			easing: 'cubic-bezier(0, 1, 0.15, 1)',
			fill: 'backwards'
		});
		anim.finished.then(function () {
			try { anim.cancel(); } catch (e) { /* noop */ }
		}).catch(function () {});
		return anim;
	}

	/* =========================================================================
	   6. 刊头逐字拉伸落版 + 滚动视口入场编排 + 按钮磁吸与墨迹涟漪
	   ======================================================================= */
	function splitEditorialChars(el) {
		if (!el || el.dataset.splitDone === '1') return;
		var text = el.textContent || '';
		if (!text.trim()) return;
		el.dataset.splitDone = '1';
		el.setAttribute('aria-label', text.trim());
		el.textContent = '';

		var frag = doc.createDocumentFragment();
		var words = text.trim().split(/\s+/);
		var ci = 0;
		for (var w = 0; w < words.length; w++) {
			if (w > 0) {
				frag.appendChild(doc.createTextNode(' '));
				ci++;
			}
			var wordWrap = doc.createElement('span');
			wordWrap.style.display = 'inline-block';
			wordWrap.style.whiteSpace = 'nowrap';
			var word = words[w];
			for (var i = 0; i < word.length; i++) {
				var span = doc.createElement('span');
				span.className = 'ed-char';
				span.setAttribute('aria-hidden', 'true');
				span.style.setProperty('--ci', String(ci++));
				span.textContent = word.charAt(i);
				wordWrap.appendChild(span);
			}
			frag.appendChild(wordWrap);
		}
		el.appendChild(frag);
	}

	function initScrollReveal() {
		var splitTargets = doc.querySelectorAll('[data-split-chars]');
		for (var s = 0; s < splitTargets.length; s++) {
			splitEditorialChars(splitTargets[s]);
		}

		var nodes = Array.prototype.slice.call(doc.querySelectorAll('[data-reveal]'));
		if (!nodes.length) return;

		if (isReduced() || !('IntersectionObserver' in global)) {
			nodes.forEach(function (n) { n.classList.add('is-in'); });
			return;
		}

		doc.documentElement.classList.add('reveal-armed');
		var io = new IntersectionObserver(function (entries) {
			var batchIdx = 0;
			entries.forEach(function (entry) {
				if (!entry.isIntersecting) return;
				io.unobserve(entry.target);
				var el = entry.target;
				var delay = Math.min(batchIdx++ * 55, 280);
				setTimeout(function () {
					el.classList.add('is-in');
					var dir = el.getAttribute('data-reveal') || 'up';
					if (dir !== 'rule' && dir !== 'chars') {
						launchIn(el, dir, { duration: 560 });
					}
				}, delay);
			});
		}, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });

		nodes.forEach(function (n) { io.observe(n); });
	}

	/* 按钮微磁吸 + 油墨涟漪微交互 */
	function initMicroInteractions() {
		doc.addEventListener('pointerdown', function (e) {
			if (e.button !== 0 || isReduced()) return;
			var target = e.target.closest ? e.target.closest('[data-ink-ripple], .btn, .dock__btn, .seg__btn') : null;
			if (!target || target.disabled) return;

			var r = target.getBoundingClientRect();
			var size = Math.max(r.width, r.height) * 2.2;
			var dot = doc.createElement('span');
			dot.className = 'ink-ripple';
			dot.style.width = size + 'px';
			dot.style.height = size + 'px';
			dot.style.left = (e.clientX - r.left - size * 0.5) + 'px';
			dot.style.top = (e.clientY - r.top - size * 0.5) + 'px';
			target.appendChild(dot);
			dot.addEventListener('animationend', function () { dot.remove(); });
			setTimeout(function () { if (dot.isConnected) dot.remove(); }, 700);
		}, { passive: true });

		var magNodes = doc.querySelectorAll('[data-magnetic]');
		Array.prototype.forEach.call(magNodes, function (el) {
			var strength = parseFloat(el.getAttribute('data-magnetic')) || 0.22;
			el.addEventListener('pointermove', function (e) {
				if (isReduced()) return;
				var r = el.getBoundingClientRect();
				var mx = (e.clientX - (r.left + r.width * 0.5)) * strength;
				var my = (e.clientY - (r.top + r.height * 0.5)) * strength;
				el.style.transform = 'translate3d(' + mx.toFixed(1) + 'px,' + my.toFixed(1) + 'px,0)';
			});
			el.addEventListener('pointerleave', function () {
				el.style.transform = '';
			});
		});
	}

	/* 背景斜带与几何层微视差 (Scroll + Pointer Damped Parallax) */
	function initBackdropParallax() {
		var targetX = 0, targetY = 0, curX = 0, curY = 0;
		var ticking = false;

		function updateScroll() {
			doc.documentElement.style.setProperty('--scroll-y', (global.scrollY || 0).toFixed(1) + 'px');
		}

		function stepPointer() {
			curX += (targetX - curX) * 0.12;
			curY += (targetY - curY) * 0.12;
			doc.documentElement.style.setProperty('--px', curX.toFixed(2) + 'px');
			doc.documentElement.style.setProperty('--py', curY.toFixed(2) + 'px');
			if (Math.abs(targetX - curX) > 0.15 || Math.abs(targetY - curY) > 0.15) {
				global.requestAnimationFrame(stepPointer);
			} else {
				ticking = false;
			}
		}

		global.addEventListener('scroll', updateScroll, { passive: true });
		global.addEventListener('pointermove', function (e) {
			if (isReduced()) return;
			var nx = (e.clientX / Math.max(1, global.innerWidth) - 0.5) * -28;
			var ny = (e.clientY / Math.max(1, global.innerHeight) - 0.5) * -22;
			targetX = nx;
			targetY = ny;
			if (!ticking) {
				ticking = true;
				global.requestAnimationFrame(stepPointer);
			}
		}, { passive: true });

		global.addEventListener('resize', resizeCanvas);
		updateScroll();
	}

	function setGain(val) {
		var num = parseFloat(val);
		if (!isFinite(num)) return;
		state.gain = Math.max(0, Math.min(2.8, num));
		doc.documentElement.style.setProperty('--smear-gain', state.gain.toFixed(2));
	}

	function boot() {
		ensureCanvas();
		ensureFilterPool();
		initScrollReveal();
		initMicroInteractions();
		initBackdropParallax();
	}

	if (doc.readyState === 'loading') {
		doc.addEventListener('DOMContentLoaded', boot, { once: true });
	} else {
		boot();
	}

	global.SmearEngine = {
		glideBetween: glideBetween,
		createDragSmear: createDragSmear,
		launchIn: launchIn,
		emitInkRibbon: emitInkRibbon,
		setGain: setGain,
		get gain() { return state.gain; }
	};
})(window);
