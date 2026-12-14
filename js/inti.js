/* inti.js — fondasi frontend: utilitas, waktu WIB (dikoreksi jam server), klien API (POST text/plain tanpa preflight),
 * lapisan data SWR + batch + prefetch (pola gas-scale-turbo2), sesi, router instan, dan komponen UI (toast, modal, panel). */
'use strict';
var CFG = window.CONFIG || {};
var APP_VERSI = '1.0.6';

/* ====================== UTILITAS ====================== */
function $(s, r) { return (r || document).querySelector(s); }
function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function ikon(n, k) { return '<svg class="ikon' + (k ? ' ' + k : '') + '" aria-hidden="true"><use href="#i-' + n + '"/></svg>'; }
function debounce(fn, ms) { var t; return function () { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms); }; }
function jeda(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
function hashData(d) { var s = JSON.stringify(d), h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return h; }
function kelasKategori(k) { return k === 'Aturan Toko' ? 'k-aturan' : k === 'Promo' ? 'k-promo' : k === 'Info' ? 'k-info' : ''; }
function pillKategori(k) { return k ? '<span class="pill ' + kelasKategori(k) + '">' + esc(k) + '</span>' : ''; }
function inisial(n) { return String(n || '?').trim().split(/\s+/).slice(0, 2).map(function (x) { return x[0]; }).join('').toUpperCase(); }

/* ====================== WAKTU (WIB, dikoreksi jam server) ====================== */
var HARI_PANJANG = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
var HARI_PENDEK = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
var BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
var BULAN_PENDEK = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
var Waktu = {
  offset: 0, dikalibrasi: false,
  kini: function () { return Date.now() + this.offset; },
  /* t: jam server (ms) dari respons; rtt: lama perjalanan permintaan */
  kalibrasi: function (t, kirim, terima) {
    if (!t) return;
    var rtt = terima - kirim, off = t - (kirim + rtt / 2);
    if (!this.dikalibrasi || rtt < (this._rtt || 1e9) + 300) { this.offset = off; this._rtt = rtt; this.dikalibrasi = true; }
  },
  wib: function (ms) {
    var d = new Date((ms == null ? this.kini() : ms) + 7 * 3600e3), iso = d.toISOString();
    return { tgl: iso.slice(0, 10), jam: iso.slice(11, 16), lengkap: iso.slice(11, 19), hari: d.getUTCDay(),
      dtk: d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds() };
  },
  hariIni: function () { return this.wib().tgl; },
  /* ms epoch dari tanggal + jam WIB */
  keMs: function (tgl, jam) { var p = tgl.split('-').map(Number), j = (jam || '00:00').split(':').map(Number); return Date.UTC(p[0], p[1] - 1, p[2], j[0], j[1], j[2] || 0) - 7 * 3600e3; }
};
function partTgl(t) { var p = String(t).split('-').map(Number); return { y: p[0], m: p[1], d: p[2], hari: new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay() }; }
function fmtTgl(t, gaya) {
  if (!t) return '';
  var p = partTgl(t);
  if (gaya === 'panjang') return HARI_PANJANG[p.hari] + ', ' + p.d + ' ' + BULAN[p.m - 1] + ' ' + p.y;
  if (gaya === 'hari') return HARI_PENDEK[p.hari] + ', ' + p.d + ' ' + BULAN_PENDEK[p.m - 1];
  if (gaya === 'ringkas') return p.d + ' ' + BULAN_PENDEK[p.m - 1] + ' ' + p.y;
  return HARI_PANJANG[p.hari] + ', ' + p.d + ' ' + BULAN_PENDEK[p.m - 1] + ' ' + p.y;
}
function tambahHari(t, n) { var p = partTgl(t); return new Date(Date.UTC(p.y, p.m - 1, p.d + n)).toISOString().slice(0, 10); }
function selisihHari(a, b) { var pa = partTgl(a), pb = partTgl(b); return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 864e5); }
function keMenit(j) { var p = String(j).split(':'); return (+p[0]) * 60 + (+p[1]); }
function dariMenit(m) { return ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2); }
function fmtDurasi(s) { s = Math.max(0, Math.round(Number(s) || 0)); return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2); }
function fmtSisa(detik) {
  if (detik < 60) return 'kurang dari 1 menit';
  var m = Math.round(detik / 60); if (m < 60) return m + ' menit';
  var j = Math.floor(m / 60), r = m % 60; return j + ' jam' + (r ? ' ' + r + ' menit' : '');
}
function fmtStempel(ms) {
  if (!ms) return '—';
  var w = Waktu.wib(ms), hari = Waktu.hariIni();
  return (w.tgl === hari ? '' : fmtTgl(w.tgl, 'hari') + ' ') + w.jam + ' WIB';
}

