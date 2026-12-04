/* dsp.js — FFT dan STFT. Dipakai halaman proses penuh (v2) dan uji 15 detik.
   MDX (Kim, 9482): center=true, reflect, Hann periodik, hop 1024.
   Spleeter: center=false, Hann periodik, n_fft 4096, hop 1024, tanpa 1/sqrt.
   Tidak ada WebGPU. */
(function (root) {
  "use strict";

  /* FFT (10.19.5): N = 5^a * 3^b * 2^m.
     Faktor 5 dan 3 dipecah rekursif seperti sebelumnya (jumlah panggilan kecil: paling banyak 15 daun).
     Sisa 2^m dikerjakan iteratif radix-2 dengan tabel putar per tahap dan tabel pembalik bit,
     tanpa rekursi di dalamnya. Tabel dan buffer kerja float64, hasil ditulis kembali ke float32. */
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
    const tr = new Float64Array(8), ti = new Float64Array(8);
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
      const p = fa[fi], m = len / p, s = N / len, sp = N / p;
      for (let r = 0; r < p; r++) rec(io + r * st, st * p, oo + r * m, m, fi + 1);
      for (let k = 0; k < m; k++) {
        for (let r = 0; r < p; r++) {
          const i = oo + r * m + k, w = (r * k * s) % N;
          tr[r] = oR[i] * cs[w] - oI[i] * sn[w];
          ti[r] = oR[i] * sn[w] + oI[i] * cs[w];
        }
        for (let q = 0; q < p; q++) {
          let a = 0, b = 0;
          for (let r = 0; r < p; r++) {
            const w = ((r * q) % p) * sp;
            a += tr[r] * cs[w] - ti[r] * sn[w];
            b += tr[r] * sn[w] + ti[r] * cs[w];
          }
          oR[oo + q * m + k] = a;
          oI[oo + q * m + k] = b;
        }
      }
    }
    return function fft(re, im) {
      xr = re; xi = im;
      rec(0, 1, 0, N, 0);
      for (let i = 0; i < N; i++) { re[i] = oR[i]; im[i] = oI[i]; }
    };
  }

  const fftCache = new Map();
  function fftOf(N) {
    let f = fftCache.get(N);
    if (!f) { f = makeFFT(N); fftCache.set(N, f); }
    return f;
  }

  function hannPeriodic(N) {
    const w = new Float32Array(N);
    for (let i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
    return w;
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
    const re = new Float32Array(N), im = new Float32Array(N);
    for (let t = 0; t < frames; t++) {
      const o = t * hop;
      for (let i = 0; i < N; i++) { re[i] = x[o + i] * win[i]; im[i] = 0; }
      fft(re, im);
      const b = t * bins;
      for (let k = 0; k < bins; k++) { real[b + k] = re[k]; imag[b + k] = im[k]; }
    }
    return { real: real, imag: imag, frames: frames, bins: bins };
  }

  const ISTFT_DEN_FLOOR = 0.05;

  function istftCenterFalse(real, imag, frames, N, hop, win) {
    const bins = N / 2 + 1;
    const num = N + (frames - 1) * hop;
    const y = new Float32Array(num);
    const den = new Float32Array(num);
    const fft = fftOf(N);
    const re = new Float32Array(N), im = new Float32Array(N);
    const h = N / 2;
    for (let t = 0; t < frames; t++) {
      re.fill(0); im.fill(0);
      const b = t * bins;
      for (let k = 0; k < bins; k++) { re[k] = real[b + k]; im[k] = imag[b + k]; }
      im[0] = 0;
      if (bins > h) im[h] = 0;
      for (let k = 1; k < h; k++) { re[N - k] = re[k]; im[N - k] = -im[k]; }
      for (let k = 0; k < N; k++) im[k] = -im[k];
      fft(re, im);
      const o = t * hop;
      for (let i = 0; i < N; i++) {
        y[o + i] += (re[i] / N) * win[i];
        den[o + i] += win[i] * win[i];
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

  function mdxEnvelope(N, H, T) {
    const CH = H * (T - 1);
    const win = hannPeriodic(N);
    const env = new Float32Array(CH + N);
    for (let t = 0; t < T; t++) for (let i = 0; i < N; i++) env[t * H + i] += win[i] * win[i];
    return { win: win, env: env, CH: CH };
  }

  /* Menulis bidang [4, F, T]: L re, L im, R re, R im. Indeks f*T+t. */
  function mdxStft(x, cfg, win, inp, channel) {
    const N = cfg.N, H = cfg.H, F = cfg.F, T = cfg.T, CH = cfg.CH;
    const h = N / 2;
    const pd = new Float32Array(CH + N);
    for (let i = 0; i < h; i++) pd[i] = x[h - i];
    pd.set(x, h);
    for (let j = 0; j < h; j++) pd[h + CH + j] = x[CH - 2 - j];
    const fft = fftOf(N);
    const re = new Float32Array(N), im = new Float32Array(N);
    const plane = F * T;
    const base = 2 * channel * plane;
    for (let t = 0; t < T; t++) {
      const o = t * H;
      for (let i = 0; i < N; i++) { re[i] = pd[o + i] * win[i]; im[i] = 0; }
      fft(re, im);
      for (let f = 0; f < F; f++) {
        inp[base + f * T + t] = re[f];
        inp[base + plane + f * T + t] = im[f];
      }
    }
  }

  function mdxIstft(spec, channel, cfg, win, env) {
    const N = cfg.N, H = cfg.H, F = cfg.F, T = cfg.T, CH = cfg.CH;
    const GEN = cfg.GEN, TR = cfg.TR, COMP = cfg.COMP;
    const h = N / 2;
    const y = new Float32Array(CH + N);
    const fft = fftOf(N);
    const re = new Float32Array(N), im = new Float32Array(N);
    const plane = F * T;
    const base = 2 * channel * plane;
    for (let t = 0; t < T; t++) {
      re.fill(0); im.fill(0);
      for (let k = 0; k < F; k++) {
        re[k] = spec[base + k * T + t];
        im[k] = spec[base + plane + k * T + t];
      }
      im[0] = 0;
      for (let k = 1; k < h; k++) { re[N - k] = re[k]; im[N - k] = -im[k]; }
      for (let k = 0; k < N; k++) im[k] = -im[k];
      fft(re, im);
      const o = t * H;
      for (let i = 0; i < N; i++) y[o + i] += (re[i] / N) * win[i];
    }
    const r = new Float32Array(GEN);
    for (let i = 0; i < GEN; i++) {
      const j = h + TR + i;
      r[i] = y[j] / Math.max(env[j], 1e-8) * COMP;
    }
    return r;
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

  const api = {
    fftOf: fftOf,
    hannPeriodic: hannPeriodic,
    pcmWindow: pcmWindow,
    stftCenterFalse: stftCenterFalse,
    istftCenterFalse: istftCenterFalse,
    ISTFT_DEN_FLOOR: ISTFT_DEN_FLOOR,
    mdxEnvelope: mdxEnvelope,
    mdxStft: mdxStft,
    mdxIstft: mdxIstft,
    selfTest: selfTest
  };
  root.Dsp = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
