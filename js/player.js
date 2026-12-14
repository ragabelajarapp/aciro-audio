/* player.js — Mode Player / Layar Toko.
 * • Audio diunduh SEKALI per versi (base64 dari server) lalu disimpan di IndexedDB → bebas CORS & buffering, tetap jalan saat offline.
 * • Jam mengikuti WIB yang dikoreksi jam server. Satu antrean: tidak pernah ada dua audio berbunyi bersamaan.
 * • Anti-putar ganda: setiap JadwalID yang sudah ditangani dicatat per tanggal di localStorage (bertahan saat halaman dimuat ulang).
 * • Slot terlewat > toleransi tidak diputar susulan (dicatat "Dilewati"). Log dikirim saat sinkronisasi; aman dikirim ulang. */
'use strict';

/* ====================== PENYIMPANAN AUDIO (IndexedDB, cadangan memori) ====================== */
var AudioStore = {
  _db: null, _mem: {},
  buka: function () {
    var self = this;
    if (this._db) return Promise.resolve(this._db);
    return new Promise(function (ok) {
      try {
        var r = indexedDB.open('aciro-audio', 1);
        r.onupgradeneeded = function () { r.result.createObjectStore('audio', { keyPath: 'id' }); };
        r.onsuccess = function () { self._db = r.result; ok(self._db); };
        r.onerror = function () { ok(null); };
      } catch (e) { ok(null); }
    });
  },
  _tx: function (mode, fn) {
    var self = this;
    return this.buka().then(function (db) {
      if (!db) { var h = fn(null); return h && h.result !== undefined ? h.result : undefined; }
      return new Promise(function (ok, gagal) {
        var tx = db.transaction('audio', mode), st = tx.objectStore('audio'), hasil = fn(st);
        tx.oncomplete = function () { ok(hasil && hasil.result !== undefined ? hasil.result : hasil); };
        tx.onerror = function () { gagal(tx.error); };
      });
    });
  },
  get: function (id) { var self = this; return this._tx('readonly', function (st) { return st ? st.get(id) : { result: self._mem[id] }; }).catch(function () { return self._mem[id]; }); },
  put: function (rec) { var self = this; self._mem[rec.id] = rec; return this._tx('readwrite', function (st) { if (st) st.put(rec); }).catch(function () { }); },
  hapus: function (id) { var self = this; delete self._mem[id]; return this._tx('readwrite', function (st) { if (st) st.delete(id); }).catch(function () { }); },
  kunci: function () { var self = this; return this._tx('readonly', function (st) { return st ? st.getAllKeys() : { result: Object.keys(self._mem) }; }).catch(function () { return Object.keys(self._mem); }); },
  /* Ambil dari penyimpanan lokal bila versinya sama; bila tidak, unduh dari server lalu simpan. */
  ambilAtauUnduh: function (id, versi, opsi) {
    var self = this;
    return this.get(id).then(function (rec) {
      if (rec && rec.versi === versi && rec.blob) return rec;
      return API.panggil('audio.ambil', { id: id }, Object.assign({ diam: true, batasMs: 120000 }, opsi || {})).then(function (d) {
        var bin = atob(d.b64), u8 = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        var baru = { id: d.id, versi: d.versi, mime: d.mime, blob: new Blob([u8], { type: d.mime || 'audio/mpeg' }), disimpan: Date.now() };
        return self.put(baru).then(function () { return baru; });
      });
    });
  }
};