/* ====================== BILAH MUAT ====================== */
var Muat = {
  n: 0,
  mulai: function () { this.n++; var b = $('#muat'); if (b && this.n === 1) { b.className = 'bilah-muat'; void b.offsetWidth; b.className = 'bilah-muat on'; } },
  selesai: function () { this.n = Math.max(0, this.n - 1); var b = $('#muat'); if (b && !this.n) b.className = 'bilah-muat selesai'; }
};

/* ====================== KLIEN API ====================== */
var BACA = {};
function aksiBaca(daftar) { daftar.split(/\s+/).forEach(function (a) { if (a) BACA[a] = 1; }); }
aksiBaca('auth.boot audio.list audio.ambil jadwal.hari rotasi.pratinjau template.list dash.data log.list pengguna.list setelan.ambil');
function ApiError(code, message, fields) { this.code = code || 'SERVER'; this.message = message || 'Terjadi kesalahan.'; this.fields = fields || null; }
ApiError.prototype = Object.create(Error.prototype);

var API = {
  token: '', putus: false, lastMs: 0, versiServer: '',
  panggil: function (action, payload, o) {
    o = o || {};
    var self = this, req = { action: action, token: this.token, payload: payload || {} };
    if (o.sesudah) req.payload._sesudah = o.sesudah;
    if (!o.diam) Muat.mulai();
    return this._kirim(req, o, 0).then(function (res) {
      if (!o.diam) Muat.selesai();
      if (res.tokenBaru) { self.token = res.tokenBaru; Sesi.simpanToken(res.tokenBaru); }
      if (res.ms != null) self.lastMs = res.ms;
      if (res.v) self.versiServer = res.v;
      if (!res.ok) {
        var er = res.error || {};
        if (er.code === 'AUTH_REQUIRED' && action !== 'auth.login') Sesi.berakhir(er.message);
        throw new ApiError(er.code, er.message, er.fields);
      }
      if (!BACA[action] && action !== 'batch' && !o.tanpaInvalidasi) Data.setelahTulis(o.sesudah, res.sesudah);   // tanpaInvalidasi: tulis yang tidak mengubah data halaman admin (log player)
      return o.lengkap ? res : res.data;
    }, function (err) {
      if (!o.diam) Muat.selesai();
      throw err instanceof ApiError ? err : new ApiError('JARINGAN', (err && err.message) || 'Koneksi gagal.');
    });
  },
  _kirim: function (req, o, coba) {
    var self = this, ctrl = window.AbortController ? new AbortController() : null, kirim = Date.now();
    var batas = setTimeout(function () { if (ctrl) ctrl.abort(); }, o.batasMs || 45000);
    var bolehUlang = BACA[req.action] || req.action === 'batch';
    if (!CFG.GAS_API_URL || /XXXX/.test(CFG.GAS_API_URL)) return Promise.reject(new ApiError('KONFIG', 'Konfigurasi belum lengkap: isi GAS_API_URL di js/config.js.'));
    return fetch(CFG.GAS_API_URL, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },     // simple request: TANPA preflight CORS
      body: JSON.stringify(req), redirect: 'follow', signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) { clearTimeout(batas); if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
      .then(function (t) {
        try { var res = JSON.parse(t); } catch (e) { throw new ApiError('RESPON', 'Server membalas tidak valid. Periksa URL /exec dan akses "Siapa saja".'); }
        Waktu.kalibrasi(res.t, kirim, Date.now());
        return res;
      })
      .then(function (res) {
        self.putus = false;
        if (!res.ok && res.error && res.error.code === 'SERVER_BUSY' && coba < 2) return jeda(700 * (coba + 1)).then(function () { return self._kirim(req, o, coba + 1); });
        return res;
      }, function (err) {
        clearTimeout(batas);
        if (err instanceof ApiError) throw err;
        if (bolehUlang && coba < 2) return jeda(600 * (coba + 1)).then(function () { return self._kirim(req, o, coba + 1); });
        self.putus = true;                                         // TULIS tidak pernah diulang saat jaringan putus
        throw new ApiError('JARINGAN', err && err.name === 'AbortError' ? 'Server tidak merespons (batas waktu). Coba lagi.' : 'Tidak dapat terhubung ke server. Periksa koneksi internet.');
      });
  },
  hangatkan: function (lingkup) {                                  // ping no-cors, maks. 1×/4 menit
    try {
      if (!CFG.GAS_API_URL || /XXXX/.test(CFG.GAS_API_URL)) return;
      var k = 'warm_' + lingkup, t = +sessionStorage.getItem(k) || 0; if (Date.now() - t < 240000) return;
      sessionStorage.setItem(k, Date.now()); fetch(CFG.GAS_API_URL + '?w=' + lingkup, { mode: 'no-cors' }).catch(function () { });
    } catch (e) { }
  }
};

