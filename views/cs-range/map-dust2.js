/**
 * views/cs-range/map-dust2.js — Faithful CS2 de_dust2 Map Module
 *
 * Dedicated procedural map architect for CS2's de_dust2 (88x88 m, bounds = 44):
 * - True multi-level elevation: T Spawn terrace (+3.4 m) with CS2 Mid-blocking
 *   wall & Suicide drop (+1.6 m), sunken Pit (-1.0 m) with ramp & sidewalk,
 *   Long A incline (+1.6 -> +2.0 m), A Ramp (+2.0 -> +3.0 m), elevated A Site
 *   (+3.0 m), CT Spawn underpass (0.0 m) passing directly underneath Short
 *   Overpass (+3.0 m, 2.65 m headroom), Catwalk (+2.0 m) with CS2 self-boostable
 *   Xbox (+0.4 -> +1.55 -> +2.0 m), Upper Tunnels (+1.2 m) descending stairs
 *   to Lower Tunnels (+0.2 m), B Site (+1.0 m) with B Platform (+1.9 m),
 *   B Window, and wallbangable wooden Mid Doors / B Doors / Long Doors.
 * - Full tactical metadata for human-like CS2 Bot AI: 3D navGraph, pre-aim
 *   head-height threat database, anchor/off-angle holds, crossfires, retake
 *   staging, CS2 utility lineups, chokepoints, and accurate 2D radar geometry.
 *
 * Exposes `window.CSRangeMapDust2`.
 */