/* WAV senyap 0,1 detik untuk membuka izin autoplay di dalam klik tombol Mulai. */
function wavSenyap() {
  var n = 800, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  var tulis = function (o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  tulis(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); tulis(8, 'WAVE'); tulis(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  tulis(36, 'data'); v.setUint32(40, n * 2, true);
  return new Blob([buf], { type: 'audio/wav' });
}

/* ====================== DETAK LATAR (Web Worker) ======================
 * Saat jendela diminimize atau tertutup jendela lain, Chrome/Edge memperlambat timer halaman menjadi ±1× per menit,
 * sehingga pengumuman bisa telat sampai 1 menit. Timer di dalam Web Worker tidak ikut diperlambat (diuji di Chrome:
 * halaman tersembunyi 70 dtk → timer halaman 1 detak, timer worker 140 detak). Worker hanya mengirim "detak";
 * semua logika tetap di halaman. Cadangan setInterval 1 dtk selalu ikut jalan (tik() aman dipanggil berulang),
 * jadi bila worker gagal dibuat player tetap berjalan seperti sebelumnya. */
var Detak = {
  w: null, cadangan: null, fn: null,
  mulai: function (fn) {
    var self = this; this.henti(); this.fn = fn;
    this.cadangan = setInterval(function () { if (self.fn) self.fn(); }, 1000);
    try {
      var url = URL.createObjectURL(new Blob(['var t;onmessage=function(e){clearInterval(t);if(e.data>0)t=setInterval(function(){postMessage(0)},e.data)};'], { type: 'text/javascript' }));
      this.w = new Worker(url);
      this.w.onmessage = function () { if (self.fn) self.fn(); };
      this.w.onerror = function () { if (self.w) { self.w.terminate(); self.w = null; } };
      this.w.postMessage(500);
      setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
    } catch (e) { this.w = null; }
  },
  henti: function () { this.fn = null; clearInterval(this.cadangan); this.cadangan = null; if (this.w) { this.w.terminate(); this.w = null; } }
};

/* ====================== MESIN PLAYER ====================== */
var Player = {
  aktif: false, status: 'diam',              // diam | menyiapkan | berjalan
  paket: null, hash: '', manifest: {}, siap: {}, mengunduh: {}, gagalUnduh: {},
  tgl: '', tercatat: {}, antrean: [], sedang: null, url: null, el: null, logQ: [],
  online: navigator.onLine, sinkronTerakhir: 0, sinkronSedang: false, mulaiPada: 0, wakeLock: null, timerSync: null, ui: null,

  /* ---------- penyimpanan lokal ---------- */
  muatLokal: function () {
    try { var p = JSON.parse(localStorage.getItem('aciro_paket') || 'null'); if (p && p.paket) { this.paket = p.paket; this.hash = p.hash; this.indeksManifest(); } } catch (e) { }
    try { this.logQ = JSON.parse(localStorage.getItem('aciro_logq') || '[]'); } catch (e) { this.logQ = []; }
    // bersihkan catatan putar lebih dari 3 hari
    try { var batas = tambahHari(Waktu.hariIni(), -3); Object.keys(localStorage).forEach(function (k) { if (/^aciro_putar_/.test(k) && k.slice(12) < batas) localStorage.removeItem(k); }); } catch (e) { }
  },
  simpanLog: function () { try { localStorage.setItem('aciro_logq', JSON.stringify(this.logQ.slice(-2000))); } catch (e) { } },
  muatTercatat: function (tgl) { try { this.tercatat = JSON.parse(localStorage.getItem('aciro_putar_' + tgl) || '{}'); } catch (e) { this.tercatat = {}; } },
  simpanTercatat: function () { try { localStorage.setItem('aciro_putar_' + this.tgl, JSON.stringify(this.tercatat)); } catch (e) { } },
  indeksManifest: function () { var m = {}; ((this.paket && this.paket.manifest) || []).forEach(function (a) { m[a.id] = a; }); this.manifest = m; },
  setelan: function () { return (this.paket && this.paket.setelan) || Sesi.setelan() || {}; },
  jadwalHari: function () { return (this.paket && this.paket.jadwal && this.paket.jadwal[this.tgl || Waktu.hariIni()]) || []; },

  /* ---------- sinkronisasi ---------- */
  sync: function () {
    var self = this;
    if (this.sinkronSedang) return Promise.resolve();
    this.sinkronSedang = true;
    var kirim = this.logQ.slice(0, 300), ids = {};
    kirim.forEach(function (l) { ids[l.id] = 1; });
    var info = { siap: this.teksSiap(), status: this.status, perangkat: (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '', versi: APP_VERSI };
    return API.panggil('player.sync', { logs: kirim, hash: this.hash, info: info }, { diam: true, batasMs: 30000, tanpaInvalidasi: true }).then(function (r) {
      self.sinkronSedang = false; self.online = true; self.sinkronTerakhir = Date.now();
      self.logQ = self.logQ.filter(function (l) { return !ids[l.id]; }); self.simpanLog();
      if (r.paket) {
        self.paket = r.paket; self.hash = r.hash; self.indeksManifest();
        try { localStorage.setItem('aciro_paket', JSON.stringify({ paket: r.paket, hash: r.hash })); } catch (e) { }
        self.antrean = self.antrean.filter(function (s) { return self.jadwalHari().some(function (x) { return x.id === s.id && x.a === s.a; }); });   // slot yang dihapus admin keluar dari antrean
      }
      self.perbaruiUI();
      self.siapkanAudio();                                      // unduh di latar sejak layar dibuka → tombol Mulai langsung siap
    }, function (er) {
      self.sinkronSedang = false; self.online = false; self.perbaruiUI();
      if (er.code === 'AUTH_REQUIRED') return;
      throw er;
    });
  },
  jadwalkanSync: function () {
    var self = this; clearInterval(this.timerSync);
    var menit = Math.max(1, Number(this.setelan().Interval_Sinkron_Menit) || 5);
    this.timerSync = setInterval(function () { self.sync().catch(function () { }); }, menit * 60000);
  },
  /* Unduh audio yang dibutuhkan hari ini & besok, satu per satu. */
  siapkanAudio: function () {
    var self = this;
    if (this._menyiapkan) return this._menyiapkan;
    var daftar = Object.keys(this.manifest), adaBaru = false;
    var jalan = daftar.reduce(function (p, id) {
      return p.then(function () {
        var m = self.manifest[id]; if (!m) return;
        if (self.siap[id] === m.versi) return;
        self.mengunduh[id] = true; self.perbaruiUI();
        return AudioStore.ambilAtauUnduh(id, m.versi).then(function (rec) {
          self.siap[id] = rec.versi; delete self.gagalUnduh[id]; adaBaru = true;
        }, function () { self.gagalUnduh[id] = true; }).then(function () { delete self.mengunduh[id]; self.perbaruiUI(); });
      });
    }, Promise.resolve());
    this._menyiapkan = jalan.then(function () {
      self._menyiapkan = null; self.perbaruiUI();
      if (adaBaru && self.aktif) setTimeout(function () { self.sync().catch(function () { }); }, 1500);   // kabari dashboard: audio siap
      if (!Object.keys(self.gagalUnduh).length) AudioStore.kunci().then(function (ks) { ks.forEach(function (k) { if (!self.manifest[k]) AudioStore.hapus(k); }); });
    });
    return this._menyiapkan;
  },
  teksSiap: function () { var n = Object.keys(this.manifest).length, s = 0, self = this; Object.keys(this.manifest).forEach(function (id) { if (self.siap[id] === self.manifest[id].versi) s++; }); return s + '/' + n; },

  /* ---------- kendali ---------- */
  mulai: function () {
    var self = this;
    if (!this.el) {
      this.el = new Audio(); this.el.preload = 'auto';
      this.el.addEventListener('ended', function () { self.selesaiPutar('Terputar', ''); });
      this.el.addEventListener('error', function () { if (self.sedang) self.selesaiPutar('Gagal', 'File audio tidak dapat diputar'); });
      this.el.addEventListener('timeupdate', function () { self.perbaruiProgres(); });
    }
    // buka izin autoplay: harus terjadi langsung di dalam klik
    var senyap = URL.createObjectURL(wavSenyap());
    this.el.src = senyap; this.el.volume = this.volume();
    var buka = this.el.play();
    if (buka && buka.catch) buka.catch(function () { });
    setTimeout(function () { URL.revokeObjectURL(senyap); }, 3000);
    this.aktif = true; this.status = 'menyiapkan'; this.mulaiPada = Waktu.kini();
    this.mintaWakeLock(); this.perbaruiUI();
    this.sync().catch(function () { }).then(function () {
      self.tgl = Waktu.hariIni(); self.muatTercatat(self.tgl);
      // slot yang sedang diputar saat halaman ditutup/dimuat ulang → dicatat gagal, tidak diulang
      self.jadwalHari().forEach(function (s) {
        if (self.tercatat[s.id] === 'P') self.catat(s, 'Gagal', 'Terputus (halaman dimuat ulang)');
        else if (self.tercatat[s.id] === 'A') delete self.tercatat[s.id];          // sempat antre tapi belum diputar → dinilai ulang
      });
      self.siapkanAudio();
      self.status = 'berjalan';
      Detak.mulai(function () { self.tik(); });                // tetap tepat waktu walau jendela diminimize
      self.jadwalkanSync(); self.tik(); self.perbaruiUI();
    });
  },
  /* Lewati pengumuman yang sedang berbunyi (mis. bertepatan dengan azan). Player tetap berjalan menunggu jadwal berikutnya.
   * Slot yang sudah jatuh tempo dan sedang antre di belakangnya ikut dilewati agar tidak langsung berbunyi. */
  lewati: function () {
    var s = this.sedang; if (!s) return;
    var self = this, m = this.manifest[s.a] || {};
    this.sedang = null;
    try { this.el.pause(); } catch (e) { }
    this.catat(s, 'Dilewati', 'Dilewati manual oleh operator');
    this.antrean.forEach(function (x) { self.catat(x, 'Dilewati', 'Dilewati manual (sedang antre)'); });
    this.antrean = [];
    if (this.url) { URL.revokeObjectURL(this.url); this.url = null; }
    this.perbaruiUI();
    var b = this.berikutnya();
    Toast.tampil('"' + (m.judul || s.a) + '" dilewati.' + (b ? ' Berikutnya pukul ' + b.jam + '.' : ' Tidak ada jadwal lagi hari ini.'), 'info');
  },
  hentikan: function () {
    Detak.henti(); clearInterval(this.timerSync); this.timerSync = null;
    if (this.sedang) this.catat(this.sedang, 'Gagal', 'Player dihentikan saat memutar');
    this.sedang = null; this.antrean = [];
    if (this.el) { this.el.pause(); this.el.removeAttribute('src'); }
    if (this.url) { URL.revokeObjectURL(this.url); this.url = null; }
    if (this.wakeLock) { try { this.wakeLock.release(); } catch (e) { } this.wakeLock = null; }
    this.aktif = false; this.status = 'diam';
    if (this.logQ.length) this.sync().catch(function () { });
  },
  volume: function () { var v = localStorage.getItem('aciro_volume'); return Math.max(0, Math.min(1, (v != null ? Number(v) : Number(this.setelan().Volume_Default || 80)) / 100)); },
  aturVolume: function (persen) { localStorage.setItem('aciro_volume', String(persen)); if (this.el) this.el.volume = persen / 100; },
  mintaWakeLock: function () {
    var self = this;
    if (!('wakeLock' in navigator)) { this.tanpaWakeLock = true; return; }
    navigator.wakeLock.request('screen').then(function (w) { self.wakeLock = w; self.tanpaWakeLock = false; w.addEventListener('release', function () { self.wakeLock = null; }); })
      .catch(function () { self.tanpaWakeLock = true; });
  },

  /* ---------- inti waktu: dipanggil tiap 0,5 detik ---------- */
  tik: function () {
    if (!this.aktif || this.status === 'menyiapkan') return;
    var self = this, w = Waktu.wib();
    if (w.tgl !== this.tgl) { this.tgl = w.tgl; this.muatTercatat(w.tgl); this.antrean = []; this.sync().catch(function () { }); }
    var toleransi = Math.max(30, Number(this.setelan().Toleransi_Terlewat_Detik) || 90) * 1000, kini = Waktu.kini();
    this.jadwalHari().forEach(function (s) {
      if (self.tercatat[s.id]) return;
      var t = Waktu.keMs(self.tgl, s.jam), lewat = kini - t;
      if (lewat < 0) return;
      if (lewat > toleransi) return self.catat(s, 'Dilewati', self.mulaiPada > t ? 'Player belum berjalan' : 'Terlambat lebih dari toleransi');
      self.tercatat[s.id] = 'A'; self.simpanTercatat(); self.antrean.push(s);
    });
    if (!this.sedang && this.antrean.length && this.status === 'berjalan') this.putarBerikut();
    this.perbaruiJam();
  },
  putarBerikut: function () {
    var self = this, s = this.antrean[0]; if (!s) return;
    var m = this.manifest[s.a];
    if (!m) { this.antrean.shift(); return this.catat(s, 'Gagal', 'Audio tidak ada di paket'); }
    if (this.siap[s.a] !== m.versi) {
      // tunggu unduhan yang sedang berjalan (maks. 2 menit setelah jam slot)
      if ((this.mengunduh[s.a] || this._menyiapkan) && Waktu.kini() - Waktu.keMs(this.tgl, s.jam) < 120000) return;
      this.antrean.shift(); return this.catat(s, 'Gagal', 'Audio belum tersedia di perangkat');
    }
    this.antrean.shift(); this.sedang = s; this.tercatat[s.id] = 'P'; this.simpanTercatat(); this.perbaruiUI();
    AudioStore.get(s.a).then(function (rec) {
      if (self.sedang !== s) return;
      if (!rec || !rec.blob) return self.selesaiPutar('Gagal', 'Audio tidak ditemukan di penyimpanan');
      if (self.url) URL.revokeObjectURL(self.url);
      self.url = URL.createObjectURL(rec.blob);
      self.el.src = self.url; self.el.volume = self.volume();
      var p = self.el.play();
      if (p && p.catch) p.catch(function (er) { if (self.sedang === s) self.selesaiPutar('Gagal', 'Browser menolak memutar (' + (er && er.name || 'error') + '). Tekan Mulai lagi.'); });
    });
  },
  selesaiPutar: function (hasil, ket) {
    var s = this.sedang; if (!s) return;
    this.sedang = null; this.catat(s, hasil, ket);
    if (this.url) { URL.revokeObjectURL(this.url); this.url = null; }
    this.perbaruiUI();
    if (this.antrean.length && this.status === 'berjalan') this.putarBerikut();
  },
  catat: function (s, hasil, ket) {
    var m = this.manifest[s.a] || {}, w = Waktu.wib();
    this.tercatat[s.id] = hasil.charAt(0); this.simpanTercatat();
    this.logQ.push({ id: s.id, waktu: w.tgl + ' ' + w.lengkap, tanggal: this.tgl, jam: s.jam, audioId: s.a, judul: m.judul || '', versi: m.versi || '', hasil: hasil, ket: ket || '' });
    this.simpanLog();
  },

  /* ---------- tampilan ---------- */
  pasangUI: function (root) {
    var self = this, admin = Sesi.me && Sesi.me.peran === 'Admin';
    root.innerHTML = '<div class="player" data-player>' +
      '<header class="player-atas"><div class="brand-p"><span class="logo">' + ikon('audio-lines') + '</span><span>' + esc(Sesi.setelan().Nama_Toko || 'Aciro Audio') + '</span></div>' +
      '<div class="status"><span class="pill online" data-online></span><span class="pill teal" data-siap hidden></span>' +
      '<button class="btn hantu abu" type="button" data-keluar>' + ikon(admin ? 'x' : 'log-out') + '<span class="sembunyi-hp">' + (admin ? 'Tutup' : 'Keluar') + '</span></button></div></header>' +
      '<main class="player-tengah"><div><div class="jam-player" data-jam>--:--:--</div><div class="tgl-player" data-tgl></div></div><div data-area style="display:contents"></div></main>' +
      '<footer class="player-bawah"><div class="volume">' + ikon('volume-1') + '<input type="range" min="0" max="100" step="5" data-vol aria-label="Volume">' + ikon('volume-2') + '<span data-vol-teks style="min-width:44px"></span></div>' +
      '<button class="btn" type="button" data-lewati hidden></button><button class="btn" type="button" data-panel aria-expanded="false"></button></footer>' +
      '<div class="panel-jadwal" data-daftar hidden></div></div>';
    var q = function (s) { return $(s, root); };
    this.ui = { root: root, jam: q('[data-jam]'), tgl: q('[data-tgl]'), area: q('[data-area]'), online: q('[data-online]'), siap: q('[data-siap]'), lewatiBtn: q('[data-lewati]'),
      vol: q('[data-vol]'), volTeks: q('[data-vol-teks]'), daftar: q('[data-daftar]'), panelBtn: q('[data-panel]'), kotak: q('[data-player]') };
    this.ui.vol.value = Math.round(this.volume() * 100); this.ui.volTeks.textContent = this.ui.vol.value + '%';
    this.ui.vol.oninput = function () { self.aturVolume(+this.value); self.ui.volTeks.textContent = this.value + '%'; };
    this.ui.lewatiBtn.onclick = function () { self.lewati(); };
    this.ui.panelBtn.onclick = function () { if (self.ui.daftar.hidden) self.bukaDaftar(); else self.tutupDaftar(); };
    this.ui.daftar.addEventListener('click', function (e) { if (e.target.closest('[data-tutup-daftar]')) self.tutupDaftar(); });
    this.tombolDaftar(false);
    if (!Player._tutupLuar) {                     // klik di mana saja di luar panel / tombol Esc → tutup
      Player._tutupLuar = true;
      document.addEventListener('pointerdown', function (e) {
        var u = Player.ui; if (!u || u.daftar.hidden) return;
        if (u.daftar.contains(e.target) || u.panelBtn.contains(e.target)) return;
        Player.tutupDaftar();
      }, true);
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && Player.ui && !Player.ui.daftar.hidden) Player.tutupDaftar(); });
    }
    q('[data-keluar]').onclick = function () {
      if (admin) { if (self.aktif) self.hentikan(); location.hash = '#/dashboard'; return; }
      Modal.konfirmasi({ judul: 'Keluar dari akun?', pesan: 'Pengumuman berhenti diputar di perangkat ini sampai Anda masuk dan menekan Mulai lagi.', ok: 'Keluar', bahaya: true })
        .then(function (ya) { if (ya) { self.hentikan(); App.keluar(); } });
    };
    this._area = null;
    this.perbaruiUI();
  },
  perbaruiJam: function () {
    if (!this.ui) return;
    var w = Waktu.wib();
    this.ui.jam.textContent = w.lengkap;
    if (this._tglTeks !== w.tgl) { this._tglTeks = w.tgl; this.ui.tgl.textContent = fmtTgl(w.tgl, 'panjang') + ' • WIB'; }
    var b = this.berikutnya(), e = this.ui.area.querySelector('[data-hitung]');
    if (e && b) e.textContent = 'dalam ' + fmtSisa(Math.max(0, Math.round((Waktu.keMs(this.tgl || w.tgl, b.jam) - Waktu.kini()) / 1000)));
    if (this._idBerikut !== (b && b.id)) this.perbaruiUI();
  },
  berikutnya: function () {
    var self = this, kini = Waktu.kini(), tgl = this.tgl || Waktu.hariIni();
    return (this.paket && this.paket.jadwal && this.paket.jadwal[tgl] || []).filter(function (s) { return !self.tercatat[s.id] && Waktu.keMs(tgl, s.jam) > kini - 1000; })[0] || null;
  },
  perbaruiProgres: function () {
    if (!this.ui || !this.sedang || !this.el.duration) return;
    var bar = this.ui.area.querySelector('[data-bar]'), a = this.ui.area.querySelector('[data-t1]'), b = this.ui.area.querySelector('[data-t2]');
    if (bar) bar.style.width = (this.el.currentTime / this.el.duration * 100) + '%';
    if (a) a.textContent = fmtDurasi(this.el.currentTime);
    if (b) b.textContent = '-' + fmtDurasi(this.el.duration - this.el.currentTime);
  },
  perbaruiUI: function () {
    if (!this.ui) return;
    var self = this, u = this.ui, nSiap = this.teksSiap(), total = Object.keys(this.manifest).length, unduh = Object.keys(this.mengunduh).length;
    u.online.className = 'pill ' + (this.online ? 'online' : 'offline');
    u.online.innerHTML = '<span class="titik ' + (this.online ? 'hijau' : 'kuning') + '"></span>' + (this.online ? 'Online' : 'Offline — tetap memutar');
    u.siap.hidden = !total;
    u.siap.innerHTML = unduh || this._menyiapkan ? ikon('loader-circle', 'kecil putar') + 'Mengunduh ' + nSiap : ikon('circle-check', 'kecil') + nSiap + '<span class="sembunyi-hp"> audio</span> siap';
    u.lewatiBtn.hidden = this.status !== 'berjalan';
    u.lewatiBtn.disabled = !this.sedang;
    u.lewatiBtn.innerHTML = ikon('skip-forward') + (this.sedang ? 'Lewati pengumuman ini' : 'Lewati');
    u.lewatiBtn.className = 'btn' + (this.sedang ? ' primer' : '');
    u.lewatiBtn.title = this.sedang ? 'Hentikan pengumuman ini dan lanjut ke jadwal berikutnya' : 'Aktif saat ada pengumuman yang sedang diputar';
    var b = this.berikutnya(); this._idBerikut = b && b.id;
    var kunciArea = [this.status, this.sedang && this.sedang.id, b && b.id, nSiap, unduh, this.tanpaWakeLock, Object.keys(this.gagalUnduh).length, this.jadwalHari().length].join('|');
    if (kunciArea === this._area) return;
    this._area = kunciArea;
    var html = '', m;
    var kartuBerikut = function () {
      if (!b) return '<div class="kartu-berikut"><span class="muted">' + (self.jadwalHari().length ? 'Tidak ada pengumuman lagi hari ini.' : 'Belum ada jadwal untuk hari ini.') + '</span></div>';
      var mb = self.manifest[b.a] || {};
      return '<div class="kartu-berikut"><span class="muted kecil" style="font-size:14px">Berikutnya</span><span class="jam-kotak">' + esc(b.jam) + '</span><span class="t">' + esc(mb.judul || b.a) + '</span>' +
        '<span style="color:var(--primer)" data-hitung></span></div>';
    };
    if (this.status === 'diam') {
      html = '<button class="tombol-mulai" type="button" data-mulai aria-label="Mulai pengumuman">' + ikon('play') + '</button><div class="label-mulai">Mulai Pengumuman</div>' +
        '<div class="muted" style="text-align:center">Tekan sekali di awal jam buka. Pengumuman berjalan otomatis sepanjang hari.</div>' + (this.paket ? kartuBerikut() : '');
    } else if (this.status === 'menyiapkan') {
      html = '<button class="tombol-mulai" type="button" disabled aria-label="Menyiapkan">' + ikon('loader-circle', 'putar') + '</button><div class="label-mulai">Menyiapkan audio ' + nSiap + '</div>';
    } else {
      if (this.sedang) {
        m = this.manifest[this.sedang.a] || {};
        html += '<section class="kartu kartu-putar"><div class="label-kecil">Sedang diputar ' + pillKategori(m.kategori) + '<span class="gelombang"><i></i><i></i><i></i><i></i><i></i></span></div>' +
          '<div class="judul-putar">' + esc(m.judul || this.sedang.a) + '</div><div class="bar-putar"><i data-bar></i></div><div class="waktu-putar"><span data-t1>0:00</span><span data-t2>-' + fmtDurasi(m.durasi) + '</span></div></section>';
      } else {
        html += '<section class="kartu kartu-putar"><div class="label-kecil">Menunggu jadwal<span class="gelombang diam"><i></i><i></i><i></i><i></i><i></i></span></div>' +
          '<div class="judul-putar muted" style="font-weight:500">' + 'Siap memutar pengumuman berikutnya' + '</div></section>';
      }
      html += kartuBerikut();
      html += '<div class="muted kecil" style="text-align:center">' + ikon('info', 'kecil') + ' Jendela ini boleh diminimize, pengumuman tetap berbunyi tepat waktu. <b>Jangan ditutup.</b></div>';
      if (Object.keys(this.gagalUnduh).length) html += '<div class="banner kuning banner-player">' + ikon('triangle-alert') + '<span>' + Object.keys(this.gagalUnduh).length + ' audio gagal diunduh. Dicoba lagi otomatis saat sinkronisasi berikutnya.</span></div>';
      if (this.tanpaWakeLock) html += '<div class="banner biru banner-player">' + ikon('info') + '<span>Matikan mode tidur/hemat daya perangkat ini agar layar tidak mati dan pengumuman tetap berjalan.</span></div>';
    }
    u.area.innerHTML = html;
    var mulai = u.area.querySelector('[data-mulai]'); if (mulai) mulai.onclick = function () { self.mulai(); };
    this.perbaruiJam(); this.perbaruiProgres();
    if (!u.daftar.hidden) this.gambarDaftar();
  },
  tombolDaftar: function (buka) {
    if (!this.ui) return;
    this.ui.panelBtn.innerHTML = ikon('calendar') + 'Jadwal hari ini' + ikon(buka ? 'chevron-down' : 'chevron-up', 'kecil');
    this.ui.panelBtn.setAttribute('aria-expanded', String(!!buka));
  },
  bukaDaftar: function () {
    var u = this.ui; if (!u) return;
    u.daftar.hidden = false; this.tombolDaftar(true); this.gambarDaftar();
    var isi = u.daftar.querySelector('[data-isi-daftar]'), b = u.daftar.querySelector('[data-berikut]');   // langsung ke pengumuman berikutnya
    if (isi && b) isi.scrollTop = Math.max(0, b.offsetTop - isi.offsetTop - 96);
    var x = u.daftar.querySelector('[data-tutup-daftar]'); if (x) x.focus();
  },
  tutupDaftar: function () {
    var u = this.ui; if (!u || u.daftar.hidden) return;
    u.daftar.hidden = true; this.tombolDaftar(false);
  },
  gambarDaftar: function () {
    var self = this, d = this.jadwalHari(), b = this.berikutnya();
    var lbl = { T: ['Terputar', 'h-terputar'], D: ['Dilewati', 'h-dilewati'], G: ['Gagal', 'h-gagal'], P: ['Diputar', 'teal'], A: ['Antre', 'teal'] };
    var lama = this.ui.daftar.querySelector('[data-isi-daftar]'), gulir = lama ? lama.scrollTop : 0;
    var sisa = d.filter(function (s) { return !self.tercatat[s.id]; }).length;
    this.ui.daftar.innerHTML = '<div class="panel-jadwal-kepala"><b>Jadwal hari ini</b><span class="muted kecil">' + d.length + ' slot · ' + sisa + ' tersisa</span>' +
      '<button class="btn ikon-saja" type="button" data-tutup-daftar aria-label="Tutup jadwal hari ini">' + ikon('x') + '</button></div><div data-isi-daftar>' +
      (d.length ? d.map(function (s) {
        var m = self.manifest[s.a] || {}, st = self.tercatat[s.id], l = lbl[st], ini = b && b.id === s.id;
        return '<div class="pv-slot' + (st && st !== 'P' && st !== 'A' ? ' lewat' : '') + '"' + (ini ? ' data-berikut style="background:var(--primer-tint)"' : '') + '><span class="waktu">' + esc(s.jam) + '</span><span class="t">' + esc(m.judul || s.a) + '</span>' +
          (l ? '<span class="pill ' + l[1] + '">' + l[0] + '</span>' : ini ? '<span class="pill teal-isi">Berikutnya</span>' : pillKategori(m.kategori)) + '</div>';
      }).join('') : '<div class="kosong" style="padding:28px"><p>Belum ada jadwal untuk hari ini.</p></div>') + '</div>';
    var isi = this.ui.daftar.querySelector('[data-isi-daftar]'); if (isi && gulir) isi.scrollTop = gulir;
  }
};

