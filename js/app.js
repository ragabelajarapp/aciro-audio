/* app.js — urutan boot (F5 tanpa menunggu), login 1 panggilan (login + boot + data halaman), keluar, prefetch, dan PWA. */
'use strict';
var App = {
  halamanAwal: function () { return Sesi.me && Sesi.me.peran === 'Operator' ? 'player' : 'dashboard'; },
  konfigOk: function () { return CFG.GAS_API_URL && !/XXXX/.test(CFG.GAS_API_URL); },

  mulai: function () {
    var self = this;
    window.addEventListener('hashchange', function () { if (Sesi.me) Router.tampilkan(); });
    if (!Sesi.muat()) return this.keLogin();
    var bootLama = Sesi.bootTersimpan();
    if (bootLama) {                                             // F5: gambar dari boot tersimpan + cache SWR, 0 menunggu
      Sesi.terapkanBoot(bootLama); Data.pulihkanSesi(); this.masukShell();
      API.panggil('auth.boot', {}, { diam: true }).then(function (b) {
        var beda = hashData([b.me, b.setelan]) !== hashData([bootLama.me, bootLama.setelan]);
        Sesi.terapkanBoot(b);
        if (beda) { Shell.pasang(); Router.tampilkan({ diam: true }); }
      }).catch(function () { });
      return;
    }
    API.panggil('auth.boot', {}, { diam: true }).then(function (b) {
      Sesi.terapkanBoot(b); Data.pulihkanSesi(); self.masukShell();
    }, function (er) {
      if (er.code === 'AUTH_REQUIRED' || !Sesi.me) return;           // Sesi.berakhir sudah menampilkan login
      // server tak terjangkau: tetap masuk (player bisa jalan offline dari paket tersimpan)
      Sesi.boot = { me: Sesi.me, setelan: {}, offline: true };
      self.masukShell();
      Toast.tampil('Tidak dapat terhubung ke server. ' + (Sesi.me.peran === 'Operator' ? 'Player memakai jadwal tersimpan.' : 'Data mungkin belum terbaru.'), 'peringatan');
    });
  },

  masukShell: function () {
    $('#layar-awal').hidden = true; $('#login').hidden = true;
    Shell.pasang();
    var r = Router.parse(), def = Halaman[r.id];
    if (!Router.bolehAkses(def)) {
      var tujuan = Router.url(this.halamanAwal());
      if (location.hash === tujuan) Router.tampilkan(); else location.replace(tujuan);
    } else Router.tampilkan();
    if (Sesi.me.peran === 'Admin') {
      Data.prefetch(this.dataPanas());
      this.pasangNiat();
    }
  },

  /* Data "panas" Admin: halaman yang paling sering dibuka. Diambil saat browser senggang setelah masuk, dan diambil
   * ulang (1 batch, latar) sesudah setiap simpan/hapus — karena setelah menulis semua cache wajib diambil baru,
   * tanpa ini menu berikutnya yang dibuka harus menunggu server. Operator tidak perlu (player punya sinkron sendiri). */
  dataPanas: function () {
    if (!Sesi.me || Sesi.me.peran !== 'Admin') return [];
    var h = Waktu.hariIni();
    return [['dash.data', {}], ['audio.list', {}], ['jadwal.hari', { tanggal: h }], ['jadwal.hari', { tanggal: tambahHari(h, 1) }], ['template.list', {}]];
  },

  /* Prefetch per niat: kursor/jari mendekati tautan menu → data halaman diambil sebelum diklik. */
  pasangNiat: function () {
    if (this._niat) return; this._niat = true;
    var terakhir = {};
    ['mouseover', 'touchstart', 'focusin'].forEach(function (ev) {
      document.addEventListener(ev, function (e) {
        var a = e.target.closest && e.target.closest('a[href^="#/"]'); if (!a || !Sesi.me) return;
        var bag = a.getAttribute('href').slice(2).split('?'), id = bag[0], d = Halaman[id];
        if (!d || !d.muat || !Router.bolehAkses(d) || Date.now() - (terakhir[a.href] || 0) < 30000) return;
        terakhir[a.href] = Date.now();
        var q = {}; (bag[1] || '').split('&').forEach(function (kv) { if (kv) { var p = kv.split('='); q[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || ''); } });
        Data.prefetch(d.muat(q), true);
      }, { passive: true });
    });
  },

  keLogin: function (pesan) {
    $('#layar-awal').hidden = true; $('#shell').hidden = true; $('#player-root').hidden = true; $('#player-root').innerHTML = '';
    $('#login').hidden = false; document.title = 'Masuk — Audio Scheduler Aciro';
    Login.reset(pesan);
    API.hangatkan('login');
  },

  keluar: function () {
    if (window.Player && Player.aktif) Player.hentikan();
    Router.bersihkan(Router.aktif); Router.aktif = null;
    Sesi.hapus();
    history.replaceState(null, '', location.pathname + location.search);
    this.keLogin('Anda telah keluar.');
  }
};