(function (global) {
	'use strict';

	var THREE = global.THREE;

	var BOUNDS = 44;
	var MAP_NAME = 'de_dust2';
	var FLOOR_MIN_Y = -1.2;
	var FLOOR_MAX_Y = 3.4;

	var CALLOUT_NAMES = [
		'T SPAWN', 'T RAMP', 'SUICIDE', 'OUTSIDE LONG', 'LONG DOORS',
		'BLUE', 'LONG CORNER', 'PIT', 'LONG A', 'A CAR', 'A CROSS',
		'A RAMP', 'A SITE', 'GOOSE', 'BARRELS', 'NINJA', 'ELEVATOR',
		'CT SPAWN', 'CT MID', 'TOP MID', 'PALM', 'MID', 'XBOX',
		'MID DOORS', 'CATWALK', 'SHORT', 'SHORT STAIRS',
		'OUTSIDE TUNNELS', 'UPPER TUNNELS', 'TUNNEL STAIRS',
		'LOWER TUNNELS', 'B TUNNELS', 'B SITE', 'B PLAT', 'BACK PLAT',
		'B CAR', 'B CLOSET', 'B FENCE', 'B DOORS', 'B WINDOW', 'B DEFAULT'
	];

	/* ======================================================================
	   parametric floor & elevation blueprint (exact C0 seams everywhere)
	   +X = East (Long A / A Site), -X = West (Tunnels / B Site),
	   -Z = North (Sites / CT Spawn), +Z = South (T Spawn), +Y = Up.
	   layer 0 = main ground; layer 1 = Short Overpass crossing CT Spawn.
	   ====================================================================== */
	var ZONES = [
		/* ---- South: T Spawn, T Ramp, Suicide, Outside Long, Outside Tunnels ---- */
		{ id: 't_spawn', callout: 'T SPAWN', x0: -16, x1: 8, z0: 33, z1: 41, y0: 3.4, y1: 3.4, mat: 'sand', layer: 0 },
		{ id: 't_spawn_ledge', callout: 'T SPAWN', x0: -6, x1: 0, z0: 28, z1: 33, y0: 3.4, y1: 3.4, mat: 'concrete', layer: 0 },
		{ id: 't_west_terrace', callout: 'T RAMP', x0: -36, x1: -16, z0: 33, z1: 40, y0: 3.4, y1: 3.4, mat: 'sand', layer: 0 },
		{ id: 't_ramp_west', callout: 'T RAMP', x0: -36, x1: -24, z0: 23, z1: 33, y0: 1.6, y1: 3.4, axis: 'z', mat: 'sand', layer: 0 },
		{ id: 'outside_tunnels', callout: 'OUTSIDE TUNNELS', x0: -36, x1: -20, z0: 9, z1: 23, y0: 1.6, y1: 1.6, mat: 'sand', layer: 0 },

		{ id: 't_east_landing', callout: 'T SPAWN', x0: 8, x1: 17, z0: 33, z1: 41, y0: 3.4, y1: 3.4, mat: 'sand', layer: 0 },
		{ id: 't_east_ramp', callout: 'OUTSIDE LONG', x0: 8, x1: 17, z0: 27, z1: 33, y0: 1.6, y1: 3.4, axis: 'z', mat: 'sand', layer: 0 },
		{ id: 'outside_long', callout: 'OUTSIDE LONG', x0: 8, x1: 22, z0: 12, z1: 27, y0: 1.6, y1: 1.6, mat: 'sand', layer: 0 },
		{ id: 'suicide_east', callout: 'SUICIDE', x0: 0, x1: 8, z0: 23, z1: 27, y0: 1.6, y1: 1.6, mat: 'sand', layer: 0 },
		{ id: 'suicide', callout: 'SUICIDE', x0: -6, x1: 0, z0: 17, z1: 28, y0: 1.6, y1: 1.6, mat: 'stone', layer: 0 },

		/* ---- Center: Top Mid, Mid Slope, Xbox, Mid Doors, Catwalk, Short, CT ---- */
		{ id: 'top_mid', callout: 'TOP MID', x0: -10, x1: 8, z0: 10, z1: 17, y0: 1.6, y1: 1.6, mat: 'sand', layer: 0 },
		{ id: 'mid_slope', callout: 'MID', x0: -6, x1: 1, z0: -4, z1: 10, y0: 0.4, y1: 1.6, axis: 'z', mat: 'sand', layer: 0 },
		{ id: 'mid_xbox', callout: 'XBOX', x0: -7, x1: 1, z0: -12, z1: -4, y0: 0.4, y1: 0.4, mat: 'sand', layer: 0 },
		{ id: 'mid_doors_ramp', callout: 'MID DOORS', x0: -7, x1: 0, z0: -18, z1: -12, y0: 0.0, y1: 0.4, axis: 'z', mat: 'stone', layer: 0 },

		{ id: 'catwalk_ramp', callout: 'CATWALK', x0: 1, x1: 6, z0: 4, z1: 10, y0: 2.0, y1: 1.6, axis: 'z', mat: 'concrete', layer: 0 },
		{ id: 'catwalk', callout: 'CATWALK', x0: 1, x1: 6, z0: -12, z1: 4, y0: 2.0, y1: 2.0, mat: 'concrete', layer: 0 },
		{ id: 'short_corner', callout: 'SHORT', x0: 6, x1: 15, z0: -12, z1: -7, y0: 2.0, y1: 2.0, mat: 'concrete', layer: 0 },
		{ id: 'short_stairs', callout: 'SHORT STAIRS', x0: 10, x1: 15, z0: -18, z1: -12, y0: 3.0, y1: 2.0, axis: 'z', isStair: true, mat: 'concrete', layer: 0 },
		{ id: 'short_overpass', callout: 'SHORT', x0: 10, x1: 15, z0: -26, z1: -18, y0: 3.0, y1: 3.0, mat: 'concrete', layer: 1 },

		{ id: 'ct_mid_east', callout: 'CT MID', x0: -7, x1: 4, z0: -27, z1: -18, y0: 0.0, y1: 0.0, mat: 'stone', layer: 0 },
		{ id: 'ct_mid_ramp', callout: 'CT MID', x0: -12, x1: -7, z0: -27, z1: -18, y0: 0.6, y1: 0.0, axis: 'x', mat: 'stone', layer: 0 },
		{ id: 'ct_mid_west', callout: 'CT MID', x0: -16, x1: -12, z0: -33, z1: -18, y0: 0.6, y1: 0.6, mat: 'stone', layer: 0 },
		{ id: 'ct_spawn', callout: 'CT SPAWN', x0: 4, x1: 18, z0: -26, z1: -18, y0: 0.0, y1: 0.0, mat: 'stone', layer: 0 },
		{ id: 'ct_ramp', callout: 'ELEVATOR', x0: 18, x1: 25, z0: -26, z1: -18, y0: 0.0, y1: 2.0, axis: 'x', mat: 'sand', layer: 0 },

		/* ---- East: Long Doors, Blue, Long Corner, Pit, Long A, A Car, A Site ---- */
		{ id: 'long_doors', callout: 'LONG DOORS', x0: 16, x1: 23, z0: 4, z1: 12, y0: 1.6, y1: 1.6, mat: 'stone', roofY: 5.0, layer: 0 },
		{ id: 'long_blue', callout: 'BLUE', x0: 18, x1: 28, z0: -3, z1: 4, y0: 1.6, y1: 1.6, mat: 'sand', layer: 0 },
		{ id: 'long_corner', callout: 'LONG CORNER', x0: 28, x1: 39, z0: -3, z1: 6, y0: 1.6, y1: 1.6, mat: 'sand', layer: 0 },
		{ id: 'pit_ramp', callout: 'PIT', x0: 28, x1: 36, z0: 6, z1: 13, y0: 1.6, y1: -1.0, axis: 'z', mat: 'sand', layer: 0 },
		{ id: 'pit_floor', callout: 'PIT', x0: 28, x1: 36, z0: 13, z1: 19, y0: -1.0, y1: -1.0, mat: 'concrete', layer: 0 },
		{ id: 'pit_sidewalk', callout: 'PIT', x0: 36, x1: 39, z0: 6, z1: 19, y0: 1.6, y1: 1.6, mat: 'concrete', layer: 0 },
		{ id: 'long_a', callout: 'LONG A', x0: 28, x1: 38, z0: -18, z1: -3, y0: 2.0, y1: 1.6, axis: 'z', mat: 'sand', layer: 0 },
		{ id: 'a_cross', callout: 'A CROSS', x0: 25, x1: 36, z0: -26, z1: -18, y0: 2.0, y1: 2.0, mat: 'sand', layer: 0 },
		{ id: 'a_car_zone', callout: 'A CAR', x0: 36, x1: 40, z0: -24, z1: -18, y0: 2.0, y1: 2.0, mat: 'sand', layer: 0 },
		{ id: 'a_ramp', callout: 'A RAMP', x0: 28, x1: 36, z0: -33, z1: -26, y0: 3.0, y1: 2.0, axis: 'z', mat: 'sand', layer: 0 },
		{ id: 'a_site_north', callout: 'A SITE', x0: 12, x1: 36, z0: -40, z1: -33, y0: 3.0, y1: 3.0, mat: 'concrete', layer: 0 },
		{ id: 'a_site_south', callout: 'A SITE', x0: 10, x1: 28, z0: -33, z1: -26, y0: 3.0, y1: 3.0, mat: 'concrete', layer: 0 },

		/* ---- West: Upper/Lower Tunnels, B Tunnels, B Site, B Plat, B Doors, B Window ---- */
		{ id: 'upper_tunnels_entry', callout: 'UPPER TUNNELS', x0: -32, x1: -26, z0: 4, z1: 9, y0: 1.2, y1: 1.6, axis: 'z', mat: 'stone', roofY: 4.8, layer: 0 },
		{ id: 'upper_tunnels', callout: 'UPPER TUNNELS', x0: -38, x1: -21, z0: -6, z1: 4, y0: 1.2, y1: 1.2, mat: 'stone', roofY: 4.8, layer: 0 },
		{ id: 'tunnel_stairs_landing', callout: 'TUNNEL STAIRS', x0: -21, x1: -16, z0: -4, z1: -1, y0: 1.2, y1: 1.2, mat: 'stone', roofY: 4.6, layer: 0 },
		{ id: 'tunnel_stairs', callout: 'TUNNEL STAIRS', x0: -21, x1: -16, z0: -8, z1: -4, y0: 0.2, y1: 1.2, axis: 'z', isStair: true, mat: 'stone', roofY: 4.4, layer: 0 },
		{ id: 'tunnel_stairs_bottom', callout: 'TUNNEL STAIRS', x0: -21, x1: -16, z0: -12, z1: -8, y0: 0.2, y1: 0.2, mat: 'stone', roofY: 4.2, layer: 0 },
		{ id: 'lower_tunnels', callout: 'LOWER TUNNELS', x0: -16, x1: -7, z0: -12, z1: -8, y0: 0.2, y1: 0.4, axis: 'x', mat: 'stone', roofY: 4.0, layer: 0 },
		{ id: 'b_tunnels', callout: 'B TUNNELS', x0: -35, x1: -30, z0: -16, z1: -6, y0: 1.0, y1: 1.2, axis: 'z', mat: 'stone', roofY: 4.6, layer: 0 },

		{ id: 'b_site_south', callout: 'B SITE', x0: -38, x1: -19, z0: -28, z1: -16, y0: 1.0, y1: 1.0, mat: 'sand', layer: 0 },
		{ id: 'b_site_north', callout: 'B SITE', x0: -31, x1: -19, z0: -38, z1: -28, y0: 1.0, y1: 1.0, mat: 'sand', layer: 0 },
		{ id: 'b_site_plat_corner', callout: 'B SITE', x0: -33, x1: -31, z0: -31, z1: -28, y0: 1.0, y1: 1.0, mat: 'sand', layer: 0 },
		{ id: 'b_plat_ramp_s', callout: 'B PLAT', x0: -38, x1: -33, z0: -31, z1: -28, y0: 1.9, y1: 1.0, axis: 'z', isStair: true, mat: 'concrete', layer: 0 },
		{ id: 'b_plat_ramp_e', callout: 'B PLAT', x0: -33, x1: -31, z0: -36, z1: -31, y0: 1.9, y1: 1.0, axis: 'x', isStair: true, mat: 'concrete', layer: 0 },
		{ id: 'b_plat', callout: 'B PLAT', x0: -38, x1: -33, z0: -36, z1: -31, y0: 1.9, y1: 1.9, mat: 'concrete', layer: 0 },
		{ id: 'back_plat', callout: 'BACK PLAT', x0: -38, x1: -31, z0: -41, z1: -36, y0: 1.9, y1: 1.9, mat: 'concrete', layer: 0 },
		{ id: 'b_doors_ramp', callout: 'B DOORS', x0: -19, x1: -16, z0: -24, z1: -19, y0: 1.0, y1: 0.6, axis: 'x', mat: 'stone', layer: 0 },
		{ id: 'b_window_ramp_w', callout: 'B WINDOW', x0: -19, x1: -18.2, z0: -32, z1: -30, y0: 1.0, y1: 1.4, axis: 'x', mat: 'stone', layer: 0 },
		{ id: 'b_window_sill', callout: 'B WINDOW', x0: -18.2, x1: -17.2, z0: -32, z1: -30, y0: 1.4, y1: 1.4, mat: 'stone', layer: 0 },
		{ id: 'b_window_ramp_e', callout: 'B WINDOW', x0: -17.2, x1: -16, z0: -32, z1: -30, y0: 1.4, y1: 0.6, axis: 'x', mat: 'stone', layer: 0 }
	];

	function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

	function zoneHeightAt(z, x, zz) {
		if (z.axis === 'z') {
			var tz = clamp((zz - z.z0) / Math.max(0.001, z.z1 - z.z0), 0, 1);
			return z.y0 + (z.y1 - z.y0) * tz;
		}
		if (z.axis === 'x') {
			var tx = clamp((x - z.x0) / Math.max(0.001, z.x1 - z.x0), 0, 1);
			return z.y0 + (z.y1 - z.y0) * tx;
		}
		return z.y0;
	}

	function getSurfacesAt(x, z) {
		var out = [];
		var eps = 0.001;
		for (var i = 0; i < ZONES.length; i++) {
			var zn = ZONES[i];
			if (x >= zn.x0 - eps && x <= zn.x1 + eps && z >= zn.z0 - eps && z <= zn.z1 + eps) {
				var y = zoneHeightAt(zn, x, z);
				/* deduplicate overlapping edge seams on the same layer */
				var merged = false;
				for (var j = 0; j < out.length; j++) {
					if (out[j].layer === zn.layer && Math.abs(out[j].y - y) < 0.25) {
						if (y > out[j].y) { out[j].y = y; out[j].zone = zn; }
						merged = true;
						break;
					}
				}
				if (!merged) out.push({ y: y, layer: zn.layer, zone: zn, isOverpass: zn.layer === 1 });
			}
		}
		out.sort(function (a, b) { return a.y - b.y; });
		return out;
	}

	function getFloorY(x, z, refY) {
		var surfaces = getSurfacesAt(x, z);
		if (!surfaces.length) return 0;
		if (surfaces.length === 1) return surfaces[0].y;
		if (refY == null || !isFinite(refY)) return surfaces[0].y;
		/* Disambiguate Short Overpass (y=3.0) vs CT Spawn underpass (y=0.0):
		   pick the highest walkable surface not more than 1.05m above refY,
		   or closest if falling from above. */
		var best = surfaces[0].y;
		var bestScore = Infinity;
		for (var i = 0; i < surfaces.length; i++) {
			var sy = surfaces[i].y;
			var diff = sy - refY;
			if (diff > 1.05) continue;
			var score = Math.abs(diff);
			if (score < bestScore) { bestScore = score; best = sy; }
		}
		return best;
	}

	function walkableAt(x, z, refY) {
		var surfaces = getSurfacesAt(x, z);
		if (!surfaces.length) return false;
		if (refY == null || !isFinite(refY)) return true;
		for (var i = 0; i < surfaces.length; i++) {
			if (Math.abs(surfaces[i].y - refY) <= 1.8) return true;
		}
		return true;
	}

	/* Detailed sub-callout regions checked before zone fallback */
	var SUB_CALLOUTS = [
		{ name: 'GOOSE', x0: 27, x1: 36, z0: -40, z1: -36, yMin: 2.2 },
		{ name: 'BARRELS', x0: 32, x1: 36, z0: -36, z1: -32.5, yMin: 2.2 },
		{ name: 'NINJA', x0: 12, x1: 20, z0: -40, z1: -33.5, yMin: 2.2 },
		{ name: 'ELEVATOR', x0: 15, x1: 25, z0: -26, z1: -18, yMax: 2.3 },
		{ name: 'A CAR', x0: 34, x1: 40, z0: -24, z1: -17, yMin: 1.4 },
		{ name: 'PALM', x0: -5, x1: 4, z0: 9.5, z1: 14, yMin: 1.0 },
		{ name: 'XBOX', x0: -4.5, x1: 1.5, z0: -10.5, z1: -4.5, yMax: 1.85 },
		{ name: 'B CAR', x0: -28, x1: -22, z0: -23, z1: -16, yMin: 0.5 },
		{ name: 'B CLOSET', x0: -31.5, x1: -27.5, z0: -19, z1: -16, yMin: 0.5 },
		{ name: 'B FENCE', x0: -38, x1: -34.5, z0: -27.5, z1: -16.5, yMin: 0.5 },
		{ name: 'B DEFAULT', x0: -28, x1: -21.5, z0: -36, z1: -29.5, yMin: 0.5 },
		{ name: 'BACK PLAT', x0: -38, x1: -31, z0: -41, z1: -35.5, yMin: 1.4 },
		{ name: 'B PLAT', x0: -38, x1: -31, z0: -35.5, z1: -28, yMin: 1.2 }
	];

	function getCallout(x, z, y) {
		var yy = (y != null && isFinite(y)) ? y : getFloorY(x, z, y);
		for (var s = 0; s < SUB_CALLOUTS.length; s++) {
			var sc = SUB_CALLOUTS[s];
			if (x >= sc.x0 && x <= sc.x1 && z >= sc.z0 && z <= sc.z1) {
				if (sc.yMin != null && yy < sc.yMin) continue;
				if (sc.yMax != null && yy > sc.yMax) continue;
				return sc.name;
			}
		}
		var surfaces = getSurfacesAt(x, z);
		if (surfaces.length === 1) return surfaces[0].zone.callout;
		if (surfaces.length > 1) {
			var best = surfaces[0], bd = Infinity;
			for (var i = 0; i < surfaces.length; i++) {
				var d = Math.abs(surfaces[i].y - yy);
				if (d < bd) { bd = d; best = surfaces[i]; }
			}
			return best.zone.callout;
		}
		/* fallback: nearest callout marker */
		var near = CALLOUT_LIST[0].name, nd = Infinity;
		for (var k = 0; k < CALLOUT_LIST.length; k++) {
			var co = CALLOUT_LIST[k];
			var dist = (co.x - x) * (co.x - x) + (co.z - z) * (co.z - z);
			if (dist < nd) { nd = dist; near = co.name; }
		}
		return near;
	}

	/* Canonical callout pins for radar, HUD, and fallback lookups */
	var CALLOUT_LIST = [
		{ id: 't_spawn', name: 'T SPAWN', x: -4, z: 37, y: 3.4, big: true },
		{ id: 't_ramp', name: 'T RAMP', x: -30, z: 31, y: 2.8 },
		{ id: 'suicide', name: 'SUICIDE', x: -3, z: 22, y: 1.6 },
		{ id: 'outside_long', name: 'OUTSIDE LONG', x: 14, z: 20, y: 1.6 },
		{ id: 'long_doors', name: 'LONG DOORS', x: 19.5, z: 8, y: 1.6 },
		{ id: 'blue', name: 'BLUE', x: 22, z: 0.5, y: 1.6 },
		{ id: 'long_corner', name: 'LONG CORNER', x: 33, z: 1.5, y: 1.6 },
		{ id: 'pit', name: 'PIT', x: 32, z: 15, y: -1.0 },
		{ id: 'long_a', name: 'LONG A', x: 33, z: -10, y: 1.8 },
		{ id: 'a_car', name: 'A CAR', x: 37.5, z: -21, y: 2.0 },
		{ id: 'a_cross', name: 'A CROSS', x: 29, z: -22, y: 2.0 },
		{ id: 'a_ramp', name: 'A RAMP', x: 32, z: -29.5, y: 2.5 },
		{ id: 'a_site', name: 'A SITE', x: 23.5, z: -32, y: 3.0, big: true },
		{ id: 'goose', name: 'GOOSE', x: 31.5, z: -38, y: 3.0 },
		{ id: 'barrels', name: 'BARRELS', x: 34, z: -34.5, y: 3.0 },
		{ id: 'ninja', name: 'NINJA', x: 16, z: -36.5, y: 3.0 },
		{ id: 'elevator', name: 'ELEVATOR', x: 20.5, z: -22.5, y: 0.7 },
		{ id: 'ct_spawn', name: 'CT SPAWN', x: 10.5, z: -22, y: 0.0, big: true },
		{ id: 'ct_mid', name: 'CT MID', x: -6, z: -22.5, y: 0.0 },
		{ id: 'top_mid', name: 'TOP MID', x: -2, z: 13.5, y: 1.6 },
		{ id: 'palm', name: 'PALM', x: -1, z: 11, y: 1.6 },
		{ id: 'mid', name: 'MID', x: -2.5, z: 2, y: 0.9 },
		{ id: 'xbox', name: 'XBOX', x: -2, z: -7.5, y: 0.4 },
		{ id: 'mid_doors', name: 'MID DOORS', x: -3.5, z: -15, y: 0.2 },
		{ id: 'catwalk', name: 'CATWALK', x: 3.2, z: -3, y: 2.0 },
		{ id: 'short', name: 'SHORT', x: 12.5, z: -22, y: 3.0 },
		{ id: 'short_stairs', name: 'SHORT STAIRS', x: 12.5, z: -15, y: 2.5 },
		{ id: 'outside_tunnels', name: 'OUTSIDE TUNNELS', x: -28, z: 16, y: 1.6 },
		{ id: 'upper_tunnels', name: 'UPPER TUNNELS', x: -29, z: -1, y: 1.2 },
		{ id: 'tunnel_stairs', name: 'TUNNEL STAIRS', x: -18.5, z: -9, y: 0.7 },
		{ id: 'lower_tunnels', name: 'LOWER TUNNELS', x: -11.5, z: -9.8, y: 0.3 },
		{ id: 'b_tunnels', name: 'B TUNNELS', x: -32.5, z: -11, y: 1.1 },
		{ id: 'b_site', name: 'B SITE', x: -26, z: -31, y: 1.0, big: true },
		{ id: 'b_plat', name: 'B PLAT', x: -35.5, z: -33.5, y: 1.9 },
		{ id: 'back_plat', name: 'BACK PLAT', x: -34.5, z: -38.5, y: 1.9 },
		{ id: 'b_car', name: 'B CAR', x: -25, z: -19.5, y: 1.0 },
		{ id: 'b_closet', name: 'B CLOSET', x: -29.5, z: -17.5, y: 1.0 },
		{ id: 'b_fence', name: 'B FENCE', x: -36.5, z: -22, y: 1.0 },
		{ id: 'b_doors', name: 'B DOORS', x: -18, z: -21.5, y: 0.85 },
		{ id: 'b_window', name: 'B WINDOW', x: -17.8, z: -31, y: 1.4 },
		{ id: 'b_default', name: 'B DEFAULT', x: -25, z: -33, y: 1.0 }
	];

	/* ======================================================================
	   spawns, bomb sites, practice range & chickens
	   ====================================================================== */
	var SPAWNS = {
		ct: [
			{ x: 7.5,  y: 0.0, z: -22.5, yaw: 0 },
			{ x: 11.5, y: 0.0, z: -22.0, yaw: 0 },
			{ x: 15.0, y: 0.0, z: -21.5, yaw: 0 },
			{ x: 5.5,  y: 0.0, z: -20.5, yaw: 0 },
			{ x: 13.0, y: 0.0, z: -24.2, yaw: 0 }
		],
		t: [
			{ x: -4.0,  y: 3.4, z: 37.5, yaw: Math.PI },
			{ x: -9.0,  y: 3.4, z: 37.8, yaw: Math.PI },
			{ x: 1.5,   y: 3.4, z: 37.5, yaw: Math.PI },
			{ x: -13.5, y: 3.4, z: 37.2, yaw: Math.PI },
			{ x: 5.5,   y: 3.4, z: 38.0, yaw: Math.PI }
		]
	};

	var SITE_A = {
		id: 'A', x: 24.0, y: 3.0, z: -32.0, r: 6.4,
		bounds: { minX: 18.0, maxX: 30.5, minZ: -38.0, maxZ: -26.8, minY: 2.5, maxY: 5.0 },
		plantSpots: [
			{ x: 23.0, y: 3.0, z: -32.2, name: 'DEFAULT' },
			{ x: 27.6, y: 3.0, z: -31.8, name: 'LONG PLANT' },
			{ x: 20.5, y: 3.0, z: -28.8, name: 'SHORT PLANT' },
			{ x: 24.5, y: 3.0, z: -35.8, name: 'SAFE PLANT' }
		]
	};

	var SITE_B = {
		id: 'B', x: -25.5, y: 1.0, z: -32.5, r: 6.2,
		bounds: { minX: -31.0, maxX: -20.5, minZ: -37.5, maxZ: -27.5, minY: 0.5, maxY: 3.5 },
		plantSpots: [
			{ x: -24.8, y: 1.0, z: -33.8, name: 'DEFAULT' },
			{ x: -28.0, y: 1.0, z: -32.0, name: 'SAFE PLANT' },
			{ x: -22.2, y: 1.0, z: -29.8, name: 'B DOORS PLANT' },
			{ x: -26.0, y: 1.0, z: -36.2, name: 'BACK SITE' }
		]
	};

	var PRACTICE_SPAWN = { x: 18.0, y: 3.0, z: -28.5, yaw: -Math.PI / 2 };

	var PRACTICE_TARGETS = [
		{ x: 22.0, y: 3.0, z: -36.5, type: 'paper', scale: 1.06, move: 0 },
		{ x: 25.5, y: 3.0, z: -36.5, type: 'steel', scale: 1.00, move: 0 },
		{ x: 29.0, y: 3.0, z: -36.5, type: 'paper', scale: 0.98, move: 0 },
		{ x: 32.5, y: 3.0, z: -37.5, type: 'steel', scale: 0.95, move: 0 },
		{ x: 34.0, y: 3.0, z: -33.5, type: 'paper', scale: 0.94, move: 0 },
		{ x: 31.5, y: 2.5, z: -29.5, type: 'steel', scale: 0.92, move: 0 },
		{ x: 28.5, y: 3.0, z: -34.0, type: 'paper', scale: 0.92, move: 1.4 },
		{ x: 21.0, y: 3.0, z: -34.0, type: 'steel', scale: 0.88, move: 1.1 },
		{ x: 14.5, y: 3.0, z: -34.5, type: 'paper', scale: 0.95, move: 0 },
		{ x: 26.5, y: 3.0, z: -28.2, type: 'steel', scale: 0.90, move: 0 }
	];

	var CHICKEN_SPAWNS = [
		{ x: -4.0,  y: 3.4, z: 37.0 },
		{ x: -2.0,  y: 1.6, z: 14.0 },
		{ x: 14.0,  y: 1.6, z: 20.0 },
		{ x: 32.0,  y: 1.8, z: -9.0 },
		{ x: -28.0, y: 1.6, z: 16.0 },
		{ x: -28.0, y: 1.2, z: -1.0 },
		{ x: -25.0, y: 1.0, z: -26.0 },
		{ x: 24.0,  y: 3.0, z: -34.5 },
		{ x: 8.5,   y: 0.0, z: -21.5 },
		{ x: -8.0,  y: 0.1, z: -22.5 }
	];

	var MAP_META = {
		id: MAP_NAME,
		name: 'DE_DUST2',
		bounds: BOUNDS,
		minX: -BOUNDS,
		maxX: BOUNDS,
		minZ: -BOUNDS,
		maxZ: BOUNDS,
		floorMinY: FLOOR_MIN_Y,
		floorMaxY: FLOOR_MAX_Y,
		spawnCT: SPAWNS.ct[0],
		spawnT: SPAWNS.t[0],
		practiceSpawn: PRACTICE_SPAWN,
		practiceTargets: PRACTICE_TARGETS,
		chickenSpawns: CHICKEN_SPAWNS
	};

	/* ======================================================================
	   3D Navigation Graph (68 nodes, full elevation + jump/drop links)
	   ====================================================================== */
	function buildNavGraph() {
		var rawNodes = [
			/* T Spawn & South */
			{ id: 't_spawn_c', x: -4.0, z: 37.8, yHint: 3.4, callout: 'T SPAWN', area: 't_spawn', tags: ['spawn_t'] },
			{ id: 't_spawn_w', x: -12.0, z: 36.5, yHint: 3.4, callout: 'T SPAWN', area: 't_spawn', tags: ['spawn_t'] },
			{ id: 't_spawn_e', x: 4.5, z: 36.8, yHint: 3.4, callout: 'T SPAWN', area: 't_spawn', tags: ['spawn_t'] },
			{ id: 't_wall_w', x: -9.5, z: 33.8, yHint: 3.4, callout: 'T SPAWN', area: 't_spawn' },
			{ id: 't_wall_e', x: 3.2, z: 33.8, yHint: 3.4, callout: 'T SPAWN', area: 't_spawn' },
			{ id: 't_suicide_top', x: -3.0, z: 33.6, yHint: 3.4, callout: 'T SPAWN', area: 't_spawn' },
			{ id: 't_suicide_ledge', x: -3.0, z: 29.8, yHint: 3.4, callout: 'T SPAWN', area: 't_spawn', exposed: true, tags: ['drop_origin'] },
			{ id: 't_ramp_top', x: -29.0, z: 35.5, yHint: 3.4, callout: 'T RAMP', area: 't_ramp' },
			{ id: 't_ramp_mid', x: -30.0, z: 27.5, yHint: 2.4, callout: 'T RAMP', area: 't_ramp' },
			{ id: 't_east_top', x: 12.5, z: 36.5, yHint: 3.4, callout: 'T SPAWN', area: 't_spawn' },
			{ id: 't_east_ramp', x: 12.5, z: 30.5, yHint: 2.4, callout: 'OUTSIDE LONG', area: 'outside_long' },

			/* Outside Tunnels & Tunnels */
			{ id: 'out_tun_s', x: -29.5, z: 20.5, yHint: 1.6, callout: 'OUTSIDE TUNNELS', area: 'outside_tunnels' },
			{ id: 'out_tun_n', x: -28.8, z: 12.5, yHint: 1.6, callout: 'OUTSIDE TUNNELS', area: 'outside_tunnels' },
			{ id: 'up_tun_entry', x: -29.0, z: 6.5, yHint: 1.4, callout: 'UPPER TUNNELS', area: 'upper_tunnels', tags: ['choke'] },
			{ id: 'up_tun_c', x: -29.5, z: 0.0, yHint: 1.2, callout: 'UPPER TUNNELS', area: 'upper_tunnels', cover: true },
			{ id: 'up_tun_w', x: -33.0, z: -3.0, yHint: 1.2, callout: 'UPPER TUNNELS', area: 'upper_tunnels' },
			{ id: 'up_tun_e', x: -23.5, z: -3.2, yHint: 1.2, callout: 'UPPER TUNNELS', area: 'upper_tunnels' },
			{ id: 'tun_stairs_top', x: -18.5, z: -2.8, yHint: 1.2, callout: 'TUNNEL STAIRS', area: 'tunnel_stairs' },
			{ id: 'tun_stairs_bot', x: -18.5, z: -10.0, yHint: 0.4, callout: 'TUNNEL STAIRS', area: 'tunnel_stairs' },
			{ id: 'low_tun_c', x: -11.5, z: -9.8, yHint: 0.3, callout: 'LOWER TUNNELS', area: 'lower_tunnels', tags: ['choke'] },
			{ id: 'b_tun_mid', x: -32.5, z: -11.0, yHint: 1.1, callout: 'B TUNNELS', area: 'b_tunnels', tags: ['choke'] },
			{ id: 'b_tun_exit', x: -32.5, z: -16.5, yHint: 1.0, callout: 'B TUNNELS', area: 'b_tunnels', exposed: true, tags: ['choke'] },

			/* B Site */
			{ id: 'b_fence', x: -36.0, z: -22.0, yHint: 1.0, callout: 'B FENCE', area: 'b_site', site: 'B', cover: true },
			{ id: 'b_closet', x: -29.6, z: -17.8, yHint: 1.0, callout: 'B CLOSET', area: 'b_site', site: 'B', cover: true },
			{ id: 'b_car', x: -22.2, z: -20.5, yHint: 1.0, callout: 'B CAR', area: 'b_site', site: 'B', cover: true },
			{ id: 'b_mid_floor', x: -26.5, z: -25.5, yHint: 1.0, callout: 'B SITE', area: 'b_site', site: 'B', exposed: true },
			{ id: 'b_east_lane', x: -21.2, z: -28.0, yHint: 1.0, callout: 'B SITE', area: 'b_site', site: 'B' },
			{ id: 'b_east_north', x: -21.2, z: -34.2, yHint: 1.0, callout: 'B SITE', area: 'b_site', site: 'B' },
			{ id: 'b_default', x: -24.8, z: -34.2, yHint: 1.0, callout: 'B DEFAULT', area: 'b_site', site: 'B', tags: ['plant'] },
			{ id: 'b_back_site', x: -26.5, z: -36.5, yHint: 1.0, callout: 'B SITE', area: 'b_site', site: 'B', cover: true },
			{ id: 'b_plat_s', x: -35.5, z: -28.2, yHint: 1.1, callout: 'B PLAT', area: 'b_plat', site: 'B' },
			{ id: 'b_plat_c', x: -35.0, z: -33.5, yHint: 1.9, callout: 'B PLAT', area: 'b_plat', site: 'B', cover: true },
			{ id: 'b_plat_e', x: -32.0, z: -33.2, yHint: 1.45, callout: 'B PLAT', area: 'b_plat', site: 'B' },
			{ id: 'b_back_plat', x: -33.5, z: -38.5, yHint: 1.9, callout: 'BACK PLAT', area: 'b_plat', site: 'B', cover: true },
			{ id: 'b_doors_in', x: -20.4, z: -20.6, yHint: 1.0, callout: 'B DOORS', area: 'b_doors', site: 'B', tags: ['choke'] },
			{ id: 'b_doors_mid_s', x: -17.6, z: -20.6, yHint: 0.82, callout: 'B DOORS', area: 'b_doors', tags: ['choke'] },
			{ id: 'b_doors_mid_n', x: -17.6, z: -22.5, yHint: 0.82, callout: 'B DOORS', area: 'b_doors', tags: ['choke'] },
			{ id: 'b_doors_out', x: -15.0, z: -22.5, yHint: 0.6, callout: 'CT MID', area: 'ct_mid', tags: ['choke'] },
			{ id: 'b_window_in', x: -20.5, z: -31.0, yHint: 1.0, callout: 'B WINDOW', area: 'b_window', site: 'B', jump: true, tags: ['choke'] },
			{ id: 'b_window_sill', x: -17.7, z: -31.0, yHint: 1.4, callout: 'B WINDOW', area: 'b_window', jump: true, tags: ['choke'] },
			{ id: 'b_window_out', x: -14.2, z: -31.0, yHint: 0.6, callout: 'CT MID', area: 'ct_mid', jump: true },

			/* Suicide, Top Mid, Mid, Xbox, Mid Doors */
			{ id: 'suicide_s', x: -3.0, z: 25.2, yHint: 1.6, callout: 'SUICIDE', area: 'suicide', exposed: true },
			{ id: 'suicide_e', x: 4.5, z: 25.0, yHint: 1.6, callout: 'SUICIDE', area: 'suicide' },
			{ id: 'suicide_n', x: -3.0, z: 18.5, yHint: 1.6, callout: 'SUICIDE', area: 'suicide', exposed: true },
			{ id: 'top_mid_w', x: -6.5, z: 13.5, yHint: 1.6, callout: 'TOP MID', area: 'top_mid', cover: true },
			{ id: 'top_mid_c', x: -2.0, z: 13.5, yHint: 1.6, callout: 'PALM', area: 'top_mid', exposed: true },
			{ id: 'top_mid_e', x: 4.5, z: 14.0, yHint: 1.6, callout: 'TOP MID', area: 'top_mid' },
			{ id: 'mid_upper', x: -2.8, z: 5.5, yHint: 1.2, callout: 'MID', area: 'mid', exposed: true },
			{ id: 'mid_lower', x: -3.2, z: -1.5, yHint: 0.6, callout: 'MID', area: 'mid', exposed: true },
			{ id: 'mid_xbox', x: -3.8, z: -7.8, yHint: 0.4, callout: 'XBOX', area: 'mid', cover: true, tags: ['choke'] },
			{ id: 'xbox_top', x: -0.6, z: -7.2, yHint: 1.55, callout: 'XBOX', area: 'mid', jump: true, tags: ['boost'] },
			{ id: 'mid_doors_s', x: -5.2, z: -11.6, yHint: 0.4, callout: 'MID DOORS', area: 'mid_doors', tags: ['choke'] },
			{ id: 'mid_doors_w', x: -5.2, z: -14.5, yHint: 0.24, callout: 'MID DOORS', area: 'mid_doors', exposed: true, tags: ['choke'] },
			{ id: 'mid_doors_e', x: -1.8, z: -14.5, yHint: 0.24, callout: 'MID DOORS', area: 'mid_doors', exposed: true, tags: ['choke'] },
			{ id: 'mid_doors_n', x: -1.8, z: -18.5, yHint: 0.0, callout: 'CT MID', area: 'ct_mid', tags: ['choke'] },

			/* Catwalk & Short */
			{ id: 'cat_entry', x: 3.2, z: 7.5, yHint: 1.75, callout: 'CATWALK', area: 'catwalk' },
			{ id: 'cat_mid', x: 3.2, z: 0.0, yHint: 2.0, callout: 'CATWALK', area: 'catwalk', exposed: true },
			{ id: 'cat_xbox', x: 3.2, z: -7.2, yHint: 2.0, callout: 'CATWALK', area: 'catwalk', exposed: true },
			{ id: 'short_corner', x: 9.5, z: -9.5, yHint: 2.0, callout: 'SHORT', area: 'short', cover: true },
			{ id: 'short_stairs_bot', x: 12.5, z: -11.5, yHint: 2.0, callout: 'SHORT STAIRS', area: 'short', tags: ['choke'] },
			{ id: 'short_stairs_top', x: 12.5, z: -17.5, yHint: 2.9, callout: 'SHORT STAIRS', area: 'short', exposed: true, tags: ['choke'] },
			{ id: 'short_bridge', x: 12.5, z: -22.5, yHint: 3.0, callout: 'SHORT', area: 'short', exposed: true },

			/* CT Mid & CT Spawn */
			{ id: 'ct_mid_w', x: -13.5, z: -24.0, yHint: 0.6, callout: 'CT MID', area: 'ct_mid' },
			{ id: 'ct_mid_c', x: -7.5, z: -22.5, yHint: 0.1, callout: 'CT MID', area: 'ct_mid', exposed: true },
			{ id: 'ct_mid_e', x: 1.5, z: -22.5, yHint: 0.0, callout: 'CT MID', area: 'ct_mid' },
			{ id: 'ct_spawn_w', x: 7.5, z: -22.0, yHint: 0.0, callout: 'CT SPAWN', area: 'ct_spawn', tags: ['spawn_ct'] },
			{ id: 'ct_spawn_under', x: 12.5, z: -22.0, yHint: 0.0, callout: 'CT SPAWN', area: 'ct_spawn', cover: true, tags: ['spawn_ct', 'underpass'] },
			{ id: 'ct_elevator', x: 17.5, z: -22.0, yHint: 0.0, callout: 'ELEVATOR', area: 'ct_spawn', cover: true },
			{ id: 'ct_ramp_mid', x: 21.5, z: -22.0, yHint: 1.0, callout: 'ELEVATOR', area: 'a_cross', exposed: true },

			/* Outside Long, Long Doors, Pit, Long A, A Site */
			{ id: 'out_long_s', x: 12.5, z: 23.0, yHint: 1.6, callout: 'OUTSIDE LONG', area: 'outside_long' },
			{ id: 'out_long_n', x: 16.5, z: 14.5, yHint: 1.6, callout: 'OUTSIDE LONG', area: 'outside_long' },
			{ id: 'long_doors_in', x: 19.8, z: 8.2, yHint: 1.6, callout: 'LONG DOORS', area: 'long_doors', cover: true, tags: ['choke'] },
			{ id: 'long_doors_exit', x: 20.7, z: 4.0, yHint: 1.6, callout: 'LONG DOORS', area: 'long_doors', exposed: true, tags: ['choke'] },
			{ id: 'long_blue', x: 23.2, z: 1.5, yHint: 1.6, callout: 'BLUE', area: 'long_a', exposed: true, tags: ['choke'] },
			{ id: 'long_corner', x: 32.5, z: 1.5, yHint: 1.6, callout: 'LONG CORNER', area: 'long_a', exposed: true },
			{ id: 'long_corner_e', x: 37.8, z: 1.8, yHint: 1.6, callout: 'LONG CORNER', area: 'long_a' },
			{ id: 'pit_ramp_mid', x: 32.0, z: 9.2, yHint: 0.4, callout: 'PIT', area: 'pit' },
			{ id: 'pit_bottom', x: 31.5, z: 15.8, yHint: -1.0, callout: 'PIT', area: 'pit', cover: true },
			{ id: 'pit_side', x: 38.0, z: 11.5, yHint: 1.6, callout: 'PIT', area: 'pit', cover: true },
			{ id: 'long_a_mid', x: 32.8, z: -9.5, yHint: 1.8, callout: 'LONG A', area: 'long_a', exposed: true },
			{ id: 'a_car', x: 34.5, z: -20.5, yHint: 2.0, callout: 'A CAR', area: 'long_a', cover: true },
			{ id: 'a_cross', x: 28.5, z: -22.2, yHint: 2.0, callout: 'A CROSS', area: 'a_cross', exposed: true, tags: ['choke'] },
			{ id: 'a_ramp_mid', x: 32.0, z: -29.2, yHint: 2.5, callout: 'A RAMP', area: 'a_site', exposed: true, tags: ['choke'] },
			{ id: 'a_site_short', x: 13.5, z: -29.0, yHint: 3.0, callout: 'A SITE', area: 'a_site', site: 'A' },
			{ id: 'a_site_front', x: 20.8, z: -28.6, yHint: 3.0, callout: 'A SITE', area: 'a_site', site: 'A' },
			{ id: 'a_ninja', x: 16.5, z: -36.5, yHint: 3.0, callout: 'NINJA', area: 'a_site', site: 'A', cover: true },
			{ id: 'a_default', x: 23.0, z: -33.2, yHint: 3.0, callout: 'A SITE', area: 'a_site', site: 'A', tags: ['plant'] },
			{ id: 'a_goose', x: 31.0, z: -37.5, yHint: 3.0, callout: 'GOOSE', area: 'a_site', site: 'A', cover: true },
			{ id: 'a_barrels', x: 32.8, z: -34.0, yHint: 3.0, callout: 'BARRELS', area: 'a_site', site: 'A', cover: true }
		];

		var nodes = [];
		var byId = {};
		for (var i = 0; i < rawNodes.length; i++) {
			var n = rawNodes[i];
			var y = (n.id === 'xbox_top') ? 1.55 : getFloorY(n.x, n.z, n.yHint);
			var node = {
				id: n.id, x: n.x, y: y, z: n.z,
				callout: n.callout || getCallout(n.x, n.z, y),
				area: n.area || 'mid',
				cover: !!n.cover,
				exposed: !!n.exposed,
				site: n.site || null,
				jump: !!n.jump,
				tags: n.tags || []
			};
			nodes.push(node);
			byId[node.id] = node;
		}

		var edges = [];
		function link(a, b, opts) {
			opts = opts || {};
			var na = byId[a], nb = byId[b];
			if (!na || !nb) return;
			var dist = Math.hypot(nb.x - na.x, nb.y - na.y, nb.z - na.z);
			edges.push({
				from: a, to: b, cost: opts.cost || dist,
				jump: !!opts.jump, drop: !!opts.drop, crouch: !!opts.crouch,
				oneWay: !!opts.oneWay
			});
			if (!opts.oneWay) {
				edges.push({
					from: b, to: a, cost: opts.cost || dist,
					jump: !!opts.jump, drop: !!opts.drop, crouch: !!opts.crouch,
					oneWay: false
				});
			}
		}

		/* T Spawn connections */
		link('t_spawn_c', 't_spawn_w');
		link('t_spawn_c', 't_spawn_e');
		link('t_spawn_w', 't_ramp_top');
		link('t_spawn_w', 't_wall_w');
		link('t_wall_w', 't_suicide_top');
		link('t_spawn_e', 't_wall_e');
		link('t_wall_e', 't_suicide_top');
		link('t_suicide_top', 't_suicide_ledge');
		link('t_spawn_e', 't_east_top');
		link('t_suicide_ledge', 'suicide_s', { drop: true, oneWay: true, cost: 4.5 });

		/* West T Ramp -> Tunnels */
		link('t_ramp_top', 't_ramp_mid');
		link('t_ramp_mid', 'out_tun_s');
		link('out_tun_s', 'out_tun_n');
		link('out_tun_n', 'up_tun_entry');
		link('up_tun_entry', 'up_tun_c');
		link('up_tun_c', 'up_tun_w');
		link('up_tun_c', 'up_tun_e');
		link('up_tun_e', 'tun_stairs_top');
		link('tun_stairs_top', 'tun_stairs_bot');
		link('tun_stairs_bot', 'low_tun_c');
		link('low_tun_c', 'mid_xbox');
		link('up_tun_w', 'b_tun_mid');
		link('b_tun_mid', 'b_tun_exit');

		/* B Site */
		link('b_tun_exit', 'b_fence');
		link('b_tun_exit', 'b_closet');
		link('b_tun_exit', 'b_mid_floor');
		link('b_closet', 'b_mid_floor');
		link('b_fence', 'b_plat_s');
		link('b_fence', 'b_mid_floor');
		link('b_car', 'b_mid_floor');
		link('b_car', 'b_doors_in');
		link('b_mid_floor', 'b_doors_in');
		link('b_mid_floor', 'b_east_lane');
		link('b_doors_in', 'b_east_lane');
		link('b_east_lane', 'b_window_in');
		link('b_window_in', 'b_east_north');
		link('b_east_lane', 'b_east_north');
		link('b_east_north', 'b_default');
		link('b_default', 'b_back_site');
		link('b_default', 'b_plat_e');
		link('b_plat_e', 'b_plat_c');
		link('b_plat_s', 'b_plat_c');
		link('b_plat_c', 'b_back_plat');
		link('b_back_plat', 'b_back_site', { drop: true, oneWay: true, cost: 5.5 });
		link('b_doors_in', 'b_doors_mid_s');
		link('b_doors_mid_s', 'b_doors_mid_n');
		link('b_doors_mid_n', 'b_doors_out');
		link('b_window_in', 'b_window_sill', { jump: true, cost: 3.4 });
		link('b_window_sill', 'b_window_out', { jump: true, cost: 3.4 });

		/* Suicide, Top Mid, Mid, Xbox, Mid Doors */
		link('suicide_s', 'suicide_n');
		link('suicide_s', 'suicide_e');
		link('suicide_e', 'out_long_s');
		link('suicide_n', 'top_mid_c');
		link('top_mid_w', 'top_mid_c');
		link('top_mid_c', 'top_mid_e');
		link('top_mid_e', 'out_long_n');
		link('top_mid_e', 'cat_entry');
		link('top_mid_c', 'mid_upper');
		link('mid_upper', 'mid_lower');
		link('mid_lower', 'mid_xbox');
		link('mid_xbox', 'xbox_top', { jump: true, cost: 4.0 });
		link('xbox_top', 'cat_xbox', { jump: true, cost: 4.2 });
		link('cat_xbox', 'mid_xbox', { drop: true, oneWay: true, cost: 4.8 });
		link('mid_xbox', 'mid_doors_s');
		link('mid_doors_s', 'mid_doors_w');
		link('mid_doors_w', 'mid_doors_e');
		link('mid_doors_e', 'mid_doors_n');

		/* Catwalk & Short */
		link('cat_entry', 'cat_mid');
		link('cat_mid', 'cat_xbox');
		link('cat_xbox', 'short_corner');
		link('short_corner', 'short_stairs_bot');
		link('short_stairs_bot', 'short_stairs_top');
		link('short_stairs_top', 'short_bridge');
		link('short_bridge', 'a_site_short');
		link('short_bridge', 'ct_elevator', { drop: true, oneWay: true, cost: 5.5 });

		/* CT Mid & CT Spawn */
		link('b_window_out', 'ct_mid_w');
		link('b_doors_out', 'ct_mid_w');
		link('ct_mid_w', 'ct_mid_c');
		link('ct_mid_c', 'mid_doors_n');
		link('ct_mid_c', 'ct_mid_e');
		link('mid_doors_n', 'ct_mid_e');
		link('ct_mid_e', 'ct_spawn_w');
		link('ct_spawn_w', 'ct_spawn_under');
		link('ct_spawn_under', 'ct_elevator');
		link('ct_elevator', 'ct_ramp_mid');
		link('ct_ramp_mid', 'a_cross');

		/* East Long A & Pit & A Site */
		link('t_east_top', 't_east_ramp');
		link('t_east_ramp', 'out_long_s');
		link('out_long_s', 'out_long_n');
		link('out_long_n', 'long_doors_in');
		link('long_doors_in', 'long_doors_exit');
		link('long_doors_exit', 'long_blue');
		link('long_blue', 'long_corner');
		link('long_corner', 'pit_ramp_mid');
		link('long_corner', 'long_corner_e');
		link('long_corner_e', 'pit_side');
		link('pit_ramp_mid', 'pit_bottom');
		link('pit_side', 'pit_bottom', { drop: true, oneWay: true, cost: 5.5 });
		link('long_corner', 'long_a_mid');
		link('long_a_mid', 'a_car');
		link('long_a_mid', 'a_cross');
		link('a_car', 'a_cross');
		link('a_cross', 'a_ramp_mid');
		link('a_ramp_mid', 'a_barrels');
		link('a_site_short', 'a_ninja');
		link('a_site_short', 'a_site_front');
		link('a_site_front', 'a_default');
		link('a_ninja', 'a_default');
		link('a_ninja', 'a_goose');
		link('a_default', 'a_goose');
		link('a_default', 'a_barrels');
		link('a_goose', 'a_barrels');
		link('a_default', 'ct_ramp_mid', { drop: true, oneWay: true, cost: 6.0 });

		return { nodes: nodes, edges: edges, byId: byId };
	}

	/* ======================================================================
	   tactical metadata: routes, holds, pre-aim angles, crossfires,
	   retake staging, CS2 utility lineups, chokepoints
	   ====================================================================== */
	function pt(x, z, refY) {
		return { x: x, y: getFloorY(x, z, refY), z: z };
	}

	function buildTactical() {
		var routeLongA = [
			pt(5.5, 37.0, 3.4), pt(12.5, 36.0, 3.4), pt(12.5, 30.0, 2.4),
			pt(13.8, 22.5, 1.6), pt(17.5, 14.5, 1.6), pt(19.8, 8.2, 1.6),
			pt(20.7, 4.0, 1.6), pt(23.2, 1.5, 1.6), pt(32.5, 1.5, 1.6),
			pt(32.8, -9.5, 1.8), pt(29.5, -21.5, 2.0), pt(32.0, -29.2, 2.5),
			pt(26.5, -33.2, 3.0)
		];
		var routeShortA = [
			pt(-4.0, 37.5, 3.4), pt(5.5, 37.0, 3.4), pt(12.5, 36.0, 3.4),
			pt(12.5, 30.0, 2.4), pt(13.8, 22.5, 1.6), pt(13.8, 14.2, 1.6),
			pt(4.5, 14.0, 1.6), pt(3.2, 7.0, 1.8), pt(3.2, -1.0, 2.0),
			pt(3.2, -7.5, 2.0), pt(9.5, -9.5, 2.0), pt(12.5, -14.5, 2.5),
			pt(12.5, -22.5, 3.0), pt(14.5, -28.8, 3.0), pt(21.0, -28.8, 3.0),
			pt(23.0, -32.2, 3.0)
		];
		var routeBTunnels = [
			pt(-13.5, 37.0, 3.4), pt(-29.0, 35.5, 3.4), pt(-30.0, 27.5, 2.4),
			pt(-29.5, 19.5, 1.6), pt(-29.0, 11.5, 1.6), pt(-29.0, 6.0, 1.3),
			pt(-29.5, 0.5, 1.2), pt(-32.5, -4.0, 1.2), pt(-32.5, -11.5, 1.1),
			pt(-32.5, -17.5, 1.0), pt(-26.5, -25.5, 1.0), pt(-21.2, -28.0, 1.0),
			pt(-21.4, -34.2, 1.0), pt(-24.8, -34.2, 1.0)
		];
		var routeMidToB = [
			pt(-4.0, 37.8, 3.4), pt(4.5, 36.8, 3.4), pt(12.5, 36.0, 3.4),
			pt(12.5, 30.0, 2.4), pt(12.5, 25.0, 1.6), pt(4.5, 25.0, 1.6),
			pt(-3.0, 25.0, 1.6), pt(-2.5, 14.0, 1.6),
			pt(-2.8, 5.5, 1.2), pt(-3.5, -4.0, 0.4), pt(-5.2, -11.6, 0.4),
			pt(-5.2, -14.5, 0.24), pt(-1.8, -14.5, 0.24), pt(-1.8, -18.5, 0.0),
			pt(-7.5, -22.5, 0.1), pt(-15.0, -22.5, 0.6), pt(-17.6, -22.5, 0.82),
			pt(-17.6, -20.6, 0.82), pt(-20.4, -20.6, 1.0), pt(-21.2, -28.0, 1.0),
			pt(-21.4, -34.2, 1.0), pt(-24.8, -34.2, 1.0)
		];
		var routeCtA = [
			pt(11.5, -22.0, 0.0), pt(17.5, -22.0, 0.0), pt(22.0, -22.0, 1.2),
			pt(28.5, -22.2, 2.0), pt(32.0, -29.2, 2.5), pt(26.5, -33.2, 3.0)
		];
		var routeCtB = [
			pt(7.5, -22.5, 0.0), pt(0.0, -22.5, 0.0), pt(-7.5, -22.5, 0.1),
			pt(-15.0, -22.5, 0.6), pt(-17.6, -22.5, 0.82), pt(-17.6, -20.6, 0.82),
			pt(-20.4, -20.6, 1.0), pt(-21.2, -28.0, 1.0), pt(-21.4, -34.2, 1.0),
			pt(-24.8, -34.2, 1.0)
		];
		var routeCtMid = [
			pt(7.5, -22.5, 0.0), pt(-1.8, -21.0, 0.0), pt(-1.8, -18.5, 0.0),
			pt(-1.8, -14.5, 0.24), pt(-5.2, -14.5, 0.24), pt(-5.2, -11.6, 0.4),
			pt(-3.5, -7.5, 0.4), pt(-2.8, 1.0, 0.8)
		];

		var routes = {
			A: { long: routeLongA, short: routeShortA, main: routeLongA, flank: routeShortA },
			B: { tunnels: routeBTunnels, midToB: routeMidToB, main: routeBTunnels, flank: routeMidToB },
			ct: { A: routeCtA, B: routeCtB, mid: routeCtMid }
		};

		function hold(x, z, refY, lx, lz, lRefY, callout, opts) {
			opts = opts || {};
			var fy = getFloorY(x, z, refY);
			var ly = getFloorY(lx, lz, lRefY) + 1.5;
			return {
				x: x, y: fy, z: z,
				lx: lx, ly: ly, lz: lz,
				callout: callout,
				role: opts.role || 'anchor',
				offAngle: !!opts.offAngle,
				cover: opts.cover !== false,
				awp: !!opts.awp
			};
		}

		var holds = {
			ctA: [
				hold(31.2, -37.6, 3.0, 32.0, -26.0, 2.0, 'GOOSE', { role: 'anchor', awp: true }),
				hold(22.2, -33.2, 3.0, 13.0, -23.0, 3.0, 'A SITE', { role: 'anchor' }),
				hold(15.5, -36.5, 3.0, 13.5, -27.5, 3.0, 'NINJA', { role: 'anchor', offAngle: true }),
				hold(35.0, -21.5, 2.0, 32.5, -2.0, 1.6, 'A CAR', { role: 'long_hold', awp: true }),
				hold(31.8, -28.0, 2.3, 33.0, -6.0, 1.8, 'A RAMP', { role: 'anchor', offAngle: true }),
				hold(13.2, -16.8, 2.8, 3.2, -7.2, 2.0, 'SHORT STAIRS', { role: 'short_hold' })
			],
			ctB: [
				hold(-33.2, -38.5, 1.9, -32.0, -17.0, 1.0, 'BACK PLAT', { role: 'anchor', awp: true }),
				hold(-22.2, -20.5, 1.0, -32.5, -15.5, 1.0, 'B CAR', { role: 'anchor', offAngle: true }),
				hold(-35.8, -33.2, 1.9, -29.0, -17.5, 1.0, 'B PLAT', { role: 'anchor' }),
				hold(-20.4, -31.0, 1.0, -32.5, -16.5, 1.0, 'B WINDOW', { role: 'rotator', awp: true }),
				hold(-25.8, -36.2, 1.0, -28.0, -20.0, 1.0, 'B DEFAULT', { role: 'anchor' }),
				hold(-36.2, -22.5, 1.0, -31.5, -16.0, 1.0, 'B FENCE', { role: 'anchor', offAngle: true })
			],
			ctMid: [
				hold(-3.5, -21.2, 0.0, -3.2, -10.0, 0.4, 'CT MID', { role: 'awper', awp: true }),
				hold(-8.5, -25.0, 0.1, -3.5, -15.5, 0.2, 'CT MID', { role: 'mid_hold' }),
				hold(12.2, -14.8, 2.5, 3.2, -6.5, 2.0, 'SHORT STAIRS', { role: 'short_hold' }),
				hold(-14.2, -24.5, 0.6, -18.0, -21.5, 0.9, 'CT MID', { role: 'b_rotator' })
			],
			tA: [
				hold(31.2, -37.8, 3.0, 22.0, -29.0, 3.0, 'GOOSE', { role: 'post_plant' }),
				hold(31.5, 15.2, -1.0, 31.5, -27.0, 2.2, 'PIT', { role: 'post_plant', awp: true }),
				hold(12.8, -23.5, 3.0, 22.5, -31.5, 3.0, 'SHORT', { role: 'post_plant' }),
				hold(16.0, -36.8, 3.0, 24.0, -32.0, 3.0, 'NINJA', { role: 'post_plant', offAngle: true }),
				hold(35.0, -20.8, 2.0, 26.0, -25.0, 2.0, 'A CAR', { role: 'post_plant' })
			],
			tB: [
				hold(-33.5, -38.5, 1.9, -20.0, -23.0, 1.0, 'BACK PLAT', { role: 'post_plant', awp: true }),
				hold(-29.8, -17.8, 1.0, -20.0, -22.5, 1.0, 'B CLOSET', { role: 'post_plant', offAngle: true }),
				hold(-22.4, -20.8, 1.0, -19.0, -24.0, 1.0, 'B CAR', { role: 'post_plant' }),
				hold(-32.5, -13.5, 1.1, -24.5, -31.5, 1.0, 'B TUNNELS', { role: 'post_plant' }),
				hold(-36.0, -24.5, 1.0, -20.5, -30.5, 1.0, 'B FENCE', { role: 'post_plant' })
			]
		};

		/* Pre-aim threat database: at each key Dust 2 junction, exact head-height
		   vectors (floorY + 1.50 m) that skilled human CS2 players pre-aim. */
		function threat(x, z, refY, weight, label) {
			return { x: x, y: getFloorY(x, z, refY) + 1.50, z: z, weight: weight, label: label };
		}
		var preAimAngles = [
			{
				fromCallout: 'LONG DOORS', x: 21.5, y: 1.6, z: 3.5, radius: 5.0,
				threats: [
					threat(33.0, 1.5, 1.6, 1.0, 'LONG CORNER'),
					threat(32.5, -10.0, 1.8, 0.85, 'LONG A'),
					threat(31.5, 12.0, -0.5, 0.7, 'PIT')
				]
			},
			{
				fromCallout: 'LONG CORNER', x: 32.5, y: 1.6, z: 1.5, radius: 5.5,
				threats: [
					threat(35.0, -20.5, 2.0, 1.0, 'A CAR'),
					threat(32.0, -29.0, 2.5, 0.9, 'A RAMP'),
					threat(26.5, -31.5, 3.0, 0.85, 'A SITE'),
					threat(21.5, 2.5, 1.6, 0.8, 'LONG DOORS')
				]
			},
			{
				fromCallout: 'LONG A', x: 32.5, y: 1.8, z: -12.0, radius: 6.0,
				threats: [
					threat(35.5, -20.8, 2.0, 1.0, 'A CAR'),
					threat(24.0, -22.5, 1.8, 0.95, 'A CROSS'),
					threat(31.5, -37.2, 3.0, 0.9, 'GOOSE'),
					threat(23.5, -31.5, 3.0, 0.85, 'A DEFAULT')
				]
			},
			{
				fromCallout: 'A CROSS', x: 28.5, y: 2.0, z: -22.0, radius: 5.0,
				threats: [
					threat(15.0, -22.0, 0.0, 1.0, 'CT SPAWN'),
					threat(31.5, -37.0, 3.0, 0.9, 'GOOSE'),
					threat(23.5, -31.5, 3.0, 0.85, 'A SITE'),
					threat(33.0, -9.0, 1.8, 0.8, 'LONG A')
				]
			},
			{
				fromCallout: 'SHORT STAIRS', x: 12.5, y: 2.5, z: -15.5, radius: 4.5,
				threats: [
					threat(23.0, -31.8, 3.0, 1.0, 'A DEFAULT'),
					threat(16.0, -36.0, 3.0, 0.9, 'NINJA'),
					threat(31.0, -37.5, 3.0, 0.85, 'GOOSE'),
					threat(3.2, -7.2, 2.0, 0.8, 'CATWALK')
				]
			},
			{
				fromCallout: 'SHORT', x: 12.5, y: 3.0, z: -23.0, radius: 4.5,
				threats: [
					threat(23.5, -31.8, 3.0, 1.0, 'A DEFAULT'),
					threat(31.2, -37.5, 3.0, 0.95, 'GOOSE'),
					threat(16.0, -36.5, 3.0, 0.9, 'NINJA'),
					threat(21.5, -22.5, 1.0, 0.7, 'ELEVATOR')
				]
			},
			{
				fromCallout: 'CATWALK', x: 3.2, y: 2.0, z: -6.5, radius: 5.0,
				threats: [
					threat(12.2, -13.0, 2.2, 1.0, 'SHORT STAIRS'),
					threat(-3.5, -15.0, 0.2, 0.9, 'MID DOORS'),
					threat(-11.0, -9.8, 0.3, 0.8, 'LOWER TUNNELS'),
					threat(-2.5, 13.5, 1.6, 0.75, 'TOP MID')
				]
			},
			{
				fromCallout: 'TOP MID', x: -2.0, y: 1.6, z: 13.5, radius: 5.5,
				threats: [
					threat(-3.4, -15.5, 0.2, 1.0, 'MID DOORS'),
					threat(3.2, -5.0, 2.0, 0.95, 'CATWALK'),
					threat(-2.0, -7.5, 0.4, 0.85, 'XBOX')
				]
			},
			{
				fromCallout: 'XBOX', x: -3.5, y: 0.4, z: -8.0, radius: 4.5,
				threats: [
					threat(-3.5, -15.5, 0.2, 1.0, 'MID DOORS'),
					threat(-13.5, -9.8, 0.25, 0.9, 'LOWER TUNNELS'),
					threat(3.2, -6.5, 2.0, 0.85, 'CATWALK'),
					threat(-2.5, 12.0, 1.6, 0.75, 'TOP MID')
				]
			},
			{
				fromCallout: 'MID DOORS', x: -3.5, y: 0.2, z: -15.5, radius: 4.5,
				threats: [
					threat(-3.5, -22.5, 0.0, 1.0, 'CT MID'),
					threat(-3.0, -6.5, 0.4, 0.95, 'XBOX'),
					threat(-3.0, 13.0, 1.6, 0.9, 'TOP MID'),
					threat(3.0, -21.5, 0.0, 0.8, 'CT SPAWN')
				]
			},
			{
				fromCallout: 'CT MID', x: -6.5, y: 0.0, z: -22.5, radius: 6.0,
				threats: [
					threat(-3.4, -15.2, 0.2, 1.0, 'MID DOORS'),
					threat(-18.5, -21.8, 0.9, 0.9, 'B DOORS'),
					threat(-18.0, -31.0, 1.4, 0.85, 'B WINDOW'),
					threat(8.0, -22.0, 0.0, 0.7, 'CT SPAWN')
				]
			},
			{
				fromCallout: 'CT SPAWN', x: 11.5, y: 0.0, z: -22.0, radius: 5.5,
				threats: [
					threat(28.0, -22.0, 2.0, 1.0, 'A CROSS'),
					threat(-3.5, -21.0, 0.0, 0.85, 'CT MID'),
					threat(12.5, -24.5, 3.0, 0.75, 'SHORT OVERPASS')
				]
			},
			{
				fromCallout: 'UPPER TUNNELS', x: -29.5, y: 1.2, z: -1.5, radius: 5.5,
				threats: [
					threat(-32.5, -16.0, 1.0, 1.0, 'B TUNNELS'),
					threat(-18.5, -8.5, 0.7, 0.85, 'TUNNEL STAIRS'),
					threat(-29.0, 10.5, 1.6, 0.75, 'OUTSIDE TUNNELS')
				]
			},
			{
				fromCallout: 'B TUNNELS', x: -32.5, y: 1.0, z: -15.5, radius: 4.5,
				threats: [
					threat(-33.5, -38.0, 1.9, 1.0, 'BACK PLAT'),
					threat(-23.5, -20.5, 1.0, 0.95, 'B CAR'),
					threat(-20.2, -31.0, 1.0, 0.9, 'B WINDOW'),
					threat(-20.0, -22.0, 1.0, 0.85, 'B DOORS'),
					threat(-25.5, -34.5, 1.0, 0.85, 'B DEFAULT')
				]
			},
			{
				fromCallout: 'B DOORS', x: -18.0, y: 0.85, z: -21.8, radius: 4.5,
				threats: [
					threat(-33.5, -38.0, 1.9, 1.0, 'BACK PLAT'),
					threat(-32.5, -16.5, 1.0, 0.95, 'B TUNNELS'),
					threat(-25.5, -33.5, 1.0, 0.9, 'B DEFAULT'),
					threat(-29.5, -17.8, 1.0, 0.85, 'B CLOSET'),
					threat(-10.0, -22.5, 0.3, 0.8, 'CT MID')
				]
			},
			{
				fromCallout: 'B WINDOW', x: -17.8, y: 1.4, z: -31.0, radius: 4.0,
				threats: [
					threat(-33.5, -38.0, 1.9, 1.0, 'BACK PLAT'),
					threat(-32.5, -16.5, 1.0, 0.95, 'B TUNNELS'),
					threat(-25.5, -33.5, 1.0, 0.9, 'B DEFAULT'),
					threat(-11.0, -24.0, 0.5, 0.85, 'CT MID')
				]
			},
			{
				fromCallout: 'LOWER TUNNELS', x: -11.5, y: 0.3, z: -9.8, radius: 4.5,
				threats: [
					threat(-3.5, -8.0, 0.4, 1.0, 'XBOX'),
					threat(3.2, -7.2, 2.0, 0.9, 'CATWALK'),
					threat(-18.5, -6.0, 1.2, 0.85, 'TUNNEL STAIRS')
				]
			}
		];

		var crossfires = {
			A: [
				{ name: 'Goose + Short', a: holds.ctA[0], b: holds.ctA[5] },
				{ name: 'A Car + A Ramp', a: holds.ctA[3], b: holds.ctA[4] },
				{ name: 'Ninja + Default', a: holds.ctA[2], b: holds.ctA[1] }
			],
			B: [
				{ name: 'Back Plat + B Car', a: holds.ctB[0], b: holds.ctB[1] },
				{ name: 'B Window + B Plat', a: holds.ctB[3], b: holds.ctB[2] },
				{ name: 'B Fence + B Default', a: holds.ctB[5], b: holds.ctB[4] }
			]
		};

		var retakeStaging = {
			A: [
				{ name: 'CT Ramp Retake', x: 18.5, y: 0.2, z: -22.0, site: 'A' },
				{ name: 'Short Retake', x: 12.5, y: 2.3, z: -13.5, site: 'A' },
				{ name: 'Long A Retake', x: 32.5, y: 1.8, z: -10.5, site: 'A' }
			],
			B: [
				{ name: 'B Doors Retake', x: -14.0, y: 0.6, z: -22.0, site: 'B' },
				{ name: 'B Window Retake', x: -13.5, y: 0.6, z: -30.8, site: 'B' },
				{ name: 'Upper Tunnels Flank', x: -32.5, y: 1.2, z: -5.5, site: 'B' }
			]
		};

		var utilityLineups = [
			{
				id: 't_xbox_smoke', team: 'T', type: 'smoke', name: 'Xbox Smoke',
				stand: pt(-3.0, 14.5, 1.6), aim: { x: -1.5, y: 4.5, z: -7.5 }, target: pt(-1.8, -7.8, 0.4),
				site: 'A', strat: 'a_short', jumpThrow: false
			},
			{
				id: 't_long_flash', team: 'T', type: 'flash', name: 'Long Corner Pop Flash',
				stand: pt(19.5, 8.8, 1.6), aim: { x: 26.0, y: 5.0, z: 2.0 }, target: { x: 26.5, y: 3.6, z: 1.5 },
				site: 'A', strat: 'a_long', jumpThrow: false
			},
			{
				id: 't_across_smoke', team: 'T', type: 'smoke', name: 'A Cross CT Smoke',
				stand: pt(32.0, -4.5, 1.65), aim: { x: 23.0, y: 5.5, z: -22.0 }, target: pt(23.5, -22.0, 1.6),
				site: 'A', strat: 'a_long', jumpThrow: false
			},
			{
				id: 't_car_molly', team: 'T', type: 'molotov', name: 'A Car Molotov',
				stand: pt(32.5, -8.5, 1.8), aim: { x: 36.5, y: 4.8, z: -20.5 }, target: pt(36.2, -20.8, 2.0),
				site: 'A', strat: 'a_long', jumpThrow: false
			},
			{
				id: 't_short_flash', team: 'T', type: 'flash', name: 'Short A Pop Flash',
				stand: pt(12.5, -15.5, 2.6), aim: { x: 20.0, y: 6.2, z: -29.0 }, target: { x: 20.5, y: 5.2, z: -29.5 },
				site: 'A', strat: 'a_short', jumpThrow: false
			},
			{
				id: 't_ct_mid_smoke', team: 'T', type: 'smoke', name: 'CT Mid Split Smoke',
				stand: pt(-3.0, -9.5, 0.4), aim: { x: -3.5, y: 3.5, z: -19.5 }, target: pt(-3.5, -19.5, 0.0),
				site: 'B', strat: 'b_split', jumpThrow: false
			},
			{
				id: 't_b_doors_smoke', team: 'T', type: 'smoke', name: 'B Doors Smoke',
				stand: pt(-32.5, -11.5, 1.1), aim: { x: -20.5, y: 4.2, z: -22.0 }, target: pt(-20.2, -22.0, 1.0),
				site: 'B', strat: 'b_rush', jumpThrow: false
			},
			{
				id: 't_b_window_smoke', team: 'T', type: 'smoke', name: 'B Window Smoke',
				stand: pt(-32.5, -13.0, 1.05), aim: { x: -19.5, y: 4.6, z: -31.0 }, target: pt(-19.5, -31.0, 1.0),
				site: 'B', strat: 'b_rush', jumpThrow: false
			},
			{
				id: 't_b_entry_flash', team: 'T', type: 'flash', name: 'B Tunnel Entry Flash',
				stand: pt(-32.5, -12.0, 1.1), aim: { x: -28.0, y: 4.2, z: -23.0 }, target: { x: -28.0, y: 3.4, z: -23.0 },
				site: 'B', strat: 'b_rush', jumpThrow: false
			},
			{
				id: 'ct_long_molly', team: 'CT', type: 'molotov', name: 'Long Doors Delay Molotov',
				stand: pt(31.5, -3.5, 1.6), aim: { x: 22.0, y: 4.2, z: 3.8 }, target: pt(21.5, 3.8, 1.6),
				site: 'A', strat: 'default_hold', jumpThrow: false
			},
			{
				id: 'ct_long_he', team: 'CT', type: 'he', name: 'Long Doors Rush HE',
				stand: pt(32.0, -4.0, 1.6), aim: { x: 21.8, y: 4.0, z: 3.5 }, target: pt(21.5, 3.8, 1.6),
				site: 'A', strat: 'default_hold', jumpThrow: false
			},
			{
				id: 'ct_b_tun_smoke', team: 'CT', type: 'smoke', name: 'B Tunnels Smoke',
				stand: pt(-25.5, -26.5, 1.0), aim: { x: -32.5, y: 3.8, z: -16.0 }, target: pt(-32.5, -16.0, 1.0),
				site: 'B', strat: 'default_hold', jumpThrow: false
			},
			{
				id: 'ct_b_tun_molly', team: 'CT', type: 'molotov', name: 'B Tunnels Stop Molotov',
				stand: pt(-26.5, -27.0, 1.0), aim: { x: -32.5, y: 3.8, z: -15.5 }, target: pt(-32.5, -15.5, 1.0),
				site: 'B', strat: 'default_hold', jumpThrow: false
			},
			{
				id: 'ct_mid_smoke', team: 'CT', type: 'smoke', name: 'Mid Doors Smoke',
				stand: pt(-5.5, -22.5, 0.0), aim: { x: -3.5, y: 2.8, z: -15.5 }, target: pt(-3.5, -15.5, 0.2),
				site: 'mid', strat: 'default_hold', jumpThrow: false
			},
			{
				id: 'ct_a_retake_flash', team: 'CT', type: 'flash', name: 'A Site Retake Flash',
				stand: pt(20.5, -22.0, 0.7), aim: { x: 26.5, y: 6.5, z: -31.5 }, target: { x: 26.5, y: 5.5, z: -31.5 },
				site: 'A', strat: 'retake_a', jumpThrow: false
			},
			{
				id: 'ct_b_retake_flash', team: 'CT', type: 'flash', name: 'B Window Retake Flash',
				stand: pt(-13.5, -30.5, 0.6), aim: { x: -24.5, y: 4.5, z: -31.5 }, target: { x: -24.5, y: 3.6, z: -31.5 },
				site: 'B', strat: 'retake_b', jumpThrow: false
			}
		];

		var chokes = [
			{ id: 'long_doors', name: 'LONG DOORS', x: 20.5, y: 1.6, z: 4.2, radius: 3.2, site: 'A' },
			{ id: 'a_cross', name: 'A CROSS', x: 28.5, y: 2.0, z: -22.0, radius: 4.0, site: 'A' },
			{ id: 'a_ramp', name: 'A RAMP', x: 32.0, y: 2.5, z: -29.2, radius: 3.5, site: 'A' },
			{ id: 'short_stairs', name: 'SHORT STAIRS', x: 12.5, y: 2.5, z: -15.0, radius: 3.0, site: 'A' },
			{ id: 'xbox', name: 'XBOX', x: -2.0, y: 0.4, z: -7.5, radius: 3.5, site: 'mid' },
			{ id: 'mid_doors', name: 'MID DOORS', x: -3.5, y: 0.2, z: -15.2, radius: 3.2, site: 'mid' },
			{ id: 'lower_tunnels', name: 'LOWER TUNNELS', x: -11.5, y: 0.3, z: -9.8, radius: 3.0, site: 'mid' },
			{ id: 'b_tunnels', name: 'B TUNNELS', x: -32.5, y: 1.0, z: -16.0, radius: 3.2, site: 'B' },
			{ id: 'b_doors', name: 'B DOORS', x: -18.0, y: 0.85, z: -21.8, radius: 3.0, site: 'B' },
			{ id: 'b_window', name: 'B WINDOW', x: -17.8, y: 1.4, z: -31.0, radius: 2.6, site: 'B' }
		];

		return {
			routes: routes,
			holds: holds,
			preAimAngles: preAimAngles,
			preaimAngles: preAimAngles,
			crossfires: crossfires,
			retakeStaging: retakeStaging,
			utilityLineups: utilityLineups,
			chokes: chokes
		};
	}

	/* ======================================================================
	   procedural geometry helpers (box batching + sloped floor/ramp batching)
	   ====================================================================== */
	function scaleBoxUV(geo, w, h, d, unit) {
		unit = unit || 2;
		var uv = geo.attributes.uv;
		var reps = [
			[d / unit, h / unit], [d / unit, h / unit],
			[w / unit, d / unit], [w / unit, d / unit],
			[w / unit, h / unit], [w / unit, h / unit]
		];
		for (var f = 0; f < 6; f++) {
			for (var i = 0; i < 4; i++) {
				var idx = f * 4 + i;
				if (idx >= uv.count) continue;
				uv.setXY(idx, uv.getX(idx) * reps[f][0], uv.getY(idx) * reps[f][1]);
			}
		}
		uv.needsUpdate = true;
		return geo;
	}

	function boxGeo(w, h, d, unit) {
		return scaleBoxUV(new THREE.BoxGeometry(w, h, d), w, h, d, unit);
	}

	function randSeed(seed) {
		var x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
		return x - Math.floor(x);
	}

	/* ======================================================================
	   main map builder: createMap(scene, tex, renderer, helpers)
	   ====================================================================== */
	function createMap(scene, tex, renderer) {
		var world = {
			bounds: BOUNDS,
			mapName: MAP_NAME,
			colliders: [],
			meshes: [],
			deco: [],
			ground: null,
			areas: [],
			zones: ZONES,
			callouts: CALLOUT_LIST.slice(),
			sites: [SITE_A, SITE_B],
			spawns: {
				ct: SPAWNS.ct.map(function (s) { return { x: s.x, y: s.y, z: s.z, yaw: s.yaw }; }),
				t: SPAWNS.t.map(function (s) { return { x: s.x, y: s.y, z: s.z, yaw: s.yaw }; })
			},
			spawn: SPAWNS.ct[0],
			plantSpots: { A: SITE_A.plantSpots, B: SITE_B.plantSpots },
			practiceSpawn: PRACTICE_SPAWN,
			practiceTargets: PRACTICE_TARGETS,
			chickenSpawns: CHICKEN_SPAWNS,
			getSurfacesAt: getSurfacesAt,
			getFloorY: getFloorY,
			walkableAt: walkableAt,
			getCallout: getCallout,
			calloutAt: getCallout,
			grid: null,
			radar: null,
			navGraph: null,
			tactical: null,
			routes: null,
			holds: null,
			lights: null,
			sky: null,
			dust: null,
			materials: null
		};

		/* ---- build 1 m walkability + height grid for radar, boundary walls & nav ---- */
		var GS = BOUNDS * 2;
		var cells = new Uint8Array(GS * GS);
		var heights = new Float32Array(GS * GS);
		var gx, gz;
		for (gz = 0; gz < GS; gz++) {
			var wz = -BOUNDS + gz + 0.5;
			for (gx = 0; gx < GS; gx++) {
				var wx = -BOUNDS + gx + 0.5;
				var surfs = getSurfacesAt(wx, wz);
				var idx = gz * GS + gx;
				if (surfs.length) {
					cells[idx] = 1;
					/* base ground height (layer 0 preferred) */
					heights[idx] = surfs[0].y;
				} else {
					cells[idx] = 0;
					heights[idx] = -99;
				}
			}
		}
		world.grid = { min: -BOUNDS, size: GS, cell: 1, cells: cells, heights: heights };

		function gridCell(ix, iz) {
			if (ix < 0 || iz < 0 || ix >= GS || iz >= GS) return 0;
			return cells[iz * GS + ix];
		}
		function gridHeight(ix, iz) {
			if (ix < 0 || iz < 0 || ix >= GS || iz >= GS) return -99;
			return heights[iz * GS + ix];
		}

		for (var zi = 0; zi < ZONES.length; zi++) {
			var zz = ZONES[zi];
			world.areas.push({ id: zz.id, name: zz.callout, x0: zz.x0, x1: zz.x1, z0: zz.z0, z1: zz.z1, y0: zz.y0, y1: zz.y1, layer: zz.layer });
		}

		/* ---- materials (Moroccan sandstone, dark tunnel stone, wood, blue metal) ---- */
		var stoneFloorTex = tex.brickDark ? tex.brickDark.clone() : null;
		if (stoneFloorTex) { stoneFloorTex.needsUpdate = true; }
		var mats = {
			sand: new THREE.MeshStandardMaterial({ map: tex.sand, color: 0xe6d4b3, roughness: 0.96, metalness: 0 }),
			stone: new THREE.MeshStandardMaterial({ map: stoneFloorTex || tex.sand, color: 0xb5a68e, roughness: 0.93, metalness: 0.02 }),
			concrete: new THREE.MeshStandardMaterial({ map: tex.sand, color: 0xc2b69f, roughness: 0.92, metalness: 0.02 }),
			brick: new THREE.MeshStandardMaterial({ map: tex.brick, color: 0xf4e4c7, roughness: 0.93, metalness: 0 }),
			brickWarm: new THREE.MeshStandardMaterial({ map: tex.brick, color: 0xdfb98e, roughness: 0.94, metalness: 0 }),
			brickDark: new THREE.MeshStandardMaterial({ map: tex.brickDark, color: 0xbca686, roughness: 0.94, metalness: 0 }),
			tunnelWall: new THREE.MeshStandardMaterial({ map: tex.brickDark, color: 0xb09c80, roughness: 0.95, metalness: 0 }),
			crate: new THREE.MeshStandardMaterial({ map: tex.crate, color: 0xffffff, roughness: 0.82, metalness: 0.02 }),
			plywood: new THREE.MeshStandardMaterial({ map: tex.plywood, color: 0xb58a5b, roughness: 0.86, metalness: 0.02 }),
			doorWood: new THREE.MeshStandardMaterial({ map: tex.plywood, color: 0x9c7046, roughness: 0.86, metalness: 0.04 }),
			gold: new THREE.MeshStandardMaterial({ color: 0xd7a24a, roughness: 0.56, metalness: 0.28 }),
			lampGlow: new THREE.MeshBasicMaterial({ color: 0xffd78a }),
			container: new THREE.MeshStandardMaterial({ map: tex.container, color: 0x5896b8, roughness: 0.58, metalness: 0.16 }),
			containerDark: new THREE.MeshStandardMaterial({ map: tex.container, color: 0x527564, roughness: 0.65, metalness: 0.14 }),
			containerRust: new THREE.MeshStandardMaterial({ map: tex.containerRust, color: 0xb06a4a, roughness: 0.66, metalness: 0.14 }),
			carBody: new THREE.MeshStandardMaterial({ color: 0x7d8f8d, roughness: 0.52, metalness: 0.18 }),
			carTaxi: new THREE.MeshStandardMaterial({ color: 0xd4a640, roughness: 0.56, metalness: 0.14 }),
			metal: new THREE.MeshStandardMaterial({ map: tex.metal, color: 0xd8dce0, roughness: 0.58, metalness: 0.18 }),
			niche: new THREE.MeshStandardMaterial({ color: 0x354d5c, roughness: 0.72, metalness: 0.08 }),
			barrel: new THREE.MeshStandardMaterial({ map: tex.barrel, color: 0xe6d6c2, roughness: 0.64, metalness: 0.14 }),
			sandbag: new THREE.MeshStandardMaterial({ color: 0xa8916b, roughness: 1, metalness: 0 }),
			wood: new THREE.MeshStandardMaterial({ color: 0x7f5b36, roughness: 0.9, metalness: 0 }),
			woodDark: new THREE.MeshStandardMaterial({ color: 0x5e4126, roughness: 0.92, metalness: 0 }),
			trim: new THREE.MeshStandardMaterial({ color: 0xb4a48c, roughness: 0.92, metalness: 0 }),
			roof: new THREE.MeshStandardMaterial({ color: 0x99866c, roughness: 0.96, metalness: 0 }),
			dark: new THREE.MeshStandardMaterial({ color: 0x3b3e42, roughness: 0.82, metalness: 0.08 })
		};

		/* ---- underlying desert floor far below the map (visual backdrop only) ---- */
		var bgTex = tex.sand.clone();
		bgTex.needsUpdate = true;
		bgTex.repeat.set(30, 30);
		var ground = new THREE.Mesh(
			new THREE.PlaneGeometry(240, 240, 1, 1),
			new THREE.MeshStandardMaterial({ map: bgTex, color: 0xcab08a, roughness: 1, metalness: 0 })
		);
		ground.rotation.x = -Math.PI / 2;
		ground.position.y = -2.4;
		ground.receiveShadow = true;
		scene.add(ground);
		world.ground = ground;

		/* ---- collider + static geometry batchers ---- */
		function addCollider(x, z, w, d, y0, y1, opts) {
			opts = opts || {};
			var rotY = opts.rotY || 0;
			var hw = w / 2, hd = d / 2;
			if (rotY) {
				var c = Math.abs(Math.cos(rotY)), s = Math.abs(Math.sin(rotY));
				hw = (w * c + d * s) / 2;
				hd = (w * s + d * c) / 2;
			}
			var col = {
				minX: x - hw, maxX: x + hw,
				minZ: z - hd, maxZ: z + hd,
				minY: y0, maxY: y1,
				material: opts.material || 'stone'
			};
			if (opts.wallbang) {
				col.wallbang = true;
				col.penThickness = opts.penThickness || Math.min(w, d);
				col.penFactor = opts.penFactor != null ? opts.penFactor : 0.62;
			}
			if (opts.climbable) col.climbable = true;
			if (opts.tag) col.tag = opts.tag;
			world.colliders.push(col);
			return col;
		}

		var boxBatch = {};
		function addBox(w, h, d, x, z, mat, opts) {
			opts = opts || {};
			var collide = opts.collide !== false;
			var raycast = opts.raycast != null ? opts.raycast : collide;
			var key = mat.uuid + (raycast ? '_r' : '_d');
			var batch = boxBatch[key];
			if (!batch) batch = boxBatch[key] = { mat: mat, raycast: raycast, castShadow: raycast, items: [] };
			var y = opts.y != null ? opts.y : 0;
			batch.items.push({ w: w, h: h, d: d, x: x, z: z, y: y, rotY: opts.rotY || 0, unit: opts.unit || 2.2 });
			if (collide) addCollider(x, z, w, d, y, y + h, opts);
			return null;
		}

		function mergeBoxBatches() {
			Object.keys(boxBatch).forEach(function (key) {
				var batch = boxBatch[key];
				if (!batch.items.length) return;
				var positions = [], normals = [], uvs = [], indices = [];
				var vertOffset = 0;
				for (var i = 0; i < batch.items.length; i++) {
					var it = batch.items[i];
					var geo = boxGeo(it.w, it.h, it.d, it.unit);
					var mtx = new THREE.Matrix4().makeRotationY(it.rotY || 0);
					mtx.setPosition(it.x, it.y + it.h / 2, it.z);
					geo.applyMatrix4(mtx);
					var pa = geo.attributes.position.array;
					var na = geo.attributes.normal.array;
					var ua = geo.attributes.uv.array;
					var ia = geo.index.array;
					for (var p = 0; p < pa.length; p++) positions.push(pa[p]);
					for (var n = 0; n < na.length; n++) normals.push(na[n]);
					for (var u = 0; u < ua.length; u++) uvs.push(ua[u]);
					for (var k = 0; k < ia.length; k++) indices.push(ia[k] + vertOffset);
					vertOffset += pa.length / 3;
					geo.dispose();
				}
				var merged = new THREE.BufferGeometry();
				merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
				merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
				merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
				merged.setIndex(indices);
				merged.computeBoundingBox();
				merged.computeBoundingSphere();
				var mesh = new THREE.Mesh(merged, batch.mat);
				mesh.castShadow = batch.castShadow;
				mesh.receiveShadow = true;
				mesh.frustumCulled = false;
				scene.add(mesh);
				if (batch.raycast) world.meshes.push(mesh);
				else world.deco.push(mesh);
			});
			boxBatch = {};
		}

		/* ---- sloped / multi-level floor mesh builder (merged per floor material) ---- */
		var floorBatches = {};
		function pushQuad(batch, p0, p1, p2, p3, u0, v0, u1, v1) {
			/* normal via cross product (p1-p0) x (p2-p0) */
			var ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
			var bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
			var nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
			var nl = Math.hypot(nx, ny, nz) || 1;
			nx /= nl; ny /= nl; nz /= nl;
			var base = batch.pos.length / 3;
			batch.pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2]);
			batch.nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
			batch.uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
			batch.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
		}

		function pushSkirtQuad(batch, p0, p1, p2, p3, uSpan, h0, h1) {
			/* Outward-facing vertical wall/skirt quad: p0->p1 along bottom, p2 above p1, p3 above p0.
			   CCW normal = (p1-p0) x (p2-p0) points strictly OUTWARD from the slab. */
			var ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
			var bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
			var nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
			var nl = Math.hypot(nx, ny, nz) || 1;
			nx /= nl; ny /= nl; nz /= nl;
			var vScale = 0.36;
			var base = batch.pos.length / 3;
			batch.pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2]);
			batch.nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
			batch.uv.push(0, 0, uSpan, 0, uSpan, Math.max(0.05, h1) * vScale, 0, Math.max(0.05, h0) * vScale);
			batch.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
		}

		function getFloorBatch(mat) {
			var b = floorBatches[mat.uuid];
			if (!b) b = floorBatches[mat.uuid] = { mat: mat, pos: [], nor: [], uv: [], idx: [] };
			return b;
		}

		function buildWalkableFloors() {
			var tileScale = 0.25;
			for (var i = 0; i < ZONES.length; i++) {
				var zn = ZONES[i];
				var mat = zn.mat === 'stone' ? mats.stone : zn.mat === 'concrete' ? mats.concrete : mats.sand;
				var fb = getFloorBatch(mat);
				var x0 = zn.x0, x1 = zn.x1, z0 = zn.z0, z1 = zn.z1;
				var y00 = zoneHeightAt(zn, x0, z0);
				var y10 = zoneHeightAt(zn, x1, z0);
				var y11 = zoneHeightAt(zn, x1, z1);
				var y01 = zoneHeightAt(zn, x0, z1);

				/* top walkable surface (CCW looking from +Y -> normal +Y) */
				pushQuad(
					fb,
					[x0, y00, z0], [x0, y01, z1], [x1, y11, z1], [x1, y10, z0],
					x0 * tileScale, z0 * tileScale, x1 * tileScale, z1 * tileScale
				);

				/* side skirts down to foundation (or closed slab for Short Overpass) */
				var skirtMat = mats.brickDark;
				var sb = getFloorBatch(skirtMat);
				if (zn.layer === 1) {
					var thick = 0.35;
					/* bridge underside (faces -Y) */
					pushQuad(
						sb,
						[x0, y00 - thick, z0], [x1, y10 - thick, z0], [x1, y11 - thick, z1], [x0, y01 - thick, z1],
						x0 * 0.25, z0 * 0.25, x1 * 0.25, z1 * 0.25
					);
					/* all 4 bridge fascia faces (outward normals) */
					pushSkirtQuad(sb, [x1, y10 - thick, z0], [x0, y00 - thick, z0], [x0, y00, z0], [x1, y10, z0], (x1 - x0) * 0.3, thick, thick);
					pushSkirtQuad(sb, [x0, y01 - thick, z1], [x1, y11 - thick, z1], [x1, y11, z1], [x0, y01, z1], (x1 - x0) * 0.3, thick, thick);
					pushSkirtQuad(sb, [x0, y00 - thick, z0], [x0, y01 - thick, z1], [x0, y01, z1], [x0, y00, z0], (z1 - z0) * 0.3, thick, thick);
					pushSkirtQuad(sb, [x1, y11 - thick, z1], [x1, y10 - thick, z0], [x1, y10, z0], [x1, y11, z1], (z1 - z0) * 0.3, thick, thick);
				} else {
					var bot = -2.6;
					/* North (-Z), South (+Z), West (-X), East (+X) — verified outward CCW winding! */
					pushSkirtQuad(sb, [x1, bot, z0], [x0, bot, z0], [x0, y00, z0], [x1, y10, z0], (x1 - x0) * 0.32, y10 - bot, y00 - bot);
					pushSkirtQuad(sb, [x0, bot, z1], [x1, bot, z1], [x1, y11, z1], [x0, y01, z1], (x1 - x0) * 0.32, y01 - bot, y11 - bot);
					pushSkirtQuad(sb, [x0, bot, z0], [x0, bot, z1], [x0, y01, z1], [x0, y00, z0], (z1 - z0) * 0.32, y00 - bot, y01 - bot);
					pushSkirtQuad(sb, [x1, bot, z1], [x1, bot, z0], [x1, y10, z0], [x1, y11, z1], (z1 - z0) * 0.32, y11 - bot, y10 - bot);
				}

				/* visual stair risers for stair zones (non-colliding so movement stays smooth) */
				if (zn.isStair) {
					var steps = Math.max(4, Math.round(Math.abs(zn.y1 - zn.y0) / 0.16));
					for (var s = 0; s < steps; s++) {
						var t0 = s / steps, t1 = (s + 1) / steps;
						var sy = zn.y0 + (zn.y1 - zn.y0) * ((t0 + t1) * 0.5);
						if (zn.axis === 'z') {
							var sz = zn.z0 + (zn.z1 - zn.z0) * ((t0 + t1) * 0.5);
							var sd = (zn.z1 - zn.z0) / steps;
							addBox(zn.x1 - zn.x0 - 0.06, 0.14, sd, (zn.x0 + zn.x1) / 2, sz, mats.trim, { y: sy - 0.12, collide: false, raycast: false, unit: 1.8 });
						} else if (zn.axis === 'x') {
							var sx = zn.x0 + (zn.x1 - zn.x0) * ((t0 + t1) * 0.5);
							var sw = (zn.x1 - zn.x0) / steps;
							addBox(sw, 0.14, zn.z1 - zn.z0 - 0.06, sx, (zn.z0 + zn.z1) / 2, mats.trim, { y: sy - 0.12, collide: false, raycast: false, unit: 1.8 });
						}
					}
				}

				/* roofed tunnels & Long Doors interior ceilings */
				if (zn.roofY != null) {
					var rw = zn.x1 - zn.x0 + 0.6;
					var rd = zn.z1 - zn.z0 + 0.6;
					var rcx = (zn.x0 + zn.x1) / 2;
					var rcz = (zn.z0 + zn.z1) / 2;
					addBox(rw, 0.7, rd, rcx, rcz, mats.tunnelWall, { y: zn.roofY, collide: true, material: 'stone', tag: 'roof', unit: 2.8 });
					/* vaulted stone ceiling ribs */
					if (rd >= rw) {
						for (var rz = zn.z0 + 1.8; rz < zn.z1 - 1.2; rz += 3.6) {
							addBox(rw - 0.4, 0.35, 0.55, rcx, rz, mats.brickDark, { y: zn.roofY - 0.32, collide: false, unit: 2.0 });
						}
					} else {
						for (var rx = zn.x0 + 1.8; rx < zn.x1 - 1.2; rx += 3.6) {
							addBox(0.55, 0.35, rd - 0.4, rx, rcz, mats.brickDark, { y: zn.roofY - 0.32, collide: false, unit: 2.0 });
						}
					}
				}
			}

			Object.keys(floorBatches).forEach(function (key) {
				var b = floorBatches[key];
				if (!b.pos.length) return;
				var g = new THREE.BufferGeometry();
				g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
				g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
				g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
				g.setIndex(b.idx);
				g.computeBoundingBox();
				g.computeBoundingSphere();
				var m = new THREE.Mesh(g, b.mat);
				m.receiveShadow = true;
				m.castShadow = false;
				m.frustumCulled = false;
				scene.add(m);
				world.meshes.push(m);
			});
			floorBatches = {};
		}
		buildWalkableFloors();

		/* ---- Short Overpass bridge collider + parapets + CT Spawn underpass arch ---- */
		addCollider(12.5, -22.0, 5.0, 8.0, 2.65, 2.94, { material: 'stone', tag: 'overpass_deck' });
		/* West bridge parapet wall (starts at y=2.65 so CT Spawn below is 100% open!) */
		addBox(0.32, 1.45, 8.0, 10.16, -22.0, mats.brickWarm, { y: 2.65, material: 'stone', tag: 'short_parapet' });
		addBox(0.46, 0.14, 8.1, 10.16, -22.0, mats.trim, { y: 4.1, collide: false });
		/* East bridge parapet (south half solid, north half low rail for Elevator drop/peek) */
		addBox(0.32, 1.45, 3.6, 14.84, -19.8, mats.brickWarm, { y: 2.65, material: 'stone', tag: 'short_parapet' });
		addBox(0.32, 0.72, 4.4, 14.84, -23.8, mats.brickWarm, { y: 2.65, material: 'stone', tag: 'short_rail' });
		/* CT Spawn archway pillars supporting the Short Overpass (solid & wall-flush so CT lane stays 7m wide) */
		addBox(0.52, 2.75, 0.52, 10.22, -25.74, mats.brickDark, { y: 0, material: 'stone', tag: 'overpass_pillar' });
		addBox(0.52, 2.75, 0.52, 10.22, -18.26, mats.brickDark, { y: 0, material: 'stone', tag: 'overpass_pillar' });
		addBox(0.52, 2.75, 0.52, 14.78, -25.74, mats.brickDark, { y: 0, material: 'stone', tag: 'overpass_pillar' });
		addBox(0.52, 2.75, 0.52, 14.78, -18.26, mats.brickDark, { y: 0, material: 'stone', tag: 'overpass_pillar' });

		/* ---- Automatic perimeter walls + retaining walls on vertical drops ---- */
		function wallRunX(x0, x1, z, outward, baseY, minRunY, dark, extLeft, extRight) {
			var len = x1 - x0;
			if (len < 0.05) return;
			var wx0 = x0 - (extLeft ? 0.76 : 0.02);
			var wx1 = x1 + (extRight ? 0.76 : 0.02);
			var wLen = wx1 - wx0;
			var h = 5.15 + ((Math.abs(Math.round(x0 * 3 + z * 5)) % 3) * 0.35);
			var yMin = -2.6;
			var totalH = (baseY + h) - yMin;
			var cx = (wx0 + wx1) / 2;
			var visCx = (x0 + x1) / 2;
			var cz = z + outward * 0.38;
			var isTunnel = (visCx < -14 && cz > -16 && cz < 10) || (visCx > 15 && visCx < 24 && cz > 3 && cz < 13);
			var mat = isTunnel ? mats.tunnelWall : (dark ? mats.brickDark : ((Math.abs(Math.round(z)) % 2) ? mats.brick : mats.brickWarm));
			addBox(wLen, totalH, 0.76, cx, cz, mat, { y: yMin, unit: 2.5, material: 'stone', tag: 'wall' });
			/* Parapet cornice clamped cleanly to wall length (no overhanging tips) */
			addBox(wLen, 0.28, 0.94, cx, cz, mats.trim, { y: baseY + h - 0.14, collide: false, unit: 2.6 });
			if (Math.abs(baseY - minRunY) < 0.3) {
				addBox(len, 0.52, 0.92, visCx, cz, mats.brickDark, { y: minRunY, collide: false, unit: 2.4 });
			}
			/* Pilasters terminate cleanly underneath parapet cornice (never poking above trim) */
			var pilasters = [];
			if (len > 9) {
				for (var px = x0 + 4.2; px <= x1 - 4.2; px += 8.0) {
					pilasters.push(px);
					addBox(0.72, totalH - 0.14, 0.92, px, cz, mats.brickDark, { y: yMin, collide: false, unit: 2.4 });
				}
			}
			/* Decorative windows: placed clear of pilasters & corners, proud dark pane + 4-sided stone frame */
			if (!isTunnel && len > 5.5) {
				var winStep = pilasters.length ? 8.0 : 7.6;
				var winStart = pilasters.length ? (x0 + 8.2) : (x0 + 3.0);
				if (pilasters.length && (x0 + 2.2) <= (pilasters[0] - 1.9)) winStart = x0 + 2.1;
				for (var nx = winStart; nx <= x1 - 2.2; nx += winStep) {
					var nearP = false;
					for (var pi = 0; pi < pilasters.length; pi++) {
						if (Math.abs(nx - pilasters[pi]) < 1.65) { nearP = true; break; }
					}
					if (nearP) continue;
					/* Solid recessed-look window pane proudly in front of wall face */
					addBox(1.16, 1.66, 0.10, nx, z - outward * 0.05, mats.niche, { y: baseY + 1.50, collide: false, unit: 1.4 });
					/* 4-sided sandstone window frame (sill, lintel, left & right jambs) */
					addBox(1.48, 0.13, 0.18, nx, z - outward * 0.07, mats.trim, { y: baseY + 1.38, collide: false, unit: 1.4 });
					addBox(1.48, 0.15, 0.18, nx, z - outward * 0.07, mats.trim, { y: baseY + 3.16, collide: false, unit: 1.4 });
					addBox(0.14, 1.66, 0.16, nx - 0.65, z - outward * 0.06, mats.trim, { y: baseY + 1.50, collide: false, unit: 1.4 });
					addBox(0.14, 1.66, 0.16, nx + 0.65, z - outward * 0.06, mats.trim, { y: baseY + 1.50, collide: false, unit: 1.4 });
				}
			}
		}

		function wallRunZ(x, z0, z1, outward, baseY, minRunY, dark) {
			var len = z1 - z0;
			if (len < 0.05) return;
			var wz0 = z0 - 0.02;
			var wz1 = z1 + 0.02;
			var wLen = wz1 - wz0;
			var h = 5.15 + ((Math.abs(Math.round(z0 * 3 + x * 5)) % 3) * 0.35);
			var yMin = -2.6;
			var totalH = (baseY + h) - yMin;
			var cz = (wz0 + wz1) / 2;
			var visCz = (z0 + z1) / 2;
			var cx = x + outward * 0.38;
			var isTunnel = (cx < -14 && visCz > -16 && visCz < 10) || (cx > 15 && cx < 24 && visCz > 3 && visCz < 13);
			var mat = isTunnel ? mats.tunnelWall : (dark ? mats.brickDark : ((Math.abs(Math.round(x)) % 2) ? mats.brick : mats.brickWarm));
			addBox(0.76, totalH, wLen, cx, cz, mat, { y: yMin, unit: 2.5, material: 'stone', tag: 'wall' });
			/* Parapet cornice clamped cleanly to wall length (no overhanging tips) */
			addBox(0.94, 0.28, wLen, cx, cz, mats.trim, { y: baseY + h - 0.135, collide: false, unit: 2.6 });
			if (Math.abs(baseY - minRunY) < 0.3) {
				addBox(0.92, 0.52, len, cx, visCz, mats.brickDark, { y: minRunY, collide: false, unit: 2.4 });
			}
			/* Pilasters terminate cleanly underneath parapet cornice */
			var pilasters = [];
			if (len > 9) {
				for (var pz = z0 + 4.2; pz <= z1 - 4.2; pz += 8.0) {
					pilasters.push(pz);
					addBox(0.92, totalH - 0.14, 0.72, cx, pz, mats.brickDark, { y: yMin, collide: false, unit: 2.4 });
				}
			}
			/* Decorative windows: clear of pilasters & corners, proud dark pane + 4-sided stone frame */
			if (!isTunnel && len > 5.5) {
				var winStep = pilasters.length ? 8.0 : 7.6;
				var winStart = pilasters.length ? (z0 + 8.2) : (z0 + 3.0);
				if (pilasters.length && (z0 + 2.2) <= (pilasters[0] - 1.9)) winStart = z0 + 2.1;
				for (var nz = winStart; nz <= z1 - 2.2; nz += winStep) {
					var nearP = false;
					for (var pi = 0; pi < pilasters.length; pi++) {
						if (Math.abs(nz - pilasters[pi]) < 1.65) { nearP = true; break; }
					}
					if (nearP) continue;
					addBox(0.10, 1.66, 1.16, x - outward * 0.05, nz, mats.niche, { y: baseY + 1.50, collide: false, unit: 1.4 });
					addBox(0.18, 0.13, 1.48, x - outward * 0.07, nz, mats.trim, { y: baseY + 1.38, collide: false, unit: 1.4 });
					addBox(0.18, 0.15, 1.48, x - outward * 0.07, nz, mats.trim, { y: baseY + 3.16, collide: false, unit: 1.4 });
					addBox(0.16, 1.66, 0.14, x - outward * 0.06, nz - 0.65, mats.trim, { y: baseY + 1.50, collide: false, unit: 1.4 });
					addBox(0.16, 1.66, 0.14, x - outward * 0.06, nz + 0.65, mats.trim, { y: baseY + 1.50, collide: false, unit: 1.4 });
				}
			}
		}

		function buildPerimeterAndRetainingWalls() {
			var z, x, run, maxY, minY;
			/* North & South boundary walls */
			for (z = 0; z < GS; z++) {
				var wz = -BOUNDS + z;
				run = null; maxY = -99; minY = 99;
				for (x = 0; x < GS; x++) {
					var w = gridCell(x, z), n = gridCell(x, z - 1);
					if (w && !n) {
						var gh = gridHeight(x, z);
						if (run === null) { run = x; maxY = gh; minY = gh; }
						else { maxY = Math.max(maxY, gh); minY = Math.min(minY, gh); }
					} else if (run !== null) {
						var extL = !gridCell(run - 1, z) && !gridCell(run - 1, z - 1);
						var extR = !gridCell(x, z) && !gridCell(x, z - 1);
						wallRunX(-BOUNDS + run, -BOUNDS + x, wz, -1, maxY, minY, (run + z) % 3 === 0, extL, extR);
						run = null;
					}
				}
				if (run !== null) wallRunX(-BOUNDS + run, BOUNDS, wz, -1, maxY, minY, (run + z) % 3 === 0, !gridCell(run - 1, z) && !gridCell(run - 1, z - 1), true);

				run = null; maxY = -99; minY = 99;
				for (x = 0; x < GS; x++) {
					var w2 = gridCell(x, z), s2 = gridCell(x, z + 1);
					if (w2 && !s2) {
						var gh2 = gridHeight(x, z);
						if (run === null) { run = x; maxY = gh2; minY = gh2; }
						else { maxY = Math.max(maxY, gh2); minY = Math.min(minY, gh2); }
					} else if (run !== null) {
						var extL2 = !gridCell(run - 1, z) && !gridCell(run - 1, z + 1);
						var extR2 = !gridCell(x, z) && !gridCell(x, z + 1);
						wallRunX(-BOUNDS + run, -BOUNDS + x, wz + 1, 1, maxY, minY, (run + z) % 4 === 0, extL2, extR2);
						run = null;
					}
				}
				if (run !== null) wallRunX(-BOUNDS + run, BOUNDS, wz + 1, 1, maxY, minY, (run + z) % 4 === 0, !gridCell(run - 1, z) && !gridCell(run - 1, z + 1), true);
			}

			/* West & East boundary walls */
			for (x = 0; x < GS; x++) {
				var wx = -BOUNDS + x;
				run = null; maxY = -99; minY = 99;
				for (z = 0; z < GS; z++) {
					var w3 = gridCell(x, z), ww = gridCell(x - 1, z);
					if (w3 && !ww) {
						var gh3 = gridHeight(x, z);
						if (run === null) { run = z; maxY = gh3; minY = gh3; }
						else { maxY = Math.max(maxY, gh3); minY = Math.min(minY, gh3); }
					} else if (run !== null) {
						var extT = !gridCell(x, run - 1) && !gridCell(x - 1, run - 1);
						var extB = !gridCell(x, z) && !gridCell(x - 1, z);
						wallRunZ(wx, -BOUNDS + run, -BOUNDS + z, -1, maxY, minY, (x + run) % 3 === 0, extT, extB);
						run = null;
					}
				}
				if (run !== null) wallRunZ(wx, -BOUNDS + run, BOUNDS, -1, maxY, minY, (x + run) % 3 === 0, !gridCell(x, run - 1) && !gridCell(x - 1, run - 1), true);

				run = null; maxY = -99; minY = 99;
				for (z = 0; z < GS; z++) {
					var w4 = gridCell(x, z), ee = gridCell(x + 1, z);
					if (w4 && !ee) {
						var gh4 = gridHeight(x, z);
						if (run === null) { run = z; maxY = gh4; minY = gh4; }
						else { maxY = Math.max(maxY, gh4); minY = Math.min(minY, gh4); }
					} else if (run !== null) {
						var extT2 = !gridCell(x, run - 1) && !gridCell(x + 1, run - 1);
						var extB2 = !gridCell(x, z) && !gridCell(x + 1, z);
						wallRunZ(wx + 1, -BOUNDS + run, -BOUNDS + z, 1, maxY, minY, (x + run) % 4 === 0, extT2, extB2);
						run = null;
					}
				}
				if (run !== null) wallRunZ(wx + 1, -BOUNDS + run, BOUNDS, 1, maxY, minY, (x + run) % 4 === 0, !gridCell(x, run - 1) && !gridCell(x + 1, run - 1), true);
			}

			/* Automatic retaining wall colliders on sheer elevation cliffs (> 0.65m).
			   Placed slightly inside the upper terrace edge with maxY = yHigh - 0.06
			   so upper-level actors never self-collide, while lower-level actors
			   cannot phase underneath terraces. */
			for (z = 0; z < GS; z++) {
				for (x = 0; x < GS; x++) {
					if (!gridCell(x, z)) continue;
					var yA = gridHeight(x, z);
					var cx = -BOUNDS + x + 0.5;
					var cz = -BOUNDS + z + 0.5;
					/* check east neighbor */
					if (gridCell(x + 1, z)) {
						var yE = gridHeight(x + 1, z);
						if (Math.abs(yA - yE) > 0.68) {
							var hiE = Math.max(yA, yE), loE = Math.min(yA, yE);
							var sideE = yA > yE ? -0.11 : 0.11;
							addCollider(cx + 0.5 + sideE, cz, 0.22, 1.0, loE - 0.2, hiE - 0.06, { material: 'stone', tag: 'ledge_wall' });
						}
					}
					/* check south neighbor */
					if (gridCell(x, z + 1)) {
						var yS = gridHeight(x, z + 1);
						if (Math.abs(yA - yS) > 0.68) {
							var hiS = Math.max(yA, yS), loS = Math.min(yA, yS);
							var sideS = yA > yS ? -0.11 : 0.11;
							addCollider(cx, cz + 0.5 + sideS, 1.0, 0.22, loS - 0.2, hiS - 0.06, { material: 'stone', tag: 'ledge_wall' });
						}
					}
				}
			}
		}
		buildPerimeterAndRetainingWalls();

		/* ---- Solid interior building blocks (strictly outside walkable zones, grounded to y=-2.6) ---- */
		function buildInteriorBuildings() {
			var blocks = [
				/* Central courtyard blocks between Suicide & Outside Long / T Spawn */
				{ x: 4.0, z: 20.0, w: 7.2, d: 5.2, topY: 9.4 },
				{ x: 4.0, z: 30.0, w: 7.2, d: 5.2, topY: 8.8 },
				/* Block between Mid Doors & Short Stairs (caps hollow wall ring south of CT Spawn) */
				{ x: 5.0, z: -15.0, w: 9.2, d: 5.2, topY: 8.6 },
				/* Wall cap between B Doors & B Window (prevents hollow top gap) */
				{ x: -17.5, z: -27.0, w: 2.2, d: 5.2, topY: 7.2 },
				/* Blocks between Tunnels & Mid (West Mid buildings — zero overlap with Tunnel Stairs) */
				{ x: -13.0, z: 4.5, w: 13.0, d: 10.0, topY: 9.8 },
				{ x: -11.5, z: -4.1, w: 8.2, d: 7.0, topY: 9.2 },
				/* Block between Outside Tunnels & Suicide */
				{ x: -13.5, z: 24.5, w: 11.5, d: 13.0, topY: 10.0 },
				/* Block between Catwalk/Short & Long A */
				{ x: 21.5, z: -10.5, w: 11.8, d: 13.5, topY: 10.8 },
				/* Block between Catwalk & Outside Long */
				{ x: 11.5, z: 3.5, w: 8.2, d: 11.5, topY: 9.6 },
				/* Block between Lower Tunnels & CT Mid */
				{ x: -13.0, z: -15.0, w: 10.5, d: 4.8, topY: 7.6 },
				/* Block between B Tunnels & B Site / Tunnel Stairs (zero overlap with stairs) */
				{ x: -25.5, z: -11.5, w: 8.2, d: 8.2, topY: 8.4 },
				/* North backdrop behind CT Mid & A/B Sites (zero overlap with A Site or B Window) */
				{ x: 1.5, z: -34.5, w: 16.0, d: 13.0, topY: 10.2 },
				{ x: -9.0, z: -35.0, w: 5.2, d: 14.0, topY: 9.4 },
				{ x: -14.5, z: -38.0, w: 7.0, d: 9.0, topY: 9.0 },
				/* South-East backdrop between Long Doors / Outside Long & Pit (zero intrusion!) */
				{ x: 25.5, z: 16.0, w: 4.0, d: 19.0, topY: 9.8 },
				{ x: 30.5, z: 25.0, w: 16.0, d: 10.8, topY: 9.4 },
				/* North-East backdrop behind Goose */
				{ x: 32.0, z: -42.5, w: 14.0, d: 4.2, topY: 12.5 },
				/* North-West backdrop behind Back Plat */
				{ x: -34.5, z: -43.2, w: 12.0, d: 3.5, topY: 10.3 }
			];
			var baseY = -2.6;
			for (var i = 0; i < blocks.length; i++) {
				var b = blocks[i];
				var bh = b.topY - baseY;
				addBox(b.w, bh, b.d, b.x, b.z, i % 2 ? mats.brick : mats.brickWarm, { y: baseY, collide: false, raycast: true, unit: 3.6, tag: 'building' });
				addBox(b.w + 0.35, 0.42, b.d + 0.35, b.x, b.z, mats.trim, { y: b.topY, collide: false, unit: 3.6 });
				addBox(b.w - 0.9, 0.32, b.d - 0.9, b.x, b.z, mats.roof, { y: b.topY + 0.42, collide: false, unit: 3.6 });
				/* rooftop AC units / water tanks */
				addBox(1.2, 0.85, 1.0, b.x + b.w * 0.2, b.z - b.d * 0.18, mats.metal, { y: b.topY + 0.74, collide: false, unit: 1.5 });
				if (i % 3 === 0) {
					var dome = new THREE.Mesh(
						new THREE.SphereGeometry(Math.min(b.w, b.d) * 0.24, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2),
						mats.brickWarm
					);
					dome.position.set(b.x - b.w * 0.18, b.topY + 0.72, b.z + b.d * 0.14);
					scene.add(dome);
					world.deco.push(dome);
				}
			}
		}
		buildInteriorBuildings();

		/* ---- Prop & Architectural Helpers ---- */
		function addCylinder(rt, rb, h, x, z, mat, opts) {
			opts = opts || {};
			var fy = opts.y != null ? opts.y : getFloorY(x, z, opts.refY);
			var geo = new THREE.CylinderGeometry(rt, rb, h, opts.segments || 12);
			var mesh = new THREE.Mesh(geo, mat);
			/* Sink 1cm into floor so shadow normalBias never creates a floating gap */
			mesh.position.set(x, fy + h / 2 - 0.01, z);
			mesh.castShadow = opts.collide !== false;
			mesh.receiveShadow = true;
			scene.add(mesh);
			if (opts.collide !== false) {
				world.meshes.push(mesh);
				addCollider(x, z, Math.max(rt, rb) * 2, Math.max(rt, rb) * 2, fy, fy + h, opts);
			} else {
				world.deco.push(mesh);
			}
			return mesh;
		}

		function crate(x, z, s, stack, opts) {
			opts = opts || {};
			s = s || 1.5;
			stack = stack || 1;
			var fy = opts.y != null ? opts.y : getFloorY(x, z, opts.refY);
			for (var i = 0; i < stack; i++) {
				var offX = i ? ((randSeed(x + i * 7) - 0.5) * 0.16) : 0;
				var offZ = i ? ((randSeed(z + i * 11) - 0.5) * 0.16) : 0;
				addBox(s, s, s, x + offX, z + offZ, mats.crate, {
					y: fy + i * s,
					rotY: opts.rotY || 0,
					unit: s,
					material: 'crate',
					wallbang: true,
					penThickness: s,
					penFactor: 0.45,
					climbable: !!opts.climbable && i === 0,
					tag: opts.tag || 'crate'
				});
			}
		}

		function barrel(x, z, refY) {
			addCylinder(0.44, 0.44, 1.15, x, z, mats.barrel, { refY: refY, material: 'metal', tag: 'barrel' });
		}

		function container(x, z, w, h, d, mat, opts) {
			opts = opts || {};
			var fy = opts.y != null ? opts.y : getFloorY(x, z, opts.refY);
			addBox(w, h, d, x, z, mat, { y: fy, rotY: opts.rotY || 0, unit: 2.6, material: 'metal', tag: opts.tag || 'container' });
			var alongX = w >= d;
			var len = alongX ? w : d;
			for (var i = 0; i < Math.floor(len / 1.4); i++) {
				var off = -len / 2 + 0.7 + i * 1.4;
				addBox(alongX ? 0.1 : w + 0.08, h - 0.14, alongX ? d + 0.08 : 0.1,
					alongX ? x + off : x, alongX ? z : z + off, mats.metal,
					{ y: fy + 0.06, collide: false, rotY: opts.rotY || 0 });
			}
		}

		function carProp(x, z, rotY, bodyMat, refY) {
			var fy = getFloorY(x, z, refY);
			var r = rotY || 0;
			/* Lower chassis sits solidly over the 4 grounded wheels; upper cabin & windows */
			addBox(3.8, 0.82, 1.82, x, z, bodyMat || mats.carBody, { y: fy + 0.30, rotY: r, material: 'metal', tag: 'car' });
			addBox(2.05, 0.64, 1.62, x, z, mats.dark, { y: fy + 1.12, rotY: r, collide: false });
			addBox(1.85, 0.56, 1.56, x, z, bodyMat || mats.carBody, { y: fy + 1.14, rotY: r, material: 'metal', tag: 'car_roof' });
			/* 4 grounded wheels + alloy hubs grouped & rotated by exact +rotY matching BoxGeometry */
			var wheelGroup = new THREE.Group();
			wheelGroup.position.set(x, fy, z);
			wheelGroup.rotation.y = r;
			var wheels = [[-1.18, -0.84], [1.18, -0.84], [-1.18, 0.84], [1.18, 0.84]];
			var tireGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.28, 12);
			var hubGeo = new THREE.CylinderGeometry(0.20, 0.20, 0.30, 10);
			for (var i = 0; i < wheels.length; i++) {
				var tire = new THREE.Mesh(tireGeo, mats.dark);
				tire.rotation.x = Math.PI / 2;
				tire.position.set(wheels[i][0], 0.37, wheels[i][1]);
				tire.castShadow = true;
				tire.receiveShadow = true;
				wheelGroup.add(tire);
				var hub = new THREE.Mesh(hubGeo, mats.metal);
				hub.rotation.x = Math.PI / 2;
				hub.position.set(wheels[i][0], 0.37, wheels[i][1]);
				wheelGroup.add(hub);
			}
			scene.add(wheelGroup);
			world.deco.push(wheelGroup);
		}

		function addDecal(tex2, x, z, size, rot, refY) {
			if (!tex2) return null;
			var fy = getFloorY(x, z, refY);
			var mat = new THREE.MeshBasicMaterial({
				map: tex2, transparent: true, opacity: 0.9, depthWrite: false,
				polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
			});
			var m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
			m.rotation.x = -Math.PI / 2;
			m.rotation.z = rot || 0;
			m.position.set(x, fy + 0.025, z);
			scene.add(m);
			world.deco.push(m);
			return m;
		}

		function addSign(letter, x, y, z, rotY, size) {
			var t = letter === 'A' ? tex.signA : tex.signB;
			if (!t) return null;
			var group = new THREE.Group();
			var mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.88, metalness: 0.02, side: THREE.DoubleSide });
			var m = new THREE.Mesh(new THREE.PlaneGeometry(size || 2.6, size || 2.6), mat);
			group.add(m);
			var frame = new THREE.Mesh(new THREE.BoxGeometry((size || 2.6) + 0.26, (size || 2.6) + 0.26, 0.12), mats.woodDark);
			frame.position.z = -0.08;
			group.add(frame);
			group.position.set(x, y, z);
			group.rotation.y = rotY;
			scene.add(group);
			world.deco.push(group);
			return group;
		}

		function addTunnelLamp(x, y, z) {
			addBox(0.55, 0.14, 0.55, x, z, mats.metal, { y: y + 0.08, collide: false });
			addBox(0.38, 0.12, 0.38, x, z, mats.lampGlow, { y: y - 0.04, collide: false });
		}

		/* ==================================================================
		   ICONIC CS2 DE_DUST2 DOORS, COVER, LANDMARKS & ATMOSPHERE
		   ================================================================== */

		/* ---- 1. T SPAWN: iconic CS2 Mid-blocking wall + courtyard cover ---- */
		addBox(8.6, 2.55, 0.65, -3.0, 35.3, mats.brickWarm, { y: 3.4, material: 'stone', tag: 't_mid_block_wall' });
		addBox(8.85, 0.18, 0.88, -3.0, 35.3, mats.trim, { y: 5.95, collide: false });
		addDecal(tex.spawnT, -4.0, 38.2, 7.6, Math.PI, 3.4);
		crate(-14.6, 39.2, 1.4, 1, { refY: 3.4, rotY: 0.08 });
		crate(6.8, 39.6, 1.35, 1, { refY: 3.4, rotY: -0.06 });
		barrel(-14.8, 34.8, 3.4);
		barrel(6.5, 34.5, 3.4);

		/* ---- 2. OUTSIDE LONG & LONG DOORS (two choke doorways + wallbangable double doors) ---- */
		carProp(10.2, 19.5, Math.PI / 2 + 0.12, mats.carTaxi, 1.6); /* Taxi */
		crate(20.6, 22.8, 1.4, 1, { refY: 1.6 });
		barrel(13.2, 13.0, 1.6);
		/* Long Doors south entry frame (4.0m wide opening x=16.5..20.5) */
		addBox(1.8, 3.5, 0.65, 22.1, 12.0, mats.brickDark, { y: 1.6, material: 'stone' });
		addBox(7.2, 2.2, 0.85, 19.5, 12.0, mats.brickDark, { y: 4.5, material: 'stone', tag: 'tunnel_portal' });
		/* Long Doors interior corner hide box */
		crate(17.1, 5.3, 1.35, 1, { refY: 1.6, rotY: 0.05 });
		/* Long Doors north exit: wallbangable wooden double doors (wide 3.0m clear opening x=19.2..22.2!) */
		addBox(2.0, 3.4, 0.55, 17.0, 4.0, mats.brickDark, { y: 1.6, material: 'stone' });
		addBox(1.2, 2.85, 0.22, 18.6, 4.2, mats.doorWood, { y: 1.6, material: 'wood', wallbang: true, penThickness: 0.22, penFactor: 0.62, tag: 'long_door' });
		addBox(0.8, 2.85, 0.22, 22.6, 3.8, mats.doorWood, { y: 1.6, material: 'wood', wallbang: true, penThickness: 0.22, penFactor: 0.62, tag: 'long_door' });
		addBox(7.2, 2.15, 0.8, 19.5, 4.0, mats.brickDark, { y: 4.55, material: 'stone', tag: 'tunnel_portal' });
		addTunnelLamp(19.5, 4.9, 8.0);

		/* ---- 3. BLUE, LONG CORNER, PIT, LONG A, A CAR ---- */
		container(21.4, -1.6, 4.4, 2.45, 2.15, mats.container, { refY: 1.6, tag: 'blue_container' }); /* Iconic BLUE */
		crate(37.4, -1.6, 1.4, 1, { refY: 1.6, rotY: -0.08 });
		/* Pit cover: barrels & low crate on Pit floor + Pit parapet lip */
		crate(29.2, 17.2, 1.35, 1, { refY: -1.0, rotY: 0.14 });
		barrel(35.0, 17.2, -1.0);
		barrel(35.1, 16.0, -1.0);
		/* Pit sidewalk low wall along east drop (flush with x=36 edge) */
		addBox(0.28, 0.55, 6.0, 36.14, 15.8, mats.trim, { y: 1.6, collide: false });
		/* A Car at Long A / A Cross */
		carProp(37.6, -21.0, Math.PI / 2 - 0.22, mats.carBody, 2.0);
		crate(37.1, -16.8, 1.25, 1, { refY: 2.0, rotY: 0.12 });

		/* ---- 4. A SITE (Default, Goose, Barrels, Ninja, Elevator Boost) ---- */
		/* A Default plant box cluster */
		crate(24.6, -30.4, 1.5, 1, { refY: 3.0, rotY: 0.06, climbable: true, tag: 'a_default_box' });
		crate(26.1, -30.2, 1.15, 1, { refY: 3.0, rotY: -0.08, climbable: true });
		/* A Site secondary box (between Default & Short) */
		crate(19.6, -31.8, 1.45, 1, { refY: 3.0, rotY: 0.04, climbable: true, tag: 'a_site_box' });
		/* Ninja boxes (NW corner of A Site) */
		crate(13.6, -36.2, 1.5, 2, { refY: 3.0, rotY: 0.02, tag: 'ninja_box' });
		crate(15.2, -38.4, 1.25, 1, { refY: 3.0, rotY: -0.1 });
		/* Goose corner barrels & decals */
		barrel(34.6, -34.2, 3.0);
		barrel(34.8, -35.4, 3.0);
		barrel(33.7, -34.8, 3.0);
		addDecal(tex.siteA, 23.8, -32.2, 8.6, 0.04, 3.0);
		addSign('A', 31.2, 5.2, -39.65, 0, 2.5);
		addSign('A', 12.35, 5.1, -34.0, Math.PI / 2, 2.4);
		addSign('A', 22.0, 4.9, -26.2, Math.PI, 2.1);
		/* A Site south parapet overlooking CT Spawn (open gap at Elevator boost) */
		addBox(6.8, 0.78, 0.32, 24.4, -26.18, mats.brickWarm, { y: 3.0, material: 'stone', tag: 'a_site_rail' });
		/* Elevator / Short Boost stack in CT Spawn against A Site south wall */
		addBox(1.55, 1.42, 1.55, 16.5, -25.1, mats.crate, { y: 0.0, material: 'crate', climbable: true, tag: 'elevator_boost' });
		addBox(1.15, 0.72, 1.15, 15.1, -25.1, mats.crate, { y: 0.0, material: 'crate', climbable: true, tag: 'elevator_step' });

		/* ---- 5. TOP MID, MID, XBOX, CATWALK, MID DOORS ---- */
		/* Green box at Top Mid west corner */
		crate(-8.4, 12.2, 1.55, 1, { refY: 1.6, rotY: 0.04, tag: 'green_box' });
		/* Palm cover (barrels + sandstone pillar at Top Mid) */
		barrel(-0.6, 11.2, 1.6);
		barrel(0.2, 11.8, 1.6);
		/* Catwalk west parapet overlooking Mid (open at z=-10..-5.5 for Xbox jump!) */
		addBox(0.28, 0.82, 9.2, 1.15, -0.6, mats.brickWarm, { y: 2.0, material: 'stone', tag: 'cat_parapet' });
		addBox(0.38, 0.12, 9.3, 1.15, -0.6, mats.trim, { y: 2.82, collide: false });
		/* XBOX: CS2 self-boostable crate at Mid / Catwalk junction */
		addBox(1.75, 1.15, 1.75, -0.6, -7.2, mats.crate, { y: 0.4, material: 'crate', wallbang: true, penThickness: 1.75, penFactor: 0.4, climbable: true, tag: 'xbox' });
		addBox(1.05, 0.56, 1.05, -1.9, -6.5, mats.crate, { y: 0.4, material: 'crate', climbable: true, tag: 'xbox_step' });

		/* MID DOORS: iconic staggered double wooden wallbangable doors with classic AWP crack! */
		/* West door leaf (z=-15.9, x=-6.8..-3.75) + East door leaf (z=-13.1, x=-3.25..-0.2)
		   -> 0.50m central AWP sightline crack + 2.8m snag-free diagonal walk corridor! */
		addBox(3.05, 3.05, 0.22, -5.28, -15.9, mats.doorWood, { y: 0.05, material: 'wood', wallbang: true, penThickness: 0.22, penFactor: 0.65, tag: 'mid_door_w' });
		addBox(3.05, 3.05, 0.22, -1.72, -13.1, mats.doorWood, { y: 0.22, material: 'wood', wallbang: true, penThickness: 0.22, penFactor: 0.65, tag: 'mid_door_e' });
		/* Iron door trim & overhead stone archway lintel */
		addBox(3.08, 0.12, 0.28, -5.28, -15.9, mats.metal, { y: 1.5, collide: false });
		addBox(3.08, 0.12, 0.28, -1.72, -13.1, mats.metal, { y: 1.7, collide: false });
		addBox(7.6, 2.1, 3.6, -3.5, -14.5, mats.brickDark, { y: 3.35, material: 'stone', tag: 'mid_doors_lintel' });

		/* ---- 6. CT MID & CT SPAWN ---- */
		/* CT Mid Truck / Container against north wall */
		container(-4.2, -25.4, 4.0, 2.15, 2.0, mats.containerDark, { refY: 0.0, tag: 'ct_truck' });
		/* CT Boost crates on south-east of CT Mid */
		crate(1.8, -19.4, 1.3, 1, { refY: 0.0, climbable: true, tag: 'ct_boost' });
		addDecal(tex.spawnCT, 10.5, -22.0, 7.6, 0, 0.0);

		/* ---- 7. UPPER TUNNELS, LOWER TUNNELS & B TUNNELS ---- */
		/* Central sandstone tunnel pillar with generous 3.5m+ clearance all around */
		addBox(1.5, 3.6, 1.5, -28.0, -2.5, mats.tunnelWall, { y: 1.2, material: 'stone', tag: 'tunnel_pillar' });
		crate(-36.4, 2.4, 1.4, 1, { refY: 1.2, rotY: 0.06 });
		barrel(-22.2, 2.4, 1.2);
		/* Outside Tunnels cover */
		crate(-22.2, 19.6, 1.45, 1, { refY: 1.6, rotY: -0.08 });
		crate(-34.2, 13.5, 1.5, 2, { refY: 1.6, rotY: 0.04 });
		barrel(-34.4, 16.0, 1.6);
		/* Warm glowing lamps & portal headers for dark stone tunnels */
		addBox(6.8, 2.2, 0.9, -29.0, 9.0, mats.brickDark, { y: 4.6, material: 'stone', tag: 'tunnel_portal' });
		addBox(5.8, 2.2, 0.9, -32.5, -16.0, mats.brickDark, { y: 4.4, material: 'stone', tag: 'tunnel_portal' });
		addBox(0.9, 2.2, 4.8, -7.0, -10.0, mats.brickDark, { y: 3.8, material: 'stone', tag: 'tunnel_portal' });
		addTunnelLamp(-29.0, 4.65, 6.5);
		addTunnelLamp(-32.0, 4.65, -0.5);
		addTunnelLamp(-24.0, 4.65, -2.0);
		addTunnelLamp(-18.5, 4.25, -6.5);
		addTunnelLamp(-11.5, 3.85, -10.0);
		addTunnelLamp(-32.5, 4.45, -11.5);

		/* ---- 8. B SITE (B Car, Fence, Closet, Big Box, Default, Plat, Back Plat, B Doors, B Window) ---- */
		/* B Car angled near B Tunnels exit / B Doors */
		carProp(-25.4, -19.2, 0.52, mats.carBody, 1.0);
		/* B Closet / Dog dividing stub wall between B Tunnels & B Car */
		addBox(0.55, 2.4, 2.2, -28.4, -17.1, mats.brickDark, { y: 1.0, material: 'stone', tag: 'b_closet_wall' });
		/* B Fence along west wall of B Site */
		addBox(0.18, 2.1, 7.6, -37.55, -22.2, mats.woodDark, { y: 1.0, collide: false });
		/* Big Box / Double Stack in front of B Plat */
		crate(-29.6, -29.2, 1.55, 2, { refY: 1.0, rotY: 0.04, tag: 'b_big_box' });
		/* B Default plant boxes */
		crate(-25.4, -31.8, 1.5, 1, { refY: 1.0, rotY: 0.05, climbable: true, tag: 'b_default_box' });
		crate(-23.8, -32.2, 1.15, 1, { refY: 1.0, rotY: -0.08, climbable: true });
		/* Back Plat / Sniper's Box & Barrels */
		crate(-36.2, -38.8, 1.45, 1, { refY: 1.9, rotY: 0.06, climbable: true, tag: 'b_snipers_box' });
		barrel(-37.2, -34.8, 1.9);
		barrel(-37.2, -35.8, 1.9);
		/* B Site decals & wall signage */
		addDecal(tex.siteB, -25.4, -33.6, 8.2, -0.05, 1.0);
		addSign('B', -25.5, 3.3, -37.65, 0, 2.5);
		addSign('B', -37.65, 3.5, -24.5, Math.PI / 2, 2.4);
		addSign('B', -19.35, 3.2, -26.5, -Math.PI / 2, 2.2);

		/* B DOORS: staggered wallbangable wooden double doors connecting B Site <-> CT Mid */
		addBox(0.22, 2.9, 1.80, -18.7, -23.0, mats.doorWood, { y: 0.9, material: 'wood', wallbang: true, penThickness: 0.22, penFactor: 0.65, tag: 'b_door_n' });
		addBox(0.22, 2.9, 1.60, -16.5, -19.8, mats.doorWood, { y: 0.65, material: 'wood', wallbang: true, penThickness: 0.22, penFactor: 0.65, tag: 'b_door_s' });
		addBox(3.4, 2.2, 5.4, -17.6, -21.5, mats.brickDark, { y: 3.7, material: 'stone', tag: 'b_doors_lintel' });

		/* B WINDOW: iconic arched window frame between B Site & CT Mid */
		addBox(3.0, 2.3, 2.4, -17.5, -31.0, mats.brickDark, { y: 3.65, material: 'stone', tag: 'b_window_lintel' }); /* solid wall above window */
		addBox(0.95, 0.40, 1.96, -17.7, -31.0, mats.trim, { y: 0.96, collide: false }); /* stone sill below 1.40 deck (no Z-fight) */

		/* ---- 9. DISTANT NORTH AFRICAN / MOROCCAN SKYLINE, DOMES, MINARETS & PALMS ---- */
		var distantSand = new THREE.MeshStandardMaterial({ map: tex.brick, color: 0xd9c29f, roughness: 0.96, metalness: 0 });
		var distantOchre = new THREE.MeshStandardMaterial({ map: tex.brick, color: 0xc2a37d, roughness: 0.97, metalness: 0 });
		var distantTrim = new THREE.MeshStandardMaterial({ color: 0xb7a68d, roughness: 0.95, metalness: 0 });
		for (var sb = 0; sb < 36; sb++) {
			var ang = (sb / 36) * Math.PI * 2 + (randSeed(sb * 17) - 0.5) * 0.09;
			var dist = 62 + randSeed(sb * 23) * 44;
			var bw = 5 + randSeed(sb * 31) * 10;
			var bh = 7 + randSeed(sb * 37) * 18;
			var bd = 5 + randSeed(sb * 41) * 10;
			var bx = Math.cos(ang) * dist, bz = Math.sin(ang) * dist;
			var bRot = ang + (randSeed(sb * 43) - 0.5) * 0.4;
			var bg = new THREE.Group();
			bg.position.set(bx, -2.0, bz);
			bg.rotation.y = bRot;
			var bm = new THREE.Mesh(boxGeo(bw, bh, bd, 4.8), sb % 3 ? distantSand : distantOchre);
			bm.position.y = bh / 2;
			bg.add(bm);
			var cap = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.45, 0.55, bd + 0.45), distantTrim);
			cap.position.y = bh + 0.15;
			bg.add(cap);
			if (bh > 12) {
				var winBar = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.55, 1.35, bd + 0.16), mats.niche);
				winBar.position.y = bh * 0.72;
				bg.add(winBar);
			}
			scene.add(bg);
			world.deco.push(bg);
		}
		/* Domes & minarets on the horizon */
		for (var dm = 0; dm < 6; dm++) {
			var dAng = (dm / 6) * Math.PI * 2 + 0.35;
			var dDist = 68 + (dm % 2) * 14;
			var dx = Math.cos(dAng) * dDist, dz = Math.sin(dAng) * dDist;
			var domeBase = new THREE.Mesh(boxGeo(9, 10, 9, 4.5), distantSand);
			domeBase.position.set(dx, 3.0, dz);
			scene.add(domeBase);
			world.deco.push(domeBase);
			var domeTrim = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.5, 9.4), distantTrim);
			domeTrim.position.set(dx, 8.0, dz);
			scene.add(domeTrim);
			world.deco.push(domeTrim);
			var domeTop = new THREE.Mesh(new THREE.SphereGeometry(4.2, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), distantOchre);
			domeTop.position.set(dx, 8.1, dz);
			scene.add(domeTop);
			world.deco.push(domeTop);
			if (dm % 2 === 0) {
				var minaret = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.3, 21, 8), distantSand);
				minaret.position.set(dx + 5.5, 8.5, dz);
				scene.add(minaret);
				world.deco.push(minaret);
			}
		}

		var trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4c2e, roughness: 1 });
		var leafMat = new THREE.MeshStandardMaterial({ color: 0x4f6a37, roughness: 1, side: THREE.DoubleSide });
		function addPalm(x, z, baseY, scale) {
			scale = scale || 1;
			var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14 * scale, 0.25 * scale, 5.8 * scale, 6), trunkMat);
			trunk.position.set(x, baseY + 2.9 * scale, z);
			trunk.rotation.z = (randSeed(x + z) - 0.5) * 0.14;
			scene.add(trunk);
			world.deco.push(trunk);
			for (var l = 0; l < 7; l++) {
				var leaf = new THREE.Mesh(new THREE.ConeGeometry(0.34 * scale, 2.5 * scale, 4), leafMat);
				var a = (l / 7) * Math.PI * 2;
				leaf.position.set(x + Math.cos(a) * 0.85 * scale, baseY + 5.65 * scale, z + Math.sin(a) * 0.85 * scale);
				leaf.rotation.set(1.05, a, 0);
				scene.add(leaf);
				world.deco.push(leaf);
			}
		}
		addPalm(-43, 36, 1.0, 1.15);
		addPalm(43, -34, 1.5, 1.1);
		addPalm(-43, -38, 1.0, 0.95);
		addPalm(43, 24, 1.0, 1.05);
		addPalm(-24, 44, 2.0, 1.0);
		addPalm(26, 44, 2.0, 1.05);
		addPalm(4, 20, 9.4, 0.72); /* palm peeking above courtyard roof */

		/* ---- 10. LIGHTING, WARM DESERT SKY & DUST MOTES ---- */
		var hemi = new THREE.HemisphereLight(0xdce8f4, 0x876c4a, 0.88);
		scene.add(hemi);
		var sun = new THREE.DirectionalLight(0xffe7c2, 2.45);
		sun.position.set(-46, 68, 34);
		sun.castShadow = true;
		sun.shadow.mapSize.set(2048, 2048);
		sun.shadow.camera.left = -58;
		sun.shadow.camera.right = 58;
		sun.shadow.camera.top = 58;
		sun.shadow.camera.bottom = -58;
		sun.shadow.camera.near = 1;
		sun.shadow.camera.far = 210;
		sun.shadow.bias = -0.0006;
		sun.shadow.normalBias = 0.025;
		scene.add(sun);
		scene.add(sun.target);
		sun.target.position.set(0, 0, 0);
		var fill = new THREE.DirectionalLight(0x9fc2e2, 0.38);
		fill.position.set(36, 26, -42);
		scene.add(fill);
		/* Warm interior point lights in Tunnels, Long Doors & CT Underpass (clear silhouettes, no black corners) */
		var tunLight1 = new THREE.PointLight(0xffd28a, 2.5, 22, 1.35);
		tunLight1.position.set(-29.0, 4.1, -0.5);
		scene.add(tunLight1);
		var tunLight2 = new THREE.PointLight(0xffd28a, 2.1, 18, 1.35);
		tunLight2.position.set(-14.5, 3.4, -10.0);
		scene.add(tunLight2);
		var tunLight3 = new THREE.PointLight(0xffd28a, 2.1, 17, 1.35);
		tunLight3.position.set(-32.5, 4.1, -11.5);
		scene.add(tunLight3);
		var ldLight = new THREE.PointLight(0xffd694, 1.9, 15, 1.35);
		ldLight.position.set(19.5, 4.2, 8.0);
		scene.add(ldLight);
		var ctUnderLight = new THREE.PointLight(0xefe2ca, 1.35, 15, 1.4);
		ctUnderLight.position.set(12.5, 2.3, -22.0);
		scene.add(ctUnderLight);
		world.lights = { hemi: hemi, sun: sun, fill: fill, interior: [tunLight1, tunLight2, tunLight3, ldLight, ctUnderLight] };

		var skyMat = new THREE.ShaderMaterial({
			uniforms: {
				top: { value: new THREE.Color(0x5684ae) },
				mid: { value: new THREE.Color(0xb8c8cf) },
				horizon: { value: new THREE.Color(0xead9b9) },
				sunDir: { value: new THREE.Vector3(-0.55, 0.58, 0.42).normalize() }
			},
			vertexShader: [
				'varying vec3 vDir;',
				'void main() {',
				'  vDir = normalize(position);',
				'  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
				'}'
			].join('\n'),
			fragmentShader: [
				'varying vec3 vDir;',
				'uniform vec3 top; uniform vec3 mid; uniform vec3 horizon; uniform vec3 sunDir;',
				'void main() {',
				'  float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);',
				'  vec3 col = mix(horizon, mid, smoothstep(0.46, 0.57, h));',
				'  col = mix(col, top, smoothstep(0.57, 0.92, h));',
				'  float sd = max(dot(normalize(vDir), sunDir), 0.0);',
				'  col += vec3(1.0, 0.84, 0.58) * pow(sd, 90.0) * 1.35;',
				'  col += vec3(1.0, 0.78, 0.52) * pow(sd, 8.0) * 0.14;',
				'  gl_FragColor = vec4(col, 1.0);',
				'}'
			].join('\n'),
			side: THREE.BackSide,
			depthWrite: false,
			fog: false
		});
		var sky = new THREE.Mesh(new THREE.SphereGeometry(320, 32, 18), skyMat);
		scene.add(sky);
		world.sky = sky;

		scene.fog = new THREE.Fog(0xdcc9a9, 72, 220);
		scene.background = new THREE.Color(0xdcc9a9);

		var dustCount = 260;
		var dustPos = new Float32Array(dustCount * 3);
		for (var d2 = 0; d2 < dustCount; d2++) {
			dustPos[d2 * 3] = (randSeed(d2 * 13 + 1) - 0.5) * 92;
			dustPos[d2 * 3 + 1] = 0.4 + randSeed(d2 * 19 + 2) * 6.5;
			dustPos[d2 * 3 + 2] = (randSeed(d2 * 29 + 3) - 0.5) * 92;
		}
		var dustGeo = new THREE.BufferGeometry();
		dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
		var dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
			color: 0xffe8c0, size: 0.03, transparent: true, opacity: 0.2,
			depthWrite: false, sizeAttenuation: true
		}));
		scene.add(dust);
		world.dust = dust;

		mergeBoxBatches();
		world.materials = mats;

		/* ---- 11. BUILD RADAR, NAVGRAPH & TACTICAL METADATA ---- */
		var radarFloors = [], radarUpper = [], radarRamps = [], radarDoors = [];
		for (var ri = 0; ri < ZONES.length; ri++) {
			var rz = ZONES[ri];
			var item = { id: rz.id, callout: rz.callout, x0: rz.x0, x1: rz.x1, z0: rz.z0, z1: rz.z1, y0: rz.y0, y1: rz.y1, axis: rz.axis || null, isStair: !!rz.isStair };
			if (rz.layer === 1) radarUpper.push(item);
			else radarFloors.push(item);
			if (rz.axis) radarRamps.push(item);
		}
		for (var ci = 0; ci < world.colliders.length; ci++) {
			var cc = world.colliders[ci];
			if (cc.material === 'wood' && cc.wallbang) {
				radarDoors.push({ minX: cc.minX, maxX: cc.maxX, minZ: cc.minZ, maxZ: cc.maxZ, tag: cc.tag || 'door' });
			}
		}
		world.radar = {
			bounds: BOUNDS,
			floors: radarFloors,
			upperFloors: radarUpper,
			ramps: radarRamps,
			doors: radarDoors,
			callouts: CALLOUT_LIST.slice(),
			landmarks: [
				{ name: 'BLUE', x: 21.4, z: -1.6, w: 4.4, d: 2.15, color: '#3e7a9b' },
				{ name: 'A CAR', x: 37.6, z: -21.0, w: 1.9, d: 3.8, color: '#6c7c7a' },
				{ name: 'B CAR', x: -25.4, z: -19.2, w: 3.8, d: 1.9, color: '#6c7c7a' },
				{ name: 'CT TRUCK', x: -4.2, z: -25.4, w: 4.0, d: 2.0, color: '#3b5849' },
				{ name: 'XBOX', x: -0.6, z: -7.2, w: 1.75, d: 1.75, color: '#c89b52' }
			]
		};

		world.navGraph = buildNavGraph();
		world.tactical = buildTactical();
		world.routes = world.tactical.routes;
		world.holds = world.tactical.holds;

		return world;
	}

	global.CSRangeMapDust2 = {
		BOUNDS: BOUNDS,
		MAP_NAME: MAP_NAME,
		MAP_META: MAP_META,
		CALLOUT_NAMES: CALLOUT_NAMES,
		CALLOUTS: CALLOUT_LIST,
		ZONES: ZONES,
		getSurfacesAt: getSurfacesAt,
		getFloorY: getFloorY,
		walkableAt: walkableAt,
		getCallout: getCallout,
		calloutAt: getCallout,
		createMap: createMap,
		build: createMap
	};
})(typeof window !== 'undefined' ? window : globalThis);
