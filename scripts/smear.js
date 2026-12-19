/**
 * smear.js — 全站杂志叠印风动态涂抹引擎 (Directional SVG Blur + Velocity Stretch + Riso Ink Trail)
 *
 * 同时兼容旧接口 (play / dropIn / liftOut / slideIn / popIn) 与新版高精度位移接口:
 *   - Smear.glideBetween(el, fromRect, toRect, opts)
 *   - Smear.createDragSmear(el, opts)
 *   - Smear.launchIn(el, direction, opts)
 *   - Smear.setGain(multiplier)
 *
 * 静止态保证 100% 清除 inline filter 与 transform, 绝不残留合成层模糊。
 */
(function (global) {
	'use strict';

	var doc = global.document;
	var mq = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;

	var state = {
		gain: 1.0,
		canvas: null,
		ctx: null,
		trails: [],
		rafId: 0,
		filterPool: [],
		activeJobs: new WeakMap()
	};

	function reduced() {
		if (global.MotionPref && global.MotionPref.reduced) return true;
		return !!(mq && mq.matches) || state.gain <= 0.01;
	}

	function readCssRgb(varName, fallback) {
		if (!global.getComputedStyle) return fallback;
		var v = global.getComputedStyle(doc.documentElement).getPropertyValue(varName).trim();
		return v || fallback;
	}

	/* ------------------------------------------------------------ 1. SVG 方向模糊滤镜池 */
	function ensureFilterPool() {
		if (state.filterPool.length || !doc.body) return;
		var ns = 'http://www.w3.org/2000/svg';
		var svg = doc.createElementNS(ns, 'svg');
		svg.setAttribute('aria-hidden', 'true');
		svg.style.cssText = 'position:fixed;width:0;height:0;pointer-events:none;overflow:hidden;';
		var defs = doc.createElementNS(ns, 'defs');

		for (var i = 0; i < 8; i++) {
			var filter = doc.createElementNS(ns, 'filter');
			var id = 'hayneko-smear-f' + i;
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

	/* ------------------------------------------------------------ 2. 叠印油墨拖尾 Canvas */
	function ensureCanvas() {
		if (state.canvas && state.canvas.isConnected) return;
		if (!doc.body) return;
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
		state.canvas.width = Math.round(global.innerWidth * dpr);
		state.canvas.height = Math.round(global.innerHeight * dpr);
		if (state.ctx) state.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	}

	function drawSweptQuad(ctx, x0, y0, w0, h0, x1, y1, w1, h1, dx, dy) {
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

	function emitInkRibbon(prevRect, currRect, opts) {
		if (reduced()) return;
		ensureCanvas();
		if (!state.ctx) return;

		var dx = (currRect.left + currRect.width * 0.5) - (prevRect.left + prevRect.width * 0.5);
		var dy = (currRect.top + currRect.height * 0.5) - (prevRect.top + prevRect.height * 0.5);
		var dist = Math.hypot(dx, dy);
		if (dist < 1.8) return;

		var gain = state.gain;
		var rgb1 = (opts && opts.rgb) || readCssRgb('--accent-rgb', '128, 0, 32');
		var rgb2 = readCssRgb('--accent-2-rgb', '19, 122, 119');
		var alpha = Math.min(0.34, (0.085 + dist * 0.0052) * gain);

		state.trails.push({
			x0: prevRect.left, y0: prevRect.top, w0: prevRect.width, h0: prevRect.height,
			x1: currRect.left, y1: currRect.top, w1: currRect.width, h1: currRect.height,
			dx: dx, dy: dy,
			rgb: rgb1, rgb2: rgb2,
			dual: dist > 11,
			born: performance.now(),
			life: Math.min(230, (120 + dist * 1.35) * Math.max(0.75, gain * 0.85)),
			alpha: alpha
		});

		if (!state.rafId) {
			var loop = function (now) {
				var ctx = state.ctx;
				if (!ctx) { state.rafId = 0; return; }
				ctx.clearRect(0, 0, global.innerWidth, global.innerHeight);
				var next = [];
				for (var i = 0; i < state.trails.length; i++) {
					var t = state.trails[i];
					var age = now - t.born;
					if (age >= t.life) continue;
					var p = 1 - age / t.life;
					var ep = p * p;

					if (t.dual) {
						ctx.fillStyle = 'rgba(' + t.rgb2 + ',' + (t.alpha * ep * 0.56).toFixed(3) + ')';
						drawSweptQuad(ctx, t.x0 - t.dx * 0.14, t.y0 - t.dy * 0.14 + 1.5, t.w0, t.h0, t.x1, t.y1 + 1, t.w1, t.h1, t.dx, t.dy);
					}
					var grad = ctx.createLinearGradient(t.x0 + t.w0 * 0.5, t.y0 + t.h0 * 0.5, t.x1 + t.w1 * 0.5, t.y1 + t.h1 * 0.5);
					grad.addColorStop(0, 'rgba(' + t.rgb + ', 0)');
					grad.addColorStop(0.45, 'rgba(' + t.rgb + ',' + (t.alpha * ep * 0.64).toFixed(3) + ')');
					grad.addColorStop(1, 'rgba(' + t.rgb + ',' + (t.alpha * ep).toFixed(3) + ')');
					ctx.fillStyle = grad;
					drawSweptQuad(ctx, t.x0, t.y0, t.w0, t.h0, t.x1, t.y1, t.w1, t.h1, t.dx, t.dy);
					next.push(t);
				}
				state.trails = next;
				state.rafId = next.length ? global.requestAnimationFrame(loop) : 0;
			};
			state.rafId = global.requestAnimationFrame(loop);
		}
	}

	/* ------------------------------------------------------------ 3. cubic-bezier(0,1,.15,1) 解析采样 */
	function sampleBezier(p1x, p1y, p2x, p2y, t) {
		if (t <= 0) return 0;
		if (t >= 1) return 1;
		var cx = 3 * p1x, bx = 3 * (p2x - p1x) - cx, ax = 1 - cx - bx;
		var cy = 3 * p1y, by = 3 * (p2y - p1y) - cy, ay = 1 - cy - by;
		var lo = 0, hi = 1, u = t;
		for (var i = 0; i < 10; i++) {
			var x = (((ax * u + bx) * u + cx) * u) - t;
			if (Math.abs(x) < 1e-5) break;
			var d = (3 * ax * u + 2 * bx) * u + cx;
			if (Math.abs(d) > 1e-4) {
				var cand = u - x / d;
				if (cand > lo && cand < hi) {
					if (x > 0) hi = u; else lo = u;
					u = cand;
					continue;
				}
			}
			if (x > 0) hi = u; else lo = u;
			u = (lo + hi) * 0.5;
		}
		return ((ay * u + by) * u + cy) * u;
	}

	function glideBetween(el, fromRect, toRect, options) {
		if (!el || !fromRect || !toRect) return;
		var prev = state.activeJobs.get(el);
		if (prev && prev.cancel) prev.cancel();

		if (reduced()) {
			el.style.transform = '';
			el.style.filter = '';
			return;
		}

		var opts = options || {};
		var duration = opts.duration || 460;
		var dxTotal = fromRect.left - toRect.left;
		var dyTotal = fromRect.top - toRect.top;
		var sxTotal = toRect.width > 0 ? fromRect.width / toRect.width : 1;
		var syTotal = toRect.height > 0 ? fromRect.height / toRect.height : 1;

		if (Math.hypot(dxTotal, dyTotal) < 0.8 && Math.abs(sxTotal - 1) < 0.02) {
			el.style.transform = '';
			el.style.filter = '';
			return;
		}

		var slot = acquireFilter();
		if (slot) el.style.filter = 'url(#' + slot.id + ')';

		var start = performance.now();
		var lastRect = { left: fromRect.left, top: fromRect.top, width: fromRect.width, height: fromRect.height };
		var lastAt = start;
		var raf = 0;
		var done = false;

		function cleanup() {
			if (done) return;
			done = true;
			if (raf) global.cancelAnimationFrame(raf);
			releaseFilter(slot, el);
			el.style.transform = '';
			el.style.transformOrigin = '';
			state.activeJobs.delete(el);
		}

		el.style.transformOrigin = 'left top';

		function step(now) {
			if (done) return;
			var rawT = Math.min(1, (now - start) / duration);
			var p = sampleBezier(0, 1, 0.15, 1, rawT);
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
			var vx = (liveRect.left - lastRect.left) / dt;
			var vy = (liveRect.top - lastRect.top) / dt;
			var speed = Math.hypot(vx, vy);
			var gain = state.gain;

			var stretchX = opts.noDeform ? 0 : Math.min(0.42, Math.abs(vx) * 0.16 * gain);
			var stretchY = opts.noDeform ? 0 : Math.min(0.32, Math.abs(vy) * 0.14 * gain);
			var skewDeg = opts.noDeform ? 0 : Math.max(-14, Math.min(14, -vx * 5.0 * gain));

			var finalSx = curSx * (1 + stretchX - stretchY * 0.24);
			var finalSy = curSy * (1 + stretchY - stretchX * 0.25);

			el.style.transform =
				'translate3d(' + curX.toFixed(2) + 'px,' + curY.toFixed(2) + 'px,0) ' +
				'skewX(' + skewDeg.toFixed(2) + 'deg) ' +
				'scale(' + finalSx.toFixed(3) + ',' + finalSy.toFixed(3) + ')';

			if (slot) {
				var bx = speed < 0.03 ? 0 : Math.min(16, Math.abs(vx) * 6.0 * gain);
				var by = speed < 0.03 ? 0 : Math.min(12, Math.abs(vy) * 6.0 * gain);
				slot.blurNode.setAttribute('stdDeviation', bx.toFixed(2) + ' ' + by.toFixed(2));
			}

			if (opts.trail !== false && speed > 0.15) {
				emitInkRibbon(lastRect, liveRect, opts);
			}

			lastRect = liveRect;
			lastAt = now;

			if (rawT < 1) raf = global.requestAnimationFrame(step);
			else cleanup();
		}

		state.activeJobs.set(el, { cancel: cleanup });
		raf = global.requestAnimationFrame(step);
	}

	function createDragSmear(targetEl, options) {
		var opts = options || {};
		var slot = null;
		var lastAt = 0;
		var lastRect = null;
		var timer = 0;

		function pulse() {
			if (!targetEl || reduced()) return;
			var now = performance.now();
			var rect = targetEl.getBoundingClientRect();
			if (!slot) {
				slot = acquireFilter();
				if (slot) targetEl.style.filter = 'url(#' + slot.id + ')';
			}
			if (lastRect && lastAt) {
				var dt = Math.max(8, now - lastAt);
				var vx = (rect.left - lastRect.left) / dt;
				var vy = (rect.top - lastRect.top) / dt;
				var gain = state.gain;
				var stretchX = Math.min(0.44, Math.abs(vx) * 0.18 * gain);
				var skewX = Math.max(-18, Math.min(18, -vx * 7.2 * gain));
				if (opts.deformTarget) {
					opts.deformTarget.style.transform = 'skewX(' + skewX.toFixed(2) + 'deg) scaleX(' + (1 + stretchX).toFixed(3) + ')';
				}
				if (slot) {
					slot.blurNode.setAttribute('stdDeviation', Math.min(14, Math.abs(vx) * 5.8 * gain).toFixed(2) + ' ' + Math.min(10, Math.abs(vy) * 5.8 * gain).toFixed(2));
				}
				if (Math.hypot(vx, vy) > 0.12) emitInkRibbon(lastRect, rect, opts);
			}
			lastRect = rect;
			lastAt = now;
			clearTimeout(timer);
			timer = setTimeout(rest, 80);
		}

		function rest() {
			clearTimeout(timer);
			releaseFilter(slot, targetEl);
			slot = null;
			lastRect = null;
			lastAt = 0;
			if (opts.deformTarget) opts.deformTarget.style.transform = '';
		}

		return { pulse: pulse, rest: rest };
	}

	/* ------------------------------------------------------------ 4. 兼容旧版入场 API */
	function play(target, keyframes, options) {
		var res = { main: null, ghosts: [], dispose: function () {} };
		if (!target || !target.animate || reduced()) return res;
		var opts = options || {};
		var anim = target.animate(keyframes, {
			duration: opts.duration || 480,
			delay: opts.delay || 0,
			easing: opts.easing || 'cubic-bezier(0, 1, 0.15, 1)',
			fill: 'backwards'
		});
		res.main = anim;
		res.dispose = function () {
			try { anim.cancel(); } catch (e) { /* noop */ }
		};
		return res;
	}

	function dropIn(el, options) {
		var opts = options || {};
		var kfs = [
			{ offset: 0, transform: 'translate3d(0, -48px, 0) skewY(-1.8deg) scaleY(1.36)', opacity: 0, filter: 'blur(9px)' },
			{ offset: 0.46, transform: 'translate3d(0, 2px, 0) scaleY(0.99)', opacity: 1, filter: 'blur(1.5px)' },
			{ offset: 1, transform: 'none', opacity: 1, filter: 'none' }
		];
		return play(el, kfs, opts);
	}

	function liftOut(el, options) {
		var opts = options || {};
		var kfs = [
			{ offset: 0, transform: 'none', opacity: 1 },
			{ offset: 1, transform: 'translate3d(0, -42px, 0) scaleY(1.12)', opacity: 0, filter: 'blur(6px)' }
		];
		return play(el, kfs, Object.assign({ duration: 280 }, opts));
	}

	function slideIn(el, options) {
		var opts = options || {};
		var from = opts.from == null ? -32 : opts.from;
		var kfs = [
			{ offset: 0, transform: 'translate3d(' + from + 'px, 0, 0) skewX(-8deg) scaleX(1.22)', opacity: 0, filter: 'blur(8px)' },
			{ offset: 0.48, transform: 'translate3d(2px, 0, 0) scaleX(0.995)', opacity: 1, filter: 'blur(1.1px)' },
			{ offset: 1, transform: 'none', opacity: 1, filter: 'none' }
		];
		return play(el, kfs, opts);
	}

	function popIn(el, options) {
		var opts = options || {};
		var kfs = [
			{ offset: 0, transform: 'translate3d(0, 22px, 0) scaleY(1.16)', opacity: 0, filter: 'blur(7px)' },
			{ offset: 0.5, transform: 'translate3d(0, -1.5px, 0) scaleY(0.995)', opacity: 1, filter: 'blur(1.2px)' },
			{ offset: 1, transform: 'none', opacity: 1, filter: 'none' }
		];
		return play(el, kfs, opts);
	}

	function launchIn(el, direction, options) {
		if (direction === 'down' || direction === 'drop') return dropIn(el, options);
		if (direction === 'right') return slideIn(el, Object.assign({ from: 36 }, options));
		if (direction === 'left') return slideIn(el, Object.assign({ from: -32 }, options));
		return popIn(el, options);
	}

	function setGain(val) {
		var n = parseFloat(val);
		if (!isFinite(n)) return;
		state.gain = Math.max(0, Math.min(2.6, n));
		doc.documentElement.style.setProperty('--smear-gain', state.gain.toFixed(2));
	}

	global.addEventListener('resize', resizeCanvas);

	global.Smear = {
		play: play,
		dropIn: dropIn,
		liftOut: liftOut,
		slideIn: slideIn,
		popIn: popIn,
		launchIn: launchIn,
		glideBetween: glideBetween,
		createDragSmear: createDragSmear,
		emitInkRibbon: emitInkRibbon,
		setGain: setGain,
		get gain() { return state.gain; },
		get reduced() { return reduced(); }
	};
})(window);
