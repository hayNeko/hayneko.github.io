/**
 * views/cs-range/bot-ai.js — Human-Like CS2 Bot AI Engine (6 Skill Tiers)
 *
 * Completely rewritten CS2 bot intelligence simulating real human players from
 * Silver up to Tier-1 Pro — with ZERO cheating damage multipliers, ZERO speed
 * hacks, and ZERO wallhacks. Higher tiers win through authentic CS2 skill:
 * head-level pre-aiming, counter-strafing, realistic reaction curves, spray
 * control, anti-flash turning, Dust 2 utility lineups, team economy, IGL
 * strat calling, trade-fragging, coordinated retakes, and bomb-timer mastery.
 *
 * Exposes `window.CSRangeBotAI`.
 */
(function (global) {
	'use strict';

	/* ======================================================================
	   maths & tiny utilities (zero-allocation hot-path helpers)
	   ====================================================================== */
	var PI = Math.PI;
	var TWO_PI = PI * 2;
	var DEG2RAD = PI / 180;
	var RAD2DEG = 180 / PI;

	function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
	function lerp(a, b, t) { return a + (b - a) * t; }
	function rand(a, b) { return a + Math.random() * (b - a); }
	function randInt(a, b) { return Math.floor(a + Math.random() * (b - a + 1)); }
	function choice(arr) { return arr && arr.length ? arr[Math.floor(Math.random() * arr.length)] : null; }
	function dist2D(ax, az, bx, bz) { return Math.hypot(bx - ax, bz - az); }
	function dist3D(ax, ay, az, bx, by, bz) { return Math.hypot(bx - ax, by - ay, bz - az); }

	function angleDelta(from, to) {
		var d = to - from;
		while (d > PI) d -= TWO_PI;
		while (d < -PI) d += TWO_PI;
		return d;
	}

	function moveTowardsAngle(cur, target, maxStep) {
		var d = angleDelta(cur, target);
		if (Math.abs(d) <= maxStep) return target;
		return cur + (d > 0 ? maxStep : -maxStep);
	}

	function moveTowards(cur, target, maxStep) {
		var d = target - cur;
		if (Math.abs(d) <= maxStep) return target;
		return cur + (d > 0 ? maxStep : -maxStep);
	}

	/* Skewed human reaction distribution (log-normal-like via 2-sample sum) */
	function humanJitter(minVal, maxVal) {
		var u = (Math.random() + Math.random()) * 0.5;
		/* Slight right-tail skew like real human RT histograms */
		var skewed = u * u * 0.35 + u * 0.65;
		return minVal + (maxVal - minVal) * skewed;
	}

	function yawToPoint(fx, fz, tx, tz) {
		/* Contract: yaw=0 faces +Z, forward=(sin(yaw), cos(yaw)) */
		return Math.atan2(tx - fx, tz - fz);
	}

	function pitchToPoint(fx, fy, fz, tx, ty, tz) {
		/* Contract: aimPitch > 0 looks UP */
		var hd = Math.hypot(tx - fx, tz - fz);
		return Math.atan2(ty - fy, Math.max(0.05, hd));
	}

	/* Exact 3D hitbox centers matching game.js actorViewForBot / actorViewForPlayer:
	   Robot 3D mesh: head Box(0.32,0.30,0.30) at y + 1.87 (1.53 crouch),
	                  torso Box(0.62,0.72,0.36) at y + 1.28 (0.94 crouch).
	   Human player:  head sphere at y + eye (1.62 stand / 1.18 crouch). */
	function targetHitHeights(target) {
		var y = target.y || 0;
		var headY = target.headY != null
			? target.headY
			: (target.isPlayer
				? (target.eyeY != null ? target.eyeY : (y + (target.crouch ? 1.18 : 1.62)))
				: (y + (target.crouch ? 1.53 : 1.87)));
		var chestY = target.chestY != null
			? target.chestY
			: (target.isPlayer
				? (y + (target.crouch ? 0.72 : 1.12))
				: (y + (target.crouch ? 0.94 : 1.28)));
		return { headY: headY, chestY: chestY };
	}

	function segmentHitsSphere(ax, ay, az, bx, by, bz, cx, cy, cz, r) {
		var dx = bx - ax, dy = by - ay, dz = bz - az;
		var fx = ax - cx, fy = ay - cy, fz = az - cz;
		var a = dx * dx + dy * dy + dz * dz;
		if (a < 1e-6) return (fx * fx + fy * fy + fz * fz) <= r * r;
		var b = 2 * (fx * dx + fy * dy + fz * dz);
		var c = fx * fx + fy * fy + fz * fz - r * r;
		if (c <= 0) return true;
		var gx = bx - cx, gy = by - cy, gz = bz - cz;
		if (gx * gx + gy * gy + gz * gz <= r * r) return true;
		var disc = b * b - 4 * a * c;
		if (disc < 0) return false;
		var sqrtD = Math.sqrt(disc);
		var t1 = (-b - sqrtD) / (2 * a);
		var t2 = (-b + sqrtD) / (2 * a);
		return t2 >= 0 && t1 <= 1;
	}

	/* ======================================================================
	   1. SIX HUMAN-LIKE CS2 SKILL TIERS (NO CHEATED DAMAGE / SPEED / WALLHACK)
	   ====================================================================== */
	var TIERS = [
		{
			id: 'silver',
			rank: 1,
			label: 'SILVER',
			shortLabel: 'SLV',
			color: '#8e9aa6',
			summary: '480–650ms reaction · lazy crosshair · moves while shooting · minimal utility',
			reactionMinMs: 480,
			reactionMaxMs: 650,
			surprisePenaltyMs: 210,
			peripheralPenaltyMs: 140,
			partialCoverPenaltyMs: 120,
			perceptionIntervalMs: 120,
			fovHalfDeg: 48,
			fovealHalfDeg: 14,
			sightRange: 38,
			hearingMult: 0.55,
			calloutDelayMs: 2500,
			headLevelWeight: 0.16,
			idlePitchBias: -0.14,
			preAimDiscipline: 0.14,
			slicePie: false,
			flickSpeedRad: 5.4,
			trackSpeedRad: 4.5,
			overshootMinDeg: 8.5,
			overshootMaxDeg: 15.0,
			aimSwayDeg: 1.65,
			aimErrorDeg: 2.75,
			headAimChance: 0.02,
			sprayControl: 0.08,
			sprayVertControl: 0.08,
			sprayHorizControl: 0.04,
			sprayLateHorizMult: 0.25,
			sprayMicroErrorDeg: 2.45,
			burstDiscipline: 0.16,
			recoilResetDiscipline: 0.22,
			maxSprayBeforeReset: 22,
			killConfirmMs: 360,
			counterStrafeSkill: 0.10,
			counterStrafeSpeedMult: 3.20,
			adStrafeSkill: 0.08,
			jiggleChance: 0.04,
			crouchSprayChance: 0.22,
			walkStealthSkill: 0.08,
			antiFlashChance: 0.03,
			antiFlashReactionMs: 340,
			utilSkill: 0.12,
			ecoDiscipline: 0.15,
			tradeSkill: 0.14,
			retakeCoord: 0.12,
			fakeDefuseSkill: 0.04,
			triggerDiscipline: 0.02,
			rotateDelayMs: 3400,
			awpDiscipline: 0.20,
			stratDepth: 0.15
		},
		{
			id: 'nova',
			rank: 2,
			label: 'GOLD NOVA',
			shortLabel: 'GN',
			color: '#d4a64a',
			summary: '340–470ms reaction · basic angle holds · occasional crouch bursts · simple buys',
			reactionMinMs: 340,
			reactionMaxMs: 470,
			surprisePenaltyMs: 155,
			peripheralPenaltyMs: 105,
			partialCoverPenaltyMs: 95,
			perceptionIntervalMs: 95,
			fovHalfDeg: 52,
			fovealHalfDeg: 16,
			sightRange: 46,
			hearingMult: 0.72,
			calloutDelayMs: 1650,
			headLevelWeight: 0.38,
			idlePitchBias: -0.07,
			preAimDiscipline: 0.36,
			slicePie: false,
			flickSpeedRad: 7.4,
			trackSpeedRad: 6.4,
			overshootMinDeg: 5.8,
			overshootMaxDeg: 10.8,
			aimSwayDeg: 1.08,
			aimErrorDeg: 1.90,
			headAimChance: 0.10,
			sprayControl: 0.34,
			sprayVertControl: 0.34,
			sprayHorizControl: 0.18,
			sprayLateHorizMult: 0.40,
			sprayMicroErrorDeg: 1.55,
			burstDiscipline: 0.38,
			recoilResetDiscipline: 0.42,
			maxSprayBeforeReset: 16,
			killConfirmMs: 280,
			counterStrafeSkill: 0.34,
			counterStrafeSpeedMult: 2.35,
			adStrafeSkill: 0.22,
			jiggleChance: 0.14,
			crouchSprayChance: 0.40,
			walkStealthSkill: 0.24,
			antiFlashChance: 0.15,
			antiFlashReactionMs: 260,
			utilSkill: 0.30,
			ecoDiscipline: 0.36,
			tradeSkill: 0.32,
			retakeCoord: 0.28,
			fakeDefuseSkill: 0.14,
			triggerDiscipline: 0.08,
			rotateDelayMs: 2300,
			awpDiscipline: 0.42,
			stratDepth: 0.35
		},
		{
			id: 'mg',
			rank: 3,
			label: 'MASTER GUARDIAN',
			shortLabel: 'MG',
			color: '#4ea8de',
			summary: '255–345ms reaction · head-level pre-aim · intermittent counter-strafe · basic execs',
			reactionMinMs: 255,
			reactionMaxMs: 345,
			surprisePenaltyMs: 115,
			peripheralPenaltyMs: 75,
			partialCoverPenaltyMs: 70,
			perceptionIntervalMs: 78,
			fovHalfDeg: 55,
			fovealHalfDeg: 18,
			sightRange: 56,
			hearingMult: 0.85,
			calloutDelayMs: 1050,
			headLevelWeight: 0.62,
			idlePitchBias: -0.025,
			preAimDiscipline: 0.60,
			slicePie: true,
			flickSpeedRad: 9.8,
			trackSpeedRad: 8.6,
			overshootMinDeg: 3.8,
			overshootMaxDeg: 7.4,
			aimSwayDeg: 0.68,
			aimErrorDeg: 1.25,
			headAimChance: 0.20,
			sprayControl: 0.58,
			sprayVertControl: 0.62,
			sprayHorizControl: 0.42,
			sprayLateHorizMult: 0.35,
			sprayMicroErrorDeg: 0.95,
			burstDiscipline: 0.62,
			recoilResetDiscipline: 0.65,
			maxSprayBeforeReset: 12,
			killConfirmMs: 215,
			counterStrafeSkill: 0.62,
			counterStrafeSpeedMult: 1.50,
			adStrafeSkill: 0.48,
			jiggleChance: 0.30,
			crouchSprayChance: 0.56,
			walkStealthSkill: 0.48,
			antiFlashChance: 0.38,
			antiFlashReactionMs: 210,
			utilSkill: 0.54,
			ecoDiscipline: 0.64,
			tradeSkill: 0.54,
			retakeCoord: 0.50,
			fakeDefuseSkill: 0.28,
			triggerDiscipline: 0.22,
			rotateDelayMs: 1450,
			awpDiscipline: 0.64,
			stratDepth: 0.60
		},
		{
			id: 'le',
			rank: 4,
			label: 'LEGENDARY EAGLE',
			shortLabel: 'LE',
			color: '#7b6cf6',
			summary: '210–275ms reaction · crisp counter-strafing · shoulder peeks · purposeful Dust 2 utility',
			reactionMinMs: 210,
			reactionMaxMs: 275,
			surprisePenaltyMs: 85,
			peripheralPenaltyMs: 55,
			partialCoverPenaltyMs: 52,
			perceptionIntervalMs: 65,
			fovHalfDeg: 57,
			fovealHalfDeg: 20,
			sightRange: 66,
			hearingMult: 0.96,
			calloutDelayMs: 660,
			headLevelWeight: 0.80,
			idlePitchBias: -0.008,
			preAimDiscipline: 0.80,
			slicePie: true,
			flickSpeedRad: 12.6,
			trackSpeedRad: 11.0,
			overshootMinDeg: 2.5,
			overshootMaxDeg: 5.2,
			aimSwayDeg: 0.48,
			aimErrorDeg: 0.90,
			headAimChance: 0.38,
			sprayControl: 0.74,
			sprayVertControl: 0.75,
			sprayHorizControl: 0.64,
			sprayLateHorizMult: 0.48,
			sprayMicroErrorDeg: 0.55,
			burstDiscipline: 0.78,
			recoilResetDiscipline: 0.80,
			maxSprayBeforeReset: 10,
			killConfirmMs: 165,
			counterStrafeSkill: 0.82,
			counterStrafeSpeedMult: 1.15,
			adStrafeSkill: 0.70,
			jiggleChance: 0.52,
			crouchSprayChance: 0.68,
			walkStealthSkill: 0.76,
			antiFlashChance: 0.64,
			antiFlashReactionMs: 170,
			utilSkill: 0.76,
			ecoDiscipline: 0.84,
			tradeSkill: 0.75,
			retakeCoord: 0.72,
			fakeDefuseSkill: 0.56,
			triggerDiscipline: 0.42,
			rotateDelayMs: 920,
			awpDiscipline: 0.80,
			stratDepth: 0.80
		},
		{
			id: 'global',
			rank: 5,
			label: 'GLOBAL ELITE',
			shortLabel: 'GE',
			color: '#f06543',
			summary: '175–230ms reaction · tight pre-aim & spray control · anti-flash turns · coordinated retakes',
			reactionMinMs: 175,
			reactionMaxMs: 230,
			surprisePenaltyMs: 60,
			peripheralPenaltyMs: 40,
			partialCoverPenaltyMs: 38,
			perceptionIntervalMs: 52,
			fovHalfDeg: 59,
			fovealHalfDeg: 22,
			sightRange: 76,
			hearingMult: 1.06,
			calloutDelayMs: 410,
			headLevelWeight: 0.91,
			idlePitchBias: 0,
			preAimDiscipline: 0.91,
			slicePie: true,
			flickSpeedRad: 15.6,
			trackSpeedRad: 13.8,
			overshootMinDeg: 1.5,
			overshootMaxDeg: 3.4,
			aimSwayDeg: 0.34,
			aimErrorDeg: 0.62,
			headAimChance: 0.60,
			sprayControl: 0.84,
			sprayVertControl: 0.84,
			sprayHorizControl: 0.80,
			sprayLateHorizMult: 0.93,
			sprayMicroErrorDeg: 0.36,
			burstDiscipline: 0.89,
			recoilResetDiscipline: 0.91,
			maxSprayBeforeReset: 9,
			killConfirmMs: 130,
			counterStrafeSkill: 0.93,
			counterStrafeSpeedMult: 1.00,
			adStrafeSkill: 0.86,
			jiggleChance: 0.70,
			crouchSprayChance: 0.74,
			walkStealthSkill: 0.90,
			antiFlashChance: 0.83,
			antiFlashReactionMs: 140,
			utilSkill: 0.89,
			ecoDiscipline: 0.94,
			tradeSkill: 0.89,
			retakeCoord: 0.88,
			fakeDefuseSkill: 0.80,
			triggerDiscipline: 0.62,
			rotateDelayMs: 580,
			awpDiscipline: 0.91,
			stratDepth: 0.92
		},
		{
			id: 'pro',
			rank: 6,
			label: 'PRO',
			shortLabel: 'PRO',
			color: '#f4c430',
			summary: '135–180ms elite human reaction · surgical pre-aim & counter-strafing · full Dust 2 stratbook & clutch IQ',
			reactionMinMs: 135,
			reactionMaxMs: 180,
			surprisePenaltyMs: 42,
			peripheralPenaltyMs: 28,
			partialCoverPenaltyMs: 26,
			perceptionIntervalMs: 42,
			fovHalfDeg: 61,
			fovealHalfDeg: 24,
			sightRange: 88,
			hearingMult: 1.15,
			calloutDelayMs: 250,
			headLevelWeight: 0.97,
			idlePitchBias: 0,
			preAimDiscipline: 0.97,
			slicePie: true,
			flickSpeedRad: 19.0,
			trackSpeedRad: 16.5,
			overshootMinDeg: 0.8,
			overshootMaxDeg: 2.1,
			aimSwayDeg: 0.24,
			aimErrorDeg: 0.44,
			headAimChance: 0.78,
			sprayControl: 0.91,
			sprayVertControl: 0.91,
			sprayHorizControl: 0.89,
			sprayLateHorizMult: 0.95,
			sprayMicroErrorDeg: 0.22,
			burstDiscipline: 0.96,
			recoilResetDiscipline: 0.97,
			maxSprayBeforeReset: 9,
			killConfirmMs: 105,
			counterStrafeSkill: 0.98,
			counterStrafeSpeedMult: 0.94,
			adStrafeSkill: 0.94,
			jiggleChance: 0.84,
			crouchSprayChance: 0.78,
			walkStealthSkill: 0.96,
			antiFlashChance: 0.93,
			antiFlashReactionMs: 115,
			utilSkill: 0.96,
			ecoDiscipline: 0.98,
			tradeSkill: 0.96,
			retakeCoord: 0.96,
			fakeDefuseSkill: 0.92,
			triggerDiscipline: 0.82,
			rotateDelayMs: 360,
			awpDiscipline: 0.97,
			stratDepth: 1.0
		}
	];

	var TIER_ORDER = [];
	var TIER_MAP = {};
	for (var ti = 0; ti < TIERS.length; ti++) {
		TIER_ORDER.push(TIERS[ti].id);
		TIER_MAP[TIERS[ti].id] = TIERS[ti];
	}

	var LEGACY_TIER_MAP = {
		recruit: 'silver',
		regular: 'mg',
		veteran: 'le',
		elite: 'global',
		ace: 'pro'
	};

	var DEFAULT_TIER = 'mg';

	function normalizeTier(key) {
		if (!key) return DEFAULT_TIER;
		var k = String(key).toLowerCase().trim();
		if (TIER_MAP[k]) return k;
		if (LEGACY_TIER_MAP[k]) return LEGACY_TIER_MAP[k];
		return DEFAULT_TIER;
	}

	function getTier(key) {
		return TIER_MAP[normalizeTier(key)] || TIER_MAP[DEFAULT_TIER];
	}

	/* ======================================================================
	   2. WEAPON ENGAGEMENT RANGE & ROLE PROFILES (paired with live CS2 sprayPattern)
	   ====================================================================== */
	/* Engagement range & class metadata; actual recoil/spray curves come live from
	   CSRangeContent.WEAPONS[id].sprayPattern & engineCtx.getBotRecoilState(botId)! */
	var SPRAY_PROFILES = {
		ak47:      { tapDist: 28, burstDist: 14, preferredMin: 8,  preferredMax: 34 },
		m4a4:      { tapDist: 30, burstDist: 15, preferredMin: 8,  preferredMax: 34 },
		m4a1s:     { tapDist: 32, burstDist: 16, preferredMin: 9,  preferredMax: 36 },
		galil:     { tapDist: 25, burstDist: 13, preferredMin: 7,  preferredMax: 28 },
		famas:     { tapDist: 25, burstDist: 13, preferredMin: 7,  preferredMax: 28 },
		sg553:     { tapDist: 32, burstDist: 16, preferredMin: 10, preferredMax: 38 },
		aug:       { tapDist: 32, burstDist: 16, preferredMin: 10, preferredMax: 38 },
		mp9:       { tapDist: 24, burstDist: 15, preferredMin: 3,  preferredMax: 16, runAndGun: true },
		mac10:     { tapDist: 22, burstDist: 14, preferredMin: 3,  preferredMax: 15, runAndGun: true },
		ump45:     { tapDist: 24, burstDist: 14, preferredMin: 4,  preferredMax: 18, runAndGun: true },
		mp7:       { tapDist: 24, burstDist: 15, preferredMin: 4,  preferredMax: 18, runAndGun: true },
		mp5sd:     { tapDist: 24, burstDist: 15, preferredMin: 4,  preferredMax: 19, runAndGun: true },
		p90:       { tapDist: 24, burstDist: 16, preferredMin: 3,  preferredMax: 18, runAndGun: true },
		bizon:     { tapDist: 22, burstDist: 14, preferredMin: 3,  preferredMax: 16, runAndGun: true },
		awp:       { tapDist: 0,  burstDist: 0,  preferredMin: 16, preferredMax: 65, sniper: true, boltSniper: true },
		ssg08:     { tapDist: 0,  burstDist: 0,  preferredMin: 14, preferredMax: 58, sniper: true, boltSniper: true },
		scar20:    { tapDist: 0,  burstDist: 0,  preferredMin: 16, preferredMax: 60, sniper: true, autoSniper: true },
		g3sg1:     { tapDist: 0,  burstDist: 0,  preferredMin: 16, preferredMax: 60, sniper: true, autoSniper: true },
		deagle:    { tapDist: 6,  burstDist: 0,  preferredMin: 6,  preferredMax: 32, precisionPistol: true },
		r8:        { tapDist: 6,  burstDist: 0,  preferredMin: 6,  preferredMax: 32, precisionPistol: true },
		usp:       { tapDist: 14, burstDist: 6,  preferredMin: 5,  preferredMax: 24 },
		p2000:     { tapDist: 14, burstDist: 6,  preferredMin: 5,  preferredMax: 24 },
		glock:     { tapDist: 12, burstDist: 6,  preferredMin: 3,  preferredMax: 18, runAndGun: true },
		p250:      { tapDist: 14, burstDist: 6,  preferredMin: 4,  preferredMax: 20 },
		fiveseven: { tapDist: 14, burstDist: 6,  preferredMin: 4,  preferredMax: 20 },
		tec9:      { tapDist: 14, burstDist: 6,  preferredMin: 3,  preferredMax: 16, runAndGun: true },
		cz75:      { tapDist: 18, burstDist: 10, preferredMin: 3,  preferredMax: 15, runAndGun: true },
		dualies:   { tapDist: 14, burstDist: 7,  preferredMin: 3,  preferredMax: 16, runAndGun: true },
		nova:      { tapDist: 0,  burstDist: 0,  preferredMin: 2,  preferredMax: 11, shotgun: true },
		xm1014:    { tapDist: 0,  burstDist: 0,  preferredMin: 2,  preferredMax: 12, shotgun: true },
		mag7:      { tapDist: 0,  burstDist: 0,  preferredMin: 2,  preferredMax: 11, shotgun: true },
		sawedoff:  { tapDist: 0,  burstDist: 0,  preferredMin: 2,  preferredMax: 9,  shotgun: true },
		m249:      { tapDist: 28, burstDist: 16, preferredMin: 6,  preferredMax: 26 },
		negev:     { tapDist: 45, burstDist: 35, preferredMin: 6,  preferredMax: 28, negevBeam: true },
		zeus:      { tapDist: 0,  burstDist: 0,  preferredMin: 1,  preferredMax: 3.2, shotgun: true }
	};

	function getSprayProfile(weaponId, weaponDef) {
		if (weaponId && SPRAY_PROFILES[weaponId]) return SPRAY_PROFILES[weaponId];
		var cat = weaponDef && weaponDef.category;
		if (cat === 'SNIPER') return SPRAY_PROFILES.awp;
		if (cat === 'SMG') return SPRAY_PROFILES.mp9;
		if (cat === 'SHOTGUN') return SPRAY_PROFILES.nova;
		if (cat === 'MG') return (weaponDef && weaponDef.negevBeam) ? SPRAY_PROFILES.negev : SPRAY_PROFILES.m249;
		if (cat === 'RIFLE') return SPRAY_PROFILES.ak47;
		if (weaponDef && weaponDef.inaccuracyMove != null && weaponDef.inaccuracyMove <= 0.016) return SPRAY_PROFILES.glock;
		return SPRAY_PROFILES.p250;
	}

	function weaponTierRank(id) {
		if (!id) return 0;
		switch (id) {
			case 'awp': return 10;
			case 'ak47': case 'm4a4': case 'm4a1s': case 'sg553': case 'aug': return 9;
			case 'scar20': case 'g3sg1': return 8;
			case 'galil': case 'famas': case 'ssg08': return 7;
			case 'p90': case 'mp9': case 'mac10': case 'mp7': case 'mp5sd': case 'ump45': return 5;
			case 'xm1014': case 'mag7': case 'nova': case 'sawedoff': case 'bizon': case 'negev': case 'm249': return 4;
			case 'deagle': case 'fiveseven': case 'tec9': case 'cz75': case 'r8': return 3;
			case 'p250': case 'dualies': return 2;
			case 'usp': case 'glock': case 'p2000': return 1;
			default: return 0;
		}
	}

	/* ======================================================================
	   3. DUST 2 STRATBOOK (T EXECUTES / DEFAULTS & CT SETUPS)
	   ====================================================================== */
	var T_STRATS = [
		{
			id: 'DEFAULT_MID',
			name: 'DEFAULT MID',
			site: 'A',
			split: true,
			minStratDepth: 0.35,
			execTimeSec: 32,
			roles: ['ENTRY', 'REFRAG', 'AWPER', 'IGL', 'LURKER'],
			lanes: ['long', 'long', 'short', 'short', 'tunnels'],
			utilTags: ['a_short', 'a_long', 'b_split']
		},
		{
			id: 'A_LONG_EXEC',
			name: 'A LONG EXEC',
			site: 'A',
			split: false,
			minStratDepth: 0.0,
			execTimeSec: 12,
			roles: ['ENTRY', 'REFRAG', 'IGL', 'AWPER', 'LURKER'],
			lanes: ['long', 'long', 'long', 'long', 'short'],
			utilTags: ['a_long', 'a_short']
		},
		{
			id: 'A_SPLIT',
			name: 'A SPLIT',
			site: 'A',
			split: true,
			minStratDepth: 0.45,
			execTimeSec: 18,
			roles: ['ENTRY', 'REFRAG', 'IGL', 'ENTRY', 'AWPER'],
			lanes: ['short', 'short', 'short', 'long', 'long'],
			utilTags: ['a_short', 'a_long']
		},
		{
			id: 'B_SPLIT',
			name: 'B SPLIT',
			site: 'B',
			split: true,
			minStratDepth: 0.50,
			execTimeSec: 20,
			roles: ['ENTRY', 'REFRAG', 'IGL', 'ENTRY', 'LURKER'],
			lanes: ['midToB', 'midToB', 'midToB', 'tunnels', 'tunnels'],
			utilTags: ['b_split', 'b_rush', 'a_short']
		},
		{
			id: 'FAST_B_RUSH',
			name: 'FAST B RUSH',
			site: 'B',
			split: false,
			minStratDepth: 0.0,
			execTimeSec: 4,
			roles: ['ENTRY', 'REFRAG', 'ENTRY', 'IGL', 'LURKER'],
			lanes: ['tunnels', 'tunnels', 'tunnels', 'tunnels', 'tunnels'],
			utilTags: ['b_rush']
		},
		{
			id: 'FAKE_A_GO_B',
			name: 'FAKE A -> B',
			site: 'B',
			split: true,
			fakeSite: 'A',
			minStratDepth: 0.72,
			execTimeSec: 24,
			roles: ['ENTRY', 'REFRAG', 'IGL', 'LURKER', 'AWPER'],
			lanes: ['tunnels', 'tunnels', 'tunnels', 'long', 'short'],
			utilTags: ['a_long', 'b_rush', 'b_split']
		}
	];

	var CT_SETUPS = [
		{
			id: 'STD_2_1_2',
			name: '2-1-2 STANDARD',
			minStratDepth: 0.0,
			assignments: [
				{ site: 'A', area: 'A', role: 'A ANCHOR', holdIdx: 0 },
				{ site: 'A', area: 'A', role: 'A SHORT', holdIdx: 1 },
				{ site: 'MID', area: 'MID', role: 'MID ROTATOR', holdIdx: 0 },
				{ site: 'B', area: 'B', role: 'B ANCHOR', holdIdx: 0 },
				{ site: 'B', area: 'B', role: 'B SUPPORT', holdIdx: 1 }
			]
		},
		{
			id: 'LONG_CONTROL_3A',
			name: '3A LONG CONTROL',
			minStratDepth: 0.45,
			assignments: [
				{ site: 'A', area: 'A', role: 'A ANCHOR', holdIdx: 0, earlyAggro: 'long' },
				{ site: 'A', area: 'A', role: 'A SUPPORT', holdIdx: 2, earlyAggro: 'long' },
				{ site: 'A', area: 'A', role: 'A SHORT', holdIdx: 1 },
				{ site: 'MID', area: 'MID', role: 'MID ROTATOR', holdIdx: 0 },
				{ site: 'B', area: 'B', role: 'B ANCHOR', holdIdx: 0 }
			]
		},
		{
			id: 'MID_AGGRO_2_2_1',
			name: 'MID AGGRO',
			minStratDepth: 0.55,
			assignments: [
				{ site: 'A', area: 'A', role: 'A ANCHOR', holdIdx: 0 },
				{ site: 'MID', area: 'MID', role: 'MID AWPER', holdIdx: 0 },
				{ site: 'MID', area: 'MID', role: 'A SHORT', holdIdx: 1 },
				{ site: 'B', area: 'B', role: 'B ANCHOR', holdIdx: 0 },
				{ site: 'B', area: 'B', role: 'B SUPPORT', holdIdx: 1 }
			]
		},
		{
			id: 'B_HEAVY',
			name: 'B HEAVY',
			minStratDepth: 0.40,
			assignments: [
				{ site: 'A', area: 'A', role: 'A ANCHOR', holdIdx: 0 },
				{ site: 'MID', area: 'MID', role: 'MID ROTATOR', holdIdx: 0 },
				{ site: 'B', area: 'B', role: 'B ANCHOR', holdIdx: 0 },
				{ site: 'B', area: 'B', role: 'B SUPPORT', holdIdx: 1 },
				{ site: 'B', area: 'B', role: 'B ROTATOR', holdIdx: 2 }
			]
		}
	];

	/* ======================================================================
	   4. MAP TACTICAL ADAPTER (defensive access to map-dust2.js metadata)
	   ====================================================================== */
	function getWorldTactical(world) {
		if (!world) return {};
		return world.tactical || {};
	}

	function getWorldSites(world) {
		return (world && Array.isArray(world.sites)) ? world.sites : [];
	}

	function findSite(world, siteId) {
		var sites = getWorldSites(world);
		for (var i = 0; i < sites.length; i++) {
			if (sites[i].id === siteId) return sites[i];
		}
		return sites[0] || { id: 'A', x: 24, y: 3, z: -26, r: 8 };
	}

	function getWorldHolds(world, key) {
		var tac = getWorldTactical(world);
		var holds = tac.holds || tac.anchors || (world && world.holds) || {};
		var list = holds[key];
		if (Array.isArray(list) && list.length) return list;
		if (key === 'ctMid') return holds.ctA || holds.ctB || [];
		if (key === 'tA') return holds.ctA || [];
		if (key === 'tB') return holds.ctB || [];
		return [];
	}

	function getWorldRoutes(world, site, lane) {
		var tac = getWorldTactical(world);
		var routes = tac.routes || (world && world.routes) || {};
		var siteRoutes = routes[site] || routes.A || {};
		if (siteRoutes[lane] && siteRoutes[lane].length) return siteRoutes[lane];
		/* Fallback mappings between semantic lane names and legacy main/flank */
		if (lane === 'long' && siteRoutes.main) return siteRoutes.main;
		if (lane === 'short' && siteRoutes.flank) return siteRoutes.flank;
		if (lane === 'tunnels' && siteRoutes.main) return siteRoutes.main;
		if (lane === 'midToB' && siteRoutes.flank) return siteRoutes.flank;
		return siteRoutes.main || siteRoutes.flank || [];
	}

	function getWorldPreAims(world) {
		var tac = getWorldTactical(world);
		return Array.isArray(tac.preAimAngles) ? tac.preAimAngles : [];
	}

	function getWorldLineups(world) {
		var tac = getWorldTactical(world);
		return Array.isArray(tac.utilityLineups) ? tac.utilityLineups : [];
	}

	function getWorldRetakeStaging(world, siteId) {
		var tac = getWorldTactical(world);
		var rs = tac.retakeStaging || tac.retakePoints || {};
		if (Array.isArray(rs[siteId]) && rs[siteId].length) return rs[siteId];
		return getWorldHolds(world, siteId === 'A' ? 'ctA' : 'ctB');
	}

	function getWorldPostPlant(world, siteId) {
		var tac = getWorldTactical(world);
		var pp = tac.postPlant || {};
		if (Array.isArray(pp[siteId]) && pp[siteId].length) return pp[siteId];
		return getWorldHolds(world, siteId === 'A' ? 'tA' : 'tB');
	}

	function getWorldChokes(world) {
		var tac = getWorldTactical(world);
		return Array.isArray(tac.chokes) ? tac.chokes : (Array.isArray(tac.chokepoints) ? tac.chokepoints : []);
	}

	function getWorldOffAngles(world, siteId) {
		var tac = getWorldTactical(world);
		var oa = tac.offAngles;
		if (!oa) return [];
		if (Array.isArray(oa)) return oa;
		return Array.isArray(oa[siteId]) ? oa[siteId] : [];
	}

	function getWorldCrossfires(world, siteId) {
		var tac = getWorldTactical(world);
		var cf = tac.crossfires;
		if (!cf) return [];
		if (Array.isArray(cf)) return cf;
		return Array.isArray(cf[siteId]) ? cf[siteId] : [];
	}

	function getPlantSpots(world, siteId) {
		var site = findSite(world, siteId);
		if (site && Array.isArray(site.plantSpots) && site.plantSpots.length) return site.plantSpots;
		if (world && world.plantSpots && Array.isArray(world.plantSpots[siteId]) && world.plantSpots[siteId].length) {
			return world.plantSpots[siteId];
		}
		return [{ x: site.x, y: site.y || 0, z: site.z, name: 'Default' }];
	}

	/* ======================================================================
	   5. MATCH AI CONTROLLER
	   ====================================================================== */
	function MatchAIController(engine) {
		this.engine = engine;
		this.bots = {};          /* botId -> brain state */
		this.teamState = {
			CT: this._makeTeamState('CT'),
			T: this._makeTeamState('T')
		};
		this.stratMemory = {
			CT: { setups: {}, siteHits: { A: 0, B: 0 }, lossStreak: 0, rounds: 0 },
			T: { strats: {}, siteSuccess: { A: 0, B: 0 }, lossStreak: 0, rounds: 0 }
		};
		this.roundInfo = { round: 1, phase: 'freeze', liveAt: 0, startAt: 0 };
		this.lastMacroTick = 0;
		this.activeFlashes = []; /* In-flight flashbangs for anti-flash turning */
		this.pendingCallouts = []; /* Delayed human comms queue */
		this.buyPlanDone = false;
		this.dropCheckDone = false;
		this.matchSettings = {};
	}

	MatchAIController.prototype._makeTeamState = function (team) {
		return {
			team: team,
			tierId: DEFAULT_TIER,
			econMode: 'FULL BUY',
			econRound: 0,
			avgMoney: 800,
			strat: null,
			stratName: team === 'T' ? 'DEFAULT MID' : '2-1-2 STANDARD',
			targetSite: 'A',
			fakeActive: false,
			execCommitted: false,
			bombPlantedAt: 0,
			retakeStartAt: 0,
			retakeGoAt: 0,
			intel: {}, /* enemyId -> { x, y, z, t, callout, sourceId, confident, weaponCat } */
			lastCallout: null,
			usedLineups: {},
			entryVictim: null, /* { x, y, z, killerId, killerX, killerY, killerZ, t } */
			aliveCount: 5
		};
	};

	MatchAIController.prototype._tierOf = function (team) {
		var raw = this.engine && this.engine.getTierForTeam ? this.engine.getTierForTeam(team) : DEFAULT_TIER;
		return getTier(raw);
	};

	MatchAIController.prototype._now = function () {
		return this.engine && this.engine.getNow ? this.engine.getNow() : performance.now();
	};

	MatchAIController.prototype._floorY = function (x, z, refY) {
		if (this.engine && this.engine.getFloorY) return this.engine.getFloorY(x, z, refY);
		var w = this.engine && this.engine.world;
		if (w && w.getFloorY) return w.getFloorY(x, z, refY);
		return refY || 0;
	};

	MatchAIController.prototype._calloutAt = function (x, z, y) {
		if (this.engine && this.engine.getCallout) return this.engine.getCallout(x, z, y);
		var w = this.engine && this.engine.world;
		if (w && w.calloutAt) return w.calloutAt(x, z, y);
		if (w && w.getCallout) return w.getCallout(x, z, y);
		return 'MID';
	};

	MatchAIController.prototype._snapFree = function (x, z, r, refY) {
		if (this.engine && this.engine.snapFreePoint) return this.engine.snapFreePoint(x, z, r || 0.44, refY);
		return { x: x, y: this._floorY(x, z, refY), z: z };
	};

	MatchAIController.prototype._hasLOS = function (ax, ay, az, bx, by, bz, opts) {
		/* Smoke check (defensive even if engine.hasLOS also checks) */
		var smokes = this.engine && this.engine.getSmokes ? this.engine.getSmokes() : null;
		if (smokes && smokes.length && !(opts && opts.ignoreSmoke)) {
			for (var i = 0; i < smokes.length; i++) {
				var sm = smokes[i];
				var sy = sm.y != null ? sm.y : (this._floorY(sm.x, sm.z, ay) + 1.4);
				if (segmentHitsSphere(ax, ay, az, bx, by, bz, sm.x, sy, sm.z, (sm.radius || 3.6) * 0.95)) {
					return false;
				}
			}
		}
		if (this.engine && this.engine.hasLOS) {
			return !!this.engine.hasLOS(ax, ay, az, bx, by, bz, opts);
		}
		return true;
	};

	MatchAIController.prototype._weaponPrice = function (id, team) {
		if (!id) return 0;
		var w = this.engine && this.engine.getWeaponDef ? this.engine.getWeaponDef(id) : null;
		if (w && w.price != null) return w.price;
		var u = this.engine && this.engine.getUtilityDef ? this.engine.getUtilityDef(id) : null;
		if (u) {
			if (id === 'molotov' && team === 'CT') return u.priceCT || 500;
			return u.price || 0;
		}
		if (id === 'armor') return 650;
		if (id === 'helmet') return 1000;
		if (id === 'kit') return 400;
		return 0;
	};

	/* ======================================================================
	   6. MATCH & ROUND LIFECYCLE
	   ====================================================================== */
	MatchAIController.prototype.onMatchStart = function (settings) {
		this.matchSettings = settings || {};
		this.bots = {};
		this.activeFlashes.length = 0;
		this.pendingCallouts.length = 0;
		this.teamState.CT = this._makeTeamState('CT');
		this.teamState.T = this._makeTeamState('T');
		this.stratMemory = {
			CT: { setups: {}, siteHits: { A: 0, B: 0 }, lossStreak: 0, rounds: 0 },
			T: { strats: {}, siteSuccess: { A: 0, B: 0 }, lossStreak: 0, rounds: 0 }
		};
	};

	MatchAIController.prototype.onRoundStart = function (roundInfo) {
		var now = this._now();
		this.roundInfo = {
			round: (roundInfo && roundInfo.round) || 1,
			ctScore: (roundInfo && roundInfo.ct) || 0,
			tScore: (roundInfo && roundInfo.t) || 0,
			phase: 'freeze',
			startAt: now,
			liveAt: 0
		};
		this.bots = {};
		this.activeFlashes.length = 0;
		this.pendingCallouts.length = 0;
		this.buyPlanDone = false;
		this.dropCheckDone = false;

		this._planTeamRound('CT');
		this._planTeamRound('T');
		this._assignBotsForRound();
	};

	MatchAIController.prototype.onRoundLive = function (now) {
		this.roundInfo.phase = 'live';
		this.roundInfo.liveAt = now || this._now();
		var ids = Object.keys(this.bots);
		for (var i = 0; i < ids.length; i++) {
			var br = this.bots[ids[i]];
			br.stallTimer = 0;
			br.lastProgressAt = this.roundInfo.liveAt;
			br.action = br.team === 'T' ? 'Advancing' : 'Taking Position';
		}
	};

	MatchAIController.prototype.onRoundEnd = function (result) {
		var winner = result && result.winner;
		var cause = result && result.cause;
		if (!winner) return;

		/* Update T strat memory */
		var tState = this.teamState.T;
		var tMem = this.stratMemory.T;
		tMem.rounds++;
		if (tState.strat) {
			var sid = tState.strat.id;
			var st = tMem.strats[sid] || (tMem.strats[sid] = { uses: 0, wins: 0 });
			st.uses++;
			if (winner === 'T') st.wins++;
		}
		if (winner === 'T') {
			tMem.lossStreak = 0;
			tMem.siteSuccess[tState.targetSite] = (tMem.siteSuccess[tState.targetSite] || 0) + 1;
		} else {
			tMem.lossStreak++;
		}

		/* Update CT setup memory */
		var ctState = this.teamState.CT;
		var ctMem = this.stratMemory.CT;
		ctMem.rounds++;
		if (ctState.strat) {
			var cid = ctState.strat.id;
			var cs = ctMem.setups[cid] || (ctMem.setups[cid] = { uses: 0, wins: 0 });
			cs.uses++;
			if (winner === 'CT') cs.wins++;
		}
		if (result && result.bombSite) {
			ctMem.siteHits[result.bombSite] = (ctMem.siteHits[result.bombSite] || 0) + 1;
		} else if (tState.targetSite) {
			ctMem.siteHits[tState.targetSite] = (ctMem.siteHits[tState.targetSite] || 0) + 0.5;
		}
		if (winner === 'CT') ctMem.lossStreak = 0;
		else ctMem.lossStreak++;

		this.roundInfo.phase = 'over';
	};

	/* ======================================================================
	   7. TEAM ECONOMY COORDINATOR & BUY PLANNER
	   ====================================================================== */
	MatchAIController.prototype._computeAvgMoney = function (team, econ, slotState) {
		if (econ && typeof econ.avgMoney === 'number' && isFinite(econ.avgMoney)) {
			return econ.avgMoney;
		}
		if (econ && Array.isArray(econ.slots) && econ.slots.length) {
			var sum = 0, cnt = 0;
			for (var i = 0; i < econ.slots.length; i++) {
				var sl = econ.slots[i];
				if (sl && typeof sl.money === 'number' && isFinite(sl.money)) {
					sum += sl.money;
					cnt++;
				}
			}
			if (cnt > 0) return sum / cnt;
		}
		if (this.engine && this.engine.getAllActors) {
			var actors = this.engine.getAllActors() || [];
			var aSum = 0, aCnt = 0;
			for (var j = 0; j < actors.length; j++) {
				var a = actors[j];
				if (a && a.team === team && typeof a.money === 'number' && isFinite(a.money)) {
					aSum += a.money;
					aCnt++;
				}
			}
			if (aCnt > 0) return aSum / aCnt;
		}
		if (slotState && typeof slotState.money === 'number' && isFinite(slotState.money)) {
			return slotState.money;
		}
		return 800;
	};

	MatchAIController.prototype._planTeamEconomy = function (team, econOverride, slotState) {
		var tier = this._tierOf(team);
		var roundState = this.engine && this.engine.getRoundState ? this.engine.getRoundState() : null;
		var econ = econOverride || (this.engine && this.engine.getTeamEconomy ? this.engine.getTeamEconomy(team) : null);
		var roundNum = (econ && econ.round) || (roundState && roundState.round) || this.roundInfo.round || 1;
		if (roundNum !== this.roundInfo.round) this.roundInfo.round = roundNum;

		var isPistol = (roundNum === 1 || roundNum === 13);
		var avgMoney = this._computeAvgMoney(team, econ, slotState);
		var myScore = team === 'CT' ? ((roundState && roundState.ct) || this.roundInfo.ctScore || 0) : ((roundState && roundState.t) || this.roundInfo.tScore || 0);
		var oppScore = team === 'CT' ? ((roundState && roundState.t) || this.roundInfo.tScore || 0) : ((roundState && roundState.ct) || this.roundInfo.ctScore || 0);
		var isMatchPoint = (myScore >= 12 || oppScore >= 12 || roundNum === 12 || roundNum === 24);
		var fullThresh = team === 'CT' ? 4050 : 3700;
		var halfThresh = 2350;

		var mode = 'FULL BUY';
		if (isPistol) {
			mode = 'PISTOL';
		} else if (isMatchPoint) {
			mode = avgMoney >= fullThresh ? 'FULL BUY' : 'FORCE BUY';
		} else if (avgMoney >= fullThresh) {
			mode = 'FULL BUY';
		} else if (avgMoney >= halfThresh) {
			/* Disciplined teams eco after loss to guarantee a clean full buy next round */
			var lossStreak = (econ && econ.lossStreak != null) ? econ.lossStreak : (this.stratMemory[team] ? this.stratMemory[team].lossStreak : 0);
			if (tier.ecoDiscipline >= 0.7 && lossStreak === 1 && avgMoney < 3050) {
				mode = 'ECO';
			} else {
				mode = 'HALF BUY';
			}
		} else {
			/* Low money: Silver/Nova force recklessly; high tiers coordinate clean Eco */
			if (Math.random() > tier.ecoDiscipline) mode = 'FORCE BUY';
			else mode = 'ECO';
		}

		var ts = this.teamState[team];
		ts.tierId = tier.id;
		ts.econMode = mode;
		ts.econRound = roundNum;
		ts.avgMoney = Math.round(avgMoney);
		return mode;
	};

	MatchAIController.prototype.planBotBuy = function (team, slotIndex, slotState, teamEco) {
		var tier = this._tierOf(team);
		var ts = this.teamState[team] || (this.teamState[team] = this._makeTeamState(team));
		var roundState = this.engine && this.engine.getRoundState ? this.engine.getRoundState() : null;
		var curRound = (teamEco && teamEco.round) || (roundState && roundState.round) || this.roundInfo.round || 1;
		var staleRound = (ts.econRound !== curRound) || (teamEco && teamEco.round && teamEco.round !== this.roundInfo.round);
		var staleLowAvg = !!(slotState && slotState.money >= 2400 && (ts.avgMoney || 0) <= 800 && curRound > 1 && curRound !== 13);

		var mode;
		if (teamEco && teamEco.mode && !staleRound) {
			mode = teamEco.mode;
		} else if (!ts.econMode || staleRound || staleLowAvg) {
			mode = this._planTeamEconomy(team, teamEco, slotState);
		} else {
			mode = ts.econMode;
		}
		var money = clamp(slotState && slotState.money != null ? slotState.money : 800, 0, 16000);
		/* Safety: never keep a rich ($5600+) bot on ECO in non-pistol rounds */
		if (mode === 'ECO' && curRound !== 1 && curRound !== 13 && money >= 5600) {
			mode = 'FULL BUY';
		}
		var survived = !!(slotState && slotState.survived);
		var saved = (slotState && slotState.loadout) || {};
		var role = (slotState && slotState.role) || (slotIndex === 2 ? 'AWPER' : 'RIFLER');

		var primary = survived ? (saved.primary || null) : null;
		var secondary = survived && saved.secondary ? saved.secondary : (team === 'CT' ? 'usp' : 'glock');
		var armor = survived ? (slotState.armor || 0) : 0;
		var helmet = survived ? !!slotState.helmet : false;
		var kit = survived ? !!slotState.kit : false;
		var grenades = survived && saved.grenades ? Object.assign({}, saved.grenades) : {};

		var self = this;
		function spend(cost) {
			if (money >= cost) { money -= cost; return true; }
			return false;
		}
		function buyWeapon(id) {
			var p = self._weaponPrice(id, team);
			if (p > 0 && spend(p)) return id;
			return null;
		}
		function countNades() {
			return (grenades.smoke || 0) + (grenades.flash || 0) + (grenades.he || 0) + (grenades.molotov || 0) + (grenades.decoy || 0);
		}
		function tryBuyNade(type) {
			if (countNades() >= 4) return false;
			if (type === 'flash' && (grenades.flash || 0) >= 2) return false;
			if (type !== 'flash' && (grenades[type] || 0) >= 1) return false;
			var p = self._weaponPrice(type, team);
			if (p > 0 && spend(p)) {
				grenades[type] = (grenades[type] || 0) + 1;
				return true;
			}
			return false;
		}

		/* PISTOL ROUND */
		if (mode === 'PISTOL') {
			if (tier.ecoDiscipline >= 0.45) {
				if (team === 'CT' && slotIndex === 0 && money >= 650) {
					/* One CT anchor buys Defuse Kit + Flash/Smoke on pistol */
					if (spend(400)) { kit = true; }
					tryBuyNade('smoke');
					tryBuyNade('flash');
				} else if (slotIndex === 3 && tier.utilSkill >= 0.55) {
					/* Support buys utility + P250 */
					tryBuyNade('smoke');
					tryBuyNade('flash');
					if (money >= 300) secondary = buyWeapon('p250') || secondary;
				} else if (spend(650)) {
					/* Standard CS2 pistol Kevlar */
					armor = 100;
				}
			} else {
				/* Silver/Nova random pistol buy */
				if (Math.random() < 0.45 && money >= 700) secondary = buyWeapon('deagle') || secondary;
				else if (Math.random() < 0.45 && spend(650)) armor = 100;
			}
			return { primary: primary, secondary: secondary, armor: armor, helmet: helmet, kit: kit, grenades: grenades, buyType: mode };
		}

		/* ECO ROUND (save to ~$2000 for next full buy) */
		if (mode === 'ECO') {
			var floorKeep = 1900;
			if (!primary && money - 300 >= floorKeep && tier.ecoDiscipline >= 0.5 && Math.random() < 0.45) {
				secondary = buyWeapon('p250') || secondary;
			} else if (!primary && money - 700 >= floorKeep && tier.rank >= 4 && Math.random() < 0.35) {
				secondary = buyWeapon('deagle') || secondary;
			}
			if (money - 200 >= floorKeep && Math.random() < tier.utilSkill * 0.6) {
				tryBuyNade('flash');
			}
			return { primary: primary, secondary: secondary, armor: armor, helmet: helmet, kit: kit, grenades: grenades, buyType: mode };
		}

		/* ARMOR FIRST (disciplined CS2 players prioritize armor on buy/force rounds) */
		if (tier.ecoDiscipline >= 0.40 || Math.random() < 0.55) {
			if (armor < 65 || !helmet) {
				var needHelmet = (team === 'T') || (mode !== 'FORCE BUY') || (money >= 4300);
				if (needHelmet && !helmet && money >= 1000) {
					if (spend(armor >= 90 ? 350 : 1000)) { armor = 100; helmet = true; }
				} else if (armor < 65 && money >= 650) {
					if (spend(650)) { armor = 100; }
				}
			}
		}

		/* PRIMARY WEAPON */
		if (!primary || weaponTierRank(primary) < 7) {
			var wantAwp = (role === 'AWPER' || role === 'MID AWPER' || slotIndex === 2) &&
				mode === 'FULL BUY' && money >= 4750 && (tier.awpDiscipline >= 0.45 || Math.random() < 0.35);

			if (wantAwp) {
				primary = buyWeapon('awp') || primary;
			} else if (mode === 'FULL BUY') {
				var rifles = team === 'CT'
					? (tier.rank >= 4 ? ['m4a1s', 'm4a4'] : ['m4a4', 'm4a1s', 'aug', 'famas'])
					: (tier.rank >= 4 ? ['ak47'] : ['ak47', 'sg553', 'galil']);
				var picked = null;
				for (var r = 0; r < rifles.length; r++) {
					var cand = rifles[r];
					if (r === 0 && rifles.length > 1 && Math.random() < 0.45) cand = rifles[1];
					if (money >= this._weaponPrice(cand, team)) { picked = buyWeapon(cand); break; }
				}
				if (!picked) {
					var budget = team === 'CT' ? ['famas', 'mp9', 'ump45'] : ['galil', 'mac10', 'ump45'];
					for (var b = 0; b < budget.length; b++) {
						if (money >= this._weaponPrice(budget[b], team)) { picked = buyWeapon(budget[b]); break; }
					}
				}
				if (picked) primary = picked;
			} else {
				/* HALF BUY / FORCE BUY */
				var forcePool = team === 'CT'
					? ['famas', 'mp9', 'ssg08', 'ump45', 'mp7', 'mag7']
					: ['galil', 'mac10', 'ssg08', 'ump45', 'mp7', 'p90'];
				if (tier.rank <= 2) {
					/* Lower tiers sometimes buy off-meta guns */
					forcePool.push('p90', 'bizon', 'nova');
				}
				for (var f = 0; f < forcePool.length; f++) {
					var fid = forcePool[f];
					if (fid === 'ssg08' && role !== 'AWPER' && role !== 'MID AWPER') continue;
					if (money >= this._weaponPrice(fid, team) && (Math.random() < 0.65 || f === forcePool.length - 1)) {
						primary = buyWeapon(fid) || primary;
						break;
					}
				}
				if (!primary && money >= 700 && Math.random() < 0.55) {
					secondary = buyWeapon('deagle') || secondary;
				} else if (!primary && money >= 500) {
					secondary = buyWeapon(team === 'CT' ? 'fiveseven' : 'tec9') || secondary;
				}
			}
		}

		/* CT DEFUSE KIT (high tiers ensure 2-3 kits on team) */
		if (team === 'CT' && !kit && money >= 400) {
			var kitChance = (slotIndex <= 1 ? 0.85 : 0.45) * (0.25 + tier.ecoDiscipline * 0.75);
			if (Math.random() < kitChance && spend(400)) kit = true;
		}

		/* UTILITY BUY (scaled by tier.utilSkill: Pro buys full exec/retake utility!) */
		var desiredUtil = team === 'T'
			? ['smoke', 'flash', 'molotov', 'flash', 'he']
			: ['smoke', 'molotov', 'flash', 'he', 'flash'];
		for (var u = 0; u < desiredUtil.length; u++) {
			if (countNades() >= 4) break;
			if (Math.random() > tier.utilSkill) continue;
			tryBuyNade(desiredUtil[u]);
		}

		/* Pistol upgrade if rich AWPer */
		if (primary === 'awp' && money >= 1200 && tier.rank >= 4 && secondary !== 'deagle' && secondary !== 'p250') {
			secondary = buyWeapon(team === 'CT' ? 'fiveseven' : 'p250') || secondary;
		}

		return {
			primary: primary,
			secondary: secondary,
			armor: armor,
			helmet: helmet,
			kit: kit,
			grenades: grenades,
			buyType: mode
		};
	};

	MatchAIController.prototype.onBuyPhaseTick = function (dt, now) {
		if (!this.buyPlanDone) {
			this.buyPlanDone = true;
			this._executeTeamBuys();
		}
		if (!this.dropCheckDone && now - (this.roundInfo.startAt || 0) > 650) {
			this.dropCheckDone = true;
			this._executeTeamWeaponDrops();
		}
		/* During freeze time, bots still practice realistic head-height spawn pre-aim */
		var actors = this.engine && this.engine.getAllActors ? this.engine.getAllActors() : [];
		for (var i = 0; i < actors.length; i++) {
			var a = actors[i];
			if (!a || a.isPlayer || !a.alive) continue;
			var br = this._ensureBrain(a);
			this._updateFreezeLook(a, br, dt);
		}
	};

	MatchAIController.prototype._executeTeamBuys = function () {
		if (!this.engine || !this.engine.botBuyLoadout || !this.engine.getAllActors) return;
		var curRound = this.roundInfo.round || 1;
		var isPistol = (curRound === 1 || curRound === 13);
		var actors = this.engine.getAllActors();
		for (var i = 0; i < actors.length; i++) {
			var a = actors[i];
			if (!a || a.isPlayer || !a.alive) continue;
			var br = this._ensureBrain(a);
			var ts = this.teamState[a.team];
			/* Spawn-time planBotBuy already equipped bots on this round; only top up if a bot still has pistol + plenty of cash! */
			var hasPrimary = !!(a.weaponId && weaponTierRank(a.weaponId) >= 4);
			if (hasPrimary || (isPistol && ((a.armor || 0) > 0 || a.kit || (a.money || 0) < 650))) {
				br.buyType = ts ? ts.econMode : br.buyType;
				continue;
			}
			if (!isPistol && (a.money || 0) < 2000) {
				br.buyType = ts ? ts.econMode : br.buyType;
				continue;
			}
			var plan = this.planBotBuy(a.team, a.slotIndex != null ? a.slotIndex : i, {
				money: a.money,
				armor: a.armor,
				helmet: a.hasHelmet,
				kit: a.kit,
				role: br.role,
				survived: hasPrimary,
				loadout: {
					primary: hasPrimary ? a.weaponId : null,
					secondary: null,
					grenades: a.grenades
				}
			}, { mode: ts && ts.econRound === curRound ? ts.econMode : undefined, round: curRound });
			this.engine.botBuyLoadout(a.id, plan);
			br.buyType = plan.buyType;
		}
	};

	MatchAIController.prototype._executeTeamWeaponDrops = function () {
		if (!this.engine || !this.engine.botDropWeaponToAlly || !this.engine.getAllActors) return;
		var actors = this.engine.getAllActors();
		var teams = ['CT', 'T'];
		for (var ti = 0; ti < teams.length; ti++) {
			var team = teams[ti];
			var tier = this._tierOf(team);
			if (tier.ecoDiscipline < 0.72) continue;
			var ts = this.teamState[team];
			if (!ts || ts.econMode === 'ECO' || ts.econMode === 'PISTOL') continue;

			var donors = [];
			var needy = [];
			for (var i = 0; i < actors.length; i++) {
				var a = actors[i];
				if (!a || a.isPlayer || !a.alive || a.team !== team) continue;
				var rank = weaponTierRank(a.weaponId);
				if (rank >= 7 && (a.money || 0) >= 4600) donors.push(a);
				else if (rank <= 3 && (a.money || 0) < 2200) needy.push(a);
			}
			for (var n = 0; n < needy.length && donors.length; n++) {
				var donor = donors.shift();
				var rifle = team === 'CT' ? 'm4a1s' : 'ak47';
				if ((donor.money || 0) >= this._weaponPrice(rifle, team) + 1200) {
					this.engine.botDropWeaponToAlly(donor.id, needy[n].id, rifle);
				}
			}
		}
	};

	/* ======================================================================
	   8. IGL STRAT CALLER & ROLE / ROUTE ASSIGNMENT
	   ====================================================================== */
	MatchAIController.prototype._planTeamRound = function (team) {
		var tier = this._tierOf(team);
		var ts = this.teamState[team];
		ts.tierId = tier.id;
		ts.intel = {};
		ts.lastCallout = null;
		ts.usedLineups = {};
		ts.entryVictim = null;
		ts.execCommitted = false;
		ts.bombPlantedAt = 0;
		ts.retakeStartAt = 0;
		ts.retakeGoAt = 0;
		ts.fakeActive = false;

		/* Only compute fresh team economy if spawn-time planBotBuy hasn't already locked it for this round! */
		var curRound = this.roundInfo.round || 1;
		if (ts.econRound !== curRound || !ts.econMode) {
			this._planTeamEconomy(team);
		} else {
			ts.tierId = tier.id;
		}

		if (team === 'T') {
			var eligible = [];
			var weights = [];
			var tMem = this.stratMemory.T;
			for (var i = 0; i < T_STRATS.length; i++) {
				var s = T_STRATS[i];
				if (s.minStratDepth > tier.stratDepth + 0.05) continue;
				var st = tMem.strats[s.id];
				var winRate = st ? (st.wins + 1) / (st.uses + 2) : 0.52;
				var w = 0.4 + winRate * 1.2;
				if (ts.econMode === 'PISTOL' || ts.econMode === 'ECO') {
					/* Fast pushes & splits work great on eco/pistol */
					if (s.id === 'FAST_B_RUSH' || s.id === 'A_LONG_EXEC') w *= 1.65;
				} else if (tier.stratDepth >= 0.75) {
					if (s.id === 'A_SPLIT' || s.id === 'B_SPLIT' || s.id === 'DEFAULT_MID') w *= 1.35;
				}
				eligible.push(s);
				weights.push(w);
			}
			var chosen = this._weightedPick(eligible, weights) || T_STRATS[0];
			ts.strat = chosen;
			ts.stratName = chosen.name;
			ts.targetSite = chosen.site;
			ts.fakeActive = !!chosen.fakeSite;
			if (chosen.id === 'DEFAULT_MID') {
				ts.targetSite = Math.random() < 0.52 ? 'A' : 'B';
			}
		} else {
			var ctMem = this.stratMemory.CT;
			var ctEligible = [];
			var ctWeights = [];
			for (var j = 0; j < CT_SETUPS.length; j++) {
				var c = CT_SETUPS[j];
				if (c.minStratDepth > tier.stratDepth + 0.05) continue;
				var cst = ctMem.setups[c.id];
				var cWr = cst ? (cst.wins + 1) / (cst.uses + 2) : 0.52;
				var cw = 0.45 + cWr * 1.1;
				/* Adaptive counter-stratting if T favors B or A */
				if (c.id === 'B_HEAVY' && (ctMem.siteHits.B || 0) > (ctMem.siteHits.A || 0) + 1.2) cw *= 1.75;
				if (c.id === 'LONG_CONTROL_3A' && (ctMem.siteHits.A || 0) >= (ctMem.siteHits.B || 0) + 1.0) cw *= 1.55;
				ctEligible.push(c);
				ctWeights.push(cw);
			}
			var ctChosen = this._weightedPick(ctEligible, ctWeights) || CT_SETUPS[0];
			ts.strat = ctChosen;
			ts.stratName = ctChosen.name;
			ts.targetSite = 'A';
		}
	};

	MatchAIController.prototype._weightedPick = function (items, weights) {
		if (!items.length) return null;
		var sum = 0;
		for (var i = 0; i < weights.length; i++) sum += Math.max(0.01, weights[i]);
		var r = Math.random() * sum;
		for (var j = 0; j < items.length; j++) {
			r -= Math.max(0.01, weights[j]);
			if (r <= 0) return items[j];
		}
		return items[items.length - 1];
	};

	MatchAIController.prototype._assignBotsForRound = function () {
		var actors = this.engine && this.engine.getAllActors ? this.engine.getAllActors() : [];
		var world = this.engine && this.engine.world;
		var tBots = [];
		var ctBots = [];
		for (var i = 0; i < actors.length; i++) {
			var a = actors[i];
			if (!a || a.isPlayer || !a.alive) continue;
			if (a.team === 'T') tBots.push(a);
			else if (a.team === 'CT') ctBots.push(a);
		}

		/* Assign T bots */
		var tState = this.teamState.T;
		var tStrat = tState.strat || T_STRATS[0];
		var tSite = tState.targetSite || 'A';
		for (var ti = 0; ti < tBots.length; ti++) {
			var tb = tBots[ti];
			var br = this._ensureBrain(tb);
			var lane = tStrat.lanes[ti % tStrat.lanes.length] || 'long';
			br.role = tb.hasBomb ? 'CARRIER' : (tStrat.roles[ti % tStrat.roles.length] || 'SUPPORT');
			br.lane = lane;
			br.site = (tStrat.fakeSite && ti >= 3) ? tStrat.fakeSite : tSite;
			br.isFaker = !!(tStrat.fakeSite && ti >= 3);
			br.isLurker = (br.role === 'LURKER');
			br.stratIdx = ti;
			br.pairPartnerId = (ti === 1 && tBots[0]) ? tBots[0].id : ((ti === 0 && tBots[1]) ? tBots[1].id : null);

			/* Build waypoints from map tactical routes */
			var routeSite = br.site;
			if (lane === 'long' || lane === 'short') routeSite = 'A';
			else if (lane === 'tunnels' || lane === 'midToB') routeSite = 'B';
			var rawRoute = getWorldRoutes(world, routeSite, lane);
			br.route = [];
			for (var wi = 0; wi < rawRoute.length; wi++) {
				var wp = rawRoute[wi];
				var jitter = wi === rawRoute.length - 1 ? 0.35 : 0.65;
				var sp = this._snapFree(wp.x + rand(-jitter, jitter), wp.z + rand(-jitter, jitter), 0.44, wp.y);
				br.route.push({ x: sp.x, y: sp.y != null ? sp.y : (wp.y || 0), z: sp.z });
			}
			br.routeIdx = 0;
			br.atSite = false;
			br.execWaitUntil = 0;
			br.assignedLineup = this._pickLineupForBot(world, 'T', br, tStrat);
		}

		/* Assign CT bots (using real Dust 2 crossfire pairs & off-angles at higher tiers!) */
		var ctState = this.teamState.CT;
		var ctSetup = ctState.strat || CT_SETUPS[0];
		var ctTier = this._tierOf('CT');
		var crossfireChoice = {
			A: ctTier.preAimDiscipline >= 0.65 ? choice(getWorldCrossfires(world, 'A')) : null,
			B: ctTier.preAimDiscipline >= 0.65 ? choice(getWorldCrossfires(world, 'B')) : null
		};
		var siteAssignedCount = { A: 0, B: 0, MID: 0 };
		for (var ci = 0; ci < ctBots.length; ci++) {
			var cb = ctBots[ci];
			var cbr = this._ensureBrain(cb);
			var asg = ctSetup.assignments[ci % ctSetup.assignments.length];
			cbr.role = asg.role;
			cbr.site = asg.site;
			cbr.homeSite = asg.site;
			cbr.stratIdx = ci;

			var holdKey = asg.area === 'A' ? 'ctA' : (asg.area === 'B' ? 'ctB' : 'ctMid');
			var holds = getWorldHolds(world, holdKey);
			var siteSlot = siteAssignedCount[asg.area] || 0;
			siteAssignedCount[asg.area] = siteSlot + 1;
			var chosenHold = null;
			var cf = crossfireChoice[asg.area];
			if (cf && siteSlot === 0 && cf.a) chosenHold = cf.a;
			else if (cf && siteSlot === 1 && cf.b) chosenHold = cf.b;
			else if (holds.length) {
				/* Prefer AWP hold for AWPer, or off-angle for high-tier anchors */
				var wantAwpHold = (asg.role === 'MID AWPER' || cb.weaponId === 'awp');
				if (wantAwpHold) {
					for (var ha = 0; ha < holds.length; ha++) {
						if (holds[ha].awp) { chosenHold = holds[ha]; break; }
					}
				}
				if (!chosenHold && ctTier.preAimDiscipline >= 0.72 && Math.random() < 0.35) {
					var offs = holds.filter(function (h) { return h.offAngle; });
					if (offs.length) chosenHold = choice(offs);
				}
				if (!chosenHold) chosenHold = holds[asg.holdIdx % holds.length];
			}
			if (chosenHold) {
				var hp = this._snapFree(chosenHold.x, chosenHold.z, 0.44, chosenHold.y);
				cbr.holdPost = {
					x: hp.x,
					y: hp.y != null ? hp.y : (chosenHold.y || this._floorY(hp.x, hp.z, 0)),
					z: hp.z,
					lx: chosenHold.lx != null ? chosenHold.lx : hp.x,
					ly: chosenHold.ly != null ? chosenHold.ly : (hp.y || 0) + 1.45,
					lz: chosenHold.lz != null ? chosenHold.lz : hp.z + 6,
					crouch: !!chosenHold.crouch
				};
			} else {
				var sObj = findSite(world, asg.site === 'B' ? 'B' : 'A');
				cbr.holdPost = { x: sObj.x, y: sObj.y || 0, z: sObj.z, lx: sObj.x, ly: (sObj.y || 0) + 1.45, lz: sObj.z + 8 };
			}
			cbr.assignedLineup = this._pickLineupForBot(world, 'CT', cbr, ctSetup);
		}
	};

	MatchAIController.prototype._pickLineupForBot = function (world, team, br, strat) {
		var tier = this._tierOf(team);
		if (tier.utilSkill < 0.42) return null;
		var lineups = getWorldLineups(world);
		if (!lineups.length) return null;
		var ts = this.teamState[team];
		var brSiteUp = String(br.site || '').toUpperCase();
		var cands = [];
		for (var i = 0; i < lineups.length; i++) {
			var lu = lineups[i];
			if (lu.team && lu.team !== team) continue;
			if (ts.usedLineups[lu.id]) continue;
			/* Skip retake lineups during pre-plant assignment */
			if (lu.strat && String(lu.strat).indexOf('retake') === 0) continue;
			var luSiteUp = String(lu.site || '').toUpperCase();
			if (luSiteUp && brSiteUp && luSiteUp !== brSiteUp && luSiteUp !== 'MID') continue;
			if (team === 'T' && strat && strat.utilTags && lu.strat) {
				if (strat.utilTags.indexOf(lu.strat) !== -1 || lu.strat === strat.id) cands.push(lu);
			} else {
				cands.push(lu);
			}
		}
		if (!cands.length) {
			for (var j = 0; j < lineups.length; j++) {
				var l2 = lineups[j];
				if (l2.team && l2.team !== team) continue;
				if (ts.usedLineups[l2.id]) continue;
				if (l2.strat && String(l2.strat).indexOf('retake') === 0) continue;
				var l2SiteUp = String(l2.site || '').toUpperCase();
				if (!l2SiteUp || l2SiteUp === brSiteUp || l2SiteUp === 'MID') cands.push(l2);
			}
		}
		if (!cands.length) return null;
		var pick = choice(cands);
		ts.usedLineups[pick.id] = true;
		return pick;
	};

	MatchAIController.prototype._ensureBrain = function (actor) {
		var br = this.bots[actor.id];
		if (br) return br;
		var tier = this._tierOf(actor.team);
		br = {
			id: actor.id,
			team: actor.team,
			tierId: tier.id,
			role: actor.role || (actor.team === 'T' ? 'ENTRY' : 'ANCHOR'),
			site: actor.site || 'A',
			homeSite: actor.site || 'A',
			lane: 'long',
			isFaker: false,
			isLurker: false,
			buyType: this.teamState[actor.team] ? this.teamState[actor.team].econMode : 'FULL BUY',
			/* Aim state (continuous human kinematics) */
			aimYaw: actor.yaw || 0,
			aimPitch: actor.pitch || 0,
			desiredYaw: actor.yaw || 0,
			desiredPitch: 0,
			aimPhase: 'idle', /* 'idle' | 'flick' | 'micro' | 'track' */
			flickOvershootYaw: 0,
			flickOvershootPitch: 0,
			flickEndAt: 0,
			flickStarted: false,
			engOffsetYaw: 0,
			engOffsetPitch: 0,
			engOffsetNextAt: 0,
			aimForHead: false,
			swaySeed: rand(0, 100),
			/* Perception & combat */
			nextPerceptionAt: 0,
			targetId: null,
			targetSnapshot: null,
			targetAcquiredAt: 0,
			reactionReadyAt: 0,
			reactionDone: false,
			lastSeenTarget: null,
			triggerHoldUntil: 0,
			killConfirmUntil: 0,
			/* Gunplay & real CS2 recoil tracking */
			shotsInBurst: 0,
			burstTarget: 3,
			burstPauseUntil: 0,
			lastShotAt: 0,
			lastEngineShotAt: 0,
			lastSprayShotCount: 0,
			sprayErrYaw: 0,
			sprayErrPitch: 0,
			nextSemiShotAt: 0,
			fireMode: 'burst',
			awpRepositionUntil: 0,
			awpEscapeDir: null,
			lastRecoilPitchDeg: 0,
			lastRecoilYawDeg: 0,
			lastInaccDeg: 0,
			movingInaccurate: false,
			/* Counter-strafing & movement */
			counterStrafeStartAt: 0,
			counterStrafeUntil: 0,
			csCommitted: true,
			crouchSprayRolled: false,
			strafeDir: Math.random() < 0.5 ? 1 : -1,
			strafeFlipAt: 0,
			jigglePhase: 0,
			jiggleNextAt: 0,
			jiggleAnchor: null,
			crouchUntil: 0,
			/* Anti-flash */
			antiFlashUntil: 0,
			antiFlashYaw: 0,
			/* Navigation & anti-stuck */
			route: [],
			routeIdx: 0,
			atSite: false,
			path: null,
			pathIdx: 0,
			pathGoal: null,
			pathNextAt: 0,
			lastPosX: actor.x,
			lastPosZ: actor.z,
			lastProgressAt: this._now(),
			stallTimer: 0,
			unstuckUntil: 0,
			unstuckDirX: 0,
			unstuckDirZ: 0,
			/* Tactical hold / utility / bomb */
			holdPost: null,
			assignedLineup: null,
			lineupDone: false,
			utilCooldownUntil: 0,
			fakeDefusePhase: 'none', /* 'none' | 'tapped' | 'baiting' | 'sticking' */
			fakeDefuseBaitUntil: 0,
			rotateAt: 0,
			rotateTargetSite: null,
			sliceIdx: 0,
			sliceNextAt: 0,
			/* Sound memory */
			lastHeard: null,
			/* Telemetry */
			action: 'Ready',
			intent: 'Hold',
			mood: 'calm',
			targetCallout: '',
			speedState: 'idle',
			counterStrafing: false
		};
		this.bots[actor.id] = br;
		return br;
	};

	/* ======================================================================
	   9. EVENT HOOKS (SOUND, FLASH, DAMAGE, KILL, BOMB)
	   ====================================================================== */
	MatchAIController.prototype.onSoundEvent = function (ev) {
		if (!ev || this.roundInfo.phase !== 'live') return;
		var now = ev.now || this._now();
		var actors = this.engine && this.engine.getAllActors ? this.engine.getAllActors() : [];
		var baseRadius = ev.radius || (
			ev.type === 'shot' ? 46 :
			ev.type === 'plant' || ev.type === 'defuse' || ev.type === 'fake_defuse' ? 28 :
			ev.type === 'grenade_bounce' || ev.type === 'grenade_pin' ? 20 :
			ev.type === 'reload' || ev.type === 'scope' ? 16 :
			14 /* footstep */
		);

		for (var i = 0; i < actors.length; i++) {
			var a = actors[i];
			if (!a || a.isPlayer || !a.alive) continue;
			if (ev.team && a.team === ev.team) continue;
			var tier = this._tierOf(a.team);
			var maxHear = baseRadius * tier.hearingMult;
			var d = dist3D(a.x, a.y || 0, a.z, ev.x, ev.y || 0, ev.z);
			if (d > maxHear) continue;
			/* Silver/Nova ignore quiet scope/reload/pin sounds */
			if ((ev.type === 'scope' || ev.type === 'reload' || ev.type === 'grenade_pin') && tier.rank <= 2) continue;

			var br = this._ensureBrain(a);
			var priority = (ev.type === 'defuse' || ev.type === 'fake_defuse' || ev.type === 'plant') ? 4 :
				(ev.type === 'shot' ? 3 : (ev.type === 'footstep' ? 2 : 1));
			if (!br.lastHeard || now - br.lastHeard.t > 2200 || priority >= br.lastHeard.priority) {
				br.lastHeard = {
					type: ev.type,
					x: ev.x,
					y: ev.y != null ? ev.y : this._floorY(ev.x, ev.z, a.y || 0),
					z: ev.z,
					t: now,
					priority: priority,
					sourceId: ev.sourceId
				};
			}

			/* High-tier bots share loud audio intel (gunshots, plant/defuse, multi-footsteps) */
			if (priority >= 3 && tier.rank >= 3) {
				this._queueCallout(a.team, ev.x, ev.y || 0, ev.z, a.id, ev.sourceId, tier.calloutDelayMs * 1.15, now, false);
			}
		}
	};

	MatchAIController.prototype.onFlashEvent = function (ev) {
		if (!ev) return;
		var now = ev.now || this._now();
		if (ev.phase === 'detonate') {
			/* Remove detonated flash from active tracking */
			for (var i = this.activeFlashes.length - 1; i >= 0; i--) {
				if (dist3D(this.activeFlashes[i].x, this.activeFlashes[i].y, this.activeFlashes[i].z, ev.x, ev.y || 0, ev.z) < 4) {
					this.activeFlashes.splice(i, 1);
				}
			}
			return;
		}
		if (ev.phase === 'thrown' || ev.phase === 'bounce') {
			var entry = {
				x: ev.x, y: ev.y || 1.2, z: ev.z,
				vx: ev.vx || 0, vy: ev.vy || 0, vz: ev.vz || 0,
				team: ev.team, ownerId: ev.ownerId,
				detonateAt: now + ((ev.fuseLeft != null ? ev.fuseLeft : 1.1) * 1000),
				noticedAt: now
			};
			this.activeFlashes.push(entry);
			this._triggerAntiFlashChecks(entry, now);
		}
	};

	MatchAIController.prototype._triggerAntiFlashChecks = function (fl, now) {
		var actors = this.engine && this.engine.getAllActors ? this.engine.getAllActors() : [];
		/* Predict where flash will pop ~0.5s ahead */
		var dtPred = clamp((fl.detonateAt - now) / 1000, 0.1, 0.65);
		var px = fl.x + fl.vx * dtPred;
		var py = Math.max(0.5, fl.y + fl.vy * dtPred - 4.9 * dtPred * dtPred);
		var pz = fl.z + fl.vz * dtPred;

		for (var i = 0; i < actors.length; i++) {
			var a = actors[i];
			if (!a || a.isPlayer || !a.alive) continue;
			if (a.id === fl.ownerId) continue;
			var d = dist3D(a.x, a.eyeY || ((a.y || 0) + 1.5), a.z, px, py, pz);
			if (d > 20) continue;
			var tier = this._tierOf(a.team);
			if (Math.random() > tier.antiFlashChance) continue;

			var br = this._ensureBrain(a);
			var toFlashYaw = yawToPoint(a.x, a.z, px, pz);
			var angDiff = Math.abs(angleDelta(br.aimYaw, toFlashYaw));
			/* Only need to turn if looking roughly toward the incoming flash */
			if (angDiff > 1.35) continue;

			/* Check if flash is visible or bounced nearby */
			var canReact = d < 12 || this._hasLOS(a.x, a.eyeY || ((a.y || 0) + 1.5), a.z, fl.x, fl.y, fl.z, { ignoreSmoke: false });
			if (!canReact) continue;

			/* Turn ~135° away from flash direction after human reaction delay */
			var turnDir = angleDelta(br.aimYaw, toFlashYaw) >= 0 ? -1 : 1;
			br.antiFlashStartAt = now + tier.antiFlashReactionMs;
			br.antiFlashUntil = fl.detonateAt + 140;
			br.antiFlashYaw = toFlashYaw + turnDir * 2.35;
		}
	};

	MatchAIController.prototype.onDamageEvent = function (ev) {
		if (!ev || !ev.victimId) return;
		var now = ev.now || this._now();
		var br = this.bots[ev.victimId];
		if (!br) return;
		/* Getting shot triggers immediate human threat reflex toward attacker direction */
		if (ev.attackerX != null && ev.attackerZ != null) {
			var tier = this._tierOf(br.team);
			br.lastHeard = {
				type: 'shot',
				x: ev.attackerX,
				y: ev.attackerY || 1.2,
				z: ev.attackerZ,
				t: now,
				priority: 5,
				sourceId: ev.attackerId
			};
			br.nextPerceptionAt = Math.min(br.nextPerceptionAt, now + 20);
			/* Under fire: abort trigger-discipline hold immediately */
			br.triggerHoldUntil = 0;
			/* Alert teammates */
			this._queueCallout(br.team, ev.attackerX, ev.attackerY || 0, ev.attackerZ, br.id, ev.attackerId, tier.calloutDelayMs * 0.7, now, true);
		}
	};

	MatchAIController.prototype.onKillEvent = function (ev) {
		if (!ev) return;
		var now = ev.now || this._now();
		/* Kill confirmation beat for the killer bot (human pause before snapping to next target) */
		if (ev.killerId && this.bots[ev.killerId]) {
			var kbr = this.bots[ev.killerId];
			var kTier = this._tierOf(kbr.team);
			kbr.killConfirmUntil = now + kTier.killConfirmMs * rand(0.8, 1.25);
			kbr.targetId = null;
			kbr.reactionDone = false;
			kbr.shotsInBurst = 0;
			/* AWP kill -> instant unscope & reposition discipline */
			if (ev.weaponId === 'awp' || ev.weaponId === 'ssg08') {
				kbr.awpRepositionUntil = now + rand(900, 1500);
			}
		}
		/* Record refrag opportunity for victim's teammates! */
		if (ev.victimTeam && ev.killerX != null && ev.killerZ != null) {
			var vts = this.teamState[ev.victimTeam];
			if (vts) {
				vts.entryVictim = {
					victimId: ev.victimId,
					x: ev.victimX || ev.killerX,
					y: ev.victimY || 0,
					z: ev.victimZ || ev.killerZ,
					killerId: ev.killerId,
					killerX: ev.killerX,
					killerY: ev.killerY || 0,
					killerZ: ev.killerZ,
					t: now
				};
				var vTier = this._tierOf(ev.victimTeam);
				this._queueCallout(ev.victimTeam, ev.killerX, ev.killerY || 0, ev.killerZ, ev.victimId, ev.killerId, vTier.calloutDelayMs * 0.85, now, true);
			}
		}
	};

	MatchAIController.prototype.onBombEvent = function (ev) {
		if (!ev) return;
		var now = ev.now || this._now();
		if (ev.type === 'planted') {
			var site = ev.site || 'A';
			this.teamState.T.bombPlantedAt = now;
			this.teamState.T.targetSite = site;
			this.teamState.CT.bombPlantedAt = now;
			this.teamState.CT.retakeStartAt = now;
			var ctTier = this._tierOf('CT');
			/* Coordinated retake window: high-tier CTs stage briefly to swing together */
			this.teamState.CT.retakeGoAt = now + (ctTier.retakeCoord >= 0.65 ? 3600 : 800);
			/* Clear CT rotate delays */
			var ids = Object.keys(this.bots);
			for (var i = 0; i < ids.length; i++) {
				var br = this.bots[ids[i]];
				if (br.team === 'CT') {
					br.rotateTargetSite = site;
					br.rotateAt = now + ctTier.rotateDelayMs * 0.45;
					br.fakeDefusePhase = 'none';
				}
			}
		} else if (ev.type === 'defuse_start' || ev.type === 'fake_defuse') {
			/* T bots near site hear the defuse beep! */
			this.onSoundEvent({
				type: ev.type === 'fake_defuse' ? 'fake_defuse' : 'defuse',
				x: ev.x, y: ev.y || 0, z: ev.z,
				radius: 30, team: 'CT', sourceId: ev.actorId, now: now
			});
		}
	};

	MatchAIController.prototype._queueCallout = function (team, x, y, z, sourceId, enemyId, delayMs, now, confident, hasBomb) {
		this.pendingCallouts.push({
			team: team, x: x, y: y, z: z,
			sourceId: sourceId, enemyId: enemyId,
			deliverAt: now + Math.max(80, delayMs),
			confident: !!confident,
			hasBomb: !!hasBomb
		});
	};

	MatchAIController.prototype._processPendingCallouts = function (now) {
		for (var i = this.pendingCallouts.length - 1; i >= 0; i--) {
			var c = this.pendingCallouts[i];
			if (now < c.deliverAt) continue;
			this.pendingCallouts.splice(i, 1);
			var ts = this.teamState[c.team];
			if (!ts) continue;
			var label = this._calloutAt(c.x, c.z, c.y);
			var key = c.enemyId || ('spot_' + label);
			ts.intel[key] = {
				id: c.enemyId,
				x: c.x, y: c.y, z: c.z,
				t: now,
				callout: label,
				sourceId: c.sourceId,
				confident: c.confident,
				hasBomb: !!c.hasBomb
			};
			ts.lastCallout = { x: c.x, y: c.y, z: c.z, label: label, t: now, sourceId: c.sourceId, hasBomb: !!c.hasBomb };
			if (this.engine && this.engine.botTeamCallout) {
				this.engine.botTeamCallout(c.team, c.x, c.y, c.z, label, c.sourceId);
			}
		}
	};

	/* ======================================================================
	   10. MAIN UPDATE LOOP (STAGGERED MACRO + SMOOTH PER-FRAME MICRO)
	   ====================================================================== */
	MatchAIController.prototype.update = function (dt, now) {
		now = now || this._now();
		if (!this.engine || !this.engine.getAllActors) return;
		var roundState = this.engine.getRoundState ? this.engine.getRoundState() : this.roundInfo;
		if (roundState && roundState.phase === 'freeze') {
			this.onBuyPhaseTick(dt, now);
			return;
		}
		if (roundState && roundState.phase !== 'live') return;

		/* Expire old flashes & deliver delayed human callouts */
		for (var fi = this.activeFlashes.length - 1; fi >= 0; fi--) {
			if (now > this.activeFlashes[fi].detonateAt + 250) this.activeFlashes.splice(fi, 1);
		}
		this._processPendingCallouts(now);

		var actors = this.engine.getAllActors();
		var bomb = this.engine.getBombState ? this.engine.getBombState() : null;
		var byTeam = { CT: [], T: [] };
		var actorMap = {};
		for (var i = 0; i < actors.length; i++) {
			var a = actors[i];
			if (!a) continue;
			actorMap[a.id] = a;
			if (a.alive && byTeam[a.team]) byTeam[a.team].push(a);
		}
		this.teamState.CT.aliveCount = byTeam.CT.length;
		this.teamState.T.aliveCount = byTeam.T.length;

		/* Staggered Team IGL Macro Tick (every 350ms) */
		if (now - this.lastMacroTick >= 350) {
			this.lastMacroTick = now;
			this._updateTeamMacro('T', byTeam.T, byTeam.CT, bomb, roundState, now);
			this._updateTeamMacro('CT', byTeam.CT, byTeam.T, bomb, roundState, now);
		}

		/* Per-Bot Smooth Human Update */
		for (var bi = 0; bi < actors.length; bi++) {
			var bot = actors[bi];
			if (!bot || bot.isPlayer || !bot.alive) continue;
			var br = this._ensureBrain(bot);
			var allies = byTeam[bot.team];
			var enemies = byTeam[bot.team === 'CT' ? 'T' : 'CT'];
			this._updateSingleBot(bot, br, allies, enemies, actorMap, bomb, roundState, dt, now);
		}
	};

	MatchAIController.prototype._updateFreezeLook = function (bot, br, dt) {
		var world = this.engine && this.engine.world;
		var tier = this._tierOf(bot.team);
		/* Look toward first route waypoint or hold direction during freeze time */
		var lx = bot.x + Math.sin(bot.yaw || 0) * 8;
		var lz = bot.z + Math.cos(bot.yaw || 0) * 8;
		var ly = (bot.eyeY || (bot.y || 0) + 1.55);
		if (br.route && br.route.length) {
			lx = br.route[0].x; lz = br.route[0].z; ly = (br.route[0].y || bot.y || 0) + 1.5;
		} else if (br.holdPost) {
			lx = br.holdPost.x; lz = br.holdPost.z; ly = (br.holdPost.y || bot.y || 0) + 1.5;
		}
		var ty = yawToPoint(bot.x, bot.z, lx, lz);
		var tp = pitchToPoint(bot.x, bot.eyeY || ((bot.y || 0) + 1.55), bot.z, lx, ly, lz) + tier.idlePitchBias;
		br.aimYaw = moveTowardsAngle(br.aimYaw, ty, 5 * dt);
		br.aimPitch = moveTowards(br.aimPitch, clamp(tp, -0.5, 0.5), 4 * dt);
		br.action = 'Buying';
		if (this.engine && this.engine.setBotControl) {
			this.engine.setBotControl(bot.id, {
				moveX: 0, moveZ: 0, walk: false, crouch: false, jump: false,
				aimYaw: br.aimYaw, aimPitch: br.aimPitch,
				scope: false, fire: false, reload: false, useDefuse: false, usePlant: false, stopMove: true
			});
		}
	};

	/* ======================================================================
	   11. TEAM MACRO IGL LOGIC (MID-ROUND CALLS, ROTATIONS, RETAKES)
	   ====================================================================== */
	MatchAIController.prototype._updateTeamMacro = function (team, allies, enemies, bomb, roundState, now) {
		var ts = this.teamState[team];
		var tier = this._tierOf(team);
		var world = this.engine && this.engine.world;
		var elapsedSec = this.roundInfo.liveAt ? (now - this.roundInfo.liveAt) / 1000 : 0;
		var roundTimeLeft = (roundState && roundState.timer != null) ? roundState.timer : 90;

		/* Expire stale team intel (> 8.5s) and detect bomb sightings */
		var intelKeys = Object.keys(ts.intel);
		var siteEnemyCounts = { A: 0, B: 0 };
		var bombSpottedSite = null;
		var aSite = findSite(world, 'A');
		var bSite = findSite(world, 'B');
		for (var k = 0; k < intelKeys.length; k++) {
			var info = ts.intel[intelKeys[k]];
			if (now - info.t > 8500) {
				delete ts.intel[intelKeys[k]];
				continue;
			}
			var dA = dist2D(info.x, info.z, aSite.x, aSite.z);
			var dB = dist2D(info.x, info.z, bSite.x, bSite.z);
			if (dA < 26) {
				siteEnemyCounts.A++;
				if (info.hasBomb) bombSpottedSite = 'A';
			}
			if (dB < 26) {
				siteEnemyCounts.B++;
				if (info.hasBomb) bombSpottedSite = 'B';
			}
		}

		if (team === 'T') {
			/* Mid-round IGL commit on Default or Fake strat */
			if (!ts.execCommitted && ts.strat) {
				if (elapsedSec >= (ts.strat.execTimeSec || 20) || roundTimeLeft < 42 || allies.length <= 2) {
					ts.execCommitted = true;
					/* If playing Default, hit the site with FEWER spotted CTs! */
					if (ts.strat.id === 'DEFAULT_MID' && tier.stratDepth >= 0.5) {
						if (siteEnemyCounts.A > siteEnemyCounts.B) ts.targetSite = 'B';
						else if (siteEnemyCounts.B > siteEnemyCounts.A) ts.targetSite = 'A';
					}
					/* Reassign fakers/default bots to converge on committed site */
					for (var i = 0; i < allies.length; i++) {
						var b = allies[i];
						if (b.isPlayer) continue;
						var br = this.bots[b.id];
						if (!br) continue;
						if (br.isFaker && roundTimeLeft < 40) {
							br.isFaker = false;
							br.site = ts.targetSite;
							br.route = [];
							br.routeIdx = 0;
							br.atSite = false;
						} else if (ts.strat.id === 'DEFAULT_MID' && br.site !== ts.targetSite && (!br.isLurker || roundTimeLeft < 35)) {
							br.site = ts.targetSite;
							br.route = [];
							br.routeIdx = 0;
							br.atSite = false;
						}
					}
				}
			}
		} else {
			/* CT Macro Rotation: if C4 spotted OR >=2 Ts spotted on one site, rotate! */
			if (bomb && bomb.state !== 'planted') {
				var hotSite = bombSpottedSite || null;
				if (!hotSite) {
					if (siteEnemyCounts.A >= 2 && siteEnemyCounts.B === 0) hotSite = 'A';
					else if (siteEnemyCounts.B >= 2 && siteEnemyCounts.A === 0) hotSite = 'B';
				}
				if (hotSite) {
					var rotatedCount = 0;
					var maxRotate = bombSpottedSite ? 4 : (siteEnemyCounts[hotSite] >= 3 ? 2 : 1);
					for (var c = 0; c < allies.length; c++) {
						var cb = allies[c];
						if (cb.isPlayer) continue;
						var cbr = this.bots[cb.id];
						if (!cbr || cbr.site === hotSite) continue;
						if (bombSpottedSite || cbr.homeSite === 'MID' || rotatedCount < maxRotate) {
							if (!cbr.rotateTargetSite) {
								cbr.rotateTargetSite = hotSite;
								cbr.rotateAt = now + (bombSpottedSite ? tier.rotateDelayMs * 0.55 : tier.rotateDelayMs);
							}
							rotatedCount++;
						}
					}
				}
			}
			/* CT Retake coordination: release staging early if fuse is getting tight */
			if (bomb && bomb.state === 'planted') {
				var fuse = bomb.fuse != null ? bomb.fuse : 35;
				if (fuse < 15.5) ts.retakeGoAt = Math.min(ts.retakeGoAt || now, now);
			}
		}
	};

	/* ======================================================================
	   12. SINGLE BOT DECISION + PERCEPTION + AIM + MOVEMENT + GUNPLAY
	   ====================================================================== */
	MatchAIController.prototype._updateSingleBot = function (bot, br, allies, enemies, actorMap, bomb, roundState, dt, now) {
		var tier = this._tierOf(bot.team);
		var world = this.engine && this.engine.world;
		var cmd = {
			moveX: 0, moveZ: 0,
			walk: false, crouch: false, jump: false,
			aimYaw: br.aimYaw, aimPitch: br.aimPitch,
			scope: false, fire: false, reload: false,
			switchWeapon: null, useDefuse: false, usePlant: false, stopMove: false
		};

		/* 1. Perception update (staggered by tier, real FOV + smoke + flash + reaction) */
		this._updatePerception(bot, br, enemies, actorMap, tier, now);

		var target = br.targetId ? actorMap[br.targetId] : null;
		if (target && !target.alive) {
			target = null;
			br.targetId = null;
			br.reactionDone = false;
		}
		var isFlashed = (bot.flashedPct || 0) > 0.55;
		var isClutch = (allies.length === 1 && enemies.length >= 1);
		br.mood = isFlashed ? 'flashed' : (bot.hp <= 30 ? 'low_hp' : (isClutch ? 'clutch' : 'focused'));
		br.counterStrafing = false;

		/* 2. Anti-Flash Turn Override (high-tier bots whip away from incoming flash!) */
		var turningFromFlash = (br.antiFlashUntil > now && now >= (br.antiFlashStartAt || 0));

		/* 3. Must-Stick Bomb Check (planting or critically low fuse defuse) */
		var defuseTime = bot.kit ? 5.0 : 10.0;
		var bombDist = bomb ? dist2D(bot.x, bot.z, bomb.x, bomb.z) : 999;
		var mustStickDefuse = !!(
			bot.team === 'CT' && bomb && bomb.state === 'planted' &&
			bombDist < 2.2 && (bomb.fuse || 40) <= defuseTime + 1.8 &&
			(!target || (bomb.fuse || 40) <= defuseTime + 0.9)
		);
		var isPlantingNow = !!(bot.team === 'T' && bomb && bomb.state === 'planting' && bomb.planterId === bot.id);

		/* 4. Weapon selection (primary vs pistol vs knife on safe long runs) */
		this._chooseWeapon(bot, br, target, enemies, bomb, tier, cmd, now);

		/* 5. High-Level Behavior Arbiter */
		var combatActive = !!(target && !isFlashed && !mustStickDefuse && !isPlantingNow);

		/* Trigger Discipline: high-tier lurker/flanker behind unaware enemy holds briefly */
		if (combatActive && br.triggerHoldUntil > now) {
			var tYaw = target.yaw || 0;
			var tFwdX = target.forwardX != null ? target.forwardX : Math.sin(tYaw);
			var tFwdZ = target.forwardZ != null ? target.forwardZ : Math.cos(tYaw);
			var toBotX = bot.x - target.x, toBotZ = bot.z - target.z;
			var toBotLen = Math.hypot(toBotX, toBotZ) || 1;
			var enemyFacingBot = (tFwdX * toBotX + tFwdZ * toBotZ) / toBotLen;
			if (enemyFacingBot > 0.25 || dist2D(bot.x, bot.z, target.x, target.z) < 4.5) {
				br.triggerHoldUntil = 0; /* Enemy turned — fire now! */
			}
		}

		if (isFlashed) {
			this._doFlashedBehavior(bot, br, tier, cmd, dt, now);
		} else if (isPlantingNow) {
			cmd.usePlant = true;
			cmd.crouch = tier.rank >= 3;
			cmd.stopMove = true;
			br.action = 'Planting C4';
			br.intent = 'Plant';
		} else if (mustStickDefuse) {
			cmd.useDefuse = true;
			cmd.crouch = true;
			cmd.stopMove = true;
			br.action = 'Sticking Defuse';
			br.intent = 'Defuse';
			/* Look down slightly or toward threat while sticking defuse */
			this._aimAtPoint(bot, br, bomb.x, (bomb.y || bot.y || 0) + 0.2, bomb.z, tier, dt, false);
		} else if (combatActive) {
			this._doCombat(bot, br, target, allies, enemies, tier, cmd, dt, now);
		} else {
			/* Tactical objective: Utility, Refrag, Bomb, Hold, Retake, Clutch, or Advance */
			this._doObjective(bot, br, allies, enemies, actorMap, bomb, roundState, tier, isClutch, cmd, dt, now);
		}

		/* 6. Apply Anti-Flash Turn on top of aim if active */
		if (turningFromFlash && !isFlashed) {
			br.aimYaw = moveTowardsAngle(br.aimYaw, br.antiFlashYaw, 22 * dt);
			br.action = 'Anti-Flash Turn';
			cmd.fire = false;
			cmd.scope = false;
		}

		/* 7. Teammate Separation & Anti-Stuck Recovery */
		if (!cmd.stopMove && !cmd.usePlant && !cmd.useDefuse && !br.counterStrafing) {
			this._applySpacingAndUnstuck(bot, br, allies, cmd, dt, now);
		}

		/* 8. Finalize aim & speed telemetry */
		cmd.aimYaw = br.aimYaw;
		cmd.aimPitch = clamp(br.aimPitch, -1.25, 1.25);
		var wishMag = Math.hypot(cmd.moveX, cmd.moveZ);
		br.speedState = cmd.stopMove || wishMag < 0.05 ? 'stopped' : (cmd.crouch ? 'crouch' : (cmd.walk ? 'walk' : 'run'));
		br.targetCallout = this._calloutAt(bot.x, bot.z, bot.y || 0);

		if (this.engine && this.engine.setBotControl) {
			this.engine.setBotControl(bot.id, cmd);
		}
	};

	/* ======================================================================
	   13. HUMAN PERCEPTION (FOV CONE, PARTIAL COVER, SMOKE, REACTION CURVE)
	   ====================================================================== */
	MatchAIController.prototype._updatePerception = function (bot, br, enemies, actorMap, tier, now) {
		if ((bot.flashedPct || 0) > 0.60) {
			br.targetId = null;
			br.reactionDone = false;
			return;
		}
		/* Stagger perception rays across bots for crisp FPS */
		if (now < br.nextPerceptionAt) {
			/* Still update reaction completion smoothly every frame */
			if (br.targetId && !br.reactionDone && now >= br.reactionReadyAt) {
				br.reactionDone = true;
			}
			return;
		}
		br.nextPerceptionAt = now + tier.perceptionIntervalMs * rand(0.85, 1.15);

		var eyeX = bot.x;
		var eyeY = bot.eyeY != null ? bot.eyeY : ((bot.y || 0) + (bot.crouch ? 1.15 : 1.56));
		var eyeZ = bot.z;
		var fwdX = Math.sin(br.aimYaw);
		var fwdZ = Math.cos(br.aimYaw);
		var cosHalfFov = Math.cos(tier.fovHalfDeg * DEG2RAD);
		var cosFoveal = Math.cos(tier.fovealHalfDeg * DEG2RAD);

		var bestEnemy = null;
		var bestScore = -1e9;
		var bestMeta = null;

		for (var i = 0; i < enemies.length; i++) {
			var e = enemies[i];
			if (!e || !e.alive) continue;
			var dx = e.x - eyeX;
			var dz = e.z - eyeZ;
			var hd = Math.hypot(dx, dz);
			if (hd > tier.sightRange || hd < 0.05) continue;

			/* Real human FOV cone (allow narrow close-range peripheral awareness < 3.2m) */
			var dot = (dx * fwdX + dz * fwdZ) / hd;
			if (hd > 3.2 && dot < cosHalfFov) continue;

			/* Multi-point 3D LOS check using exact 3D head & chest hitbox centers */
			var eHts = targetHitHeights(e);
			var eHeadY = eHts.headY;
			var eChestY = eHts.chestY;
			var seeHead = this._hasLOS(eyeX, eyeY, eyeZ, e.x, eHeadY, e.z);
			var seeChest = seeHead ? this._hasLOS(eyeX, eyeY, eyeZ, e.x, eChestY, e.z) : this._hasLOS(eyeX, eyeY, eyeZ, e.x, eChestY, e.z);
			if (!seeHead && !seeChest) continue;

			var partialCover = !(seeHead && seeChest);
			var inFovea = (dot >= cosFoveal);
			var angToEnemy = Math.acos(clamp(dot, -1, 1)) * RAD2DEG;

			/* Threat prioritization: closer, center-of-screen, current target, carrier/defuser */
			var score = 100 - hd * 1.4 - angToEnemy * 0.55;
			if (e.id === br.targetId) score += 28;
			if (e.hasBomb) score += 12;
			if (!partialCover) score += 8;

			if (score > bestScore) {
				bestScore = score;
				bestEnemy = e;
				bestMeta = {
					hd: hd,
					angDeg: angToEnemy,
					inFovea: inFovea,
					partialCover: partialCover,
					seeHead: seeHead,
					seeChest: seeChest
				};
			}
		}

		if (!bestEnemy) {
			if (br.targetId && br.targetSnapshot) {
				br.lastSeenTarget = {
					id: br.targetId,
					x: br.targetSnapshot.x,
					y: br.targetSnapshot.y,
					z: br.targetSnapshot.z,
					vx: br.targetSnapshot.vx || 0,
					vz: br.targetSnapshot.vz || 0,
					t: now
				};
			}
			br.targetId = null;
			br.targetSnapshot = null;
			br.reactionDone = false;
			return;
		}

		/* New target acquired -> calculate authentic human reaction time & flick overshoot */
		var isNewTarget = (bestEnemy.id !== br.targetId);
		br.targetId = bestEnemy.id;
		br.targetSnapshot = {
			x: bestEnemy.x, y: bestEnemy.y || 0, z: bestEnemy.z,
			eyeY: bestEnemy.eyeY, vx: bestEnemy.vx || 0, vz: bestEnemy.vz || 0,
			seeHead: bestMeta.seeHead, seeChest: bestMeta.seeChest,
			partialCover: bestMeta.partialCover
		};
		br.lastSeenTarget = {
			id: bestEnemy.id, x: bestEnemy.x, y: bestEnemy.y || 0, z: bestEnemy.z,
			vx: bestEnemy.vx || 0, vz: bestEnemy.vz || 0, t: now
		};

		/* Queue human callout to teammates (include C4 carrier intel!) */
		this._queueCallout(bot.team, bestEnemy.x, bestEnemy.y || 0, bestEnemy.z, bot.id, bestEnemy.id, tier.calloutDelayMs, now, true, !!bestEnemy.hasBomb);

		if (isNewTarget) {
			var rt = humanJitter(tier.reactionMinMs, tier.reactionMaxMs);
			/* Pre-aim advantage: if target walked right into our crosshair (< 8°), human RT is faster! */
			if (bestMeta.angDeg <= 8) {
				rt *= 0.82;
			} else if (bestMeta.angDeg > 24) {
				/* Caught off-angle -> human surprise penalty! */
				rt += tier.surprisePenaltyMs * clamp((bestMeta.angDeg - 20) / 35, 0.3, 1.25);
			}
			if (!bestMeta.inFovea) rt += tier.peripheralPenaltyMs;
			if (bestMeta.partialCover) rt += tier.partialCoverPenaltyMs;
			if (bestMeta.hd > 28) rt += (bestMeta.hd - 28) * 1.6;
			if ((bestEnemy.speed || 0) > 3.2) rt += 22;

			/* Re-peeking same enemy recently -> warmed up attention */
			if (br.lastSeenTarget && br.lastSeenTarget.id === bestEnemy.id && now - br.lastSeenTarget.t < 2400) {
				rt *= 0.78;
			}
			rt = clamp(rt, 118, 950); /* NEVER sub-human 0ms! */

			br.targetAcquiredAt = now;
			br.reactionReadyAt = now + rt;
			br.reactionDone = false;
			br.flickStarted = false;
			br.pendingFlickAngDeg = bestMeta.angDeg;

			/* Per-engagement human aim offset, head-aim roll & counter-strafe/crouch-spray commitment rolls */
			var errRad = tier.aimErrorDeg * DEG2RAD;
			br.engOffsetYaw = rand(-errRad, errRad);
			br.engOffsetPitch = tier.rank <= 2
				? rand(-errRad * 1.25, errRad * 0.10)
				: rand(-errRad * 0.78, errRad * 0.68);
			br.engOffsetNextAt = now + rand(380, 750);
			br.aimForHead = (Math.random() < tier.headAimChance);
			br.csCommitted = (tier.counterStrafeSkill >= 0.90) || (Math.random() < tier.counterStrafeSkill);
			br.crouchSprayRolled = false;

			/* Trigger discipline check: high-tier lurker behind unaware enemy */
			if (tier.triggerDiscipline > 0.3 && (br.isLurker || bot.team === 'T') && bestMeta.hd > 6 && bestMeta.hd < 24) {
				var eYaw = bestEnemy.yaw || 0;
				var eFwdX = bestEnemy.forwardX != null ? bestEnemy.forwardX : Math.sin(eYaw);
				var eFwdZ = bestEnemy.forwardZ != null ? bestEnemy.forwardZ : Math.cos(eYaw);
				var bx = bot.x - bestEnemy.x, bz = bot.z - bestEnemy.z;
				var bl = Math.hypot(bx, bz) || 1;
				var dotBack = (eFwdX * bx + eFwdZ * bz) / bl;
				if (dotBack < -0.45 && Math.random() < tier.triggerDiscipline * 0.65) {
					br.triggerHoldUntil = now + rand(480, 1150);
				}
			}
		} else if (!br.reactionDone && now >= br.reactionReadyAt) {
			br.reactionDone = true;
		}
	};

	/* ======================================================================
	   14. HUMAN COMBAT: REAL CS2 SPRAY COMPENSATION, COUNTER-STRAFING & BURSTS
	   ====================================================================== */
	MatchAIController.prototype._getBotRecoilState = function (bot, def) {
		var rs = (this.engine && this.engine.getBotRecoilState) ? this.engine.getBotRecoilState(bot.id) : null;
		if (rs) return rs;
		var spdInfo = (this.engine && this.engine.getWeaponMaxSpeed)
			? this.engine.getWeaponMaxSpeed(bot.weaponId || def, { crouch: !!bot.crouch, walk: !!bot.walk, scoped: !!bot.scoped })
			: null;
		var standMax = 5.05 * clamp(((def && def.moveSpeed) || 225) / 250, 0.72, 1.0);
		var accurateSpeed = bot.accurateSpeed != null ? bot.accurateSpeed
			: (spdInfo && spdInfo.accurateSpeed != null ? spdInfo.accurateSpeed : standMax * 0.34);
		return {
			weaponId: bot.weaponId || (def && def.id) || 'ak47',
			shotsFired: bot.shotsFired || 0,
			sprayIndex: bot.sprayIndex || 0,
			aimPunchPitch: bot.recoilPitch || 0,
			aimPunchYaw: bot.recoilYaw || 0,
			bulletPitch: bot.bulletPitch != null ? bot.bulletPitch : (bot.recoilPitch || 0),
			bulletYaw: bot.bulletYaw != null ? bot.bulletYaw : (bot.recoilYaw || 0),
			fireInaccuracy: bot.fireInaccuracy || 0,
			landInaccuracy: bot.landInaccuracy || 0,
			lastShotAt: bot.lastShotAt || 0,
			totalInaccuracyRad: (def && def.inaccuracyStand) || (def && def.spread) || 0.004,
			accurateSpeed: accurateSpeed
		};
	};

	MatchAIController.prototype._computeSprayComp = function (br, def, recoilState, tier, now) {
		var bPitch = recoilState ? (recoilState.bulletPitch || 0) : 0;
		var bYaw = recoilState ? (recoilState.bulletYaw || 0) : 0;
		if (Math.abs(bPitch) < 1e-5 && Math.abs(bYaw) < 1e-5) {
			return { compPitch: 0, compYaw: 0, vertMastery: 0, horizMastery: 0 };
		}

		/* Real bullet index along the weapon's CS2 sprayPattern */
		var shotNum = Math.max(recoilState.shotsFired || 0, Math.round(recoilState.sprayIndex || 0));
		var vertBase = tier.sprayVertControl != null ? tier.sprayVertControl : tier.sprayControl;
		var horizBase = tier.sprayHorizControl != null ? tier.sprayHorizControl : (tier.sprayControl * 0.85);
		var lateHorizMult = tier.sprayLateHorizMult != null ? tier.sprayLateHorizMult : 0.70;

		/* Mid-tier bots (MG/LE) handle vertical climb well on bullets 1-7 but lose
		   horizontal tracking on extended sprays (bullets 8+ horizontal T/7 swing).
		   Global/Pro maintain human 75-92% mastery across the whole pattern! */
		var lateFactor = shotNum > 7 ? clamp((shotNum - 7) / 4, 0, 1) : 0;
		var vertMastery = vertBase * lerp(1.0, tier.rank >= 5 ? 0.96 : (tier.rank >= 3 ? 0.84 : 0.72), lateFactor);
		var horizMastery = horizBase * lerp(1.0, lateHorizMult, lateFactor);

		/* Refresh per-shot organic human mouse micro-error whenever a real bullet fires */
		if (shotNum !== br.lastSprayShotCount) {
			br.lastSprayShotCount = shotNum;
			var microRad = (tier.sprayMicroErrorDeg != null ? tier.sprayMicroErrorDeg : 0.5) * DEG2RAD;
			/* Mid/low tiers pick up extra horizontal lag/over-steering error once pattern swings,
			   and Silver/Nova panic-drift horizontally as recoil climbs */
			var horizNoiseMult = 1.0 + lateFactor * (1.0 - horizMastery) * 1.45 + (tier.rank <= 2 ? 0.65 : 0);
			br.sprayErrPitch = rand(-microRad, microRad) * (0.75 + (1 - vertMastery) * 0.6);
			var rawYawNoise = rand(-microRad, microRad) * horizNoiseMult;
			if (tier.rank === 1 && Math.abs(rawYawNoise) < microRad * 0.55) {
				rawYawNoise = (rawYawNoise >= 0 ? 1 : -1) * microRad * 0.75;
			}
			br.sprayErrYaw = rawYawNoise;
		}

		var tSec = now * 0.001;
		var lateWobble = lateFactor * (1 - horizMastery) * Math.sin(tSec * 9.6 + br.swaySeed + shotNum * 0.7) * 0.032;

		/* Exact CS2 aim/pull-down convention from content.js + game.js:
		   fireBotWeapon fires at:
		     shotPitch = aimPitch + bulletPitch  (+pitch = UP)
		     shotYaw   = aimYaw   - bulletYaw    (-yaw   = RIGHT)
		   So bots pull aimPitch DOWN (-bulletPitch * vertMastery) and
		   counter-steer aimYaw (+bulletYaw * horizMastery) with ZERO cheats! */
		var compPitch = -bPitch * clamp(vertMastery, 0.05, 0.93) + (shotNum >= 1 ? br.sprayErrPitch : 0);
		var compYaw = bYaw * clamp(horizMastery, 0.02, 0.92) + (shotNum >= 1 ? (br.sprayErrYaw + lateWobble) : 0);
		/* Low-tier (Silver/Nova) panic-spray drift: as uncompensated recoil climbs, beginners
		   tend to jerk horizontally off-line rather than tracing a laser line up the enemy's nose. */
		if (tier.rank <= 2 && shotNum >= 1 && bPitch > 0.015) {
			var panicDir = ((br.swaySeed % 2) >= 1 ? 1 : -1) * (br.strafeDir || 1);
			var panicMag = (tier.rank === 1 ? 0.145 : 0.052) * clamp(bPitch / 0.045, 0.55, 1.55);
			compYaw += panicDir * panicMag;
		}
		return {
			compPitch: compPitch,
			compYaw: compYaw,
			vertMastery: vertMastery,
			horizMastery: horizMastery
		};
	};

	MatchAIController.prototype._doCombat = function (bot, br, target, allies, enemies, tier, cmd, dt, now) {
		var def = bot.weaponDef || (this.engine.getWeaponDef ? this.engine.getWeaponDef(bot.weaponId) : null) || {};
		var prof = getSprayProfile(bot.weaponId, def);
		var hd = dist2D(bot.x, bot.z, target.x, target.z);
		var recoilState = this._getBotRecoilState(bot, def);

		/* Update ballistics telemetry on brain */
		br.lastRecoilPitchDeg = (recoilState.bulletPitch || 0) * RAD2DEG;
		br.lastRecoilYawDeg = (recoilState.bulletYaw || 0) * RAD2DEG;
		br.lastInaccDeg = (recoilState.totalInaccuracyRad || 0) * RAD2DEG;

		/* Sync REAL bullets fired from engine recoilState (never count 60Hz fire-command frames!) */
		var engShotAt = recoilState.lastShotAt || bot.lastShotAt || 0;
		var firedNewShot = (engShotAt > 0 && engShotAt !== br.lastEngineShotAt);
		if (firedNewShot) {
			br.lastEngineShotAt = engShotAt;
			br.lastShotAt = engShotAt;
			br.shotsInBurst++;

			/* Post-shot burst / tap / spray-reset scheduling based on REAL CS2 weapon recoveryTime! */
			var recSec = bot.crouch ? (def.recoveryTimeCrouch || 0.28) : (def.recoveryTime || 0.38);
			var resetDisc = tier.recoilResetDiscipline != null ? tier.recoilResetDiscipline : tier.burstDiscipline;
			if (prof.boltSniper) {
				br.burstPauseUntil = now + rand(1150, 1450);
				if (Math.random() < tier.awpDiscipline) {
					br.awpRepositionUntil = now + rand(750, 1350);
				}
				br.shotsInBurst = 0;
			} else if (prof.autoSniper) {
				if (br.shotsInBurst >= randInt(2, 3)) {
					br.burstPauseUntil = now + recSec * 1000 * lerp(0.55, 0.92, resetDisc);
					br.shotsInBurst = 0;
				}
			} else if (br.fireMode === 'tap') {
				var tapMult = prof.precisionPistol
					? lerp(0.42, 0.98, resetDisc)
					: lerp(0.48, 0.90, resetDisc);
				var tapGap = clamp(recSec * 1000 * tapMult * rand(0.92, 1.08), 165, 860);
				br.nextSemiShotAt = now + tapGap;
				br.burstPauseUntil = now + tapGap * (prof.precisionPistol ? 0.95 : 0.85);
				br.shotsInBurst = 0;
				if (tier.adStrafeSkill > 0.4 && Math.random() < 0.7) br.strafeDir *= -1;
			} else if (br.fireMode === 'burst') {
				if (br.shotsInBurst >= br.burstTarget) {
					var burstGap = recSec * 1000 * lerp(0.52, 0.98, resetDisc) * rand(0.90, 1.12);
					br.burstPauseUntil = now + clamp(burstGap, 180, 480);
					br.shotsInBurst = 0;
					br.burstTarget = (hd > 18 && tier.rank >= 5) ? randInt(2, 3) : randInt(3, 4);
					br.strafeDir *= -1;
					br.csCommitted = (tier.counterStrafeSkill >= 0.90) || (Math.random() < tier.counterStrafeSkill);
					br.crouchSprayRolled = false;
				}
			} else if (!prof.negevBeam) {
				/* Controlled spray: high tiers reset before deep chaotic spray; Silver sprays recklessly */
				var maxSpray = tier.maxSprayBeforeReset || 12;
				if (hd < 9 && tier.rank >= 4) maxSpray = Math.min(16, maxSpray + 5);
				if (br.shotsInBurst >= maxSpray) {
					var resetGap = recSec * 1000 * lerp(0.75, 1.15, resetDisc) * rand(0.92, 1.12);
					br.burstPauseUntil = now + clamp(resetGap, 260, 520);
					br.shotsInBurst = 0;
					br.strafeDir *= -1;
					br.csCommitted = (tier.counterStrafeSkill >= 0.90) || (Math.random() < tier.counterStrafeSkill);
					br.crouchSprayRolled = false;
				}
			}
		}

		/* Reset burst counter cleanly if engine recoil has fully recovered */
		if ((recoilState.shotsFired || 0) === 0 && (now - (br.lastShotAt || 0) > 360)) {
			br.shotsInBurst = 0;
			br.lastSprayShotCount = 0;
		}

		/* Out of ammo -> reload or switch to secondary! */
		if (bot.ammo != null && bot.ammo <= 0 && !bot.reloading) {
			if (hd < 15 && def.slot === 'primary' && tier.rank >= 3) {
				cmd.switchWeapon = 'secondary';
				br.action = 'Switching to Pistol';
				return;
			}
			cmd.reload = true;
			br.action = 'Reloading';
			/* Strafe toward cover while reloading */
			this._strafeToCover(bot, br, target, cmd, dt);
			return;
		}
		if (bot.reloading) {
			br.action = 'Reloading';
			this._strafeToCover(bot, br, target, cmd, dt);
			this._aimAtTargetHuman(bot, br, target, def, prof, recoilState, tier, hd, dt, now, false);
			return;
		}

		/* AWP / SSG08 post-shot reposition discipline (high tiers never stand in open!) */
		if (prof.boltSniper && now < br.awpRepositionUntil) {
			cmd.scope = false;
			cmd.fire = false;
			br.action = 'AWP Reposition';
			this._strafeToCover(bot, br, target, cmd, dt);
			this._aimAtTargetHuman(bot, br, target, def, prof, recoilState, tier, hd, dt, now, false);
			return;
		}

		/* Decide fire mode: tap / burst / spray / sniper based on distance, weapon & tier */
		var fireMode = this._selectFireMode(bot, br, def, prof, tier, hd);
		br.fireMode = fireMode;

		/* Scope discipline for AWP / SSG08 / SCAR-20 / G3SG1 / AUG / SG553 */
		if (def.scope) {
			if (prof.sniper && hd > 6.5) {
				cmd.scope = true;
			} else if ((bot.weaponId === 'aug' || bot.weaponId === 'sg553') && hd > 20 && tier.rank >= 3) {
				cmd.scope = true;
			}
		}

		/* Authentic human reaction delay: do NOT track enemy before visual recognition finishes! */
		if (!br.reactionDone) {
			/* Keep crosshair at pre-aim while brain processes the visual cue */
			var rxPre = -((target.z - bot.z) / Math.max(0.01, hd));
			var rzPre = ((target.x - bot.x) / Math.max(0.01, hd));
			cmd.moveX = rxPre * br.strafeDir * 0.45;
			cmd.moveZ = rzPre * br.strafeDir * 0.45;
			br.action = 'Spotting Enemy';
			return;
		}

		/* Initiate ballistic flick ONLY once reaction completes! */
		if (!br.flickStarted) {
			br.flickStarted = true;
			var toYawNow = yawToPoint(bot.x, bot.z, target.x, target.z);
			var angNowDeg = Math.abs(angleDelta(br.aimYaw, toYawNow)) * RAD2DEG;
			if (angNowDeg > 4) {
				var osDeg = rand(tier.overshootMinDeg, tier.overshootMaxDeg) * clamp(angNowDeg / 26, 0.35, 1.45);
				var yawSign = angleDelta(br.aimYaw, toYawNow) >= 0 ? 1 : -1;
				br.aimPhase = 'flick';
				br.flickOvershootYaw = yawSign * osDeg * DEG2RAD;
				br.flickOvershootPitch = rand(-0.4, 0.4) * osDeg * DEG2RAD;
				br.flickEndAt = now + clamp(95 + angNowDeg * 2.0, 110, 290);
			} else {
				br.aimPhase = 'track';
				br.flickOvershootYaw = 0;
				br.flickOvershootPitch = 0;
			}
		}

		/* Aim smoothly at target with ballistic flick, head-level focus, sway & REAL CS2 spray pull-down */
		var aimRes = this._aimAtTargetHuman(bot, br, target, def, prof, recoilState, tier, hd, dt, now, true);

		/* Trigger discipline hold */
		if (br.triggerHoldUntil > now) {
			cmd.walk = true;
			cmd.stopMove = true;
			br.action = 'Trigger Discipline';
			return;
		}

		/* Combat Footwork + Authentic CS2 34%-Max-Speed Counter-Strafing! */
		var botSpeed = bot.speed != null ? bot.speed : Math.hypot(bot.vx || 0, bot.vz || 0);
		var accurateSpeed = recoilState.accurateSpeed || 1.50;
		br.movingInaccurate = (botSpeed > accurateSpeed) || (bot.onGround === false);

		var lowMoveInacc = !!(prof.runAndGun || (def.inaccuracyMove != null && def.inaccuracyMove <= 0.016));
		var needsStopToShoot = !prof.shotgun && (
			prof.sniper ||
			prof.precisionPistol ||
			def.category === 'RIFLE' ||
			def.category === 'MG' ||
			(!lowMoveInacc && hd > 9) ||
			(lowMoveInacc && hd > 20)
		);
		var inBurstPause = (now < br.burstPauseUntil);
		var readyToShoot = br.reactionDone && now >= br.killConfirmUntil && !inBurstPause;

		var nx = (target.x - bot.x) / Math.max(0.01, hd);
		var nz = (target.z - bot.z) / Math.max(0.01, hd);
		/* Perpendicular strafe vector */
		var rx = -nz;
		var rz = nx;

		if (now >= br.strafeFlipAt) {
			br.strafeFlipAt = now + rand(360, 880);
			if (Math.random() < 0.65) br.strafeDir *= -1;
		}

		/* How strictly this tier stops below the CS2 34% accurateSpeed threshold */
		var speedTol = tier.counterStrafeSpeedMult != null ? tier.counterStrafeSpeedMult : 1.25;
		var fireSpeedLimit = accurateSpeed * (prof.sniper ? Math.min(speedTol, tier.rank >= 4 ? 0.90 : 1.65) : speedTol);

		if (readyToShoot && needsStopToShoot) {
			/* HIGH-TIER COUNTER-STRAFING: actively apply reverse velocity input until below 34% max speed! */
			var wantCounterStrafe = !!br.csCommitted;
			if (wantCounterStrafe && botSpeed > accurateSpeed * 0.85) {
				var vx = bot.vx || 0, vz = bot.vz || 0;
				var vLen = Math.hypot(vx, vz) || 1;
				cmd.moveX = -vx / vLen;
				cmd.moveZ = -vz / vLen;
				br.counterStrafing = true;
				if (!br.counterStrafeStartAt) br.counterStrafeStartAt = now;
				br.action = 'Counter-Strafing';
			} else if (wantCounterStrafe) {
				br.counterStrafeStartAt = 0;
				cmd.stopMove = true;
				cmd.moveX = 0;
				cmd.moveZ = 0;
				/* CS2 crouch-spray commitment (0.80x recoil + 0.65x inaccuracy) & crouch-Deagle (0.45s recovery)!
				   Roll ONCE per engagement/burst instead of every 60Hz tick so tier probabilities match! */
				var wantCrouchSpray = (fireMode === 'spray' && br.shotsInBurst >= 2 && hd > 6 && hd < 24);
				var wantCrouchDeagle = (prof.precisionPistol && hd > 9 && hd < 30 && tier.rank >= 4);
				var wantCrouchNegev = (prof.negevBeam && br.shotsInBurst >= 2);
				if ((wantCrouchSpray || wantCrouchDeagle || wantCrouchNegev) && !br.crouchSprayRolled) {
					br.crouchSprayRolled = true;
					if (Math.random() < tier.crouchSprayChance) {
						br.crouchUntil = Math.max(br.crouchUntil, now + (wantCrouchDeagle ? 650 : 750));
					}
				}
			} else {
				br.counterStrafeStartAt = 0;
				/* Low/mid tiers on missed counter-strafe keep strafing while shooting -> real CS2 move inaccuracy! */
				cmd.moveX = rx * br.strafeDir * 0.82;
				cmd.moveZ = rz * br.strafeDir * 0.82;
			}
		} else {
			br.counterStrafeStartAt = 0;
			if (inBurstPause && tier.adStrafeSkill > 0.35 && hd > 10) {
				/* A-D-A-D micro-strafe during recoil recovery, then brake right before pause ends! */
				var timeLeftMs = br.burstPauseUntil - now;
				if (timeLeftMs < 95 && tier.counterStrafeSkill >= 0.75 && botSpeed > accurateSpeed * 0.75) {
					var vxB = bot.vx || 0, vzB = bot.vz || 0;
					var vLenB = Math.hypot(vxB, vzB) || 1;
					cmd.moveX = -vxB / vLenB;
					cmd.moveZ = -vzB / vLenB;
					br.counterStrafing = true;
					br.action = 'Counter-Strafing';
				} else {
					cmd.moveX = rx * br.strafeDir;
					cmd.moveZ = rz * br.strafeDir;
					br.action = 'Strafe-Bursting';
				}
			} else if (lowMoveInacc || prof.shotgun) {
				/* SMGs, Glock/Tec-9 & shotguns leverage low running inaccuracy to strafe & close distance */
				var closeFactor = hd > prof.preferredMax ? 0.85 : (hd < prof.preferredMin ? -0.35 : 0.15);
				cmd.moveX = nx * closeFactor + rx * br.strafeDir * 0.85;
				cmd.moveZ = nz * closeFactor + rz * br.strafeDir * 0.85;
			} else if (!br.reactionDone) {
				cmd.moveX = rx * br.strafeDir * 0.5;
				cmd.moveZ = rz * br.strafeDir * 0.5;
			}
		}

		if (now < br.crouchUntil) cmd.crouch = true;

		/* Decide whether to pull trigger on this frame.
		   CRITICAL: During active spray/burst pull-down, the crosshair is intentionally BELOW
		   the target while the effective bullet line (aimPitch + bulletPitch, aimYaw - bulletYaw)
		   is right on target! Use effective bullet error (and crosshair error for low-tier spray). */
		var maxConeDeg = (prof.sniper ? 1.55 : (fireMode === 'tap' ? 2.25 : (fireMode === 'burst' ? 3.8 : 5.8))) + tier.aimErrorDeg * 1.1;
		var evalErrRad = (br.shotsInBurst >= 1 && (fireMode === 'spray' || fireMode === 'burst'))
			? Math.min(aimRes.bulletErrRad, aimRes.crosshairErrRad)
			: aimRes.bulletErrRad;
		var aimOnTarget = (evalErrRad * RAD2DEG) <= maxConeDeg;

		/* High-tier counter-strafe & ground/landing-inaccuracy gate (strict < 34% max speed!) */
		var csElapsed = br.counterStrafeStartAt ? (now - br.counterStrafeStartAt) : 0;
		var airSettled = (bot.onGround !== false) || (tier.counterStrafeSkill < 0.45) || lowMoveInacc;
		var landSettled = (tier.rank < 5) || ((recoilState.landInaccuracy || 0) < 0.014) || csElapsed > 240;
		var velocitySettled = !needsStopToShoot || !br.csCommitted || (botSpeed <= fireSpeedLimit) || csElapsed > 260;

		/* High-tier recoil reset check on taps (wait for bulletPitch/fireInaccuracy to decay cleanly) */
		var resetDiscCheck = tier.recoilResetDiscipline != null ? tier.recoilResetDiscipline : 0.5;
		var recoilSettled = true;
		if (fireMode === 'tap' && resetDiscCheck >= 0.78 && (now - (br.lastShotAt || 0)) < 900) {
			var maxTapPitch = prof.precisionPistol ? 0.022 : 0.018;
			var maxTapFire = prof.precisionPistol ? 0.012 : 0.008;
			if (Math.abs(recoilState.bulletPitch || 0) > maxTapPitch || (recoilState.fireInaccuracy || 0) > maxTapFire) {
				recoilSettled = false;
			}
		}

		if (readyToShoot && aimOnTarget && velocitySettled && airSettled && landSettled && recoilSettled) {
			var canPull = true;
			if (!def.auto && now < br.nextSemiShotAt) canPull = false;
			if (canPull) {
				/* ZERO recoil-immunity hacks: never pass fireOpts.recoilCompensation! */
				cmd.fire = true;
				if (prof.boltSniper) br.action = 'AWP Quick-Peek';
				else if (prof.autoSniper) br.action = 'Sniper Burst';
				else if (fireMode === 'tap') br.action = 'Tapping';
				else if (fireMode === 'burst') br.action = 'Bursting';
				else br.action = cmd.crouch ? 'Crouch-Spraying' : 'Spraying';
			}
		} else if (!br.reactionDone) {
			br.action = 'Spotting Enemy';
		} else if (!velocitySettled && br.counterStrafing) {
			br.action = 'Counter-Strafing';
		} else if (!recoilSettled || inBurstPause) {
			br.action = 'Resetting Recoil';
		} else {
			br.action = 'Engaging';
		}
	};

	MatchAIController.prototype._selectFireMode = function (bot, br, def, prof, tier, hd) {
		if (prof.sniper || prof.shotgun) return 'sniper';
		if (prof.negevBeam && tier.rank >= 3) return 'spray';
		if (!def.auto || def.slot === 'secondary') {
			return (hd > 10 || prof.precisionPistol) ? 'tap' : 'burst';
		}
		/* Low tiers panic into spraying even at long range */
		if (tier.burstDiscipline < 0.25) return 'spray';
		/* Long range: disciplined taps so first-shot accuracy shines */
		if (hd >= prof.tapDist && tier.burstDiscipline >= 0.55) return 'tap';
		/* Mid range: 2-4 round bursts (or crouch-spray commitment if low HP or close-mid) */
		if (hd >= prof.burstDist && bot.hp > 28) return 'burst';
		return 'spray';
	};

	MatchAIController.prototype._aimAtTargetHuman = function (bot, br, target, def, prof, recoilState, tier, hd, dt, now, applySprayComp) {
		var eyeY = bot.eyeY != null ? bot.eyeY : ((bot.y || 0) + (bot.crouch ? 1.15 : 1.56));
		var hts = targetHitHeights(target);
		var tHeadY = hts.headY;
		var tChestY = hts.chestY;

		/* Target point: authentic CS2 human aiming!
		   - High tiers (Global/Pro) aim squarely at exact 3D head center (tHeadY) on Shot 1
		     and long-range taps (plus headglitch cover), then pull into upper chest on Shot 2+
		     of a spray/burst (yielding realistic ~45-60% Pro kill-HS% instead of 95% aimbot!).
		   - Low tiers (Silver/Nova) mostly aim at lower-torso/stomach (tChestY - 0.30) and
		     suffer wide aim/movement error (yielding <=15% Silver kill-HS%). */
		var liveShots = Math.max(br.shotsInBurst, recoilState ? (recoilState.shotsFired || 0) : 0);
		var onlyHeadVisible = !!(br.targetSnapshot && br.targetSnapshot.seeHead && !br.targetSnapshot.seeChest);
		var aimHead = !prof.sniper && !prof.shotgun && (
			onlyHeadVisible ||
			(br.aimForHead && (liveShots === 0 || br.fireMode === 'tap'))
		);
		var bodyAimY = prof.sniper
			? (tChestY + 0.10)
			: (tier.rank === 1
				? (tChestY - 0.44)
				: (tier.rank === 2
					? (tChestY - 0.36)
					: (tier.rank === 3
						? (tChestY - 0.22)
						: lerp(tChestY - 0.12, tChestY + 0.12, clamp(tier.headLevelWeight, 0, 1)))));
		var aimY = aimHead ? tHeadY : bodyAimY;

		/* Slowly refresh human per-engagement aim micro-offset */
		if (now >= (br.engOffsetNextAt || 0)) {
			var errR = tier.aimErrorDeg * DEG2RAD;
			br.engOffsetYaw = rand(-errR, errR);
			br.engOffsetPitch = tier.rank <= 2
				? rand(-errR * 1.25, errR * 0.10)
				: rand(-errR * 0.78, errR * 0.68);
			br.engOffsetNextAt = now + rand(360, 720);
		}

		/* Slight human lead on moving targets at higher tiers */
		var leadT = tier.rank >= 4 ? clamp(hd * 0.0022, 0, 0.065) : 0;
		var tx = target.x + (target.vx || 0) * leadT;
		var tz = target.z + (target.vz || 0) * leadT;

		var rawYaw = yawToPoint(bot.x, bot.z, tx, tz);
		var rawPitch = pitchToPoint(bot.x, eyeY, bot.z, tx, aimY, tz);

		/* Physiological hand sway (8-11Hz subtle tremor + slow drift) */
		var tSec = now * 0.001;
		var panicMult = bot.hp <= 30 ? 1.35 : 1.0;
		var swayRad = tier.aimSwayDeg * DEG2RAD * panicMult;
		var swayYaw = (Math.sin(tSec * 5.7 + br.swaySeed) * 0.65 + Math.sin(tSec * 9.8 + br.swaySeed * 1.7) * 0.35) * swayRad;
		var swayPitch = (Math.cos(tSec * 4.9 + br.swaySeed * 0.8) * 0.65 + Math.sin(tSec * 8.4 + br.swaySeed) * 0.35) * swayRad * 0.65;

		/* Ballistic flick overshoot -> smooth micro-correction */
		var flickYaw = 0, flickPitch = 0;
		if (br.aimPhase === 'flick') {
			if (now < br.flickEndAt) {
				var rem = clamp((br.flickEndAt - now) / 160, 0, 1);
				flickYaw = br.flickOvershootYaw * rem;
				flickPitch = br.flickOvershootPitch * rem;
			} else {
				br.aimPhase = 'track';
			}
		}

		/* Real CS2 spray-pattern pull-down & horizontal counter-steering from live recoilState! */
		var compPitch = 0, compYaw = 0;
		if (applySprayComp && recoilState && !prof.boltSniper && !prof.shotgun) {
			var comp = this._computeSprayComp(br, def, recoilState, tier, now);
			compPitch = comp.compPitch;
			compYaw = comp.compYaw;
		}

		var goalYaw = rawYaw + br.engOffsetYaw + swayYaw + flickYaw + compYaw;
		var goalPitch = clamp(rawPitch + br.engOffsetPitch + swayPitch + flickPitch + compPitch, -1.20, 1.20);

		var turnSpeed = (br.aimPhase === 'flick' ? tier.flickSpeedRad : tier.trackSpeedRad);
		br.aimYaw = moveTowardsAngle(br.aimYaw, goalYaw, turnSpeed * dt);
		br.aimPitch = moveTowards(br.aimPitch, goalPitch, turnSpeed * 0.85 * dt);

		/* Compute BOTH crosshair error and effective CS2 bullet-line error */
		var bPitch = recoilState ? (recoilState.bulletPitch || 0) : 0;
		var bYaw = recoilState ? (recoilState.bulletYaw || 0) : 0;
		var effYaw = br.aimYaw - bYaw;
		var effPitch = br.aimPitch + bPitch;
		return {
			crosshairErrRad: Math.hypot(angleDelta(br.aimYaw, rawYaw), rawPitch - br.aimPitch),
			bulletErrRad: Math.hypot(angleDelta(effYaw, rawYaw), rawPitch - effPitch)
		};
	};

	MatchAIController.prototype._aimAtPoint = function (bot, br, tx, ty, tz, tier, dt, applyIdleBias) {
		var eyeY = bot.eyeY != null ? bot.eyeY : ((bot.y || 0) + 1.54);
		var targetYaw = yawToPoint(bot.x, bot.z, tx, tz);
		var targetPitch = pitchToPoint(bot.x, eyeY, bot.z, tx, ty, tz);
		if (applyIdleBias) targetPitch += tier.idlePitchBias;
		var speed = lerp(4.8, 12.5, tier.preAimDiscipline);
		br.aimYaw = moveTowardsAngle(br.aimYaw, targetYaw, speed * dt);
		br.aimPitch = moveTowards(br.aimPitch, clamp(targetPitch, -0.85, 0.85), speed * 0.75 * dt);
	};

	MatchAIController.prototype._doFlashedBehavior = function (bot, br, tier, cmd, dt, now) {
		br.action = 'Flashed';
		br.intent = 'Survive';
		/* Flashed human tries to back behind cover and maybe fires 1 panic burst at last seen */
		if (br.lastSeenTarget && now - br.lastSeenTarget.t < 2200) {
			var dx = bot.x - br.lastSeenTarget.x;
			var dz = bot.z - br.lastSeenTarget.z;
			var l = Math.hypot(dx, dz) || 1;
			cmd.moveX = dx / l;
			cmd.moveZ = dz / l;
			if (tier.rank <= 2 && Math.random() < 0.25 && (bot.ammo || 0) > 0) {
				cmd.fire = true; /* Silver panic-sprays while full blind */
			}
		} else {
			cmd.moveX = -Math.sin(br.aimYaw) * 0.7;
			cmd.moveZ = -Math.cos(br.aimYaw) * 0.7;
		}
	};

	/* ======================================================================
	   15. OBJECTIVES: UTILITY, REFRAG, BOMB, HOLDS, RETAKE, CLUTCH & PRE-AIM
	   ====================================================================== */
	MatchAIController.prototype._doObjective = function (bot, br, allies, enemies, actorMap, bomb, roundState, tier, isClutch, cmd, dt, now) {
		var world = this.engine && this.engine.world;
		var ts = this.teamState[bot.team];

		/* A. Safe Tactical Reload when no enemy visible */
		if (!bot.reloading && bot.ammo != null && bot.magSize && (bot.reserve || 0) > 0) {
			var ratio = bot.ammo / Math.max(1, bot.magSize);
			var safeReload = ratio < 0.32 && (!br.lastSeenTarget || now - br.lastSeenTarget.t > 2400);
			if (ratio <= 0 || safeReload) {
				cmd.reload = true;
			}
		}

		/* B. Pick up upgraded weapon on ground if safe (e.g. pick up AK-47 on eco/CT!) */
		if (this._tryPickupUpgrade(bot, br, tier, cmd, dt, now)) return;

		/* C. Purposeful Dust 2 Utility (Smokes, Pop-Flashes, Post-Plant Mollies, Retake Flashes) */
		if (this._tryUseUtility(bot, br, allies, enemies, bomb, tier, cmd, dt, now)) return;

		/* D. Instant Refragging (Trade-Frag a fallen teammate within 3.5s!) */
		if (ts.entryVictim && now - ts.entryVictim.t < 3800 && ts.entryVictim.victimId !== bot.id && !bot.hasBomb) {
			var dTrade = dist2D(bot.x, bot.z, ts.entryVictim.x, ts.entryVictim.z);
			if (dTrade < 18 && Math.random() < tier.tradeSkill + 0.15) {
				var kx = ts.entryVictim.killerX, ky = ts.entryVictim.killerY, kz = ts.entryVictim.killerZ;
				br.action = 'Refragging';
				br.intent = 'Trade';
				this._navigateTo(bot, br, kx, ky, kz, cmd, dt, now, false);
				this._aimAtPoint(bot, br, kx, ky + 1.50, kz, tier, dt, false);
				return;
			}
		}

		/* E. Team-specific CS2 Round Logic */
		if (bot.team === 'T') {
			this._doTObjective(bot, br, allies, enemies, bomb, roundState, tier, isClutch, cmd, dt, now);
		} else {
			this._doCTObjective(bot, br, allies, enemies, bomb, roundState, tier, isClutch, cmd, dt, now);
		}
	};

	/* --- T-SIDE OBJECTIVES (EXECUTES, PLANT, POST-PLANT CROSSFIRE, PLAY TIME) --- */
	MatchAIController.prototype._doTObjective = function (bot, br, allies, enemies, bomb, roundState, tier, isClutch, cmd, dt, now) {
		var world = this.engine && this.engine.world;
		var ts = this.teamState.T;

		/* 1. Dropped C4 Recovery (closest 2 T bots recover) */
		if (bomb && bomb.state === 'dropped') {
			var rank = this._distanceRank(bot, allies, bomb.x, bomb.z);
			if (rank === 0 || (rank === 1 && allies.length > 2)) {
				br.action = 'Recovering C4';
				br.intent = 'C4';
				this._navigateTo(bot, br, bomb.x, bomb.y || 0, bomb.z, cmd, dt, now, isClutch && tier.walkStealthSkill > 0.5);
				this._updateCrosshairPlacement(bot, br, world, tier, cmd, dt, now);
				return;
			}
		}

		/* 2. Bomb Planted -> Post-Plant Crossfires & Play Bomb Time! */
		if (bomb && (bomb.state === 'planted' || bomb.state === 'planting')) {
			var siteId = bomb.site || ts.targetSite || 'A';
			/* Did we hear a CT defusing?! Swing immediately to deny the defuse! */
			if (br.lastHeard && (br.lastHeard.type === 'defuse' || br.lastHeard.type === 'fake_defuse') && now - br.lastHeard.t < 4200) {
				br.action = 'Denying Defuse';
				br.intent = 'Defuse Deny';
				this._navigateTo(bot, br, bomb.x, bomb.y || 0, bomb.z, cmd, dt, now, false);
				this._aimAtPoint(bot, br, bomb.x, (bomb.y || 0) + 1.1, bomb.z, tier, dt, false);
				return;
			}
			/* Otherwise hold a post-plant angle watching bomb / CT retake lanes */
			var posts = getWorldPostPlant(world, siteId);
			var post = posts.length ? posts[br.stratIdx % posts.length] : { x: bomb.x, y: bomb.y || 0, z: bomb.z, lx: bomb.x, lz: bomb.z };
			var dPost = dist2D(bot.x, bot.z, post.x, post.z);
			if (dPost > 1.8) {
				br.action = 'Taking Post-Plant';
				br.intent = 'Post-Plant';
				this._navigateTo(bot, br, post.x, post.y || 0, post.z, cmd, dt, now, isClutch && tier.walkStealthSkill > 0.6);
				this._updateCrosshairPlacement(bot, br, world, tier, cmd, dt, now);
			} else {
				cmd.stopMove = true;
				br.action = isClutch ? 'Playing Bomb Time' : 'Holding Crossfire';
				br.intent = 'Post-Plant';
				var lookX = post.lx != null ? post.lx : bomb.x;
				var lookZ = post.lz != null ? post.lz : bomb.z;
				var lookY = (post.ly != null ? post.ly : (bomb.y || bot.y || 0) + 1.48);
				this._holdAngleHuman(bot, br, lookX, lookY, lookZ, tier, cmd, dt, now);
			}
			return;
		}

		/* 3. Bomb Carrier reaches Site and Plants! */
		if (bot.hasBomb) {
			br.role = 'CARRIER';
			var targetSiteId = ts.targetSite || br.site || 'A';
			var siteObj = findSite(world, targetSiteId);
			var distSite = dist2D(bot.x, bot.z, siteObj.x, siteObj.z);
			if (br.atSite || distSite < (siteObj.r || 8.0)) {
				var spots = getPlantSpots(world, targetSiteId);
				if (!br.plantSpot || br.plantSpotSite !== targetSiteId) {
					br.plantSpot = choice(spots);
					br.plantSpotSite = targetSiteId;
				}
				var spot = br.plantSpot;
				var dSpot = dist2D(bot.x, bot.z, spot.x, spot.z);
				if (dSpot > 1.1) {
					br.action = 'Moving to Plant';
					br.intent = 'Plant';
					this._navigateTo(bot, br, spot.x, spot.y || siteObj.y || 0, spot.z, cmd, dt, now, false);
					this._updateCrosshairPlacement(bot, br, world, tier, cmd, dt, now);
				} else {
					cmd.stopMove = true;
					cmd.usePlant = true;
					cmd.crouch = tier.rank >= 3;
					br.action = 'Planting C4';
					br.intent = 'Plant';
				}
				return;
			}
		}

		/* 4. Pre-Plant Execute / Route Progression (with Lurker stealth & Entry/Refrag spacing!) */
		var shouldWalk = (br.isLurker || isClutch) && tier.walkStealthSkill >= 0.45 &&
			(roundState && (roundState.timer || 90) > 25);

		/* High-tier Lurker / Clutcher hearing close footsteps pauses to ambush rotating CT! */
		if ((br.isLurker || isClutch) && tier.rank >= 4 && br.lastHeard && now - br.lastHeard.t < 2400 &&
			dist2D(bot.x, bot.z, br.lastHeard.x, br.lastHeard.z) < 13 && !bot.hasBomb) {
			cmd.stopMove = true;
			cmd.walk = true;
			br.action = isClutch ? 'Clutching' : 'Holding Ambush';
			this._aimAtPoint(bot, br, br.lastHeard.x, (br.lastHeard.y || bot.y || 0) + 1.48, br.lastHeard.z, tier, dt, false);
			return;
		}

		if (br.route && br.routeIdx < br.route.length) {
			var wp = br.route[br.routeIdx];
			var dWp = dist2D(bot.x, bot.z, wp.x, wp.z);
			if (dWp < 1.8) {
				br.routeIdx++;
				br.path = null;
				if (br.routeIdx >= br.route.length) br.atSite = true;
			} else {
				/* Entry/Refrag spacing: refragger pauses slightly if outrunning entry */
				br.action = shouldWalk ? 'Lurking' : (tier.slicePie ? 'Slicing Corner' : 'Advancing');
				br.intent = ts.stratName || 'Execute';
				this._navigateTo(bot, br, wp.x, wp.y || 0, wp.z, cmd, dt, now, shouldWalk);
				this._updateCrosshairPlacement(bot, br, world, tier, cmd, dt, now);
				return;
			}
		}

		/* Reached end of route -> clear site or converge on target site */
		var destSite = findSite(world, ts.targetSite || br.site || 'A');
		if (dist2D(bot.x, bot.z, destSite.x, destSite.z) > (destSite.r || 8.0)) {
			br.action = 'Executing ' + destSite.id + ' Site';
			br.intent = 'Execute';
			this._navigateTo(bot, br, destSite.x, destSite.y || 0, destSite.z, cmd, dt, now, shouldWalk);
			this._updateCrosshairPlacement(bot, br, world, tier, cmd, dt, now);
		} else {
			/* Clear site / hold for carrier */
			var tPosts = getWorldPostPlant(world, destSite.id);
			var tp = tPosts.length ? tPosts[br.stratIdx % tPosts.length] : destSite;
			if (dist2D(bot.x, bot.z, tp.x, tp.z) > 2.2) {
				this._navigateTo(bot, br, tp.x, tp.y || 0, tp.z, cmd, dt, now, false);
			} else {
				cmd.stopMove = true;
				this._holdAngleHuman(bot, br, tp.lx != null ? tp.lx : destSite.x, (tp.ly || destSite.y || 0) + 1.48, tp.lz != null ? tp.lz : destSite.z, tier, cmd, dt, now);
			}
			br.action = 'Clearing ' + destSite.id + ' Site';
			br.intent = 'Site Control';
		}
	};

	/* --- CT-SIDE OBJECTIVES (ANCHOR HOLDS, JIGGLE INFO, ROTATE, COORDINATED RETAKE, FAKE DEFUSE) --- */
	MatchAIController.prototype._doCTObjective = function (bot, br, allies, enemies, bomb, roundState, tier, isClutch, cmd, dt, now) {
		var world = this.engine && this.engine.world;
		var ts = this.teamState.CT;

		/* 1. Bomb Planted -> Retake / Save / Fake-Defuse / Stick-Defuse! */
		if (bomb && bomb.state === 'planted') {
			var defuseTime = bot.kit ? 5.0 : 10.0;
			var fuse = bomb.fuse != null ? bomb.fuse : 35;
			var dBomb = dist2D(bot.x, bot.z, bomb.x, bomb.z);
			var timeToReach = dBomb / 4.4;

			/* BOMB-TIMER MASTERY: High tiers recognize unwinnable fuse & SAVE their rifle/AWP! */
			if (tier.ecoDiscipline >= 0.65 && fuse < defuseTime + timeToReach - 0.5 && weaponTierRank(bot.weaponId) >= 7) {
				br.action = 'Saving Weapon';
				br.intent = 'Save';
				var awayX = bot.x + (bot.x - bomb.x) * 2.5;
				var awayZ = bot.z + (bot.z - bomb.z) * 2.5;
				var sp = this._snapFree(clamp(awayX, -40, 40), clamp(awayZ, -40, 40), 0.44, bot.y || 0);
				this._navigateTo(bot, br, sp.x, sp.y || 0, sp.z, cmd, dt, now, false);
				this._updateCrosshairPlacement(bot, br, world, tier, cmd, dt, now);
				return;
			}

			var siteId = bomb.site || 'A';
			var rankToBomb = this._distanceRank(bot, allies, bomb.x, bomb.z);

			/* COORDINATED RETAKE STAGING: Wait briefly for teammates instead of dry-peeking 1v3! */
			if (allies.length >= 2 && enemies.length >= 1 && now < (ts.retakeGoAt || 0) && fuse > defuseTime + 7.0 && dBomb > 10) {
				var stages = getWorldRetakeStaging(world, siteId);
				var stagePt = stages.length ? stages[br.stratIdx % stages.length] : null;
				if (stagePt) {
					var dStage = dist2D(bot.x, bot.z, stagePt.x, stagePt.z);
					br.action = 'Staging Retake';
					br.intent = 'Retake';
					if (dStage > 2.2) {
						this._navigateTo(bot, br, stagePt.x, stagePt.y || 0, stagePt.z, cmd, dt, now, false);
					} else {
						cmd.stopMove = true;
					}
					this._updateCrosshairPlacement(bot, br, world, tier, cmd, dt, now);
					return;
				}
			}

			/* Primary Defuser (closest CT, or kit holder if close — unless teammate is already defusing!) */
			var otherDefusing = !!(bomb.defuserId && bomb.defuserId !== bot.id);
			var isDefuser = !otherDefusing && ((rankToBomb === 0) || (bot.kit && dBomb < 8 && rankToBomb <= 1));
			if (isDefuser) {
				if (dBomb > 1.85) {
					br.action = 'Retaking ' + siteId + ' Site';
					br.intent = 'Defuse';
					var stealthApproach = isClutch && fuse > defuseTime + 8 && tier.walkStealthSkill >= 0.7;
					this._navigateTo(bot, br, bomb.x, bomb.y || 0, bomb.z, cmd, dt, now, stealthApproach);
					this._updateCrosshairPlacement(bot, br, world, tier, cmd, dt, now);
					return;
				}

				/* AT THE BOMB: Fake-Defuse / Tap-Defuse Mind Games vs Stick Defuse! */
				var canFake = enemies.length > 0 && fuse > defuseTime + 4.8 &&
					br.fakeDefusePhase === 'none' && Math.random() < tier.fakeDefuseSkill;

				if (canFake) {
					br.fakeDefusePhase = 'baiting';
					br.fakeDefuseBaitUntil = now + rand(2300, 3600);
					if (this.engine && this.engine.tapDefuse) {
						this.engine.tapDefuse(bot.id);
					}
					br.action = 'Fake Defusing';
					br.intent = 'Bait';
					cmd.stopMove = true;
					return;
				}

				if (br.fakeDefusePhase === 'baiting') {
					if (now < br.fakeDefuseBaitUntil && fuse > defuseTime + 2.5 && enemies.length > 0) {
						br.action = 'Fake Defusing';
						br.intent = 'Bait';
						cmd.stopMove = true;
						cmd.useDefuse = false;
						/* Pre-aim toward most likely T post-plant angle to punish the peek! */
						this._aimAtLikelyThreat(bot, br, world, tier, dt, now);
						return;
					}
					br.fakeDefusePhase = 'sticking';
				}

				/* Stick the defuse! */
				cmd.stopMove = true;
				cmd.useDefuse = true;
				cmd.crouch = true;
				br.action = 'Sticking Defuse';
				br.intent = 'Defuse';
				this._aimAtPoint(bot, br, bomb.x, (bomb.y || 0) + 0.25, bomb.z, tier, dt, false);
				return;
			}

			/* Non-defuser CTs clear site & cover the defuser! */
			var posts = getWorldRetakeStaging(world, siteId);
			var coverPt = posts.length ? posts[br.stratIdx % posts.length] : { x: bomb.x, y: bomb.y || 0, z: bomb.z };
			br.action = 'Covering Defuse';
			br.intent = 'Retake';
			if (dist2D(bot.x, bot.z, coverPt.x, coverPt.z) > 2.6) {
				this._navigateTo(bot, br, coverPt.x, coverPt.y || 0, coverPt.z, cmd, dt, now, false);
			} else {
				cmd.stopMove = true;
			}
			this._updateCrosshairPlacement(bot, br, world, tier, cmd, dt, now);
			return;
		}

		/* 2. Check Delayed Rotation Call */
		if (br.rotateTargetSite && now >= (br.rotateAt || 0) && br.site !== br.rotateTargetSite) {
			br.site = br.rotateTargetSite;
			var newHolds = getWorldHolds(world, br.site === 'A' ? 'ctA' : 'ctB');
			if (newHolds.length) {
				var nh = newHolds[br.stratIdx % newHolds.length];
				var nhp = this._snapFree(nh.x, nh.z, 0.44, nh.y);
				br.holdPost = { x: nhp.x, y: nhp.y || nh.y || 0, z: nhp.z, lx: nh.lx || nhp.x, ly: nh.ly || (nhp.y || 0) + 1.48, lz: nh.lz || nhp.z + 6 };
			}
			br.path = null;
			br.action = 'Rotating to ' + br.site;
		}

		/* 3. Investigate close recent contact / footsteps if safe */
		if (br.lastHeard && now - br.lastHeard.t < 4000 && dist2D(bot.x, bot.z, br.lastHeard.x, br.lastHeard.z) < 20) {
			/* Look straight at the audio cue at head height! */
			this._aimAtPoint(bot, br, br.lastHeard.x, (br.lastHeard.y || bot.y || 0) + 1.48, br.lastHeard.z, tier, dt, false);
			if (br.holdPost && dist2D(bot.x, bot.z, br.holdPost.x, br.holdPost.z) < 3.0) {
				cmd.stopMove = true;
				br.action = 'Holding Audio Angle';
				br.intent = 'Hold';
				return;
			}
		}

		/* 4. Hold Assigned Anchor / Mid Post (with Info Jiggle-Peeks at high tiers!) */
		var post = br.holdPost;
		if (post) {
			var dPost = dist2D(bot.x, bot.z, post.x, post.z);
			if (dPost > 1.6) {
				br.action = br.rotateTargetSite ? ('Rotating to ' + br.site) : ('Moving to ' + br.site);
				br.intent = 'Position';
				this._navigateTo(bot, br, post.x, post.y || 0, post.z, cmd, dt, now, false);
				this._updateCrosshairPlacement(bot, br, world, tier, cmd, dt, now);
			} else {
				this._holdAngleHuman(bot, br, post.lx, post.ly, post.lz, tier, cmd, dt, now);
			}
		}
	};

	/* Human angle-holding with subtle pre-aim scanning & shoulder/jiggle peeks for info */
	MatchAIController.prototype._holdAngleHuman = function (bot, br, lookX, lookY, lookZ, tier, cmd, dt, now) {
		var def = bot.weaponDef || {};
		var holdingSniper = (def.category === 'SNIPER');
		if (holdingSniper && tier.awpDiscipline >= 0.45) {
			cmd.scope = true;
		}

		/* Occasional shoulder/jiggle peek for info (LE / Global / Pro!) */
		if (!holdingSniper && tier.jiggleChance >= 0.25) {
			if (now >= br.jiggleNextAt) {
				if (Math.random() < tier.jiggleChance * 0.45) {
					br.jigglePhase = 1;
					br.jiggleUntil = now + 260;
					br.jiggleReturnUntil = now + 540;
					br.jiggleDir = Math.random() < 0.5 ? 1 : -1;
				}
				br.jiggleNextAt = now + rand(2800, 5600);
			}
		}

		if (br.jigglePhase === 1) {
			var toYaw = yawToPoint(bot.x, bot.z, lookX, lookZ);
			var sideX = Math.cos(toYaw) * br.jiggleDir;
			var sideZ = -Math.sin(toYaw) * br.jiggleDir;
			if (now < br.jiggleUntil) {
				cmd.moveX = sideX * 0.85;
				cmd.moveZ = sideZ * 0.85;
				br.action = 'Jiggle Peeking';
			} else if (now < br.jiggleReturnUntil) {
				cmd.moveX = -sideX * 0.85;
				cmd.moveZ = -sideZ * 0.85;
				br.action = 'Jiggle Peeking';
			} else {
				br.jigglePhase = 0;
				cmd.stopMove = true;
			}
		} else {
			cmd.stopMove = true;
			br.action = holdingSniper ? 'Holding AWP Angle' : 'Holding Angle';
		}

		/* Subtle human angle scan around the choke at true 3D enemy head height (1.84m) */
		var scan = Math.sin(now * 0.0008 + br.swaySeed) * (1.2 - tier.preAimDiscipline * 0.7);
		var targetHeadY = lerp(lookY - 0.20, lookY + 0.34, tier.headLevelWeight);
		this._aimAtPoint(bot, br, lookX + scan * 0.5, targetHeadY, lookZ + scan * 0.3, tier, dt, true);
	};

	/* ======================================================================
	   16. CROSSHAIR PLACEMENT & SLICING THE PIE (FROM MAP PRE-AIM DATABASE)
	   ====================================================================== */
	MatchAIController.prototype._updateCrosshairPlacement = function (bot, br, world, tier, cmd, dt, now) {
		var eyeY = bot.eyeY != null ? bot.eyeY : ((bot.y || 0) + 1.54);
		var headOffset = lerp(1.30, 1.84, tier.headLevelWeight);

		/* Priority 1: Recent heard sound or recent enemy callout in LOS */
		if (br.lastHeard && now - br.lastHeard.t < 2400 && tier.preAimDiscipline >= 0.4) {
			this._aimAtPoint(bot, br, br.lastHeard.x, (br.lastHeard.y || bot.y || 0) + headOffset, br.lastHeard.z, tier, dt, false);
			return;
		}
		if (br.lastSeenTarget && now - br.lastSeenTarget.t < 3200) {
			this._aimAtPoint(bot, br, br.lastSeenTarget.x, (br.lastSeenTarget.y || bot.y || 0) + headOffset, br.lastSeenTarget.z, tier, dt, false);
			return;
		}

		/* Priority 2: Map-provided CS2 Dust 2 pre-aim angle database (slicing the pie!) */
		if (tier.preAimDiscipline >= 0.35) {
			var preAims = getWorldPreAims(world);
			var bestZone = null;
			var bestDist = 1e9;
			for (var i = 0; i < preAims.length; i++) {
				var z = preAims[i];
				var d = dist2D(bot.x, bot.z, z.x, z.z);
				if (d <= (z.radius || 7.5) && d < bestDist) {
					bestDist = d;
					bestZone = z;
				}
			}
			if (bestZone && Array.isArray(bestZone.threats) && bestZone.threats.length) {
				if (tier.slicePie && now >= br.sliceNextAt) {
					br.sliceIdx = (br.sliceIdx + 1) % bestZone.threats.length;
					br.sliceNextAt = now + rand(900, 1750);
				}
				var th = bestZone.threats[br.sliceIdx % bestZone.threats.length];
				/* Map threat.y is floorY + 1.50 -> lift by +0.34 at high headLevelWeight to match 1.87m robot head! */
				var thY = (th.y != null ? th.y : (bot.y || 0) + 1.50);
				this._aimAtPoint(bot, br, th.x, lerp(thY - 0.20, thY + 0.34, tier.headLevelWeight), th.z, tier, dt, true);
				return;
			}
		}

		/* Priority 3: Aim ahead along navigation path at true head height (never at the floor!) */
		var lookX = bot.x + (cmd.moveX || Math.sin(br.aimYaw)) * 7;
		var lookZ = bot.z + (cmd.moveZ || Math.cos(br.aimYaw)) * 7;
		var lookY = (bot.y || 0) + headOffset;
		if (br.path && br.path.length && br.pathIdx < br.path.length) {
			var aheadIdx = Math.min(br.path.length - 1, br.pathIdx + 1);
			var wp = br.path[aheadIdx];
			lookX = wp.x;
			lookZ = wp.z;
			lookY = (wp.y != null ? wp.y : this._floorY(wp.x, wp.z, bot.y || 0)) + headOffset;
		}
		this._aimAtPoint(bot, br, lookX, lookY, lookZ, tier, dt, true);
	};

	MatchAIController.prototype._aimAtLikelyThreat = function (bot, br, world, tier, dt, now) {
		var ts = this.teamState[bot.team];
		if (ts && ts.lastCallout && now - ts.lastCallout.t < 7000) {
			this._aimAtPoint(bot, br, ts.lastCallout.x, (ts.lastCallout.y || bot.y || 0) + 1.48, ts.lastCallout.z, tier, dt, false);
			return;
		}
		var chokes = getWorldChokes(world);
		var best = null, bd = 1e9;
		for (var i = 0; i < chokes.length; i++) {
			var c = chokes[i];
			var d = dist2D(bot.x, bot.z, c.x, c.z);
			if (d > 4 && d < bd) { bd = d; best = c; }
		}
		if (best) {
			this._aimAtPoint(bot, br, best.x, (best.y || bot.y || 0) + 1.5, best.z, tier, dt, false);
		}
	};

	/* ======================================================================
	   17. PURPOSEFUL DUST 2 UTILITY (LINEUPS + REACTIVE SMOKES/FLASH/MOLLY)
	   ====================================================================== */
	MatchAIController.prototype._tryUseUtility = function (bot, br, allies, enemies, bomb, tier, cmd, dt, now) {
		if (!this.engine || !this.engine.botThrowGrenade) return false;
		if (now < br.utilCooldownUntil || bot.hasBomb || !bot.grenades) return false;
		if (tier.utilSkill < 0.25) return false;

		var g = bot.grenades;
		var hasSmoke = (g.smoke || 0) > 0;
		var hasFlash = (g.flash || 0) > 0;
		var hasMolly = (g.molotov || 0) > 0;
		var hasHe = (g.he || 0) > 0;
		if (!hasSmoke && !hasFlash && !hasMolly && !hasHe) return false;

		var elapsedSec = this.roundInfo.liveAt ? (now - this.roundInfo.liveAt) / 1000 : 0;

		/* 1. Assigned Map Lineup (e.g., Xbox smoke, CT Cross smoke, Long Corner flash, B Tunnels molly) */
		if (br.assignedLineup && !br.lineupDone && elapsedSec < 35) {
			var lu = br.assignedLineup;
			var type = lu.type || 'smoke';
			if ((g[type] || 0) > 0 && lu.stand && lu.target) {
				var dStand = dist2D(bot.x, bot.z, lu.stand.x, lu.stand.z);
				if (dStand < 14) {
					if (dStand > 1.8) {
						br.action = 'Lining Up ' + (lu.name || type.toUpperCase());
						this._navigateTo(bot, br, lu.stand.x, lu.stand.y || 0, lu.stand.z, cmd, dt, now, false);
						return true;
					}
					cmd.stopMove = true;
					var tx = lu.target.x, ty = lu.target.y != null ? lu.target.y : this._floorY(tx, lu.target.z, bot.y || 0), tz = lu.target.z;
					this._aimAtPoint(bot, br, tx, ty + 2.2, tz, tier, dt, false);
					if (this.engine.botThrowGrenade(bot.id, type, tx, ty, tz, { jumpThrow: !!lu.jumpThrow })) {
						br.lineupDone = true;
						br.utilCooldownUntil = now + rand(4500, 7500);
						br.action = 'Throwing ' + (lu.name || type.toUpperCase());
						return true;
					}
				}
			}
		}

		/* 1b. CT Retake Flash Lineup when bomb is planted on A or B! */
		if (bot.team === 'CT' && bomb && bomb.state === 'planted' && hasFlash && tier.retakeCoord >= 0.55) {
			var rStrat = bomb.site === 'B' ? 'retake_b' : 'retake_a';
			var allLu = getWorldLineups(this.engine && this.engine.world);
			var tsCt = this.teamState.CT;
			for (var rl = 0; rl < allLu.length; rl++) {
				var rlu = allLu[rl];
				if (rlu.strat !== rStrat || tsCt.usedLineups[rlu.id] || !rlu.stand || !rlu.target) continue;
				if (dist2D(bot.x, bot.z, rlu.stand.x, rlu.stand.z) < 9) {
					if (this.engine.botThrowGrenade(bot.id, rlu.type || 'flash', rlu.target.x, rlu.target.y || 3, rlu.target.z, {})) {
						tsCt.usedLineups[rlu.id] = true;
						br.utilCooldownUntil = now + 5000;
						br.action = 'Pop-Flashing';
						return true;
					}
				}
			}
		}

		/* 2. Reactive Post-Plant Molotov/HE onto Bomb when CT is Defusing! */
		if (bot.team === 'T' && bomb && bomb.state === 'planted' && br.lastHeard &&
			(br.lastHeard.type === 'defuse' || br.lastHeard.type === 'fake_defuse') && now - br.lastHeard.t < 2500) {
			var dBomb = dist2D(bot.x, bot.z, bomb.x, bomb.z);
			if (dBomb > 5 && dBomb < 26 && (hasMolly || hasHe)) {
				var nType = hasMolly ? 'molotov' : 'he';
				if (this.engine.botThrowGrenade(bot.id, nType, bomb.x, bomb.y || 0, bomb.z, {})) {
					br.utilCooldownUntil = now + 5000;
					br.action = nType === 'molotov' ? 'Throwing Post-Plant Molly' : 'Throwing HE';
					return true;
				}
			}
		}

		/* 3. Reactive Pop-Flash / HE / Smoke against recently spotted enemy around a corner */
		var intel = br.lastSeenTarget && (now - br.lastSeenTarget.t < 4200) ? br.lastSeenTarget : null;
		if (!intel) {
			var ts = this.teamState[bot.team];
			if (ts && ts.lastCallout && now - ts.lastCallout.t < 3500) intel = ts.lastCallout;
		}
		if (intel) {
			var dEnemy = dist2D(bot.x, bot.z, intel.x, intel.z);
			if (dEnemy > 7 && dEnemy < 25) {
				var eyeY = bot.eyeY != null ? bot.eyeY : ((bot.y || 0) + 1.54);
				/* Throw only when enemy is behind cover / around corner so we don't die with nade in hand! */
				var exposedNow = this._hasLOS(bot.x, eyeY, bot.z, intel.x, (intel.y || 0) + 1.3, intel.z);
				if (!exposedNow && Math.random() < tier.utilSkill * 0.08) {
					var pickType = hasFlash ? 'flash' : (hasHe ? 'he' : (hasMolly ? 'molotov' : 'smoke'));
					var throwY = (intel.y != null ? intel.y : this._floorY(intel.x, intel.z, bot.y || 0)) + (pickType === 'flash' ? 2.4 : 0.4);
					if (this.engine.botThrowGrenade(bot.id, pickType, intel.x, throwY, intel.z, {})) {
						br.utilCooldownUntil = now + rand(5500, 9000);
						br.action = pickType === 'flash' ? 'Pop-Flashing' : (pickType === 'smoke' ? 'Throwing Smoke' : (pickType === 'molotov' ? 'Throwing Molotov' : 'Throwing HE'));
						return true;
					}
				}
			}
		}
		return false;
	};

	/* ======================================================================
	   18. WEAPON SELECTION & GROUND UPGRADE PICKUP
	   ====================================================================== */
	MatchAIController.prototype._chooseWeapon = function (bot, br, target, enemies, bomb, tier, cmd, now) {
		var weapons = bot.weapons || [];
		if (!weapons.length) return;
		var curId = bot.weaponId;
		var curDef = bot.weaponDef || {};

		/* Find best primary and best secondary */
		var bestPrimary = null, bestSecondary = null;
		for (var i = 0; i < weapons.length; i++) {
			var w = weapons[i];
			if (!w || !w.def) continue;
			if (w.def.slot === 'primary' && ((w.ammo || 0) + (w.reserve || 0)) > 0) bestPrimary = w;
			else if (w.def.slot === 'secondary' && ((w.ammo || 0) + (w.reserve || 0)) > 0) bestSecondary = w;
		}

		/* If holding AWP and enemy rushes point-blank (< 5.5m) -> high tier switches to pistol! */
		if (target && curId === 'awp' && bestSecondary && dist2D(bot.x, bot.z, target.x, target.z) < 5.5 && tier.rank >= 4) {
			cmd.switchWeapon = bestSecondary.id;
			return;
		}

		/* If holding knife/pistol when we have a loaded primary and combat/near danger -> pull primary */
		if (bestPrimary && curId !== bestPrimary.id) {
			var nearEnemy = target || (br.lastHeard && now - br.lastHeard.t < 4000);
			var elapsed = this.roundInfo.liveAt ? (now - this.roundInfo.liveAt) / 1000 : 99;
			/* Pros run with knife in first 3.5s out of spawn for speed, then pull primary cleanly! */
			if (curDef.slot === 'melee' && (nearEnemy || elapsed > 3.6 || tier.rank < 4)) {
				cmd.switchWeapon = bestPrimary.id;
			} else if (curDef.slot === 'secondary' && bestPrimary.ammo > 0 && (!target || dist2D(bot.x, bot.z, target.x, target.z) > 6.5)) {
				cmd.switchWeapon = bestPrimary.id;
			}
		} else if (!bestPrimary && bestSecondary && curDef.slot === 'melee') {
			cmd.switchWeapon = bestSecondary.id;
		}
	};

	MatchAIController.prototype._tryPickupUpgrade = function (bot, br, tier, cmd, dt, now) {
		if (!this.engine || !this.engine.getDroppedWeapons || !this.engine.botPickupWeapon) return false;
		if (tier.ecoDiscipline < 0.45) return false;
		var curRank = weaponTierRank(bot.weaponId);
		if (curRank >= 9) return false; /* Already has AK/M4/AWP */
		var drops = this.engine.getDroppedWeapons();
		if (!drops || !drops.length) return false;
		var bestDrop = null, bestD = 7.5;
		for (var i = 0; i < drops.length; i++) {
			var dr = drops[i];
			if (!dr || weaponTierRank(dr.weaponId) <= curRank + 1) continue;
			var d = dist2D(bot.x, bot.z, dr.x, dr.z);
			if (d < bestD) { bestD = d; bestDrop = dr; }
		}
		if (!bestDrop) return false;
		if (bestD < 1.8) {
			this.engine.botPickupWeapon(bot.id, bestDrop.id);
			return true;
		}
		br.action = 'Picking Up ' + String(bestDrop.weaponId || 'Weapon').toUpperCase();
		this._navigateTo(bot, br, bestDrop.x, bestDrop.y || 0, bestDrop.z, cmd, dt, now, false);
		return true;
	};

	/* ======================================================================
	   19. 3D NAVIGATION, COVER STRAFING, SPACING & ZERO-STUCK RECOVERY
	   ====================================================================== */
	MatchAIController.prototype._navigateTo = function (bot, br, tx, ty, tz, cmd, dt, now, walk) {
		var dGoal = dist2D(bot.x, bot.z, tx, tz);
		if (dGoal < 0.75) {
			cmd.moveX = 0; cmd.moveZ = 0; cmd.stopMove = true;
			return true;
		}

		/* Repath only when needed (goal moved or timer expired) */
		var needRepath = !br.path || !br.path.length || now >= br.pathNextAt ||
			!br.pathGoal || dist2D(br.pathGoal.x, br.pathGoal.z, tx, tz) > 2.6;

		if (needRepath && this.engine && this.engine.findPath) {
			var path = this.engine.findPath(bot.x, bot.y || 0, bot.z, tx, ty || this._floorY(tx, tz, bot.y || 0), tz);
			br.path = (Array.isArray(path) && path.length) ? path : null;
			br.pathIdx = 0;
			br.pathGoal = { x: tx, y: ty || 0, z: tz };
			br.pathNextAt = now + rand(650, 1150);
		}

		var wx = tx, wy = ty || 0, wz = tz;
		var needJump = false;
		if (br.path && br.path.length) {
			while (br.pathIdx < br.path.length) {
				var wp = br.path[br.pathIdx];
				if (dist2D(bot.x, bot.z, wp.x, wp.z) < 0.85) br.pathIdx++;
				else break;
			}
			if (br.pathIdx < br.path.length) {
				var curWp = br.path[br.pathIdx];
				wx = curWp.x;
				wy = curWp.y != null ? curWp.y : (bot.y || 0);
				wz = curWp.z;
				/* Trigger jump for jumpable ledges (Xbox -> Catwalk, B Window, crate step-ups) */
				if (curWp.jump || (wy - (bot.y || 0) > 0.48 && dist2D(bot.x, bot.z, wx, wz) < 1.9)) {
					needJump = true;
				}
			}
		}

		var dx = wx - bot.x;
		var dz = wz - bot.z;
		var d = Math.hypot(dx, dz);
		if (d > 0.05) {
			cmd.moveX = dx / d;
			cmd.moveZ = dz / d;
		}
		cmd.walk = !!walk;
		if (needJump && bot.onGround !== false) cmd.jump = true;
		return false;
	};

	MatchAIController.prototype._strafeToCover = function (bot, br, target, cmd, dt) {
		var dx = target.x - bot.x, dz = target.z - bot.z;
		var d = Math.hypot(dx, dz) || 1;
		var nx = dx / d, nz = dz / d;
		/* Move laterally + slightly away behind cover */
		cmd.moveX = (-nz * br.strafeDir * 0.85) - nx * 0.45;
		cmd.moveZ = (nx * br.strafeDir * 0.85) - nz * 0.45;
	};

	MatchAIController.prototype._applySpacingAndUnstuck = function (bot, br, allies, cmd, dt, now) {
		var wishMag = Math.hypot(cmd.moveX, cmd.moveZ);
		if (wishMag < 0.05) {
			br.stallTimer = 0;
			br.lastPosX = bot.x;
			br.lastPosZ = bot.z;
			br.lastProgressAt = now;
			return;
		}

		/* 1. Unstuck override if currently executing recovery maneuver */
		if (now < br.unstuckUntil) {
			cmd.moveX = br.unstuckDirX;
			cmd.moveZ = br.unstuckDirZ;
			if (bot.onGround !== false && Math.random() < 0.15) cmd.jump = true;
			return;
		}

		/* 2. Soft teammate separation so squads never jam in Long Doors / Tunnels / Mid Doors */
		var sepX = 0, sepZ = 0;
		for (var i = 0; i < allies.length; i++) {
			var o = allies[i];
			if (!o || o.id === bot.id || !o.alive) continue;
			var ox = bot.x - o.x, oz = bot.z - o.z;
			var od = Math.hypot(ox, oz);
			if (od > 0.01 && od < 1.35) {
				var push = (1.35 - od) / 1.35;
				sepX += (ox / od) * push * 1.15;
				sepZ += (oz / od) * push * 1.15;
			}
		}
		cmd.moveX += sepX;
		cmd.moveZ += sepZ;

		/* 3. Net-displacement watchdog (zero stuck bots guarantee!) */
		if (now - br.lastProgressAt >= 650) {
			var moved = dist2D(bot.x, bot.z, br.lastPosX, br.lastPosZ);
			br.lastPosX = bot.x;
			br.lastPosZ = bot.z;
			br.lastProgressAt = now;

			if (moved < 0.30) {
				br.stallTimer += 0.65;
				if (br.stallTimer >= 1.2) {
					/* Sidestep + jump + invalidate path so bot slides cleanly off obstacle */
					var baseAng = Math.atan2(cmd.moveZ, cmd.moveX) + (Math.random() < 0.5 ? 1.35 : -1.35);
					br.unstuckDirX = Math.cos(baseAng);
					br.unstuckDirZ = Math.sin(baseAng);
					br.unstuckUntil = now + 520;
					br.path = null;
					br.pathNextAt = 0;
					br.stallTimer = 0;
					if (br.route && br.routeIdx < br.route.length - 1) br.routeIdx++;
					cmd.jump = true;
				}
			} else {
				br.stallTimer = Math.max(0, br.stallTimer - 0.65);
			}
		}
	};

	MatchAIController.prototype._distanceRank = function (bot, allies, tx, tz) {
		var myD = dist2D(bot.x, bot.z, tx, tz);
		var rank = 0;
		for (var i = 0; i < allies.length; i++) {
			var o = allies[i];
			if (!o || o.id === bot.id || !o.alive) continue;
			if (dist2D(o.x, o.z, tx, tz) < myD) rank++;
		}
		return rank;
	};

	/* ======================================================================
	   20. TELEMETRY & DEBUG SNAPSHOT (SPECTATOR HUD + VERIFIER)
	   ====================================================================== */
	MatchAIController.prototype.getBotTelemetry = function (botId) {
		var br = this.bots[botId];
		if (!br) {
			var defT = getTier(DEFAULT_TIER);
			return {
				tierId: defT.id, tierLabel: defT.label, tierColor: defT.color,
				role: 'RIFLER', strat: '', action: 'Idle', targetCallout: '',
				intent: 'Hold', mood: 'calm', speedState: 'idle', flashedPct: 0, money: 0
			};
		}
		var tier = getTier(br.tierId);
		var ts = this.teamState[br.team] || {};
		var actors = this.engine && this.engine.getAllActors ? this.engine.getAllActors() : [];
		var actor = null;
		for (var i = 0; i < actors.length; i++) {
			if (actors[i] && actors[i].id === botId) { actor = actors[i]; break; }
		}
		return {
			tierId: tier.id,
			tierLabel: tier.label,
			tierShort: tier.shortLabel,
			tierColor: tier.color,
			role: br.role || 'RIFLER',
			strat: ts.stratName || '',
			action: br.action || 'Holding Angle',
			targetCallout: br.targetCallout || '',
			intent: br.intent || 'Hold',
			mood: br.mood || 'focused',
			speedState: br.speedState || 'idle',
			counterStrafing: !!br.counterStrafing,
			buyType: br.buyType || ts.econMode || '',
			flashedPct: actor ? (actor.flashedPct || 0) : 0,
			money: actor ? (actor.money || 0) : 0
		};
	};

	MatchAIController.prototype.getTeamTelemetry = function (team) {
		var ts = this.teamState[team] || this._makeTeamState(team);
		var tier = this._tierOf(team);
		return {
			tierId: tier.id,
			tierLabel: tier.label,
			tierColor: tier.color,
			strat: ts.stratName || '',
			econMode: ts.econMode || 'FULL BUY',
			avgMoney: ts.avgMoney || 0,
			aliveCount: ts.aliveCount || 0,
			targetSite: ts.targetSite || 'A'
		};
	};

	MatchAIController.prototype.getDebugSnapshot = function () {
		var botsOut = {};
		var ids = Object.keys(this.bots);
		for (var i = 0; i < ids.length; i++) {
			var id = ids[i];
			var br = this.bots[id];
			botsOut[id] = {
				team: br.team,
				tier: br.tierId,
				role: br.role,
				site: br.site,
				action: br.action,
				intent: br.intent,
				callout: br.targetCallout,
				targetId: br.targetId,
				reactionDone: br.reactionDone,
				fireMode: br.fireMode,
				counterStrafing: br.counterStrafing,
				sprayShots: br.shotsInBurst,
				recoilPitchDeg: +(br.lastRecoilPitchDeg || 0).toFixed(2),
				recoilYawDeg: +(br.lastRecoilYawDeg || 0).toFixed(2),
				inaccuracyDeg: +(br.lastInaccDeg || 0).toFixed(2),
				movingInaccurate: !!br.movingInaccurate,
				stallTimer: +br.stallTimer.toFixed(2)
			};
		}
		return {
			round: this.roundInfo.round,
			phase: this.roundInfo.phase,
			teams: {
				CT: this.getTeamTelemetry('CT'),
				T: this.getTeamTelemetry('T')
			},
			bots: botsOut,
			activeFlashes: this.activeFlashes.length,
			pendingCallouts: this.pendingCallouts.length
		};
	};

	/* ======================================================================
	   EXPORTS
	   ====================================================================== */
	function createMatchController(engineCtx) {
		return new MatchAIController(engineCtx);
	}

	global.CSRangeBotAI = {
		TIERS: TIERS,
		TIER_ORDER: TIER_ORDER,
		TIER_MAP: TIER_MAP,
		LEGACY_TIER_MAP: LEGACY_TIER_MAP,
		DEFAULT_TIER: DEFAULT_TIER,
		normalizeTier: normalizeTier,
		getTier: getTier,
		createMatchController: createMatchController,
		createController: createMatchController
	};
})(window);