/* ====================== LAPISAN DATA: SWR + dedupe + epoch + batch + prefetch ====================== */
var Data = {
  c: {}, inflight: {}, epoch: 0, dipakai: {}, antre: null, SEGAR: 30000,
  kunci: function (a, p) { return a + '|' + JSON.stringify(p || {}); },
  ambil: function (a, p, o) {
    o = o || {}; var k = this.kunci(a, p), e = this.c[k], segar = o.ttl == null ? this.SEGAR : o.ttl;
    this.dipakai[k] = 1;
    if (e && !o.paksa && !e.tulis) {
      if (e.basi || Date.now() - e.t > segar) this._jaringan(a, p, k, true);
      return Promise.resolve(e.d);
    }
    return this._jaringan(a, p, k, false, o.paksa);
  },
  _jaringan: function (a, p, k, latar, segarkan) {
    var self = this, ep = this.epoch;
    if (this.inflight[k]) return this.inflight[k];
    var kirimP = segarkan ? Object.assign({}, p, { _fresh: true }) : p;
    var pr = this._antre(a, kirimP, latar).then(function (d) {
      delete self.inflight[k];
      if (ep !== self.epoch && latar) return d;
      var lama = self.c[k], h = hashData(d);
      self.c[k] = { d: d, t: Date.now(), h: h };
      self.simpanSesi();
      if (latar && lama && lama.h !== h && self.dipakai[k]) Router.segarkanDiam();
      return d;
    }, function (er) { delete self.inflight[k]; if (latar) return null; throw er; });
    this.inflight[k] = pr; return pr;
  },
  _antre: function (a, p, diam) {
    var self = this;
    return new Promise(function (ok, gagal) {
      if (!self.antre) { self.antre = []; setTimeout(function () { self._kirimAntre(); }, 0); }
      self.antre.push({ a: a, p: p, ok: ok, gagal: gagal, diam: diam });
    });
  },
  _kirimAntre: function () {
    var q = this.antre; this.antre = null;
    while (q && q.length) {
      var paket = q.splice(0, 10);
      if (paket.length === 1) { var j = paket[0]; API.panggil(j.a, j.p, { diam: j.diam }).then(j.ok, j.gagal); continue; }
      (function (paket) {
        API.panggil('batch', { calls: paket.map(function (j) { return { action: j.a, payload: j.p }; }) }, { diam: paket.every(function (j) { return j.diam; }) })
          .then(function (hasil) {
            paket.forEach(function (j, i) {
              var r = hasil[i] || {};
              if (r.tokenBaru) { API.token = r.tokenBaru; Sesi.simpanToken(r.tokenBaru); }
              if (r.ok) j.ok(r.data);
              else { if (r.error && r.error.code === 'AUTH_REQUIRED') Sesi.berakhir(r.error.message); j.gagal(new ApiError((r.error || {}).code, (r.error || {}).message)); }
            });
          }, function (er) { paket.forEach(function (j) { j.gagal(er); }); });
      })(paket);
    }
  },
  setelahTulis: function (minta, hasil) {
    this.epoch++; var c = this.c, self = this;
    Object.keys(c).forEach(function (k) { c[k].basi = true; c[k].tulis = true; });
    (hasil || []).forEach(function (r, i) { var q = minta && minta[i]; if (r && r.ok && q) self.c[self.kunci(q[0], q[1])] = { d: r.data, t: Date.now(), h: hashData(r.data) }; });
    this.simpanSesi();
    this.segarkanPanas();
  },
  /* Beberapa simpan/hapus beruntun → cukup 1 pengambilan ulang di latar setelah user berhenti sejenak. */
  segarkanPanas: debounce(function () { if (window.App && App.dataPanas) Data.prefetch(App.dataPanas()); }, 600),
  hapusSemua: function () { this.c = {}; this.inflight = {}; this.epoch++; try { sessionStorage.removeItem('swr_' + Sesi.uid); } catch (e) { } },
  prefetch: function (daftar, segera) {
    var self = this, f = function () { daftar.forEach(function (x) { var k = self.kunci(x[0], x[1]), e = self.c[k]; if ((!e || e.tulis) && !self.inflight[k]) self._jaringan(x[0], x[1] || {}, k, true); }); };
    if (segera) f(); else if (window.requestIdleCallback) requestIdleCallback(f, { timeout: 2500 }); else setTimeout(f, 900);
  },
  simpanSesi: debounce(function () {
    try {
      var o = {};
      Object.keys(Data.c).sort(function (a, b) { return Data.c[b].t - Data.c[a].t; }).slice(0, 30).forEach(function (k) { if (k.indexOf('audio.ambil') !== 0) o[k] = Data.c[k]; });
      sessionStorage.setItem('swr_' + Sesi.uid, JSON.stringify(o));
    } catch (e) { }
  }, 1200),
  pulihkanSesi: function () { try { var o = JSON.parse(sessionStorage.getItem('swr_' + Sesi.uid) || '{}'); Object.keys(o).forEach(function (k) { o[k].basi = true; Data.c[k] = o[k]; }); } catch (e) { } }
};
function Q(a, p, o) { return Data.ambil(a, p, o); }        // baca
function T(a, p, o) { return API.panggil(a, p, o); }       // tulis

