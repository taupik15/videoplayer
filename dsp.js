/* dsp.js — FFT dan STFT. Dipakai halaman proses penuh (v2) dan uji 15 detik.
   MDX (Kim, 9482): center=true, reflect, Hann periodik, hop 1024.
   Spleeter: center=false, Hann periodik, n_fft 4096, hop 1024, tanpa 1/sqrt.
   Tidak ada WebGPU. */
(function (root) {
  "use strict";

  /* FFT (10.19.5 + 10.24.0): N = 5^a * 3^b * 2^m.
     Faktor 5 dan 3 memakai butterfly khusus radix-5/radix-3 tanpa modulo di loop dalam.
     Sisa 2^m dikerjakan iteratif radix-2 dengan tabel putar per tahap dan tabel pembalik bit.
     Tabel dan buffer kerja float64. */
  const C3 = -0.5;
  const S3 = -0.8660254037844386; /* -Math.sqrt(3) / 2 */
  const C51 = Math.cos((2 * Math.PI) / 5);
  const S51 = -Math.sin((2 * Math.PI) / 5);
  const C52 = Math.cos((4 * Math.PI) / 5);
  const S52 = -Math.sin((4 * Math.PI) / 5);

  function makeFFT(N) {
    const fa = [];
    let n = N;
    for (const p of [5, 3]) while (n % p === 0) { fa.push(p); n /= p; }
    const M = n;
    if (M < 1 || (M & (M - 1)) !== 0) throw new Error("Ukuran FFT " + N + " bukan kelipatan 2, 3, dan 5");
    const cs = new Float64Array(N), sn = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      cs[i] = Math.cos((2 * Math.PI * i) / N);
      sn[i] = -Math.sin((2 * Math.PI * i) / N);
    }
    /* Tabel putar daun, tahap dengan setengah-ukuran h memakai twr[h + j], j < h. */
    const twr = new Float64Array(M), twi = new Float64Array(M);
    for (let h = 1; h < M; h <<= 1) {
      for (let j = 0; j < h; j++) {
        twr[h + j] = Math.cos((Math.PI * j) / h);
        twi[h + j] = -Math.sin((Math.PI * j) / h);
      }
    }
    const br = new Int32Array(M);
    {
      let lg = 0;
      while ((1 << lg) < M) lg++;
      for (let i = 0; i < M; i++) {
        let r = 0;
        for (let b = 0; b < lg; b++) if (i & (1 << b)) r |= 1 << (lg - 1 - b);
        br[i] = r;
      }
    }
    const oR = new Float64Array(N), oI = new Float64Array(N);
    let xr, xi;
    function leaf(io, st, oo) {
      for (let j = 0; j < M; j++) {
        const d = oo + br[j], q = io + j * st;
        oR[d] = xr[q]; oI[d] = xi[q];
      }
      for (let h = 1; h < M; h <<= 1) {
        const h2 = h << 1;
        for (let s = oo; s < oo + M; s += h2) {
          for (let j = 0; j < h; j++) {
            const a = s + j, b = a + h;
            const wr = twr[h + j], wi = twi[h + j];
            const br_ = oR[b], bi_ = oI[b];
            const yr = br_ * wr - bi_ * wi, yi = br_ * wi + bi_ * wr;
            const ar = oR[a], ai = oI[a];
            oR[b] = ar - yr; oI[b] = ai - yi;
            oR[a] = ar + yr; oI[a] = ai + yi;
          }
        }
      }
    }
    function rec(io, st, oo, len, fi) {
      if (fi === fa.length) { leaf(io, st, oo); return; }
      const p = fa[fi], m = len / p, s = N / len;
      for (let r = 0; r < p; r++) rec(io + r * st, st * p, oo + r * m, m, fi + 1);
      if (p === 3) {
        const m2 = m << 1;
        for (let k = 0, w1 = 0, w2 = 0; k < m; k++, w1 += s, w2 += s + s) {
          const i0 = oo + k, i1 = i0 + m, i2 = i0 + m2;
          const t0r = oR[i0], t0i = oI[i0];
          const c1 = cs[w1], s1 = sn[w1], x1r = oR[i1], x1i = oI[i1];
          const t1r = x1r * c1 - x1i * s1, t1i = x1r * s1 + x1i * c1;
          const c2 = cs[w2], s2 = sn[w2], x2r = oR[i2], x2i = oI[i2];
          const t2r = x2r * c2 - x2i * s2, t2i = x2r * s2 + x2i * c2;
          const sr = t1r + t2r, si = t1i + t2i;
          const dr = t1r - t2r, di = t1i - t2i;
          oR[i0] = t0r + sr; oI[i0] = t0i + si;
          const mr = t0r + C3 * sr, mi = t0i + C3 * si;
          const nr = -S3 * di, ni = S3 * dr;
          oR[i1] = mr + nr; oI[i1] = mi + ni;
          oR[i2] = mr - nr; oI[i2] = mi - ni;
        }
      } else {
        /* p === 5 */
        const m2 = m << 1, m3 = m2 + m, m4 = m << 2;
        const s2 = s << 1, s3 = s2 + s, s4 = s << 2;
        for (let k = 0, w1 = 0, w2 = 0, w3 = 0, w4 = 0; k < m; k++, w1 += s, w2 += s2, w3 += s3, w4 += s4) {
          const i0 = oo + k, i1 = i0 + m, i2 = i0 + m2, i3 = i0 + m3, i4 = i0 + m4;
          const t0r = oR[i0], t0i = oI[i0];
          let c = cs[w1], sn_ = sn[w1], xr_ = oR[i1], xi_ = oI[i1];
          const t1r = xr_ * c - xi_ * sn_, t1i = xr_ * sn_ + xi_ * c;
          c = cs[w2]; sn_ = sn[w2]; xr_ = oR[i2]; xi_ = oI[i2];
          const t2r = xr_ * c - xi_ * sn_, t2i = xr_ * sn_ + xi_ * c;
          c = cs[w3]; sn_ = sn[w3]; xr_ = oR[i3]; xi_ = oI[i3];
          const t3r = xr_ * c - xi_ * sn_, t3i = xr_ * sn_ + xi_ * c;
          c = cs[w4]; sn_ = sn[w4]; xr_ = oR[i4]; xi_ = oI[i4];
          const t4r = xr_ * c - xi_ * sn_, t4i = xr_ * sn_ + xi_ * c;

          const s14r = t1r + t4r, s14i = t1i + t4i;
          const d14r = t1r - t4r, d14i = t1i - t4i;
          const s23r = t2r + t3r, s23i = t2i + t3i;
          const d23r = t2r - t3r, d23i = t2i - t3i;

          oR[i0] = t0r + s14r + s23r;
          oI[i0] = t0i + s14i + s23i;

          const m1r = t0r + C51 * s14r + C52 * s23r;
          const m1i = t0i + C51 * s14i + C52 * s23i;
          const n1r = -(S51 * d14i + S52 * d23i);
          const n1i = S51 * d14r + S52 * d23r;
          oR[i1] = m1r + n1r; oI[i1] = m1i + n1i;
          oR[i4] = m1r - n1r; oI[i4] = m1i - n1i;

          const m2r = t0r + C52 * s14r + C51 * s23r;
          const m2i = t0i + C52 * s14i + C51 * s23i;
          const n2r = -(S52 * d14i - S51 * d23i);
          const n2i = S52 * d14r - S51 * d23r;
          oR[i2] = m2r + n2r; oI[i2] = m2i + n2i;
          oR[i3] = m2r - n2r; oI[i3] = m2i - n2i;
        }
      }
    }
    function fft(re, im) {
      xr = re; xi = im;
      rec(0, 1, 0, N, 0);
      for (let i = 0; i < N; i++) { re[i] = oR[i]; im[i] = oI[i]; }
    }
    fft.oR = oR;
    fft.oI = oI;
    fft.runRaw = function (re, im) {
      xr = re; xi = im;
      rec(0, 1, 0, N, 0);
    };
    return fft;
  }

  const fftCache = new Map();
  function fftOf(N) {
    let f = fftCache.get(N);
    if (!f) { f = makeFFT(N); fftCache.set(N, f); }
    return f;
  }

  const hannCache = new Map();
  function hannPeriodic(N) {
    let w = hannCache.get(N);
    if (!w) {
      w = new Float32Array(N);
      for (let i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
      hannCache.set(N, w);
    }
    return w;
  }

  const scratchF64Cache = new Map();
  function getScratchF64(N) {
    let s = scratchF64Cache.get(N);
    if (!s) {
      s = { re: new Float64Array(N), im: new Float64Array(N), winDivN: new Float32Array(N), winSq: new Float32Array(N), lastWin: null };
      scratchF64Cache.set(N, s);
    }
    return s;
  }
  function syncWinTables(sc, win, N) {
    if (sc.lastWin === win) return;
    const invN = 1 / N;
    const wdn = sc.winDivN, wsq = sc.winSq;
    for (let i = 0; i < N; i++) {
      const wi = win[i];
      wdn[i] = wi * invN;
      wsq[i] = wi * wi;
    }
    sc.lastWin = win;
  }

  const mdxScratchCache = new Map();
  function getMdxScratch(len) {
    let s = mdxScratchCache.get(len);
    if (!s) {
      s = { pdL: new Float32Array(len), pdR: new Float32Array(len), yL: new Float32Array(len), yR: new Float32Array(len) };
      mdxScratchCache.set(len, s);
    }
    return s;
  }

  function pcmWindow(src, start, len) {
    const out = new Float32Array(len);
    let s = start, d = 0, n = len;
    if (s < 0) { d = -s; n += start; s = 0; }
    if (n <= 0 || s >= src.length) return out;
    const c = Math.min(n, src.length - s);
    out.set(src.subarray(s, s + c), d);
    return out;
  }

  /* STFT center=false. frames = 1 + floor((panjang - N) / hop). */
  function stftCenterFalse(x, N, hop, win) {
    const bins = N / 2 + 1;
    if (x.length < N) return { real: new Float32Array(0), imag: new Float32Array(0), frames: 0, bins: bins };
    const frames = 1 + Math.floor((x.length - N) / hop);
    const real = new Float32Array(frames * bins);
    const imag = new Float32Array(frames * bins);
    const fft = fftOf(N);
    const sc = getScratchF64(N);
    const re = sc.re, im = sc.im, oR = fft.oR, oI = fft.oI;
    for (let t = 0; t < frames; t++) {
      const o = t * hop;
      for (let i = 0; i < N; i++) { re[i] = x[o + i] * win[i]; im[i] = 0; }
      fft.runRaw(re, im);
      const b = t * bins;
      for (let k = 0; k < bins; k++) { real[b + k] = oR[k]; imag[b + k] = oI[k]; }
    }
    return { real: real, imag: imag, frames: frames, bins: bins };
  }

  /* STFT stereo center=false dengan Real-FFT packing: 1 FFT per bingkai untuk L+R (2x lebih cepat, identik matematis). */
  function stftCenterFalseStereo(xL, xR, N, hop, win) {
    const bins = N / 2 + 1;
    const h = N / 2;
    if (xL.length < N || xR.length < N) {
      return {
        left: { real: new Float32Array(0), imag: new Float32Array(0), frames: 0, bins: bins },
        right: { real: new Float32Array(0), imag: new Float32Array(0), frames: 0, bins: bins }
      };
    }
    const frames = 1 + Math.floor((Math.min(xL.length, xR.length) - N) / hop);
    const lRe = new Float32Array(frames * bins), lIm = new Float32Array(frames * bins);
    const rRe = new Float32Array(frames * bins), rIm = new Float32Array(frames * bins);
    const fft = fftOf(N);
    const sc = getScratchF64(N);
    const re = sc.re, im = sc.im, oR = fft.oR, oI = fft.oI;
    for (let t = 0; t < frames; t++) {
      const o = t * hop;
      for (let i = 0; i < N; i++) {
        const wi = win[i];
        re[i] = xL[o + i] * wi;
        im[i] = xR[o + i] * wi;
      }
      fft.runRaw(re, im);
      const b = t * bins;
      lRe[b] = oR[0]; lIm[b] = 0;
      rRe[b] = oI[0]; rIm[b] = 0;
      lRe[b + h] = oR[h]; lIm[b + h] = 0;
      rRe[b + h] = oI[h]; rIm[b + h] = 0;
      for (let k = 1; k < h; k++) {
        const nk = N - k;
        const ar = oR[k], ai = oI[k], br_ = oR[nk], bi_ = oI[nk];
        lRe[b + k] = 0.5 * (ar + br_);
        lIm[b + k] = 0.5 * (ai - bi_);
        rRe[b + k] = 0.5 * (ai + bi_);
        rIm[b + k] = 0.5 * (br_ - ar);
      }
    }
    return {
      left: { real: lRe, imag: lIm, frames: frames, bins: bins },
      right: { real: rRe, imag: rIm, frames: frames, bins: bins }
    };
  }

  const ISTFT_DEN_FLOOR = 0.05;

  function istftCenterFalse(real, imag, frames, N, hop, win) {
    const bins = N / 2 + 1;
    const num = N + (frames - 1) * hop;
    const y = new Float32Array(num);
    const den = new Float32Array(num);
    const fft = fftOf(N);
    const sc = getScratchF64(N);
    syncWinTables(sc, win, N);
    const re = sc.re, im = sc.im, wdn = sc.winDivN, wsq = sc.winSq;
    const oR = fft.oR;
    const h = N / 2;
    for (let t = 0; t < frames; t++) {
      const b = t * bins;
      re[0] = real[b]; im[0] = 0;
      re[h] = real[b + h]; im[h] = 0;
      for (let k = 1; k < h; k++) {
        const rk = real[b + k], ik = imag[b + k];
        re[k] = rk; im[k] = -ik;
        re[N - k] = rk; im[N - k] = ik;
      }
      fft.runRaw(re, im);
      const o = t * hop;
      for (let i = 0; i < N; i++) {
        y[o + i] += oR[i] * wdn[i];
        den[o + i] += wsq[i];
      }
    }
    /* Batas bawah pembagi (10.19.2). Di ujung berkas hanya satu bingkai yang menutup,
       jadi den = win^2 mendekati nol dan galat kecil membesar sampai ribuan kali
       (lonjakan di awal dan akhir). Selama den >= ISTFT_DEN_FLOOR hasilnya persis
       sama dengan rumus lama; hanya sekitar 640 sampel (14,5 md) di tiap ujung berkas
       yang menjadi fade pendek. Di bagian tengah den = 1,5, jadi tidak tersentuh. */
    for (let i = 0; i < num; i++) y[i] /= (den[i] > ISTFT_DEN_FLOOR ? den[i] : ISTFT_DEN_FLOOR);
    return y;
  }

  /* ISTFT stereo center=false dengan Real-FFT packing: 1 FFT per bingkai untuk L+R (2x lebih cepat, identik matematis). */
  function istftCenterFalseStereo(lReal, lImag, rReal, rImag, frames, N, hop, win) {
    const bins = N / 2 + 1;
    const num = N + (frames - 1) * hop;
    const yL = new Float32Array(num);
    const yR = new Float32Array(num);
    const den = new Float32Array(num);
    const fft = fftOf(N);
    const sc = getScratchF64(N);
    syncWinTables(sc, win, N);
    const re = sc.re, im = sc.im, wdn = sc.winDivN, wsq = sc.winSq;
    const oR = fft.oR, oI = fft.oI;
    const h = N / 2;
    for (let t = 0; t < frames; t++) {
      const b = t * bins;
      /* Z_conj[k] = conj(X[k] + i Y[k]). IFFT(Z) = conj(FFT(Z_conj)) / N -> L = oR/N, R = -oI/N. */
      re[0] = lReal[b]; im[0] = -rReal[b];
      re[h] = lReal[b + h]; im[h] = -rReal[b + h];
      for (let k = 1; k < h; k++) {
        const xr = lReal[b + k], xi = lImag[b + k];
        const yr = rReal[b + k], yi = rImag[b + k];
        re[k] = xr - yi; im[k] = -(xi + yr);
        re[N - k] = xr + yi; im[N - k] = xi - yr;
      }
      fft.runRaw(re, im);
      const o = t * hop;
      for (let i = 0; i < N; i++) {
        const wi = wdn[i];
        yL[o + i] += oR[i] * wi;
        yR[o + i] -= oI[i] * wi;
        den[o + i] += wsq[i];
      }
    }
    for (let i = 0; i < num; i++) {
      const d = den[i] > ISTFT_DEN_FLOOR ? den[i] : ISTFT_DEN_FLOOR;
      yL[i] /= d;
      yR[i] /= d;
    }
    return { l: yL, r: yR };
  }

  const mdxEnvCache = new Map();
  function mdxEnvelope(N, H, T) {
    const key = N + "|" + H + "|" + T;
    let pack = mdxEnvCache.get(key);
    if (pack) return pack;
    const CH = H * (T - 1);
    const win = hannPeriodic(N);
    const env = new Float32Array(CH + N);
    for (let t = 0; t < T; t++) for (let i = 0; i < N; i++) env[t * H + i] += win[i] * win[i];
    pack = { win: win, env: env, CH: CH };
    mdxEnvCache.set(key, pack);
    return pack;
  }

  /* Menulis bidang [4, F, T]: L re, L im, R re, R im. Indeks f*T+t. */
  function mdxStft(x, cfg, win, inp, channel) {
    const N = cfg.N, H = cfg.H, F = cfg.F, T = cfg.T, CH = cfg.CH;
    if (x.length < CH) throw new Error("Panjang masukan mdxStft kurang dari CH (" + x.length + " < " + CH + ")");
    const h = N / 2;
    const ms = getMdxScratch(CH + N);
    const pd = ms.pdL;
    for (let i = 0; i < h; i++) pd[i] = x[h - i];
    pd.set(x.subarray(0, CH), h);
    for (let j = 0; j < h; j++) pd[h + CH + j] = x[CH - 2 - j];
    const fft = fftOf(N);
    const sc = getScratchF64(N);
    const re = sc.re, im = sc.im, oR = fft.oR, oI = fft.oI;
    const plane = F * T;
    const base = 2 * channel * plane;
    for (let t = 0; t < T; t++) {
      const o = t * H;
      for (let i = 0; i < N; i++) { re[i] = pd[o + i] * win[i]; im[i] = 0; }
      fft.runRaw(re, im);
      for (let f = 0; f < F; f++) {
        inp[base + f * T + t] = oR[f];
        inp[base + plane + f * T + t] = oI[f];
      }
    }
  }

  /* STFT stereo MDX dengan Real-FFT packing: 1 FFT per bingkai untuk L+R (2x lebih cepat, identik matematis). */
  function mdxStftStereo(xL, xR, cfg, win, inp) {
    const N = cfg.N, H = cfg.H, F = cfg.F, T = cfg.T, CH = cfg.CH;
    if (xL.length < CH || xR.length < CH) throw new Error("Panjang masukan mdxStftStereo kurang dari CH");
    const h = N / 2;
    const ms = getMdxScratch(CH + N);
    const pdL = ms.pdL, pdR = ms.pdR;
    for (let i = 0; i < h; i++) { pdL[i] = xL[h - i]; pdR[i] = xR[h - i]; }
    pdL.set(xL.subarray(0, CH), h);
    pdR.set(xR.subarray(0, CH), h);
    for (let j = 0; j < h; j++) { pdL[h + CH + j] = xL[CH - 2 - j]; pdR[h + CH + j] = xR[CH - 2 - j]; }
    const fft = fftOf(N);
    const sc = getScratchF64(N);
    const re = sc.re, im = sc.im, oR = fft.oR, oI = fft.oI;
    const plane = F * T;
    const bLRe = 0, bLIm = plane, bRRe = 2 * plane, bRIm = 3 * plane;
    const fMax = F < h ? F : h;
    for (let t = 0; t < T; t++) {
      const o = t * H;
      for (let i = 0; i < N; i++) {
        const wi = win[i];
        re[i] = pdL[o + i] * wi;
        im[i] = pdR[o + i] * wi;
      }
      fft.runRaw(re, im);
      inp[bLRe + t] = oR[0]; inp[bLIm + t] = 0;
      inp[bRRe + t] = oI[0]; inp[bRIm + t] = 0;
      for (let f = 1; f < fMax; f++) {
        const nf = N - f;
        const ar = oR[f], ai = oI[f], br_ = oR[nf], bi_ = oI[nf];
        const idx = f * T + t;
        inp[bLRe + idx] = 0.5 * (ar + br_);
        inp[bLIm + idx] = 0.5 * (ai - bi_);
        inp[bRRe + idx] = 0.5 * (ai + bi_);
        inp[bRIm + idx] = 0.5 * (br_ - ar);
      }
      if (F > h) {
        const idxH = h * T + t;
        inp[bLRe + idxH] = oR[h]; inp[bLIm + idxH] = 0;
        inp[bRRe + idxH] = oI[h]; inp[bRIm + idxH] = 0;
      }
    }
  }

  function mdxIstft(spec, channel, cfg, win, env) {
    const N = cfg.N, H = cfg.H, F = cfg.F, T = cfg.T, CH = cfg.CH;
    const GEN = cfg.GEN, TR = cfg.TR, COMP = cfg.COMP;
    const h = N / 2;
    const ms = getMdxScratch(CH + N);
    const y = ms.yL;
    y.fill(0);
    const fft = fftOf(N);
    const sc = getScratchF64(N);
    syncWinTables(sc, win, N);
    const re = sc.re, im = sc.im, wdn = sc.winDivN, oR = fft.oR;
    const plane = F * T;
    const base = 2 * channel * plane;
    const fLim = F < h ? F : h;
    for (let t = 0; t < T; t++) {
      re[0] = spec[base + t]; im[0] = 0;
      for (let k = 1; k < fLim; k++) {
        const rk = spec[base + k * T + t];
        const ik = spec[base + plane + k * T + t];
        re[k] = rk; im[k] = -ik;
        re[N - k] = rk; im[N - k] = ik;
      }
      for (let k = fLim; k < h; k++) {
        re[k] = 0; im[k] = 0;
        re[N - k] = 0; im[N - k] = 0;
      }
      re[h] = F > h ? spec[base + h * T + t] : 0;
      im[h] = 0;
      fft.runRaw(re, im);
      const o = t * H;
      for (let i = 0; i < N; i++) y[o + i] += oR[i] * wdn[i];
    }
    const r = new Float32Array(GEN);
    for (let i = 0; i < GEN; i++) {
      const j = h + TR + i;
      r[i] = y[j] / Math.max(env[j], 1e-8) * COMP;
    }
    return r;
  }

  /* ISTFT stereo MDX dengan Real-FFT packing: 1 FFT per bingkai untuk L+R (2x lebih cepat, identik matematis). */
  function mdxIstftStereo(spec, cfg, win, env) {
    const N = cfg.N, H = cfg.H, F = cfg.F, T = cfg.T, CH = cfg.CH;
    const GEN = cfg.GEN, TR = cfg.TR, COMP = cfg.COMP;
    const h = N / 2;
    const ms = getMdxScratch(CH + N);
    const yL = ms.yL, yR = ms.yR;
    yL.fill(0); yR.fill(0);
    const fft = fftOf(N);
    const sc = getScratchF64(N);
    syncWinTables(sc, win, N);
    const re = sc.re, im = sc.im, wdn = sc.winDivN, oR = fft.oR, oI = fft.oI;
    const plane = F * T;
    const bLRe = 0, bLIm = plane, bRRe = 2 * plane, bRIm = 3 * plane;
    const fLim = F < h ? F : h;
    for (let t = 0; t < T; t++) {
      re[0] = spec[bLRe + t]; im[0] = -spec[bRRe + t];
      for (let k = 1; k < fLim; k++) {
        const idx = k * T + t;
        const xr = spec[bLRe + idx], xi = spec[bLIm + idx];
        const yr = spec[bRRe + idx], yi = spec[bRIm + idx];
        re[k] = xr - yi; im[k] = -(xi + yr);
        re[N - k] = xr + yi; im[N - k] = xi - yr;
      }
      for (let k = fLim; k < h; k++) {
        re[k] = 0; im[k] = 0;
        re[N - k] = 0; im[N - k] = 0;
      }
      if (F > h) {
        const idxH = h * T + t;
        re[h] = spec[bLRe + idxH]; im[h] = -spec[bRRe + idxH];
      } else {
        re[h] = 0; im[h] = 0;
      }
      fft.runRaw(re, im);
      const o = t * H;
      for (let i = 0; i < N; i++) {
        const wi = wdn[i];
        yL[o + i] += oR[i] * wi;
        yR[o + i] -= oI[i] * wi;
      }
    }
    const rL = new Float32Array(GEN), rR = new Float32Array(GEN);
    for (let i = 0; i < GEN; i++) {
      const j = h + TR + i;
      const scale = COMP / Math.max(env[j], 1e-8);
      rL[i] = yL[j] * scale;
      rR[i] = yR[j] * scale;
    }
    return { l: rL, r: rR };
  }

  function maxAbsDiff(a, b, n) {
    let m = 0;
    const lim = n == null ? Math.min(a.length, b.length) : n;
    for (let i = 0; i < lim; i++) {
      const d = Math.abs(a[i] - b[i]);
      if (d > m) m = d;
    }
    return m;
  }

  function selfTest() {
    const notes = [];
    for (const N of [4096, 6144, 7680]) {
      const fft = fftOf(N);
      const re = new Float32Array(N), im = new Float32Array(N);
      for (let i = 0; i < N; i++) re[i] = Math.sin(i * 0.37) * 0.5 + ((i * 17) % 10) * 0.01;
      const orig = re.slice();
      fft(re, im);
      for (let k = 0; k < N; k++) im[k] = -im[k];
      fft(re, im);
      for (let k = 0; k < N; k++) re[k] /= N;
      const err = maxAbsDiff(re, orig);
      notes.push("fft " + N + " err " + err.toExponential(2));
      if (err > 2e-3) throw new Error("FFT " + N + " tidak balik (galat " + err + ")");
      /* Magnitudo harus sama dengan jumlah kosinus/sinus knf pada satu bin. */
      const k = 3;
      let R = 0, I = 0;
      for (let n = 0; n < N; n++) {
        const a = (2 * Math.PI * n * k) / N;
        R += orig[n] * Math.cos(a);
        I += orig[n] * Math.sin(a);
      }
      const re2 = orig.slice(), im2 = new Float32Array(N);
      fft(re2, im2);
      const magA = Math.hypot(re2[k], im2[k]);
      const magB = Math.hypot(R, I);
      if (Math.abs(magA - magB) > 1e-2) throw new Error("Magnitudo FFT tidak cocok dengan rumus knf");
    }
    const N = 4096, hop = 1024, win = hannPeriodic(N);
    const L = N + hop * 16;
    const x = new Float32Array(L);
    for (let i = 0; i < L; i++) x[i] = 0.2 * Math.sin((2 * Math.PI * 440 * i) / 44100);
    const S = stftCenterFalse(x, N, hop, win);
    const y = istftCenterFalse(S.real, S.imag, S.frames, N, hop, win);
    /* Ujung Hann periodik mendekati nol dan hanya tertutup satu bingkai,
       jadi galat float32 di sampel paling tepi bukan tanda rumus salah.
       Yang diukur: bagian dalam, minimal satu FFT dari tiap ujung. */
    let errS = 0;
    for (let i = N; i < L - N; i++) {
      const d = Math.abs(x[i] - y[i]);
      if (d > errS) errS = d;
    }
    /* Uji ujung (10.19.2): mask tidak konsisten antar-bingkai, seperti keluaran model.
       Puncak 50 md di awal/akhir tidak boleh jauh melewati puncak bagian tengah. */
    {
      let sd = 12345;
      const rnd = function () { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };
      for (let t = 0; t < S.frames; t++) {
        for (let k = 0; k < S.bins; k++) {
          const m = k < 1024 ? 0.3 + 0.7 * rnd() : 0;
          S.real[t * S.bins + k] *= m; S.imag[t * S.bins + k] *= m;
        }
      }
      const ym = istftCenterFalse(S.real, S.imag, S.frames, N, hop, win);
      let mid = 0, edge = 0;
      const w50 = 2205;
      for (let i = N; i < ym.length - N; i++) { const a = Math.abs(ym[i]); if (a > mid) mid = a; }
      for (let i = 0; i < w50; i++) {
        const a = Math.abs(ym[i]), b = Math.abs(ym[ym.length - 1 - i]);
        if (a > edge) edge = a;
        if (b > edge) edge = b;
      }
      notes.push("spleeter-ujung puncak " + edge.toFixed(3) + " tengah " + mid.toFixed(3));
      if (!(edge <= mid * 1.5 + 1e-3)) throw new Error("Lonjakan di ujung ISTFT Spleeter (puncak " + edge + " vs tengah " + mid + ")");
    }
    notes.push("spleeter-stft err " + errS.toExponential(2) + " frames " + S.frames);
    if (S.frames !== 1 + Math.floor((L - N) / hop)) throw new Error("Jumlah bingkai Spleeter salah");
    if (errS > 1e-3) throw new Error("STFT Spleeter tidak balik (galat " + errS + ")");

    /* Geometri kecil tapi rumus yang sama (center, reflect, trim, compensate).
       Identitas Kim penuh (N=7680, T=256, F=3841) sudah dicek saat disusun:
       galat bagian dalam sekitar 6e-8. Di halaman, uji ini harus tetap ringan. */
    const cfg = { N: 256, H: 64, F: 129, T: 16, COMP: 1 };
    cfg.CH = cfg.H * (cfg.T - 1);
    cfg.TR = cfg.N / 2;
    cfg.GEN = cfg.CH - 2 * cfg.TR;
    const env = mdxEnvelope(cfg.N, cfg.H, cfg.T);
    const sig = new Float32Array(cfg.GEN);
    for (let i = 0; i < sig.length; i++) sig[i] = 0.15 * Math.sin((2 * Math.PI * 220 * i) / 44100);
    const xw = pcmWindow(sig, 0 - cfg.TR, cfg.CH);
    const inp = new Float32Array(4 * cfg.F * cfg.T);
    mdxStft(xw, cfg, env.win, inp, 0);
    mdxStft(xw, cfg, env.win, inp, 1);
    const back = mdxIstft(inp, 0, cfg, env.win, env.env);
    let errM = 0, a0 = 32, a1 = cfg.GEN - 32;
    for (let i = a0; i < a1; i++) {
      const d = Math.abs(back[i] - sig[i]);
      if (d > errM) errM = d;
    }
    notes.push("mdx-identitas err " + errM.toExponential(2));
    if (errM > 5e-3) throw new Error("STFT MDX tidak balik (galat " + errM + ")");
    return notes.join("; ");
  }

  /* SCNet (ICASSP 2024, audiojs/scnet): STFT/iSTFT kompleks full-band (N=4096, hop=1024, window=ones,
     centered reflect padding, skala 1/sqrt(4096)). Real-FFT packing stereo: 1 FFT per bingkai untuk L+R. */
  function reflectIdx(i, len) {
    if (len <= 1) return 0;
    const p = 2 * (len - 1);
    let k = i % p;
    if (k < 0) k += p;
    return k < len ? k : p - k;
  }

  function scnetStftStereo(xL, xR, cfg, dst) {
    const N = cfg.N, H = cfg.H, F = cfg.F, T = cfg.T, L = cfg.L;
    const h = N >> 1;
    const padLen = Math.max(L, (T - 1) * H);
    const scale = 1 / Math.sqrt(N);
    const fft = fftOf(N);
    const sc = getScratchF64(N);
    const re = sc.re, im = sc.im, oR = fft.oR, oI = fft.oI;
    const plane = F * T;
    const bLRe = 0, bLIm = plane, bRRe = 2 * plane, bRIm = 3 * plane;
    for (let t = 0; t < T; t++) {
      const base = t * H - h;
      for (let i = 0; i < N; i++) {
        const idx = base + i;
        const r = (idx >= 0 && idx < padLen) ? idx : reflectIdx(idx, padLen);
        re[i] = r < L ? xL[r] : 0;
        im[i] = r < L ? xR[r] : 0;
      }
      fft.runRaw(re, im);
      dst[bLRe + t] = oR[0] * scale;
      dst[bLIm + t] = 0;
      dst[bRRe + t] = oI[0] * scale;
      dst[bRIm + t] = 0;
      for (let k = 1; k < h; k++) {
        const nk = N - k;
        const zr = oR[k], zi = oI[k], zcr = oR[nk], zci = oI[nk];
        const pos = k * T + t;
        dst[bLRe + pos] = 0.5 * (zr + zcr) * scale;
        dst[bLIm + pos] = 0.5 * (zi - zci) * scale;
        dst[bRRe + pos] = 0.5 * (zi + zci) * scale;
        dst[bRIm + pos] = 0.5 * (zcr - zr) * scale;
      }
      if (F > h) {
        const pos = h * T + t;
        dst[bLRe + pos] = oR[h] * scale;
        dst[bLIm + pos] = 0;
        dst[bRRe + pos] = oI[h] * scale;
        dst[bRIm + pos] = 0;
      }
    }
  }

  let scnetEnvCache = null;
  function scnetEnvelope(T, N, H) {
    const outLen = (T - 1) * H + N;
    if (scnetEnvCache && scnetEnvCache.T === T && scnetEnvCache.N === N && scnetEnvCache.H === H) {
      return scnetEnvCache.env;
    }
    const env = new Float64Array(outLen);
    for (let t = 0; t < T; t++) {
      const o = t * H;
      for (let i = 0; i < N; i++) env[o + i] += 1;
    }
    scnetEnvCache = { T: T, N: N, H: H, env: env };
    return env;
  }

  function scnetIstftStereo(spec, cfg, stemIdx) {
    const N = cfg.N, H = cfg.H, F = cfg.F, T = cfg.T, L = cfg.L;
    const h = N >> 1;
    const invScaleDivN = Math.sqrt(N) / N; /* (1 / scale) / N = sqrt(N) / N = 1 / sqrt(N) */
    const outLen = (T - 1) * H + N;
    const ms = getMdxScratch(outLen);
    const yL = ms.yL, yR = ms.yR;
    yL.fill(0, 0, outLen);
    yR.fill(0, 0, outLen);
    const fft = fftOf(N);
    const sc = getScratchF64(N);
    const re = sc.re, im = sc.im, oR = fft.oR, oI = fft.oI;
    const plane = F * T;
    const sBase = (stemIdx | 0) * 4 * plane;
    const bLRe = sBase, bLIm = sBase + plane, bRRe = sBase + 2 * plane, bRIm = sBase + 3 * plane;
    for (let t = 0; t < T; t++) {
      re[0] = spec[bLRe + t];
      im[0] = -spec[bRRe + t];
      for (let k = 1; k < h; k++) {
        const idx = k * T + t;
        const xr = spec[bLRe + idx], xi = spec[bLIm + idx];
        const yr = spec[bRRe + idx], yi = spec[bRIm + idx];
        re[k] = xr - yi; im[k] = -(xi + yr);
        re[N - k] = xr + yi; im[N - k] = xi - yr;
      }
      re[h] = F > h ? spec[bLRe + h * T + t] : 0;
      im[h] = F > h ? -spec[bRRe + h * T + t] : 0;
      fft.runRaw(re, im);
      const o = t * H;
      for (let i = 0; i < N; i++) {
        yL[o + i] += oR[i] * invScaleDivN;
        yR[o + i] -= oI[i] * invScaleDivN;
      }
    }
    const env = scnetEnvelope(T, N, H);
    const outL = new Float32Array(L);
    const outR = new Float32Array(L);
    for (let i = 0; i < L; i++) {
      const den = env[h + i];
      const inv = den > 1e-8 ? 1 / den : 0;
      outL[i] = yL[h + i] * inv;
      outR[i] = yR[h + i] * inv;
    }
    return { l: outL, r: outR };
  }

  const api = {
    fftOf: fftOf,
    hannPeriodic: hannPeriodic,
    pcmWindow: pcmWindow,
    stftCenterFalse: stftCenterFalse,
    stftCenterFalseStereo: stftCenterFalseStereo,
    istftCenterFalse: istftCenterFalse,
    istftCenterFalseStereo: istftCenterFalseStereo,
    ISTFT_DEN_FLOOR: ISTFT_DEN_FLOOR,
    mdxEnvelope: mdxEnvelope,
    mdxStft: mdxStft,
    mdxStftStereo: mdxStftStereo,
    mdxIstft: mdxIstft,
    mdxIstftStereo: mdxIstftStereo,
    scnetStftStereo: scnetStftStereo,
    scnetIstftStereo: scnetIstftStereo,
    selfTest: selfTest
  };
  root.Dsp = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