/* ====================== LOGIN ====================== */
var Login = {
  sibuk: false, hitung: null,
  pasang: function () {
    var self = this, pins = $$('#pin-kotak input');
    pins.forEach(function (inp, i) {
      inp.addEventListener('input', function () {
        var v = inp.value.replace(/\D/g, '');
        if (v.length > 1) { v.split('').slice(0, 6 - i).forEach(function (c, j) { pins[i + j].value = c; }); pins[Math.min(5, i + v.length - 1)].focus(); }
        else { inp.value = v; if (v && i < 5) pins[i + 1].focus(); }
        self.galat('');
        if (pins.every(function (p) { return p.value; })) self.kirim();
      });
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Backspace' && !inp.value && i > 0) { e.preventDefault(); pins[i - 1].value = ''; pins[i - 1].focus(); }
        else if (e.key === 'ArrowLeft' && i > 0) pins[i - 1].focus();
        else if (e.key === 'ArrowRight' && i < 5) pins[i + 1].focus();
        else if (e.key === 'Enter') self.kirim();
      });
      inp.addEventListener('focus', function () { inp.select(); });
    });
    $('#form-login').addEventListener('submit', function (e) { e.preventDefault(); self.kirim(); });
    $('#l-user').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); pins[0].focus(); } });
  },
  reset: function (pesan) {
    $$('#pin-kotak input').forEach(function (p) { p.value = ''; });
    this.galat(''); this.banner(pesan || '', pesan ? 'biru' : '');
    if (!App.konfigOk()) this.banner('Konfigurasi belum lengkap: isi alamat server (GAS_API_URL) di berkas js/config.js lalu unggah ulang.', 'kuning');
    var u = $('#l-user'), simpan = localStorage.getItem('aciro_user_terakhir');
    if (simpan && !u.value) u.value = simpan;
    setTimeout(function () { (u.value ? $('#pin-kotak input') : u).focus(); }, 50);
  },
  galat: function (t) { $('#l-galat').innerHTML = t ? ikon('circle-alert', 'kecil') + esc(t) : ''; $('#pin-kotak').classList.toggle('salah', !!t); },
  banner: function (t, jenis) { var b = $('#l-banner'); b.hidden = !t; b.className = 'banner ' + (jenis || 'biru'); b.innerHTML = t ? ikon(jenis === 'kuning' ? 'triangle-alert' : jenis === 'merah' ? 'lock' : 'info') + '<span>' + esc(t) + '</span>' : ''; },
  kunci: function (detik) {
    var self = this, btn = $('#l-masuk'); clearInterval(this.hitung);
    var sampai = Date.now() + detik * 1000;
    var jalan = function () {
      var s = Math.max(0, Math.ceil((sampai - Date.now()) / 1000));
      if (!s) { clearInterval(self.hitung); self.banner(''); btn.disabled = false; return; }
      self.banner('Terlalu banyak percobaan. Coba lagi dalam ' + Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2), 'merah'); btn.disabled = true;
    };
    jalan(); this.hitung = setInterval(jalan, 1000);
  },
  kirim: function () {
    if (this.sibuk || $('#l-masuk').disabled) return;
    var self = this, u = $('#l-user').value.trim().toLowerCase(), pins = $$('#pin-kotak input'), pin = pins.map(function (p) { return p.value; }).join('');
    if (!u) { this.galat('Isi username.'); $('#l-user').focus(); return; }
    if (!/^\d{6}$/.test(pin)) { this.galat('Isi PIN 6 digit.'); return; }
    this.sibuk = true; sibuk($('#l-masuk'), true, 'Masuk…');
    Data.hapusSemua();
    var r = Router.parse(), def = Halaman[r.id] && Halaman[r.id].muat ? Halaman[r.id] : Halaman.dashboard;
    var sesudah = [['auth.boot', {}]].concat(def.muat(r.q));        // login + boot + data halaman = 1 panggilan
    T('auth.login', { username: u, pin: pin }, { lengkap: true, sesudah: sesudah }).then(function (res) {
      Sesi.simpan(res.data.token, res.data.me);
      try { localStorage.setItem('aciro_user_terakhir', u); } catch (e) { }
      var boot = res.sesudah && res.sesudah[0];
      return boot && boot.ok ? boot.data : API.panggil('auth.boot', {});
    }).then(function (b) {
      self.sibuk = false; sibuk($('#l-masuk'), false);
      Sesi.terapkanBoot(b); App.masukShell();
    }).catch(function (er) {
      self.sibuk = false; sibuk($('#l-masuk'), false);
      pins.forEach(function (p) { p.value = ''; }); pins[0].focus();
      if (er.code === 'TERKUNCI') { self.galat(''); self.kunci((er.fields && er.fields.sisaDetik) || 300); }
      else self.galat(er.message);
    });
  }
};

/* ====================== PWA ====================== */
var Pasang = {
  prompt: null,
  init: function () {
    var self = this;
    window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); self.prompt = e; $$('[data-pasang]').forEach(function (b) { b.hidden = false; }); });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('[data-pasang]') || !self.prompt) return;
      self.prompt.prompt(); self.prompt.userChoice.then(function () { self.prompt = null; $$('[data-pasang]').forEach(function (b) { b.hidden = true; }); });
    });
    if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').then(function (reg) {
        var tawarkan = function (w) {
          Toast.tampil('Versi baru aplikasi tersedia.', 'info', { durasi: 30000, aksi: { label: 'Muat ulang', fn: function () { w.postMessage('SKIP_WAITING'); } } });
        };
        if (reg.waiting && navigator.serviceWorker.controller) tawarkan(reg.waiting);
        reg.addEventListener('updatefound', function () {
          var w = reg.installing; if (!w) return;
          w.addEventListener('statechange', function () { if (w.state === 'installed' && navigator.serviceWorker.controller && !(window.Player && Player.aktif)) tawarkan(w); });
        });
      }).catch(function () { });
      // muat ulang HANYA saat versi baru menggantikan versi lama (bukan saat SW pertama kali aktif → isian login tidak hilang)
      var adaPengendali = !!navigator.serviceWorker.controller, muatUlang = false;
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (!adaPengendali) { adaPengendali = true; return; }
        if (muatUlang || (window.Player && Player.aktif)) return; muatUlang = true; location.reload();
      });
    });
  }
};

document.addEventListener('DOMContentLoaded', function () {
  Login.pasang(); Pasang.init();
  $('#keluar').addEventListener('click', function (e) { e.preventDefault(); App.keluar(); });
  App.mulai();
});