/* ====================== SESI ====================== */
var Sesi = {
  token: '', me: null, boot: null, uid: '', KUNCI: 'aciro_sesi_v1',
  muat: function () {
    try {
      var o = JSON.parse(localStorage.getItem(this.KUNCI) || 'null');
      if (o && o.token && o.me) { this.token = API.token = o.token; this.me = o.me; this.uid = o.me.username; return true; }
    } catch (e) { }
    return false;
  },
  simpan: function (token, me) {
    this.token = API.token = token; this.me = me; this.uid = me.username;
    try { localStorage.setItem(this.KUNCI, JSON.stringify({ token: token, me: me })); } catch (e) { }
  },
  simpanToken: function (t) { if (this.me) this.simpan(t, this.me); },
  terapkanBoot: function (b) {
    this.boot = b; this.me = b.me; this.uid = b.me.username;
    if (this.token) this.simpan(this.token, b.me);
    try { sessionStorage.setItem('boot_' + this.uid, JSON.stringify(b)); } catch (e) { }
  },
  bootTersimpan: function () { try { return JSON.parse(sessionStorage.getItem('boot_' + this.uid) || 'null'); } catch (e) { return null; } },
  setelan: function () { return (this.boot && this.boot.setelan) || {}; },
  hapus: function () {
    try { localStorage.removeItem(this.KUNCI); sessionStorage.removeItem('boot_' + this.uid); } catch (e) { }
    Data.hapusSemua(); Object.keys(HST).forEach(function (k) { delete HST[k]; });
    this.token = API.token = ''; this.me = null; this.boot = null; this.uid = '';
  },
  berakhir: function (pesan) {
    if (!this.token) return;
    if (window.Player && Player.aktif) Player.hentikan();
    this.hapus(); App.keLogin(pesan || 'Sesi berakhir. Silakan masuk kembali.');
  }
};

/* ====================== TOAST, MODAL, PANEL ====================== */
var Toast = {
  tampil: function (pesan, jenis, o) {
    o = o || {}; jenis = jenis || 'sukses';
    var wadah = $('#toasts'), el = document.createElement('div');
    var ik = { sukses: 'circle-check', galat: 'circle-alert', peringatan: 'triangle-alert', info: 'info' }[jenis] || 'info';
    el.className = 'toast ' + jenis; el.setAttribute('role', jenis === 'galat' ? 'alert' : 'status');
    el.innerHTML = ikon(ik) + '<span class="t">' + esc(pesan) + '</span>' + (o.aksi ? '<button class="btn hantu kecil" type="button">' + esc(o.aksi.label) + '</button>' : '') +
      '<button class="btn ikon-saja kecil" type="button" aria-label="Tutup">' + ikon('x', 'kecil') + '</button>';
    var tutup = function () { if (el.parentNode) el.parentNode.removeChild(el); };
    var tombol = $$('button', el);
    if (o.aksi) tombol[0].onclick = function () { tutup(); o.aksi.fn(); };
    tombol[tombol.length - 1].onclick = tutup;
    wadah.appendChild(el);
    while (wadah.children.length > 3) wadah.removeChild(wadah.firstChild);
    setTimeout(tutup, o.durasi || (o.aksi ? 9000 : jenis === 'galat' ? 6000 : 3500));
    return el;
  },
  galat: function (er) { this.tampil((er && er.message) || 'Terjadi kesalahan.', 'galat'); },
  /* Notifikasi yang tampil SELAMA proses berjalan (mis. "Menghapus…"), lalu diganti hasilnya. */
  proses: function (pesan) {
    var wadah = $('#toasts'), el = document.createElement('div');
    el.className = 'toast info'; el.setAttribute('role', 'status');
    el.innerHTML = ikon('loader-circle', 'putar') + '<span class="t">' + esc(pesan) + '</span>';
    wadah.appendChild(el);
    var hapus = function () { if (el.parentNode) el.parentNode.removeChild(el); }, aman = setTimeout(hapus, 90000);
    return {
      selesai: function (p, jenis, o) { clearTimeout(aman); hapus(); return Toast.tampil(p, jenis || 'sukses', o); },
      gagal: function (er) { clearTimeout(aman); hapus(); Toast.galat(er); }
    };
  }
};

