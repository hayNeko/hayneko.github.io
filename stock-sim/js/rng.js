(function (root) {
  'use strict';
  const SIM = (root.SIM = root.SIM || {});

  function hashSeed(seed) {
    if (typeof seed === 'number' && Number.isFinite(seed)) {
      return (seed >>> 0) || 1;
    }
    const str = String(seed == null ? Date.now() : seed);
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h || 1;
  }

  class RNG {
    constructor(seed) {
      if (seed === undefined || seed === null || seed === '') {
        seed = Math.floor(Math.random() * 0xffffffff) >>> 0;
      }
      this.seed = seed;
      this._state = hashSeed(seed);
      this._spareNormal = null;
    }

    uniform() {
      let t = (this._state = (this._state + 0x6d2b79f5) >>> 0);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    normal() {
      if (this._spareNormal !== null) {
        const val = this._spareNormal;
        this._spareNormal = null;
        return val;
      }
      let u1 = this.uniform();
      if (u1 < 1e-12) u1 = 1e-12;
      const u2 = this.uniform();
      const r = Math.sqrt(-2.0 * Math.log(u1));
      const theta = 2.0 * Math.PI * u2;
      this._spareNormal = r * Math.sin(theta);
      return r * Math.cos(theta);
    }

    studentT(df) {
      const nu = df || 4;
      const z = this.normal();
      let chi2 = 0;
      if (nu === 4) {
        // Chi-square(4) = Exp(1/2) + Exp(1/2) = -2 * ln(u1 * u2)
        let u1 = this.uniform();
        let u2 = this.uniform();
        if (u1 < 1e-12) u1 = 1e-12;
        if (u2 < 1e-12) u2 = 1e-12;
        chi2 = -2.0 * Math.log(u1 * u2);
      } else {
        const k = Math.max(1, Math.round(nu));
        for (let i = 0; i < k; i++) {
          const n = this.normal();
          chi2 += n * n;
        }
      }
      if (chi2 < 1e-12) chi2 = 1e-12;
      let t = z / Math.sqrt(chi2 / nu);
      // Guard against extreme floating-point tail overflow while preserving fat tails
      if (t > 35) t = 35;
      else if (t < -35) t = -35;
      return t;
    }

    // Student-t scaled to unit variance (requires df > 2)
    studentTUnit(df) {
      const nu = df || 4;
      const scale = nu > 2 ? Math.sqrt((nu - 2) / nu) : 1;
      return this.studentT(nu) * scale;
    }

    pick(arr) {
      if (!arr || arr.length === 0) return undefined;
      return arr[Math.floor(this.uniform() * arr.length)];
    }

    chance(p) {
      return this.uniform() < p;
    }

    range(min, max) {
      return min + (max - min) * this.uniform();
    }

    randInt(min, max) {
      return min + Math.floor(this.uniform() * (max - min + 1));
    }
  }

  SIM.RNG = RNG;
})(typeof window !== 'undefined' ? window : globalThis);