/* ---------- halaman router ---------- */
Router.daftar('player', {
  judul: 'Mode Player', peran: ['Admin', 'Operator'], layarPenuh: true,
  render: function (ctx) {
    if (!Player._dimuat) { Player.muatLokal(); Player._dimuat = true; }
    Player.pasangUI(ctx.el);
    document.title = 'Mode Player — Aciro Audio';
    var jam = setInterval(function () { if (Player.status === 'diam' || Player.status === 'menyiapkan') Player.perbaruiJam(); }, 1000);
    if (!Player.aktif) Player.sync().catch(function () { });
    var vis = function () {
      if (document.visibilityState !== 'visible') return;
      if (Player.aktif) { Player.tik(); if (!Player.wakeLock) Player.mintaWakeLock(); }
      if (Date.now() - Player.sinkronTerakhir > 60000) Player.sync().catch(function () { });
    };
    var on = function () { Player.online = true; Player.sync().catch(function () { }); };
    var off = function () { Player.online = false; Player.perbaruiUI(); };
    var tahan = function (e) { if (Player.aktif) { e.preventDefault(); e.returnValue = 'Pengumuman akan berhenti diputar.'; return e.returnValue; } };
    document.addEventListener('visibilitychange', vis); window.addEventListener('online', on); window.addEventListener('offline', off); window.addEventListener('beforeunload', tahan);
    ctx.bersih(function () {
      clearInterval(jam);
      document.removeEventListener('visibilitychange', vis); window.removeEventListener('online', on); window.removeEventListener('offline', off); window.removeEventListener('beforeunload', tahan);
      if (Player.aktif) Player.hentikan();
      Player.ui = null;
    });
  }
});