var Modal = {
  terbuka: 0,
  buka: function (o) {
    var latar = document.createElement('div');
    latar.className = 'latar' + (o.panel ? ' kanan' : '');
    latar.innerHTML = '<div class="' + (o.panel ? 'panel' : 'modal' + (o.lebar ? ' lebar' : '')) + '" role="dialog" aria-modal="true" aria-labelledby="mj' + (++this.terbuka) + '">' +
      '<div class="modal-kepala"><h2 id="mj' + this.terbuka + '">' + esc(o.judul) + '</h2><button class="btn ikon-saja" type="button" data-tutup aria-label="Tutup">' + ikon('x') + '</button></div>' +
      '<div class="modal-isi">' + (o.isi || '') + '</div>' + (o.kaki ? '<div class="modal-kaki">' + o.kaki + '</div>' : '') + '</div>';
    var sebelum = document.activeElement, m = { el: latar, sibuk: false, $: function (s) { return $(s, latar); }, $$: function (s) { return $$(s, latar); } };
    var esck = function (e) { if (e.key === 'Escape' && !m.sibuk) m.tutup(); };
    m.tutup = function (hasil) {
      if (!latar.parentNode) return;
      latar.parentNode.removeChild(latar); document.removeEventListener('keydown', esck); Modal.terbuka--;
      if (sebelum && sebelum.focus) try { sebelum.focus(); } catch (e) { }
      if (o.saatTutup) o.saatTutup(hasil);
    };
    latar.addEventListener('mousedown', function (e) { if (e.target === latar && !m.sibuk) m.tutup(); });
    latar.addEventListener('click', function (e) { if (e.target.closest('[data-tutup]') && !m.sibuk) m.tutup(); });
    document.addEventListener('keydown', esck);
    $('#modal-root').appendChild(latar);
    var fokus = $('[autofocus], input:not([type=hidden]):not([disabled]), select, textarea', latar) || $('[data-tutup]', latar);
    setTimeout(function () { try { fokus.focus(); } catch (e) { } }, 30);
    return m;
  },
  konfirmasi: function (o) {
    return new Promise(function (ok) {
      var m = Modal.buka({ judul: o.judul, isi: '<p style="margin:0">' + o.pesan + '</p>',
        kaki: '<button class="btn" data-tutup type="button">' + esc(o.batal || 'Batal') + '</button><button class="btn ' + (o.bahaya ? 'bahaya' : 'primer') + '" data-ya type="button">' + esc(o.ok || 'Ya') + '</button>',
        saatTutup: function (h) { ok(!!h); } });
      m.$('[data-ya]').onclick = function () { m.tutup(true); };
      setTimeout(function () { m.$('[data-ya]').focus(); }, 40);
    });
  }
};

function sibuk(btn, ya, teks) {
  if (!btn) return;
  if (ya) { btn.dataset.asli = btn.innerHTML; btn.classList.add('sibuk'); btn.innerHTML = ikon('loader-circle') + '<span>' + esc(teks || 'Menyimpan…') + '</span>'; }
  else { btn.classList.remove('sibuk'); if (btn.dataset.asli) btn.innerHTML = btn.dataset.asli; }
}
/* Tampilkan galat per kolom ({nama: pesan}) dari server di dalam form. */
function galatForm(root, er) {
  $$('.pesan-galat[data-galat]', root).forEach(function (e) { e.textContent = ''; });
  $$('.salah', root).forEach(function (e) { e.classList.remove('salah'); });
  var f = (er && er.fields) || {}, ada = false;
  Object.keys(f).forEach(function (k) {
    var t = $('[data-galat="' + k + '"]', root); if (t) { t.innerHTML = ikon('circle-alert', 'kecil') + esc(f[k]); ada = true; }
    var i = $('[name="' + k + '"]', root); if (i) i.classList.add('salah');
  });
  return ada;
}
function nilaiForm(form) {
  var o = {};
  $$('[name]', form).forEach(function (i) {
    if (i.type === 'checkbox') { if (i.dataset.multi) { o[i.name] = o[i.name] || []; if (i.checked) o[i.name].push(i.value); } else o[i.name] = i.checked; }
    else if (i.type === 'radio') { if (i.checked) o[i.name] = i.value; }
    else o[i.name] = i.value.trim();
  });
  return o;
}

/* Sorotan kartu pilihan (radio/checkbox langsung di dalam .radio-kartu) lewat kelas, bukan :has() — Chrome tidak selalu
 * memperbarui :has() saat radio lain di grup yang sama ikut tidak terpilih. */
function segarkanRadioKartu(root) {
  $$('.radio-kartu', root || document).forEach(function (k) {
    var i = null; for (var c = k.firstElementChild; c; c = c.nextElementSibling) if (c.tagName === 'INPUT') { i = c; break; }
    k.classList.toggle('pilih', !!(i && i.checked));
  });
}
document.addEventListener('change', function (e) { if (e.target.closest && e.target.closest('.radio-kartu')) segarkanRadioKartu(e.target.form || document); });
new MutationObserver(function (ms) { if (ms.some(function (m) { return m.addedNodes.length; })) segarkanRadioKartu(); }).observe(document.documentElement, { childList: true, subtree: true });

/* Ilustrasi garis untuk keadaan kosong. */
var ILUS = {
  speaker: '<svg class="ilus" viewBox="0 0 120 96" fill="none" stroke="#94A3B8" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="20" y="14" width="56" height="70" rx="10" fill="#F8FAFC"/><circle cx="48" cy="58" r="15"/><circle cx="48" cy="58" r="5" fill="#CCFBF1" stroke="#0F766E"/><circle cx="48" cy="30" r="6"/><path d="M88 36c5 5 5 19 0 24M96 28c10 10 10 30 0 40" stroke="#0F766E"/></svg>',
  kalender: '<svg class="ilus" viewBox="0 0 120 96" fill="none" stroke="#94A3B8" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="18" y="18" width="70" height="62" rx="10" fill="#F8FAFC"/><path d="M18 36h70M36 10v14M70 10v14"/><path d="M34 52h8M50 52h8M66 52h8M34 66h8M50 66h8" stroke="#CBD5E1"/><circle cx="92" cy="70" r="15" fill="#F0FDFA" stroke="#0F766E"/><path d="M92 63v7l5 3" stroke="#0F766E"/></svg>',
  daftar: '<svg class="ilus" viewBox="0 0 120 96" fill="none" stroke="#94A3B8" stroke-width="1.6" stroke-linecap="round"><rect x="22" y="14" width="76" height="68" rx="10" fill="#F8FAFC"/><path d="M38 34h44M38 48h44M38 62h28" stroke="#CBD5E1"/><circle cx="30" cy="34" r="2" fill="#0F766E" stroke="none"/><circle cx="30" cy="48" r="2" fill="#0F766E" stroke="none"/><circle cx="30" cy="62" r="2" fill="#0F766E" stroke="none"/></svg>'
};
function kosong(ilus, judul, pesan, tombol) {
  return '<div class="kosong">' + (ILUS[ilus] || '') + '<h3>' + esc(judul) + '</h3>' + (pesan ? '<p>' + esc(pesan) + '</p>' : '') + (tombol ? '<div class="alat">' + tombol + '</div>' : '') + '</div>';
}
function kerangka(jenis) {
  var b = function (w, h) { return '<div class="sk" style="width:' + w + ';height:' + (h || 18) + 'px"></div>'; };
  if (jenis === 'tabel') return '<div class="isi-hal"><div class="alat">' + b('260px', 40) + b('160px', 40) + '</div><div class="kartu pad" style="display:grid;gap:18px">' + [1, 2, 3, 4, 5, 6].map(function () { return b('100%'); }).join('') + '</div></div>';
  if (jenis === 'daftar') return '<div class="isi-hal"><div class="alat">' + b('320px', 40) + b('240px', 36) + '</div>' + [1, 2, 3, 4].map(function () { return '<div class="kartu pad" style="display:flex;gap:16px;align-items:center"><div class="sk" style="width:48px;height:48px;border-radius:50%"></div><div style="flex:1;display:grid;gap:10px">' + b('45%') + b('25%', 14) + '</div></div>'; }).join('') + '</div>';
  return '<div class="isi-hal"><div class="sk blok" style="height:96px"></div><div class="grid-dash"><div class="sk blok" style="height:220px"></div><div class="sk blok" style="height:220px"></div></div><div class="sk blok"></div></div>';
}

/* ====================== ROUTER ====================== */
var Halaman = {}, HST = {};
var Router = {
  seq: 0, aktif: null,
  daftar: function (id, def) { def.id = id; Halaman[id] = def; },
  parse: function () {
    var h = location.hash.replace(/^#\/?/, ''), bag = h.split('?'), q = {};
    (bag[1] || '').split('&').forEach(function (kv) { if (!kv) return; var p = kv.split('='); q[decodeURIComponent(p[0])] = decodeURIComponent((p[1] || '').replace(/\+/g, ' ')); });
    return { id: bag[0] || '', q: q };
  },
  url: function (id, q) {
    var ks = Object.keys(q || {}).filter(function (k) { return q[k] !== '' && q[k] != null; });
    return '#/' + id + (ks.length ? '?' + ks.map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(q[k]); }).join('&') : '');
  },
  pergi: function (id, q) { var s = this.url(id, q); if (location.hash === s) this.tampilkan(); else location.hash = s; },
  bolehAkses: function (def) { return def && Sesi.me && (!def.peran || def.peran.indexOf(Sesi.me.peran) >= 0); },
  tampilkan: function (opsi) {
    opsi = opsi || {};
    if (!Sesi.me) return;
    var r = this.parse(), def = Halaman[r.id];
    if (!this.bolehAkses(def)) { location.replace(this.url(App.halamanAwal())); return; }
    var self = this, seq = ++this.seq, lama = this.aktif;
    this.bersihkan(lama);
    Shell.atur(def);
    var wadah = def.layarPenuh ? $('#player-root') : $('#isi');
    var el = document.createElement('div'); el.className = 'isi-hal';
    Data.dipakai = {};                                   // hanya data halaman ini yang boleh memicu segarkanDiam
    var ctx = {
      id: r.id, q: r.q, el: el, def: def, seq: seq, _bersih: [], _nanti: [], dipasang: false,
      /* true = user benar-benar berpindah ke URL ini (klik tautan/menu, F5). false = gambar ulang halaman yang sama
       * (ganti tab, ubah tanggal, segarkan diam, setelah simpan). Parameter URL (?sumber=, ?tab=, ?dari=) hanya boleh
       * mengisi ulang state saat navigasi — kalau tidak, pilihan user kembali ke nilai URL setiap kali digambar ulang. */
      navigasi: !(opsi.diam || opsi.redup),
      basi: function () { return seq !== self.seq; },
      nanti: function (fn) { if (this.dipasang) fn(); else this._nanti.push(fn); },
      bersih: function (fn) { this._bersih.push(fn); },
      aksi: function (peta) {
        el.addEventListener('click', function (e) {
          var t = e.target.closest('[data-aksi]'); if (!t || !el.contains(t)) return;
          var f = peta[t.getAttribute('data-aksi')]; if (f) { e.preventDefault(); f(t, e); }
        });
      }
    };
    this.aktif = ctx;
    var gulir = opsi.diam ? window.scrollY : 0;
    if (opsi.redup && wadah.firstChild) wadah.firstChild.classList.add('redup');
    var skel = (opsi.diam || opsi.redup) ? null : setTimeout(function () { if (!ctx.basi() && !ctx.dipasang && !def.layarPenuh) wadah.innerHTML = kerangka(def.kerangka); }, 90);
    var pasang = function () {
      if (ctx.basi() || ctx.dipasang) return;
      clearTimeout(skel); wadah.innerHTML = ''; wadah.appendChild(el); ctx.dipasang = true;
      if (opsi.diam) { el.style.animation = 'none'; window.scrollTo(0, gulir); } else if (!opsi.redup) window.scrollTo(0, 0);
      ctx._nanti.forEach(function (f) { f(); });
    };
    Promise.resolve().then(function () { return def.render(ctx); }).then(pasang, function (er) {
      if (ctx.basi()) return;
      el.innerHTML = '<div class="kartu">' + kosong('daftar', 'Gagal memuat halaman', er && er.message,
        '<button class="btn primer" type="button" onclick="Router.muatUlang(true)">' + ikon('refresh-cw') + 'Coba lagi</button>') + '</div>';
      pasang();
    });
  },
  bersihkan: function (ctx) { if (ctx) { ctx._bersih.forEach(function (f) { try { f(); } catch (e) { } }); ctx._bersih = []; } },
  /* Revalidasi latar membawa data baru → gambar ulang tanpa kedip; ditunda bila ada modal/form yang sedang diisi. */
  segarkanDiam: debounce(function () {
    var a = Router.aktif; if (!a || a.def.tanpaSegarDiam || Modal.terbuka > 0) return;
    if (document.activeElement && a.el.contains(document.activeElement) && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
    Router.tampilkan({ diam: true });
  }, 120),
  /* Setelah tulis: isi lama meredup, bukan dikosongkan. */
  muatUlang: function (paksa) { if (paksa) Data.hapusSemua(); this.tampilkan({ redup: true }); }
};

/* ====================== SHELL (sidebar, topbar, bottom nav) ====================== */
var MENU = [
  ['dashboard', 'Dashboard', 'layout-dashboard'], ['audio', 'Pustaka Audio', 'list-music'], ['jadwal', 'Jadwal Harian', 'calendar'],
  ['rotasi', 'Generator Rotasi', 'refresh-cw'], ['salin', 'Salin Jadwal', 'copy'], ['player', 'Mode Player', 'circle-play'],
  ['log', 'Log Pemutaran', 'history'], ['pengaturan', 'Pengguna & Pengaturan', 'settings']
];
var Shell = {
  dipasang: false,
  pasang: function () {
    var me = Sesi.me, menu = MENU.filter(function (m) { return Router.bolehAkses(Halaman[m[0]]); });
    $('#nav').innerHTML = menu.map(function (m) { return '<a href="#/' + m[0] + '" data-hal="' + m[0] + '" title="' + esc(m[1]) + '">' + ikon(m[2]) + '<span>' + esc(m[1]) + '</span></a>'; }).join('');
    $('#pengguna-mini').innerHTML = '<span class="avatar">' + esc(inisial(me.nama)) + '</span><div><b>' + esc(me.nama) + '</b><span class="kecil muted">' + esc(me.peran) + '</span></div>';
    var utama = ['dashboard', 'audio', 'jadwal', 'rotasi'].filter(function (id) { return menu.some(function (m) { return m[0] === id; }); });
    $('#bnav').innerHTML = utama.map(function (id) { var m = MENU.filter(function (x) { return x[0] === id; })[0]; return '<a href="#/' + id + '" data-hal="' + id + '">' + ikon(m[2]) + '<span>' + esc(m[1].split(' ')[0]) + '</span></a>'; }).join('') +
      '<button type="button" id="bnav-lain">' + ikon('ellipsis') + '<span>Lainnya</span></button>';
    $('#bnav-lain').onclick = function () {
      var lain = menu.filter(function (m) { return utama.indexOf(m[0]) < 0; });
      var md = Modal.buka({ judul: 'Menu lainnya', isi: '<nav class="nav" style="padding:0">' + lain.map(function (m) { return '<a href="#/' + m[0] + '">' + ikon(m[2]) + '<span>' + esc(m[1]) + '</span></a>'; }).join('') +
        '<a href="#" data-keluar>' + ikon('log-out') + '<span>Keluar</span></a></nav>' });
      md.el.addEventListener('click', function (e) { var a = e.target.closest('a'); if (!a) return; if (a.hasAttribute('data-keluar')) { e.preventDefault(); App.keluar(); } md.tutup(); });
    };
    this.dipasang = true;
    if (!this._jam) this._jam = setInterval(function () { Shell.jam(); }, 1000);
    this.jam();
  },
  atur: function (def) {
    var penuh = !!def.layarPenuh;
    $('#shell').hidden = penuh; $('#player-root').hidden = !penuh;
    if (penuh) return;
    $('#judul').textContent = def.judul;
    document.title = def.judul + ' — Aciro Audio';
    $$('[data-hal]').forEach(function (a) { a.classList.toggle('on', a.getAttribute('data-hal') === def.id); });
  },
  jam: function () {
    var el = $('#jam-teks'); if (!el || $('#shell').hidden) return;
    var w = Waktu.wib();
    el.innerHTML = '<span class="tgl-panjang">' + esc(fmtTgl(w.tgl)) + ' • </span><b>' + w.lengkap + '</b> WIB';
  }
};
