/* halaman.js — halaman admin: Dashboard, Pustaka Audio, Jadwal Harian, Generator Rotasi, Salin Jadwal, Log Pemutaran,
 * Pengguna & Pengaturan. Setiap halaman mendeklarasikan data di muat(q) dengan kunci yang sama persis dengan render. */
'use strict';
var ADMIN = ['Admin'];

/* Status efektif audio pada tanggal tertentu (sama dengan aturan server). */
function audioBerlaku(a, tgl) { return a && a.status === 'Aktif' && (!a.mulai || a.mulai <= tgl) && (!a.sampai || a.sampai >= tgl); }
var POLA_TGL = /^\d{4}-\d{2}-\d{2}$/, POLA_JAM = /^([01]\d|2[0-3]):[0-5]\d$/;

/* ---------- Pratinjau rotasi di browser (cermin normalRotasi_ + rencanaRotasi_ di Rotasi.gs) ----------
 * Pratinjau dihitung tanpa server dari audio.list + jadwal.hari yang sudah ada di cache, sehingga mengubah interval,
 * urutan, jam, atau mode tampil seketika. Server tetap memvalidasi ulang dan menghitung ulang saat "Simpan Jadwal". */
function normalRotasiKlien(st) {
  var g = function (pesan, f) { return { galat: { message: pesan, fields: f || null } }; };
  if (!POLA_TGL.test(st.dari || '')) return g('Tanggal awal belum valid.', { dari: 'Pilih tanggal.' });
  var sampai = st.sampai || st.dari;
  if (!POLA_TGL.test(sampai)) return g('Tanggal akhir belum valid.', { sampai: 'Pilih tanggal.' });
  if (sampai < st.dari) return g('Tanggal akhir harus sama atau setelah tanggal awal.', { sampai: 'Harus ≥ tanggal awal.' });
  var n = selisihHari(st.dari, sampai);
  if (n >= 31) return g('Rentang maksimal 31 hari.', { sampai: 'Maksimal 31 hari.' });
  if (!POLA_JAM.test(st.jamMulai || '')) return g('Jam mulai belum valid.', { jamMulai: 'Format JJ:MM.' });
  if (!POLA_JAM.test(st.jamSelesai || '')) return g('Jam selesai belum valid.', { jamSelesai: 'Format JJ:MM.' });
  var mulai = keMenit(st.jamMulai), selesai = keMenit(st.jamSelesai);
  if (selesai < mulai) return g('Jam selesai harus setelah jam mulai.', { jamSelesai: 'Harus setelah jam mulai.' });
  var interval = Math.round(Number(st.interval));
  if (!(interval >= 1 && interval <= 720)) return g('Interval 1–720 menit.', { interval: 'Interval 1–720 menit.' });
  var urutan = (st.urutan || []).map(String).filter(Boolean).slice(0, 50), tanggal = [];
  if (!urutan.length) return g('Tambahkan minimal satu audio ke urutan rotasi.', { urutan: 'Tambahkan minimal satu audio.' });
  for (var i = 0; i <= n; i++) tanggal.push(tambahHari(st.dari, i));
  var perHari = Math.floor((selesai - mulai) / interval) + 1;
  if (perHari * tanggal.length > 10000) return g('Terlalu banyak slot sekaligus (' + perHari * tanggal.length + '). Perkecil rentang atau perbesar interval.');
  return { tanggal: tanggal, mulai: mulai, selesai: selesai, interval: interval, urutan: urutan, mode: ['pertahankan', 'rotasi', 'semua'].indexOf(st.mode) >= 0 ? st.mode : 'pertahankan' };
}
/* perTgl[tgl] = hasil jadwal.hari tanggal itu. Bentuk hasil sama persis dengan rotasi.pratinjau dari server. */
function pratinjauRotasiKlien(o, peta, perTgl, lihat) {
  lihat = o.tanggal.indexOf(lihat) >= 0 ? lihat : o.tanggal[0];
  var tot = { baru: 0, timpa: 0, lewati: 0 }, perHari = [], detail = [];
  o.tanggal.forEach(function (tgl) {
    var valid = o.urutan.filter(function (id) { return audioBerlaku(peta[id], tgl); });
    var ada = {}; ((perTgl[tgl] || {}).slot || []).forEach(function (s) { ada[s.jam] = s; });   // jadwal.hari hanya berisi slot Aktif
    var c = { baru: 0, timpa: 0, lewati: 0 }, k = 0, simpan = tgl === lihat;
    for (var m = o.mulai; m <= o.selesai; m += o.interval) {
      var jam = dariMenit(m), lama = ada[jam];
      if (!valid.length) { c.lewati++; if (simpan) detail.push({ jam: jam, audioId: '', judul: '', kategori: '', status: 'lewati', alasan: 'Tidak ada audio berlaku', judulLama: '', kategoriLama: '' }); continue; }
      var aid = valid[k % valid.length]; k++;
      var s = !lama ? 'baru' : (o.mode === 'semua' || (o.mode === 'rotasi' && lama.sumber === 'Rotasi')) ? 'timpa' : 'lewati';
      c[s]++;
      if (simpan) { var a = peta[aid] || {}; detail.push({ jam: jam, audioId: aid, judul: a.judul || '', kategori: a.kategori || '', status: s, alasan: '', judulLama: lama ? lama.judul : '', kategoriLama: lama ? lama.kategori : '' }); }
    }
    tot.baru += c.baru; tot.timpa += c.timpa; tot.lewati += c.lewati;
    perHari.push({ tanggal: tgl, baru: c.baru, timpa: c.timpa, lewati: c.lewati, tanpaAudio: !valid.length });
  });
  return { total: tot, dibuat: tot.baru + tot.timpa, dilewati: tot.lewati, jumlahHari: o.tanggal.length, perHari: perHari, lihat: lihat, slot: detail };
}
function pillStatusAudio(st) {
  var k = { 'Aktif': 's-aktif', 'Nonaktif': 's-nonaktif', 'Kedaluwarsa': 's-kedaluwarsa', 'Belum berlaku': 's-belum' }[st] || 's-nonaktif';
  return '<span class="pill ' + k + '">' + esc(st) + '</span>';
}
function teksBerlaku(a) {
  if (a.mulai && a.sampai) return fmtTgl(a.mulai, 'ringkas') + ' – ' + fmtTgl(a.sampai, 'ringkas');
  if (a.sampai) return 's.d. ' + fmtTgl(a.sampai, 'ringkas');
  if (a.mulai) return 'mulai ' + fmtTgl(a.mulai, 'ringkas');
  return 'Berlaku terus';
}
function urungkanBatch(batchId, setelah) {
  var pr = Toast.proses('Mengurungkan…');
  T('jadwal.batalBatch', { batchId: batchId }).then(function (r) { pr.selesai(r.pesan, 'sukses'); if (setelah) setelah(); else Router.muatUlang(); }, function (er) { pr.gagal(er); });
}

/* ====================== DASHBOARD ====================== */
Router.daftar('dashboard', {
  judul: 'Dashboard', peran: ADMIN, kerangka: 'dash',
  muat: function () { return [['dash.data', {}]]; },
  render: function (ctx) {
    return Q('dash.data', {}, { ttl: 20000 }).then(function (d) {
      if (ctx.basi()) return;
      var p = d.player, b = d.berikutnya, r = d.ringkas, info = p.info || {};
      var statusPlayer = !p.terakhir ? ['merah', 'Player belum tersambung', 'Buka Mode Player di perangkat toko lalu tekan Mulai.']
        : p.aktif ? ['hijau', 'Player Aktif', 'Sinyal terakhir ' + fmtStempel(p.terakhir)]
          : ['merah', 'Player Tidak Aktif', 'Sinyal terakhir ' + fmtStempel(p.terakhir) + ' — periksa perangkat toko.'];
      var sisa = b ? Math.max(0, Math.round((Waktu.keMs(d.hariIni, b.jam) - Waktu.kini()) / 1000)) : 0;
      ctx.el.innerHTML =
        '<section class="kartu pad"><div class="kepala-kartu"><div class="status-player"><span class="titik ' + statusPlayer[0] + '"></span><div><h2>' + statusPlayer[1] + '</h2><div class="muted kecil" style="font-size:14px">' + esc(statusPlayer[2]) + '</div></div></div>' +
        '<div class="alat">' + (p.terakhir ? '<span class="pill garis" style="height:34px;padding:0 14px">' + ikon('smartphone', 'kecil') + esc((info.oleh || 'Perangkat toko') + (info.siap ? ' · ' + info.siap + ' audio siap' : '')) + '</span>' : '') +
        '<a class="btn kecil" href="#/player">' + ikon('circle-play', 'kecil') + 'Mode Player</a></div></div></section>' +
        '<div class="grid-dash">' +
        '<section class="kartu pad" style="display:grid;gap:14px;align-content:start"><div class="kepala-kartu"><span class="muted">Pengumuman Berikutnya</span>' + (b ? pillKategori(b.kategori) : '') + '</div>' +
        (b ? '<div class="jam-besar">' + esc(b.jam) + '</div><h3 style="font-size:18px;line-height:26px">' + esc(b.judul) + '</h3><div style="border-top:1px solid var(--garis);padding-top:14px;color:var(--primer);display:flex;gap:8px;align-items:center">' + ikon('timer') + '<span data-hitung>dalam ' + fmtSisa(sisa) + '</span></div>'
          : '<div class="muted" style="padding:20px 0">Tidak ada pengumuman lagi hari ini.</div><a class="btn kecil" style="justify-self:start" href="#/jadwal?tanggal=' + tambahHari(d.hariIni, 1) + '">' + ikon('calendar', 'kecil') + 'Lihat jadwal besok</a>') + '</section>' +
        '<section class="kartu pad" style="display:grid;gap:18px;align-content:start"><div class="kepala-kartu"><h3>Ringkasan Hari Ini</h3><span class="muted">' + esc(fmtTgl(d.hariIni, 'ringkas')) + '</span></div>' +
        '<div class="stat-grid"><a class="stat" href="#/jadwal"><div class="muted kecil">Total Slot</div><div class="angka" style="color:var(--teks)">' + r.total + '</div></a>' +
        '<a class="stat" href="#/log?hasil=Terputar"><div class="muted kecil">Sudah Diputar</div><div class="angka teal">' + r.diputar + '</div></a>' +
        '<a class="stat" href="#/log?hasil=Dilewati"><div class="muted kecil">Dilewati' + (r.gagal ? ' · ' + r.gagal + ' gagal' : '') + '</div><div class="angka" style="color:var(--teks)">' + r.dilewati + '</div></a></div></section></div>' +
        '<section class="kartu pad" style="display:grid;gap:16px"><h3 style="display:flex;gap:10px;align-items:center">' + ikon('triangle-alert', '" style="color:var(--warn)') + 'Peringatan</h3>' +
        (d.peringatan.length ? '<div class="daftar">' + d.peringatan.map(function (w) {
          return '<div class="peringatan' + (w.jenis === 'slot' ? ' merah' : w.jenis === 'kosong' ? ' biru' : '') + '"><span>' + esc(w.teks) + '</span><a class="btn hantu kecil" href="' + esc(w.link) + '">Lihat</a></div>';
        }).join('') + '</div>' : '<div class="muted" style="display:flex;gap:8px;align-items:center">' + ikon('circle-check', '" style="color:var(--sukses)') + 'Tidak ada peringatan. Semua berjalan normal.</div>') + '</section>';
      // hitung mundur & polling adaptif (hanya saat tab terlihat)
      var t1 = setInterval(function () {
        var e = $('[data-hitung]', ctx.el); if (!e || !b) return;
        var s = Math.round((Waktu.keMs(d.hariIni, b.jam) - Waktu.kini()) / 1000);
        if (s < 0) Q('dash.data', {}, { ttl: 0 }); else e.textContent = 'dalam ' + fmtSisa(s);
      }, 15000);
      var t2 = setInterval(function () { if (document.visibilityState === 'visible') Q('dash.data', {}, { ttl: 0 }); }, 60000);
      ctx.bersih(function () { clearInterval(t1); clearInterval(t2); });
    });
  }
});

/* ====================== PRATINJAU AUDIO (Pustaka) ====================== */
var Pratinjau = {
  el: null, id: null, url: null, baris: null,
  hentikan: function () {
    if (this.el) { this.el.pause(); this.el.removeAttribute('src'); }
    if (this.url) URL.revokeObjectURL(this.url);
    if (this.baris) this.tandai(this.baris, false);
    this.id = null; this.url = null; this.baris = null;
  },
  tandai: function (baris, main, muat) {
    var b = $('.tombol-putar', baris); if (!b) return;
    b.classList.toggle('main', !!main);
    b.innerHTML = ikon(muat ? 'loader-circle' : main ? 'pause' : 'play', muat ? 'putar' : '');
    b.setAttribute('aria-label', main ? 'Jeda pratinjau' : 'Putar pratinjau');
    var pr = $('.progres-pratinjau', baris); if (pr && !main) pr.style.width = '0';
  },
  toggle: function (a, baris) {
    var self = this;
    if (this.id === a.id && this.el && !this.el.paused) { this.el.pause(); this.tandai(baris, false); return; }
    if (this.id === a.id && this.el && this.el.src) { this.el.play(); this.tandai(baris, true); return; }
    this.hentikan();
    this.id = a.id; this.baris = baris; this.tandai(baris, true, true);
    if (!this.el) {
      this.el = new Audio();
      this.el.addEventListener('timeupdate', function () { var pr = self.baris && $('.progres-pratinjau', self.baris); if (pr && self.el.duration) pr.style.width = (self.el.currentTime / self.el.duration * 100) + '%'; });
      this.el.addEventListener('ended', function () { if (self.baris) self.tandai(self.baris, false); self.id = null; });
    }
    AudioStore.ambilAtauUnduh(a.id, a.versi).then(function (rec) {
      if (self.id !== a.id) return;
      self.url = URL.createObjectURL(rec.blob); self.el.src = self.url;
      return self.el.play().then(function () { self.tandai(baris, true); });
    }).catch(function (er) { self.tandai(baris, false); self.id = null; Toast.galat(er); });
  }
};

/* Baca file audio: validasi, durasi (dari metadata), dan base64. */
function bacaFileAudio(file) {
  return new Promise(function (ok, gagal) {
    if (!/\.(mp3|m4a)$/i.test(file.name) && !/audio\/(mpeg|mp3|mp4|x-m4a|m4a|aac)/i.test(file.type)) return gagal(new Error('Format harus MP3 atau M4A.'));
    if (file.size > 5 * 1024 * 1024) return gagal(new Error('Ukuran file maksimal 5 MB (file ini ' + (file.size / 1048576).toFixed(1) + ' MB).'));
    var url = URL.createObjectURL(file), a = new Audio(), durasi = 0, beres = false;
    var lanjut = function () {
      if (beres) return; beres = true; URL.revokeObjectURL(url);
      var fr = new FileReader();
      fr.onload = function () { ok({ b64: String(fr.result).split(',')[1], durasi: Math.round(durasi), nama: file.name, ukuran: file.size,
        mime: file.type || (/\.m4a$/i.test(file.name) ? 'audio/mp4' : 'audio/mpeg') }); };
      fr.onerror = function () { gagal(new Error('Gagal membaca file.')); };
      fr.readAsDataURL(file);
    };
    a.preload = 'metadata';
    a.onloadedmetadata = function () { durasi = isFinite(a.duration) ? a.duration : 0; lanjut(); };
    a.onerror = lanjut; setTimeout(lanjut, 5000);
    a.src = url;
  });
}
function htmlDropzone(teks) {
  return '<label class="dropzone" data-drop>' + ikon('cloud-upload') + '<b>' + esc(teks || 'Seret file MP3/M4A ke sini') + '</b><span class="muted kecil">atau klik untuk memilih · maks. 5 MB</span>' +
    '<input type="file" accept=".mp3,.m4a,audio/mpeg,audio/mp4,audio/x-m4a" hidden></label><div data-file></div><div class="pesan-galat" data-galat="file"></div>';
}
/* Pasang perilaku dropzone di modal; mengembalikan fungsi getter hasil baca file. */
function pasangDropzone(m) {
  var hasil = null, dz = m.$('[data-drop]'), inp = m.$('[data-drop] input'), info = m.$('[data-file]');
  var pilih = function (file) {
    if (!file) return;
    info.innerHTML = '<div class="file-terpilih">' + ikon('loader-circle', 'putar') + '<span>Membaca ' + esc(file.name) + '…</span></div>';
    bacaFileAudio(file).then(function (h) {
      hasil = h; dz.hidden = true; galatForm(m.el, {});
      info.innerHTML = '<div class="file-terpilih">' + ikon('music') + '<div style="flex:1;min-width:0"><b style="font-weight:500;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(h.nama) + '</b>' +
        '<span class="muted kecil">' + (h.ukuran / 1048576).toFixed(2) + ' MB</span></div><span class="pill teal">' + ikon('clock', 'kecil') + (h.durasi ? fmtDurasi(h.durasi) : 'durasi ?') + '</span>' +
        '<button class="btn ikon-saja" type="button" data-ganti-file aria-label="Ganti file">' + ikon('x') + '</button></div>';
      var judul = m.$('[name=judul]'); if (judul && !judul.value) judul.value = h.nama.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ');
      m.$('[data-ganti-file]').onclick = function () { hasil = null; info.innerHTML = ''; dz.hidden = false; inp.value = ''; };
    }, function (er) { hasil = null; info.innerHTML = ''; galatForm(m.el, { fields: { file: er.message } }); });
  };
  inp.onchange = function () { pilih(inp.files[0]); };
  ['dragenter', 'dragover'].forEach(function (ev) { dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('atas'); }); });
  ['dragleave', 'drop'].forEach(function (ev) { dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('atas'); }); });
  dz.addEventListener('drop', function (e) { pilih(e.dataTransfer.files[0]); });
  return function () { return hasil; };
}
function htmlMetaAudio(a) {
  a = a || {};
  var kat = a.kategori || 'Aturan Toko';
  return '<div class="field"><label for="f-judul">Judul pengumuman <span class="wajib">*</span></label><input class="input" id="f-judul" name="judul" maxlength="120" value="' + esc(a.judul || '') + '"><div class="pesan-galat" data-galat="judul"></div></div>' +
    '<div class="field"><span class="label">Kategori</span><div class="seg" role="radiogroup">' + ['Aturan Toko', 'Promo', 'Info'].map(function (k) {
      return '<button type="button" role="radio" data-kat="' + k + '" class="' + (k === kat ? 'on' : '') + '" aria-checked="' + (k === kat) + '"><span class="titik ' + kelasKategori(k) + '"></span> ' + k + '</button>';
    }).join('') + '</div><input type="hidden" name="kategori" value="' + esc(kat) + '"></div>' +
    '<div class="baris-2"><div class="field"><label for="f-mulai">Berlaku mulai <span class="muted">(opsional)</span></label><input class="input" type="date" id="f-mulai" name="mulai" value="' + esc(a.mulai || '') + '"></div>' +
    '<div class="field"><label for="f-sampai">Berlaku sampai <span class="muted">(opsional)</span></label><input class="input" type="date" id="f-sampai" name="sampai" value="' + esc(a.sampai || '') + '"><div class="pesan-galat" data-galat="sampai"></div></div></div>' +
    '<div class="bantuan">Kosongkan tanggal bila pengumuman berlaku terus. Setelah tanggal berakhir, audio otomatis tidak diputar.</div>';
}
function pasangSeg(m) {
  m.$$('[data-kat]').forEach(function (b) {
    b.onclick = function () {
      m.$$('[data-kat]').forEach(function (x) { x.classList.remove('on'); x.setAttribute('aria-checked', 'false'); });
      b.classList.add('on'); b.setAttribute('aria-checked', 'true'); m.$('[name=kategori]').value = b.getAttribute('data-kat');
    };
  });
}

/* ====================== PUSTAKA AUDIO ====================== */
Router.daftar('audio', {
  judul: 'Pustaka Audio', peran: ADMIN, kerangka: 'daftar',
  muat: function () { return [['audio.list', {}]]; },
  render: function (ctx) {
    var st = HST.audio = HST.audio || { cari: '', kat: 'Semua' };
    return Q('audio.list', {}).then(function (list) {
      if (ctx.basi()) return;
      var hari = Waktu.hariIni(), peta = {};
      list.forEach(function (a) { peta[a.id] = a; });
      var gambarDaftar = function () {
        var q = st.cari.toLowerCase(), f = list.filter(function (a) { return (st.kat === 'Semua' || a.kategori === st.kat) && (!q || a.judul.toLowerCase().indexOf(q) >= 0); });
        var wadah = $('[data-daftar]', ctx.el);
        if (!list.length) { wadah.innerHTML = '<div class="kartu">' + kosong('speaker', 'Belum ada audio', 'Unggah rekaman pengumuman pertama Anda. Setelah itu audio bisa dipakai di jadwal dan generator rotasi.', '<button class="btn primer" type="button" data-aksi="unggah">' + ikon('plus') + 'Unggah Audio Pertama</button>') + '</div>'; return; }
        if (!f.length) { wadah.innerHTML = '<div class="kartu">' + kosong('speaker', 'Tidak ada yang cocok', 'Coba kata kunci atau kategori lain.') + '</div>'; return; }
        wadah.innerHTML = f.map(function (a) {
          var ef = a.efektif, redup = ef !== 'Aktif';
          return '<article class="kartu audio-baris' + (redup ? ' redup' : '') + (ctx.q.id === a.id ? ' sorot' : '') + '" data-id="' + esc(a.id) + '">' +
            '<button class="tombol-putar' + (Pratinjau.id === a.id ? ' main' : '') + '" type="button" data-aksi="putar" aria-label="Putar pratinjau">' + ikon(Pratinjau.id === a.id ? 'pause' : 'play') + '</button>' +
            '<div class="audio-info"><div class="judul-a"><span class="judul-teks">' + esc(a.judul) + '</span>' + pillKategori(a.kategori) + '</div>' +
            '<div class="meta"><span>' + fmtDurasi(a.durasi) + '</span><span class="sep"></span><span class="pill versi">v' + a.versi + '</span><span class="sep"></span><span>' + esc(teksBerlaku(a)) + '</span>' +
            (a.dipakai ? '<span class="sep"></span><span>' + a.dipakai + ' slot mendatang</span>' : '') + '</div></div>' +
            pillStatusAudio(ef) +
            '<div class="aksi-baris"><button class="btn ikon-saja" type="button" data-aksi="ganti" title="Ganti rekaman" aria-label="Ganti rekaman">' + ikon('arrow-left-right') + '</button>' +
            '<button class="btn ikon-saja" type="button" data-aksi="edit" title="Edit" aria-label="Edit">' + ikon('pencil') + '</button>' +
            (a.status === 'Aktif' ? '<button class="btn ikon-saja merah" type="button" data-aksi="status" title="Nonaktifkan" aria-label="Nonaktifkan">' + ikon('ban') + '</button>'
              : '<button class="btn ikon-saja" type="button" data-aksi="status" title="Aktifkan" aria-label="Aktifkan">' + ikon('rotate-ccw') + '</button>') + '</div>' +
            '<div class="progres-pratinjau"></div></article>';
        }).join('');
        if (Pratinjau.id) { var b = $('[data-id="' + Pratinjau.id + '"]', wadah); if (b) Pratinjau.baris = b; }
      };
      ctx.el.innerHTML = '<div class="alat"><div class="input-ikon" style="flex:0 1 360px">' + ikon('search') + '<input class="input" type="search" placeholder="Cari judul audio…" value="' + esc(st.cari) + '" data-cari aria-label="Cari judul audio"></div>' +
        '<div class="chips" role="tablist">' + ['Semua', 'Aturan Toko', 'Promo', 'Info'].map(function (k) { return '<button class="chip' + (st.kat === k ? ' on' : '') + '" type="button" data-aksi="kat" data-k="' + k + '">' + k + '</button>'; }).join('') + '</div>' +
        '<button class="btn primer dorong" type="button" data-aksi="unggah">' + ikon('plus') + 'Unggah Audio</button></div><div class="daftar" data-daftar></div>';
      gambarDaftar();
      $('[data-cari]', ctx.el).addEventListener('input', debounce(function (e) { st.cari = e.target.value; gambarDaftar(); }, 120));
      ctx.bersih(function () { Pratinjau.hentikan(); });
      if (ctx.q.id) ctx.nanti(function () { var e = $('[data-id="' + ctx.q.id + '"]', ctx.el); if (e) e.scrollIntoView({ block: 'center' }); });
      var audioDari = function (t) { var b = t.closest('[data-id]'); return b ? peta[b.getAttribute('data-id')] : null; };
      ctx.aksi({
        kat: function (t) { st.kat = t.getAttribute('data-k'); $$('[data-aksi=kat]', ctx.el).forEach(function (c) { c.classList.toggle('on', c === t); }); gambarDaftar(); },
        putar: function (t) { var a = audioDari(t); Pratinjau.toggle(a, t.closest('[data-id]')); },
        unggah: function () { modalUnggah(); },
        ganti: function (t) { modalGanti(audioDari(t)); },
        edit: function (t) { modalEditAudio(audioDari(t)); },
        status: function (t) {
          var a = audioDari(t), aktifkan = a.status !== 'Aktif';
          var jalan = function () {
            T('audio.status', { id: a.id, status: aktifkan ? 'Aktif' : 'Nonaktif' }, { sesudah: [['audio.list', {}]] })
              .then(function (r) { Toast.tampil(r.pesan, 'sukses'); Router.muatUlang(); }, Toast.galat.bind(Toast));
          };
          if (aktifkan) return jalan();
          Modal.konfirmasi({ judul: 'Nonaktifkan audio?', bahaya: true, ok: 'Nonaktifkan',
            pesan: '<b>' + esc(a.judul) + '</b> tidak akan diputar lagi.' + (a.dipakai ? ' <b>' + a.dipakai + ' slot mendatang</b> yang memakainya akan dilewati player sampai audio diaktifkan kembali.' : '') })
            .then(function (ya) { if (ya) jalan(); });
        }
      });
    });
  }
});

function modalUnggah() {
  var m = Modal.buka({ judul: 'Unggah Audio', isi: '<form class="form" novalidate>' + htmlDropzone() + htmlMetaAudio({}) + '</form>',
    kaki: '<button class="btn" type="button" data-tutup>Batal</button><button class="btn primer" type="button" data-simpan>' + ikon('cloud-upload') + 'Unggah</button>' });
  var ambilFile = pasangDropzone(m); pasangSeg(m);
  m.$('[data-simpan]').onclick = function () {
    var f = ambilFile(), v = nilaiForm(m.$('form'));
    if (!f) return galatForm(m.el, { fields: { file: 'Pilih file audio terlebih dulu.' } });
    if (!v.judul) return galatForm(m.el, { fields: { judul: 'Judul wajib diisi.' } });
    var btn = this; sibuk(btn, true, 'Mengunggah…'); m.sibuk = true;
    T('audio.unggah', { judul: v.judul, kategori: v.kategori, mulai: v.mulai, sampai: v.sampai, namaFile: f.nama, mime: f.mime, durasi: f.durasi, b64: f.b64 },
      { sesudah: [['audio.list', {}]], batasMs: 120000 })
      .then(function (r) { m.sibuk = false; m.tutup(); Toast.tampil(r.pesan, 'sukses'); Router.muatUlang(); },
        function (er) { m.sibuk = false; sibuk(btn, false); if (!galatForm(m.el, er)) Toast.galat(er); });
  };
}
function modalGanti(a) {
  var m = Modal.buka({ judul: 'Ganti Rekaman', isi: '<div class="versi-banding"><div class="kotak"><span class="muted kecil">Sekarang</span><b style="font-weight:500">' + esc(a.judul) + '</b><span class="pill versi" style="justify-self:start">v' + a.versi + ' · ' + fmtDurasi(a.durasi) + '</span></div>' +
    ikon('arrow-left-right', '" style="color:var(--teks-2)') + '<div class="kotak" style="border-color:var(--primer);background:var(--primer-tint)"><span class="muted kecil">Setelah diganti</span><b style="font-weight:500">' + esc(a.judul) + '</b><span class="pill teal" style="justify-self:start">v' + (a.versi + 1) + '</span></div></div>' +
    htmlDropzone('Seret rekaman baru ke sini') +
    '<div class="banner biru">' + ikon('info') + '<span>Semua jadwal otomatis memakai rekaman baru. File lama disimpan di folder Arsip. Player mengunduh versi baru saat sinkronisasi berikutnya.</span></div>',
    kaki: '<button class="btn" type="button" data-tutup>Batal</button><button class="btn primer" type="button" data-simpan>' + ikon('arrow-left-right') + 'Ganti Rekaman</button>' });
  var ambilFile = pasangDropzone(m);
  m.$('[data-simpan]').onclick = function () {
    var f = ambilFile(); if (!f) return galatForm(m.el, { fields: { file: 'Pilih file rekaman baru.' } });
    var btn = this; sibuk(btn, true, 'Mengunggah…'); m.sibuk = true;
    T('audio.ganti', { id: a.id, namaFile: f.nama, mime: f.mime, durasi: f.durasi, b64: f.b64 }, { sesudah: [['audio.list', {}]], batasMs: 120000 })
      .then(function (r) { m.sibuk = false; m.tutup(); Toast.tampil(r.pesan, 'sukses'); Router.muatUlang(); },
        function (er) { m.sibuk = false; sibuk(btn, false); if (!galatForm(m.el, er)) Toast.galat(er); });
  };
}
function modalEditAudio(a) {
  var m = Modal.buka({ judul: 'Edit Audio', isi: '<form class="form" novalidate>' + htmlMetaAudio(a) + '</form>',
    kaki: '<button class="btn" type="button" data-tutup>Batal</button><button class="btn primer" type="button" data-simpan>Simpan</button>' });
  pasangSeg(m);
  m.$('[data-simpan]').onclick = function () {
    var v = nilaiForm(m.$('form')), btn = this; sibuk(btn, true);
    T('audio.ubah', { id: a.id, judul: v.judul, kategori: v.kategori, mulai: v.mulai, sampai: v.sampai }, { sesudah: [['audio.list', {}]] })
      .then(function (r) { m.tutup(); Toast.tampil(r.pesan, 'sukses'); Router.muatUlang(); }, function (er) { sibuk(btn, false); if (!galatForm(m.el, er)) Toast.galat(er); });
  };
}

/* ====================== JADWAL HARIAN ====================== */
Router.daftar('jadwal', {
  judul: 'Jadwal Harian', peran: ADMIN, kerangka: 'tabel',
  muat: function (q) { return [['jadwal.hari', { tanggal: q.tanggal || Waktu.hariIni() }], ['audio.list', {}]]; },
  render: function (ctx) {
    var tgl = ctx.q.tanggal || Waktu.hariIni(), self = this;
    var pil = HST.jadwalPilih;
    if (!pil || pil.tgl !== tgl) pil = HST.jadwalPilih = { tgl: tgl, aktif: false, ids: {}, terakhir: null };
    return Promise.all(this.muat(ctx.q).map(function (x) { return Q(x[0], x[1]); })).then(function (h) {
      if (ctx.basi()) return;
      var data = h[0], audio = h[1], hari = Waktu.hariIni(), w = Waktu.wib(), slot = data.slot;
      var berikutId = null;
      if (tgl === hari) for (var i = 0; i < slot.length; i++) { if (slot[i].audioStatus === 'Aktif' && keMenit(slot[i].jam) * 60 > w.dtk) { berikutId = slot[i].id; break; } }
      var lewat = function (s) { return tgl < hari || (tgl === hari && keMenit(s.jam) * 60 + 59 < w.dtk); };
      var jeda = {};
      var aktifUrut = slot.filter(function (s) { return s.audioStatus === 'Aktif'; });
      aktifUrut.forEach(function (s, i) { var n = aktifUrut[i + 1]; if (n && s.durasi > (keMenit(n.jam) - keMenit(s.jam)) * 60) jeda[s.id] = true; });
      var jamMin = Math.min(keMenit(data.jamBuka || '08:00'), slot.length ? keMenit(slot[0].jam) : 1e9);
      var jamMax = Math.max(keMenit(data.jamTutup || '21:00'), slot.length ? keMenit(slot[slot.length - 1].jam) : 0);
      var perJam = {}; slot.forEach(function (s) { var j = s.jam.slice(0, 2); (perJam[j] = perJam[j] || []).push(s); });
      var petaSlot = {}, urutId = slot.map(function (s) { return s.id; });
      slot.forEach(function (s) { petaSlot[s.id] = s; });
      Object.keys(pil.ids).forEach(function (id) { if (!petaSlot[id]) delete pil.ids[id]; });     // yang sudah terhapus keluar dari pilihan
      data.dibatalkan.forEach(function (s) { petaSlot[s.id] = s; });
      var baris = function (s) {
        var bad = s.audioStatus !== 'Aktif', kls = 'tl-slot ' + kelasKategori(s.kategori) + (bad ? ' galat' : lewat(s) ? ' lewat' : s.id === berikutId ? ' berikut' : '') + (pil.ids[s.id] ? ' dipilih' : '');
        return '<div class="' + kls + '" data-id="' + esc(s.id) + '">' +
          (pil.aktif ? '<input type="checkbox" class="cek" data-cek' + (pil.ids[s.id] ? ' checked' : '') + ' aria-label="Pilih slot ' + esc(s.jam) + '">'
            : lewat(s) && !bad ? '<span class="cek-lewat">' + ikon('circle-check') + '</span>' : '') +
          (s.id === berikutId ? '<span class="pill teal-isi">Berikutnya</span>' : '') +
          '<span class="waktu">' + esc(s.jam) + '</span><div class="jdl"><span class="t">' + esc(s.judul) + '</span>' +
          (bad ? '<span class="tanda merah">' + ikon('circle-alert') + 'Audio ' + esc(s.audioStatus.toLowerCase()) + ' — akan dilewati</span>'
            : jeda[s.id] ? '<span class="tanda kuning" title="Audio lebih panjang dari jarak ke slot berikutnya; slot berikutnya akan menunggu.">' + ikon('triangle-alert') + 'Durasi melebihi jeda</span>' : '') +
          (s.catatan ? '<span class="muted kecil" style="font-weight:400">· ' + esc(s.catatan) + '</span>' : '') + '</div>' +
          '<span class="pill ' + (s.sumber === 'Manual' ? 'k-promo' : s.sumber === 'Salinan' ? 'k-aturan' : 'k-info') + '">' + esc(s.sumber) + '</span><span class="dur">' + fmtDurasi(s.durasi) + '</span>' +
          '<div class="aksi-baris"><button class="btn ikon-saja" type="button" data-aksi="edit" aria-label="Edit slot ' + esc(s.jam) + '">' + ikon('pencil') + '</button>' +
          '<button class="btn ikon-saja merah" type="button" data-aksi="hapus" aria-label="Hapus slot ' + esc(s.jam) + '">' + ikon('trash-2') + '</button></div></div>';
      };
      var tl = '';
      for (var jm = Math.floor(jamMin / 60); jm <= Math.floor(jamMax / 60); jm++) {
        var key = ('0' + jm).slice(-2), isi = perJam[key];
        tl += '<div class="tl-jam">' + (pil.aktif && isi ? '<label class="tl-label pilih-jam"><input type="checkbox" class="cek" data-cek-jam="' + key + '" aria-label="Pilih semua slot jam ' + key + '">' + key + ':00</label>'
          : '<div class="tl-label">' + key + ':00</div>') + '<div>' + (isi ? isi.map(baris).join('') : '<div class="tl-kosong">Tidak ada slot terjadwal pada jam ini</div>') + '</div></div>';
      }
      var adaNanti = slot.some(function (s) { return !lewat(s); });
      ctx.el.innerHTML = '<div class="kartu" style="padding:16px 20px"><div class="alat">' +
        '<div class="navtgl"><button type="button" data-aksi="geser" data-n="-1" aria-label="Hari sebelumnya">' + ikon('chevron-left') + '</button>' +
        '<label>' + ikon('calendar') + '<span>' + esc(fmtTgl(tgl)) + '</span><input type="date" value="' + tgl + '" data-tgl aria-label="Pilih tanggal"></label>' +
        '<button type="button" data-aksi="geser" data-n="1" aria-label="Hari berikutnya">' + ikon('chevron-right') + '</button></div>' +
        (tgl !== hari ? '<button class="btn hantu" type="button" data-aksi="hariini">Hari ini</button>' : '<span class="pill teal">Hari ini</span>') +
        '<div class="alat dorong"><a class="btn" href="#/rotasi?dari=' + tgl + '">' + ikon('refresh-cw') + 'Generator Rotasi</a>' +
        '<a class="btn" href="#/salin?sumber=' + tgl + '">' + ikon('copy') + 'Salin Jadwal</a>' +
        (slot.length ? '<button class="btn' + (pil.aktif ? ' garis-primer' : '') + '" type="button" data-aksi="modePilih" aria-pressed="' + pil.aktif + '">' + ikon('list-checks') + (pil.aktif ? 'Selesai memilih' : 'Pilih') + '</button>' : '') +
        '<button class="btn primer" type="button" data-aksi="tambah">' + ikon('plus') + 'Tambah Slot</button></div></div></div>' +
        (pil.aktif ? '<div class="bar-pilih" role="toolbar" aria-label="Tindakan untuk slot terpilih"><label><input type="checkbox" class="cek" data-cek-semua> Pilih semua</label>' +
          (adaNanti && tgl >= hari ? '<button class="btn hantu kecil" type="button" data-aksi="pilihNanti">Pilih yang belum diputar</button>' : '') +
          '<span class="muted" data-jml></span><div class="alat dorong"><button class="btn hantu abu kecil" type="button" data-aksi="modePilih">Batal</button>' +
          '<button class="btn bahaya kecil" type="button" data-aksi="hapusPilih" disabled></button></div></div>' +
          '<div class="bantuan" style="margin-top:-8px">Klik baris untuk memilih. Tahan <b>Shift</b> lalu klik baris lain untuk memilih satu rentang.</div>' : '') +
        (slot.length ? '<div class="kartu timeline' + (pil.aktif ? ' mode-pilih' : '') + '">' + tl + '</div>' +
          '<div class="alat"><span class="muted kecil">' + slot.length + ' slot aktif · ' + aktifUrut.length + ' akan diputar</span>' +
          '<button class="btn hantu merah kecil dorong" type="button" data-aksi="kosongkan">' + ikon('eraser', 'kecil') + 'Kosongkan tanggal ini</button></div>'
          : '<div class="kartu">' + kosong('kalender', 'Belum ada jadwal untuk tanggal ini', 'Buat jadwal berulang otomatis dengan Generator Rotasi, salin dari hari lain, atau tambahkan slot satu per satu.',
            '<a class="btn primer" href="#/rotasi?dari=' + tgl + '">' + ikon('refresh-cw') + 'Jalankan Generator Rotasi</a><a class="btn" href="#/salin?tujuan=' + tgl + '">' + ikon('copy') + 'Salin dari Hari Lain</a>') + '</div>') +
        (data.dibatalkan.length ? '<details class="lipat"><summary>' + ikon('chevron-down', 'kecil') + 'Slot dihapus (' + data.dibatalkan.length + ')</summary>' +
          data.dibatalkan.map(function (s) {
            return '<div class="baris-batal" data-id="' + esc(s.id) + '"><span class="tab-num">' + esc(s.jam) + '</span><span class="t">' + esc(s.judul) + '</span>' +
              (slot.some(function (x) { return x.jam === s.jam; }) ? '<span class="kecil">jam sudah terisi</span>' : '<button class="btn hantu kecil" type="button" data-aksi="pulihkan">' + ikon('rotate-ccw', 'kecil') + 'Pulihkan</button>') + '</div>';
          }).join('') + '</details>' : '');
      var idDari = function (t) { return t.closest('[data-id]').getAttribute('data-id'); };
      var baru = function () { Router.muatUlang(); };
      /* ---------- pilihan ---------- */
      var atur = function (id, on) { if (on) pil.ids[id] = 1; else delete pil.ids[id]; };
      var segarPilih = function () {
        var n = Object.keys(pil.ids).length;
        $$('.tl-slot[data-id]', ctx.el).forEach(function (r) { var on = !!pil.ids[r.getAttribute('data-id')], c = $('[data-cek]', r); r.classList.toggle('dipilih', on); if (c) c.checked = on; });
        $$('[data-cek-jam]', ctx.el).forEach(function (c) {
          var ids = (perJam[c.getAttribute('data-cek-jam')] || []).map(function (s) { return s.id; }), k = ids.filter(function (id) { return pil.ids[id]; }).length;
          c.checked = !!ids.length && k === ids.length; c.indeterminate = k > 0 && k < ids.length;
        });
        var semua = $('[data-cek-semua]', ctx.el); if (semua) { semua.checked = !!n && n === slot.length; semua.indeterminate = n > 0 && n < slot.length; }
        var j = $('[data-jml]', ctx.el); if (j) j.textContent = n ? n + ' slot dipilih' : 'Belum ada slot dipilih';
        var hb = $('[data-aksi=hapusPilih]', ctx.el); if (hb) { hb.disabled = !n; hb.innerHTML = ikon('trash-2', 'kecil') + (n ? 'Hapus ' + n + ' slot' : 'Hapus terpilih'); }
      };
      if (pil.aktif) segarPilih();
      ctx.el.addEventListener('click', function (e) {
        if (!pil.aktif) return;
        var row = e.target.closest('.tl-slot[data-id]'); if (!row || e.target.closest('[data-aksi]')) return;
        var id = row.getAttribute('data-id'), i = urutId.indexOf(id), on;
        if (e.target.matches('[data-cek]')) on = e.target.checked; else { e.preventDefault(); on = !pil.ids[id]; }
        if (e.shiftKey && pil.terakhir != null && pil.terakhir !== i) {
          for (var k = Math.min(pil.terakhir, i); k <= Math.max(pil.terakhir, i); k++) atur(urutId[k], on);
          try { window.getSelection().removeAllRanges(); } catch (x) { }
        } else atur(id, on);
        pil.terakhir = i; segarPilih();
      });
      ctx.el.addEventListener('change', function (e) {
        var t = e.target;
        if (t.matches('[data-cek-jam]')) (perJam[t.getAttribute('data-cek-jam')] || []).forEach(function (s) { atur(s.id, t.checked); });
        else if (t.matches('[data-cek-semua]')) slot.forEach(function (s) { atur(s.id, t.checked); });
        else return;
        segarPilih();
      });
      var tandaiMenghapus = function (ids, ya) {
        ids.forEach(function (id) {
          var r = $('.tl-slot[data-id="' + id + '"]', ctx.el); if (!r) return;
          r.classList.toggle('menghapus', ya);
          var ab = $('.aksi-baris', r);
          if (ab) { if (ya) { ab.dataset.asli = ab.innerHTML; ab.innerHTML = '<span class="tanda abu">' + ikon('loader-circle', 'putar') + 'Menghapus…</span>'; } else if (ab.dataset.asli) ab.innerHTML = ab.dataset.asli; }
        });
      };
      var galatBackendLama = function (er) {
        if (er && er.code === 'NOT_FOUND' && /Aksi tidak dikenal/.test(er.message)) return new ApiError('NOT_FOUND', 'Fitur hapus banyak butuh Jadwal.gs terbaru. Perbarui berkas itu di Apps Script lalu Deploy → Kelola deployment → Versi baru.');
        return er;
      };
      $('[data-tgl]', ctx.el).addEventListener('change', function (e) { if (e.target.value) Router.pergi('jadwal', { tanggal: e.target.value }); });
      ctx.aksi({
        geser: function (t) { Router.pergi('jadwal', { tanggal: tambahHari(tgl, +t.getAttribute('data-n')) }); },
        hariini: function () { Router.pergi('jadwal', {}); },
        tambah: function () { panelSlot(tgl, audio, null, self.muat(ctx.q)); },
        edit: function (t) { panelSlot(tgl, audio, petaSlot[idDari(t)], self.muat(ctx.q)); },
        modePilih: function () { pil.aktif = !pil.aktif; pil.ids = {}; pil.terakhir = null; Router.tampilkan({ diam: true }); },
        pilihNanti: function () { slot.forEach(function (s) { if (!lewat(s)) atur(s.id, true); }); segarPilih(); },
        hapusPilih: function () {
          var ids = urutId.filter(function (id) { return pil.ids[id]; }); if (!ids.length) return;
          Modal.konfirmasi({ judul: 'Hapus ' + ids.length + ' slot?', bahaya: true, ok: 'Hapus ' + ids.length + ' slot',
            pesan: '<b>' + ids.length + ' slot</b> terpilih pada ' + esc(fmtTgl(tgl, 'panjang')) + ' akan dihapus. Anda bisa mengurungkannya dari notifikasi setelah ini.' })
            .then(function (ya) {
              if (!ya) return;
              tandaiMenghapus(ids, true);
              var pr = Toast.proses('Menghapus ' + ids.length + ' slot…');
              T('jadwal.hapusBanyak', { ids: ids }, { sesudah: self.muat(ctx.q) }).then(function (r) {
                pil.ids = {}; pil.aktif = false; pil.terakhir = null; baru();
                pr.selesai(r.pesan, 'sukses', { aksi: { label: 'Urungkan', fn: function () { urungkanBatch(r.batchId); } } });
              }, function (er) { tandaiMenghapus(ids, false); pr.gagal(galatBackendLama(er)); });
            });
        },
        hapus: function (t) {
          var s = petaSlot[idDari(t)];
          tandaiMenghapus([s.id], true);
          var pr = Toast.proses('Menghapus slot ' + s.jam + '…');
          T('jadwal.hapus', { id: s.id }, { sesudah: self.muat(ctx.q) }).then(function (r) {
            delete pil.ids[s.id]; baru();
            pr.selesai(r.pesan, 'sukses', { aksi: { label: 'Urungkan', fn: function () {
              var p2 = Toast.proses('Memulihkan slot ' + s.jam + '…');
              T('jadwal.pulihkan', { id: s.id }, { sesudah: self.muat(ctx.q) }).then(function (r2) { baru(); p2.selesai(r2.pesan, 'sukses'); }, function (er) { p2.gagal(er); });
            } } });
          }, function (er) { tandaiMenghapus([s.id], false); pr.gagal(er); });
        },
        pulihkan: function (t) {
          var id = idDari(t), pr = Toast.proses('Memulihkan slot…');
          T('jadwal.pulihkan', { id: id }, { sesudah: self.muat(ctx.q) }).then(function (r) { baru(); pr.selesai(r.pesan, 'sukses'); }, function (er) { pr.gagal(er); });
        },
        kosongkan: function () {
          Modal.konfirmasi({ judul: 'Kosongkan jadwal?', bahaya: true, ok: 'Kosongkan', pesan: 'Semua <b>' + slot.length + ' slot</b> pada ' + esc(fmtTgl(tgl, 'panjang')) + ' akan dihapus. Anda bisa mengurungkannya dari notifikasi setelah ini.' })
            .then(function (ya) {
              if (!ya) return;
              tandaiMenghapus(urutId, true);
              var pr = Toast.proses('Mengosongkan ' + slot.length + ' slot…');
              T('jadwal.kosongkan', { tanggal: tgl }, { sesudah: self.muat(ctx.q) }).then(function (r) {
                pil.ids = {}; baru(); pr.selesai(r.pesan, 'sukses', { aksi: { label: 'Urungkan', fn: function () { urungkanBatch(r.batchId); } } });
              }, function (er) { tandaiMenghapus(urutId, false); pr.gagal(er); });
            });
        }
      });
      /* Tombol ‹ › hari: tanggal tetangga (±2 hari) diambil saat browser senggang, 1 batch, hanya yang belum ada di cache. */
      Data.prefetch([-1, 1, -2, 2].map(function (n) { return ['jadwal.hari', { tanggal: tambahHari(tgl, n) }]; }));
      if (tgl === hari) { var tk = setInterval(function () { if (document.visibilityState === 'visible' && !Modal.terbuka && !pil.aktif) Router.tampilkan({ diam: true }); }, 60000); ctx.bersih(function () { clearInterval(tk); }); }
    });
  }
});

function panelSlot(tgl, audio, s, muatHal) {
  var valid = audio.filter(function (a) { return audioBerlaku(a, tgl) || (s && a.id === s.audioId); });
  var opsi = ['Aturan Toko', 'Promo', 'Info'].map(function (k) {
    var g = valid.filter(function (a) { return a.kategori === k; }); if (!g.length) return '';
    return '<optgroup label="' + k + '">' + g.map(function (a) { return '<option value="' + esc(a.id) + '"' + (s && s.audioId === a.id ? ' selected' : '') + '>' + esc(a.judul) + ' (' + fmtDurasi(a.durasi) + ')</option>'; }).join('') + '</optgroup>';
  }).join('');
  var m = Modal.buka({ panel: true, judul: s ? 'Edit Slot ' + s.jam : 'Tambah Slot',
    isi: '<div class="muted">' + esc(fmtTgl(tgl, 'panjang')) + '</div><form class="form" novalidate>' +
      '<div class="field"><label for="f-jam">Jam <span class="wajib">*</span></label><input class="input tab-num" type="time" id="f-jam" name="jam" value="' + esc(s ? s.jam : '') + '" required><div class="pesan-galat" data-galat="jam"></div></div>' +
      '<div class="field"><label for="f-audio">Audio <span class="wajib">*</span></label>' + (valid.length ? '<select class="select" id="f-audio" name="audioId"><option value="">Pilih audio…</option>' + opsi + '</select>' : '<div class="banner kuning">' + ikon('triangle-alert') + '<span>Belum ada audio aktif untuk tanggal ini. <a href="#/audio">Unggah audio</a> dulu.</span></div>') + '<div class="pesan-galat" data-galat="audioId"></div></div>' +
      '<div class="field"><label for="f-cat">Catatan <span class="muted">(opsional)</span></label><input class="input" id="f-cat" name="catatan" maxlength="200" value="' + esc(s ? s.catatan : '') + '"></div>' +
      (s && s.sumber !== 'Manual' ? '<div class="bantuan">Slot ini berasal dari ' + esc(s.sumber.toLowerCase()) + '. Setelah diedit, sumbernya menjadi Manual sehingga aman dari generator mode "Pertahankan".</div>' : '') + '</form>',
    kaki: '<button class="btn" type="button" data-tutup>Batal</button><button class="btn primer" type="button" data-simpan>Simpan Slot</button>' });
  m.$('form').addEventListener('submit', function (e) { e.preventDefault(); m.$('[data-simpan]').click(); });
  m.$('[data-simpan]').onclick = function () {
    var v = nilaiForm(m.$('form')), f = {};
    if (!/^\d{2}:\d{2}$/.test(v.jam || '')) f.jam = 'Isi jam (HH:mm).';
    if (!v.audioId) f.audioId = 'Pilih audio.';
    if (Object.keys(f).length) return galatForm(m.el, { fields: f });
    var btn = this; sibuk(btn, true);
    T('jadwal.simpan', { tanggal: tgl, jam: v.jam.slice(0, 5), audioId: v.audioId, catatan: v.catatan, idLama: s ? s.id : '' }, { sesudah: muatHal })
      .then(function (r) { m.tutup(); Toast.tampil(r.pesan, 'sukses'); Router.muatUlang(); }, function (er) { sibuk(btn, false); if (!galatForm(m.el, er)) Toast.galat(er); });
  };
}

/* ====================== GENERATOR ROTASI ====================== */
Router.daftar('rotasi', {
  judul: 'Generator Rotasi', peran: ADMIN, kerangka: 'tabel', tanpaSegarDiam: true,
  /* jadwal.hari tanggal awal ikut diambil (1 batch yang sama) agar pratinjau pertama langsung dihitung di browser. */
  muat: function (q) { return [['audio.list', {}], ['template.list', {}], ['jadwal.hari', { tanggal: (q && q.dari) || (HST.rotasi && HST.rotasi.dari) || tambahHari(Waktu.hariIni(), 1) }]]; },
  render: function (ctx) {
    var setel = Sesi.setelan(), awal = ctx.q.dari || tambahHari(Waktu.hariIni(), 1);
    var st = HST.rotasi, baru = !st || (ctx.navigasi && !!(ctx.q.dari || ctx.q.template));
    if (baru) st = HST.rotasi = { template: '', dari: awal, sampai: awal, jamMulai: setel.Jam_Buka || '08:00', jamSelesai: setel.Jam_Tutup || '21:00', interval: 5, urutan: [], mode: 'pertahankan', lihat: '' };
    var tglAwal = POLA_TGL.test(st.lihat || '') ? st.lihat : POLA_TGL.test(st.dari) ? st.dari : awal;
    return Promise.all([Q('audio.list', {}), Q('template.list', {}), Q('jadwal.hari', { tanggal: tglAwal }).catch(function () { return null; })]).then(function (h) {
      if (ctx.basi()) return;
      var audio = h[0], templat = h[1], peta = {}; audio.forEach(function (a) { peta[a.id] = a; });
      var pakaiTemplat = function (id) {
        var t = templat.filter(function (x) { return x.id === id; })[0]; if (!t) return;
        st.template = id; st.jamMulai = t.jamMulai; st.jamSelesai = t.jamSelesai; st.interval = t.interval; st.urutan = t.urutan.filter(function (x) { return peta[x]; });
      };
      if (baru && ctx.q.template) pakaiTemplat(ctx.q.template);
      ctx.el.innerHTML = '<div class="dua-kolom"><section class="kartu pad"><form class="form" novalidate data-form>' +
        '<div class="field"><label for="g-tpl">Gunakan template</label><select class="select" id="g-tpl" data-tpl><option value="">— Tanpa template —</option>' +
        templat.map(function (t) { return '<option value="' + esc(t.id) + '"' + (st.template === t.id ? ' selected' : '') + '>' + esc(t.nama) + '</option>'; }).join('') + '</select></div>' +
        '<div class="baris-2"><div class="field"><label for="g-dari">Dari tanggal</label><input class="input" type="date" id="g-dari" name="dari" value="' + st.dari + '"></div>' +
        '<div class="field"><label for="g-sampai">Sampai tanggal</label><input class="input" type="date" id="g-sampai" name="sampai" value="' + st.sampai + '"><div class="pesan-galat" data-galat="sampai"></div></div></div>' +
        '<div class="baris-2"><div class="field"><label for="g-mulai">Jam mulai</label><input class="input tab-num" type="time" id="g-mulai" name="jamMulai" value="' + st.jamMulai + '"></div>' +
        '<div class="field"><label for="g-selesai">Jam selesai</label><input class="input tab-num" type="time" id="g-selesai" name="jamSelesai" value="' + st.jamSelesai + '"><div class="pesan-galat" data-galat="jamSelesai"></div></div></div>' +
        '<div class="field"><span class="label">Interval pemutaran</span><div class="stepper"><button type="button" data-step="-1" aria-label="Kurangi">' + ikon('minus') + '</button>' +
        '<input type="number" min="1" max="720" name="interval" value="' + st.interval + '" aria-label="Interval menit"><button type="button" data-step="1" aria-label="Tambah">' + ikon('plus') + '</button></div><div class="bantuan" style="text-align:center">menit antar pengumuman</div></div>' +
        '<div class="field"><div class="kepala-kartu"><span class="label">Urutan audio rotasi</span><span class="muted kecil" data-jml></span></div><div class="daftar" style="gap:8px" data-urutan></div>' +
        '<button class="tambah-garis" type="button" data-tambah>' + ikon('plus') + 'Tambah audio</button><div class="pesan-galat" data-galat="urutan"></div></div>' +
        '<div class="field" style="border-top:1px solid var(--garis);padding-top:18px"><span class="label">Jika slot sudah terisi</span>' +
        [['pertahankan', 'Pertahankan yang sudah ada', 'Slot terisi dilewati — editan manual aman.', '<span class="pill teal-isi">Direkomendasikan</span>'],
          ['rotasi', 'Timpa hanya slot Rotasi', 'Slot hasil rotasi sebelumnya diganti; slot manual & salinan tetap.', ''],
          ['semua', 'Timpa semua', 'Semua slot di jam yang sama diganti (bisa dibatalkan per batch).', '']].map(function (r) {
          return '<label class="radio-kartu' + (r[0] === 'semua' ? ' bahaya' : '') + '"><input type="radio" name="mode" value="' + r[0] + '"' + (st.mode === r[0] ? ' checked' : '') + '><div><div class="judul-r">' + r[1] + ' ' + r[3] + '</div><div class="sub">' + r[2] + '</div></div></label>';
        }).join('') + '</div></form></section>' +
        '<section class="kartu" style="overflow:hidden"><div class="pratinjau-kepala"><h3>Pratinjau Jadwal</h3><div class="muted" data-pv-sub></div><div class="alat" data-pv-ringkas></div></div><div class="pratinjau-list" data-pv></div></section></div>' +
        '<div class="kaki-aksi"><button class="btn" type="button" data-aksi="templat">' + ikon('list-music') + 'Simpan sebagai Template</button><button class="btn primer" type="button" data-aksi="simpan">' + ikon('check') + 'Simpan Jadwal</button></div>';
      var form = $('[data-form]', ctx.el);
      var gambarUrutan = function () {
        $('[data-jml]', ctx.el).textContent = st.urutan.length + ' item';
        $('[data-urutan]', ctx.el).innerHTML = st.urutan.length ? st.urutan.map(function (id, i) {
          var a = peta[id] || { judul: id };
          return '<div class="urutan-item" draggable="true" data-i="' + i + '"><span class="grip" aria-hidden="true">' + ikon('grip-vertical') + '</span><span class="titik ' + kelasKategori(a.kategori) + '"></span>' +
            '<span class="t">' + esc(a.judul) + (audioBerlaku(a, st.dari) ? '' : ' <span class="tanda merah kecil">(tidak berlaku)</span>') + '</span>' +
            '<button class="btn ikon-saja" type="button" data-naik="' + i + '" aria-label="Naikkan"' + (i ? '' : ' disabled') + '>' + ikon('arrow-up', 'kecil') + '</button>' +
            '<button class="btn ikon-saja" type="button" data-hapus="' + i + '" aria-label="Hapus dari urutan">' + ikon('x') + '</button></div>';
        }).join('') : '<div class="muted kecil" style="padding:6px 2px">Belum ada audio. Tambahkan minimal satu; audio diputar bergiliran sesuai urutan.</div>';
      };
      var payload = function () {
        return { dari: st.dari, sampai: st.sampai, jamMulai: st.jamMulai, jamSelesai: st.jamSelesai, interval: Number(st.interval), urutan: st.urutan.slice(), mode: st.mode, lihat: st.lihat || st.dari };
      };
      var seqPv = 0;
      var hitungPratinjau = function () {
        var my = ++seqPv, pv = $('[data-pv]', ctx.el), sub = $('[data-pv-sub]', ctx.el), rk = $('[data-pv-ringkas]', ctx.el);
        galatForm(ctx.el, {});
        if (!st.urutan.length) { sub.textContent = ''; rk.innerHTML = ''; pv.innerHTML = kosong('daftar', 'Pratinjau muncul di sini', 'Tambahkan audio ke urutan rotasi di sebelah kiri.'); return; }
        var o = normalRotasiKlien(st);
        if (o.galat) {                                             // validasi di browser: pesan langsung, tanpa server
          pv.style.opacity = ''; sub.textContent = ''; rk.innerHTML = '';
          if (!galatForm(ctx.el, o.galat)) pv.innerHTML = '<div class="banner merah" style="margin:16px">' + ikon('circle-alert') + '<span>' + esc(o.galat.message) + '</span></div>';
          else pv.innerHTML = '';
          return;
        }
        /* Jadwal yang sudah ada per tanggal: dari cache (0 panggilan). Tanggal yang belum pernah dibuka diambil sekali
         * (semua tanggal yang kurang tergabung dalam 1 batch), setelah itu setiap perubahan dihitung di browser. */
        var kurang = o.tanggal.filter(function (t) { var e = Data.c[Data.kunci('jadwal.hari', { tanggal: t })]; return !e || e.tulis; });
        if (kurang.length) pv.style.opacity = '.55';
        Promise.all(o.tanggal.map(function (t) { return Q('jadwal.hari', { tanggal: t }); })).then(function (hs) {
          if (my !== seqPv || ctx.basi()) return;
          var perTgl = {}; hs.forEach(function (d, i) { perTgl[o.tanggal[i]] = d; });
          return pratinjauRotasiKlien(o, peta, perTgl, st.lihat || st.dari);
        }).then(function (r) {
          if (!r || my !== seqPv || ctx.basi()) return;
          pv.style.opacity = '';
          sub.textContent = 'Menampilkan urutan slot untuk ' + fmtTgl(r.lihat);
          rk.innerHTML = '<span class="pill teal" style="height:32px;padding:0 14px">' + ikon('calendar-days', 'kecil') + r.dibuat + ' slot akan dibuat, ' + r.dilewati + ' dilewati' + (r.jumlahHari > 1 ? ' · ' + r.jumlahHari + ' hari' : '') + '</span>' +
            (r.total.timpa ? '<span class="pill k-promo" style="height:32px">' + r.total.timpa + ' menimpa</span>' : '') +
            (r.jumlahHari > 1 ? '<select class="select" style="width:auto;height:34px" data-lihat aria-label="Lihat tanggal">' + r.perHari.map(function (d) {
              return '<option value="' + d.tanggal + '"' + (d.tanggal === r.lihat ? ' selected' : '') + '>' + fmtTgl(d.tanggal, 'hari') + ' · ' + (d.baru + d.timpa) + ' slot' + (d.tanpaAudio ? ' (tanpa audio)' : '') + '</option>';
            }).join('') + '</select>' : '');
          pv.innerHTML = r.slot.map(function (s) {
            var l = s.status === 'lewati';
            return '<div class="pv-slot ' + s.status + '"><span class="waktu">' + s.jam + '</span><span class="t">' + esc(l ? (s.judulLama || s.alasan) : s.judul) + '</span>' +
              (l ? '<span class="pill garis">' + (s.alasan ? 'Tanpa audio' : 'Sudah terisi') + '</span>' : (s.status === 'timpa' ? '<span class="pill k-promo">Menimpa</span>' : '') + pillKategori(s.kategori)) + '</div>';
          }).join('');
          var sel = $('[data-lihat]', rk); if (sel) sel.onchange = function () { st.lihat = sel.value; pratinjau(); };
        }, function (er) {
          if (my !== seqPv || ctx.basi()) return;
          pv.style.opacity = ''; sub.textContent = ''; rk.innerHTML = '';
          if (!galatForm(ctx.el, er)) pv.innerHTML = '<div class="banner merah" style="margin:16px">' + ikon('circle-alert') + '<span>' + esc(er.message) + '</span></div>';
          else pv.innerHTML = '';
        });
      };
      var pratinjau = debounce(hitungPratinjau, 40);   // dihitung di browser: cukup gabungkan ketikan yang beruntun
      gambarUrutan(); hitungPratinjau();
      form.addEventListener('input', function (e) {
        var n = e.target.name; if (!n) return;
        st[n] = e.target.type === 'number' ? e.target.value : e.target.value;
        if (n === 'dari') { if (!st.sampai || st.sampai < st.dari) { st.sampai = st.dari; form.sampai.value = st.dari; } st.lihat = ''; gambarUrutan(); }
        if (n === 'sampai') st.lihat = '';
        pratinjau();
      });
      form.addEventListener('change', function (e) { if (e.target.name === 'mode') { st.mode = e.target.value; pratinjau(); } });
      $('[data-tpl]', ctx.el).onchange = function () {
        if (!this.value) { st.template = ''; return; }
        pakaiTemplat(this.value); form.jamMulai.value = st.jamMulai; form.jamSelesai.value = st.jamSelesai; form.interval.value = st.interval; gambarUrutan(); pratinjau();
      };
      $$('[data-step]', ctx.el).forEach(function (b) {
        b.onclick = function () { var v = Math.max(1, Math.min(720, (Number(form.interval.value) || 5) + Number(b.getAttribute('data-step')))); form.interval.value = v; st.interval = v; pratinjau(); };
      });
      var ur = $('[data-urutan]', ctx.el), seret = null;
      ur.addEventListener('click', function (e) {
        var hp = e.target.closest('[data-hapus]'), nk = e.target.closest('[data-naik]');
        if (hp) { st.urutan.splice(+hp.getAttribute('data-hapus'), 1); gambarUrutan(); pratinjau(); }
        if (nk) { var i = +nk.getAttribute('data-naik'); var x = st.urutan.splice(i, 1)[0]; st.urutan.splice(i - 1, 0, x); gambarUrutan(); pratinjau(); }
      });
      ur.addEventListener('dragstart', function (e) { var it = e.target.closest('.urutan-item'); if (!it) return; seret = +it.getAttribute('data-i'); it.classList.add('seret'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', String(seret)); } catch (x) { } });
      ur.addEventListener('dragover', function (e) { var it = e.target.closest('.urutan-item'); if (seret === null || !it) return; e.preventDefault(); $$('.target', ur).forEach(function (x) { x.classList.remove('target'); }); it.classList.add('target'); });
      ur.addEventListener('drop', function (e) {
        var it = e.target.closest('.urutan-item'); if (seret === null || !it) return; e.preventDefault();
        var ke = +it.getAttribute('data-i'), x = st.urutan.splice(seret, 1)[0]; st.urutan.splice(ke, 0, x); seret = null; gambarUrutan(); pratinjau();
      });
      ur.addEventListener('dragend', function () { seret = null; $$('.seret,.target', ur).forEach(function (x) { x.classList.remove('seret', 'target'); }); });
      $('[data-tambah]', ctx.el).onclick = function () {
        var aktif = audio.filter(function (a) { return a.status === 'Aktif'; });
        var m = Modal.buka({ judul: 'Tambah audio ke rotasi', isi: aktif.length ? '<div class="daftar" style="gap:8px">' + aktif.map(function (a) {
          return '<button type="button" class="urutan-item" style="cursor:pointer;text-align:left;width:100%" data-pilih="' + esc(a.id) + '"><span class="titik ' + kelasKategori(a.kategori) + '"></span><span class="t">' + esc(a.judul) + '</span><span class="muted kecil tab-num">' + fmtDurasi(a.durasi) + '</span>' + ikon('plus', 'kecil') + '</button>';
        }).join('') + '</div><div class="bantuan">Klik beberapa audio sekaligus; urutannya bisa diubah setelahnya.</div>' : kosong('speaker', 'Belum ada audio aktif', '', '<a class="btn primer" href="#/audio">Ke Pustaka Audio</a>'),
          kaki: '<button class="btn primer" type="button" data-tutup>Selesai</button>' });
        m.el.addEventListener('click', function (e) {
          var b = e.target.closest('[data-pilih]'); if (!b) return;
          st.urutan.push(b.getAttribute('data-pilih')); gambarUrutan(); pratinjau();
          b.style.background = 'var(--primer-tint)'; b.style.borderColor = 'var(--primer)';
        });
      };
      ctx.aksi({
        simpan: function (t) {
          var jalan = function () {
            sibuk(t, true);
            T('rotasi.simpan', payload(), { sesudah: Halaman.jadwal.muat({ tanggal: st.dari }) }).then(function (r) {
              sibuk(t, false);
              var dari = st.dari; HST.rotasi = null;
              Router.pergi('jadwal', { tanggal: dari });
              Toast.tampil(r.pesan, 'sukses', { aksi: { label: 'Batalkan batch ini', fn: function () { urungkanBatch(r.batchId); } } });
            }, function (er) { sibuk(t, false); if (!galatForm(ctx.el, er)) Toast.galat(er); });
          };
          if (st.mode !== 'semua') return jalan();
          Modal.konfirmasi({ judul: 'Timpa semua slot?', bahaya: true, ok: 'Timpa semua', pesan: 'Slot manual dan salinan di jam yang sama juga akan diganti. Anda tetap bisa membatalkan batch ini setelahnya.' })
            .then(function (ya) { if (ya) jalan(); });
        },
        templat: function () { modalTemplat(st, templat); }
      });
    });
  }
});

function modalTemplat(st, templat) {
  var ada = st.template ? templat.filter(function (t) { return t.id === st.template; })[0] : null;
  var hariT = ada ? ada.hari : HARI_PENDEK.slice(1, 7).concat(['Min']);
  var m = Modal.buka({ judul: ada ? 'Perbarui Template' : 'Simpan sebagai Template',
    isi: '<form class="form" novalidate><div class="field"><label for="t-nama">Nama template <span class="wajib">*</span></label><input class="input" id="t-nama" name="nama" maxlength="80" value="' + esc(ada ? ada.nama : '') + '" placeholder="mis. Rotasi Hari Kerja"><div class="pesan-galat" data-galat="nama"></div></div>' +
      '<div class="field"><span class="label">Berlaku pada hari</span><div class="hari-pilih">' + ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map(function (h) {
        return '<label><input type="checkbox" name="hari" data-multi="1" value="' + h + '"' + (hariT.indexOf(h) >= 0 ? ' checked' : '') + '><span>' + h + '</span></label>'; }).join('') + '</div></div>' +
      '<label class="radio-kartu" style="align-items:center"><span class="sakelar"><input type="checkbox" name="otomatis"' + (ada && ada.otomatis ? ' checked' : '') + '><span></span></span><div><div class="judul-r">Otomatis harian</div><div class="sub">Tiap malam (±23:00) jadwal besok dibuat dari template ini bila besok masih kosong.</div></div></label>' +
      '<div class="bantuan tab-num">' + esc(st.jamMulai + '–' + st.jamSelesai + ' · tiap ' + st.interval + ' menit · ' + st.urutan.length + ' audio') + '</div>' +
      (ada ? '<label class="radio-kartu"><input type="checkbox" name="baru"><div><div class="judul-r">Simpan sebagai template baru</div><div class="sub">Jangan timpa "' + esc(ada.nama) + '".</div></div></label>' : '') + '</form>',
    kaki: '<button class="btn" type="button" data-tutup>Batal</button><button class="btn primer" type="button" data-simpan>Simpan Template</button>' });
  m.$('[data-simpan]').onclick = function () {
    var v = nilaiForm(m.$('form')), btn = this; sibuk(btn, true);
    T('template.simpan', { id: ada && !v.baru ? ada.id : '', nama: v.nama, jamMulai: st.jamMulai, jamSelesai: st.jamSelesai, interval: Number(st.interval), urutan: st.urutan, hari: v.hari || [], otomatis: !!v.otomatis },
      { sesudah: Halaman.pengaturan.muat() })
      .then(function (r) { m.tutup(); st.template = r.id; Toast.tampil(r.pesan, 'sukses'); Router.muatUlang(); }, function (er) { sibuk(btn, false); if (!galatForm(m.el, er)) Toast.galat(er); });
  };
}

/* ====================== SALIN JADWAL ====================== */
function daftarTanggalTujuan(st) {
  if (st.jenis === 'satu') return st.satu ? [st.satu] : [];
  var out = [], n = selisihHari(st.dari, st.sampai);
  if (!st.dari || !st.sampai || n < 0) return [];
  for (var i = 0; i <= Math.min(n, 120); i++) { var t = tambahHari(st.dari, i); if (st.jenis === 'rentang' || st.hari.indexOf(HARI_PENDEK[partTgl(t).hari]) >= 0) out.push(t); }
  return out;
}
Router.daftar('salin', {
  judul: 'Salin Jadwal', peran: ADMIN, kerangka: 'tabel', tanpaSegarDiam: true,
  muat: function (q) { return [['jadwal.hari', { tanggal: q.sumber || (HST.salin && HST.salin.sumber) || Waktu.hariIni() }]]; },
  render: function (ctx) {
    var hari = Waktu.hariIni(), besok = tambahHari(hari, 1);
    var st = HST.salin;
    if (!st || (ctx.navigasi && (ctx.q.sumber || ctx.q.tujuan))) {
      st = HST.salin = { sumber: ctx.q.sumber || hari, jenis: ctx.q.tujuan ? 'satu' : 'rentang', satu: ctx.q.tujuan || besok, dari: besok, sampai: tambahHari(besok, 6), hari: ['Sen'], mode: 'kosong', hasil: null };
      if (ctx.q.tujuan && st.sumber === ctx.q.tujuan) st.sumber = tambahHari(ctx.q.tujuan, -1);
    }
    return Q('jadwal.hari', { tanggal: st.sumber }).then(function (src) {
      if (ctx.basi()) return;
      var tujuan = daftarTanggalTujuan(st).filter(function (t) { return t !== st.sumber; });
      ctx.el.innerHTML = '<div class="salin"><section class="kartu pad"><div class="langkah"><span class="no">1</span><div class="isi-l"><h3>Tanggal Sumber</h3>' +
        '<div class="alat"><input class="input" type="date" style="flex:1;max-width:360px" value="' + st.sumber + '" data-sumber aria-label="Tanggal sumber">' +
        '<span class="pill ' + (src.slot.length ? 'teal' : 'garis') + '" style="height:32px;padding:0 14px"><span class="titik ' + (src.slot.length ? 'hijau' : '') + '" style="width:6px;height:6px"></span>' + src.slot.length + ' slot aktif</span>' +
        '<span class="muted kecil">' + esc(fmtTgl(st.sumber, 'panjang')) + '</span></div></div></div>' +
        '<div class="langkah"><span class="no">2</span><div class="isi-l"><h3>Tanggal Tujuan</h3><div class="seg">' +
        [['satu', 'Satu tanggal'], ['rentang', 'Rentang tanggal (maks. 31 hari)'], ['hari', 'Hari tertentu']].map(function (j) { return '<button type="button" data-jenis="' + j[0] + '" class="' + (st.jenis === j[0] ? 'on' : '') + '">' + j[1] + '</button>'; }).join('') + '</div>' +
        (st.jenis === 'satu' ? '<div class="field"><label for="s-satu">Tanggal</label><input class="input" type="date" id="s-satu" data-st="satu" value="' + st.satu + '"></div>'
          : '<div class="baris-2"><div class="field"><label for="s-dari">Dari tanggal</label><input class="input" type="date" id="s-dari" data-st="dari" value="' + st.dari + '"></div><div class="field"><label for="s-sampai">Sampai tanggal</label><input class="input" type="date" id="s-sampai" data-st="sampai" value="' + st.sampai + '"></div></div>') +
        (st.jenis === 'hari' ? '<div class="field"><span class="label">Setiap hari</span><div class="hari-pilih">' + ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map(function (h) { return '<label><input type="checkbox" data-hari value="' + h + '"' + (st.hari.indexOf(h) >= 0 ? ' checked' : '') + '><span>' + h + '</span></label>'; }).join('') + '</div></div>' : '') +
        '<div class="' + (tujuan.length > 31 ? 'banner merah' : tujuan.length ? 'bantuan' : 'banner kuning') + '">' + (tujuan.length > 31 ? ikon('circle-alert') + '<span>' + tujuan.length + ' tanggal — maksimal 31 sekali salin.</span>' : tujuan.length ? '<b>' + tujuan.length + ' tanggal tujuan:</b> ' + esc(tujuan.slice(0, 8).map(function (t) { return fmtTgl(t, 'hari'); }).join(', ') + (tujuan.length > 8 ? ', …' : '')) : ikon('triangle-alert') + '<span>Belum ada tanggal tujuan yang cocok (tanggal sumber tidak ikut disalin).</span>') + '</div></div></div>' +
        '<div class="langkah"><span class="no">3</span><div class="isi-l"><h3>Mode Penanganan</h3>' +
        '<label class="radio-kartu"><input type="radio" name="mode" value="kosong"' + (st.mode === 'kosong' ? ' checked' : '') + '><div><div class="judul-r">Isi slot kosong saja</div><div class="sub">Slot yang sudah terisi tidak akan ditimpa.</div></div></label>' +
        '<label class="radio-kartu bahaya"><input type="radio" name="mode" value="ganti"' + (st.mode === 'ganti' ? ' checked' : '') + '><div><div class="judul-r">Ganti seluruh jadwal</div><div class="sub">Menghapus semua slot yang ada di tanggal tujuan, lalu menyalin.</div></div></label>' +
        '<button class="btn primer penuh" style="height:48px;margin-top:6px" type="button" data-aksi="salin"' + (!src.slot.length || !tujuan.length || tujuan.length > 31 ? ' disabled' : '') + '>' + ikon('copy') + 'Salin Jadwal</button>' +
        (!src.slot.length ? '<div class="bantuan">Tanggal sumber belum punya slot aktif. Pilih tanggal lain.</div>' : '') + '</div></div></section>' +
        (st.hasil ? '<div class="hasil-ok"><span class="bulat">' + ikon('circle-check') + '</span><div style="flex:1"><b style="font-weight:500">' + esc(st.hasil.pesan) + '</b></div>' +
          '<a class="btn kecil" href="#/jadwal?tanggal=' + st.hasil.tanggal[0] + '">Lihat</a><button class="btn hantu merah kecil" type="button" data-aksi="urung">' + ikon('rotate-ccw', 'kecil') + 'Batalkan</button></div>' : '') + '</div>';
      var gambar = function () { st.hasil = null; Router.tampilkan({ diam: true }); };
      $('[data-sumber]', ctx.el).onchange = function () { if (this.value) { st.sumber = this.value; gambar(); } };
      $$('[data-jenis]', ctx.el).forEach(function (b) { b.onclick = function () { st.jenis = b.getAttribute('data-jenis'); gambar(); }; });
      $$('[data-st]', ctx.el).forEach(function (i) { i.onchange = function () { st[i.getAttribute('data-st')] = i.value; if (st.sampai < st.dari) st.sampai = st.dari; gambar(); }; });
      $$('[data-hari]', ctx.el).forEach(function (i) { i.onchange = function () { st.hari = $$('[data-hari]:checked', ctx.el).map(function (x) { return x.value; }); gambar(); }; });
      $$('[name=mode]', ctx.el).forEach(function (i) { i.onchange = function () { st.mode = i.value; }; });
      ctx.aksi({
        salin: function (t) {
          var jalan = function () {
            sibuk(t, true, 'Menyalin…');
            T('jadwal.salin', { sumber: st.sumber, tujuan: tujuan, mode: st.mode }, { sesudah: [['jadwal.hari', { tanggal: st.sumber }], ['audio.list', {}], ['jadwal.hari', { tanggal: tujuan[0] }]] })
              .then(function (r) { st.hasil = r; Router.tampilkan({ diam: true }); Toast.tampil(r.pesan, 'sukses'); }, function (er) { sibuk(t, false); Toast.galat(er); });
          };
          if (st.mode !== 'ganti') return jalan();
          Modal.konfirmasi({ judul: 'Ganti seluruh jadwal?', bahaya: true, ok: 'Ganti jadwal', pesan: 'Semua slot di <b>' + tujuan.length + ' tanggal tujuan</b> akan diganti dengan salinan dari ' + esc(fmtTgl(st.sumber, 'hari')) + '. Anda bisa membatalkannya setelah ini.' })
            .then(function (ya) { if (ya) jalan(); });
        },
        urung: function () { var b = st.hasil.batchId; urungkanBatch(b, function () { st.hasil = null; Router.tampilkan({ diam: true }); }); }
      });
    });
  }
});

/* ====================== LOG PEMUTARAN ====================== */
Router.daftar('log', {
  judul: 'Log Pemutaran', peran: ADMIN, kerangka: 'tabel',
  muat: function (q) { return [['log.list', { tanggal: q.tanggal || Waktu.hariIni(), hasil: q.hasil || '', hal: Number(q.hal) || 1 }]]; },
  render: function (ctx) {
    var p = this.muat(ctx.q)[0][1];
    return Q('log.list', p, { ttl: 15000 }).then(function (d) {
      if (ctx.basi()) return;
      var pill = function (h) { return '<span class="pill h-' + h.toLowerCase() + '">' + h + '</span>'; };
      var hal = [];
      for (var i = 1; i <= d.halaman; i++) if (i === 1 || i === d.halaman || Math.abs(i - d.hal) <= 2) hal.push(i); else if (hal[hal.length - 1] !== '…') hal.push('…');
      ctx.el.innerHTML = '<div class="alat"><div class="input-ikon" style="flex:0 1 300px">' + ikon('calendar') + '<input class="input" type="date" value="' + d.tanggal + '" data-tgl aria-label="Tanggal"></div>' +
        '<select class="select" style="width:auto;min-width:170px" data-hasil aria-label="Filter hasil"><option value="">Semua Hasil</option>' + ['Terputar', 'Dilewati', 'Gagal'].map(function (h) { return '<option' + (d.hasil === h ? ' selected' : '') + '>' + h + '</option>'; }).join('') + '</select>' +
        '<span class="muted kecil">Terputar ' + d.ringkas.Terputar + ' · Dilewati ' + d.ringkas.Dilewati + ' · Gagal ' + d.ringkas.Gagal + '</span>' +
        '<button class="btn dorong" type="button" data-aksi="segar">' + ikon('refresh-cw') + 'Segarkan</button></div>' +
        '<section class="kartu" style="overflow:hidden">' + (d.baris.length ? '<div class="tabel-wrap"><table class="tabel"><thead><tr><th>Waktu</th><th>Jam Slot</th><th>Judul Audio</th><th>Versi</th><th>Hasil</th></tr></thead><tbody>' +
          d.baris.map(function (b) {
            return '<tr><td class="num">' + esc(String(b.waktu).slice(11, 19) || b.waktu) + '</td><td class="num muted">' + esc(b.jam) + '</td><td>' + esc(b.judul) + (b.ket ? '<div class="muted kecil">' + esc(b.ket) + '</div>' : '') + '</td><td class="muted">' + (b.versi ? 'v' + esc(b.versi) : '—') + '</td><td>' + pill(b.hasil) + '</td></tr>';
          }).join('') + '</tbody></table></div>' +
          '<div class="paginasi"><span class="muted kecil">' + d.total + ' baris · 50 per halaman</span><div class="hal"><button type="button" data-hal="' + (d.hal - 1) + '"' + (d.hal <= 1 ? ' disabled' : '') + ' aria-label="Sebelumnya">' + ikon('chevron-left') + '</button>' +
          hal.map(function (n) { return n === '…' ? '<span class="muted">…</span>' : '<button type="button" data-hal="' + n + '" class="' + (n === d.hal ? 'on' : '') + '">' + n + '</button>'; }).join('') +
          '<button type="button" data-hal="' + (d.hal + 1) + '"' + (d.hal >= d.halaman ? ' disabled' : '') + ' aria-label="Berikutnya">' + ikon('chevron-right') + '</button></div></div>'
          : kosong('daftar', 'Belum ada riwayat pemutaran pada tanggal ini', 'Log dikirim player setiap sinkronisasi (±5 menit).')) + '</section>';
      var pergi = function (o) { Router.pergi('log', Object.assign({ tanggal: d.tanggal, hasil: d.hasil, hal: 1 }, o)); };
      $('[data-tgl]', ctx.el).onchange = function () { if (this.value) pergi({ tanggal: this.value }); };
      $('[data-hasil]', ctx.el).onchange = function () { pergi({ hasil: this.value }); };
      ctx.el.addEventListener('click', function (e) { var b = e.target.closest('[data-hal]'); if (b && !b.disabled) pergi({ hal: +b.getAttribute('data-hal') }); });
      if (d.hal < d.halaman) Data.prefetch([['log.list', { tanggal: d.tanggal, hasil: d.hasil, hal: d.hal + 1 }]]);   // halaman berikutnya siap
      ctx.aksi({ segar: function (t) { sibuk(t, true, 'Memuat…'); Q('log.list', p, { paksa: true }).then(function () { Router.tampilkan({ diam: true }); }, function (er) { sibuk(t, false); Toast.galat(er); }); } });
    });
  }
});

/* ====================== PENGGUNA & PENGATURAN ====================== */
Router.daftar('pengaturan', {
  judul: 'Pengguna & Pengaturan', peran: ADMIN, kerangka: 'tabel', tanpaSegarDiam: true,
  muat: function () { return [['pengguna.list', {}], ['setelan.ambil', {}], ['template.list', {}], ['audio.list', {}]]; },
  render: function (ctx) {
    var st = HST.pengaturan = HST.pengaturan || { tab: 'pengguna' };
    if (ctx.navigasi && ctx.q.tab) st.tab = ctx.q.tab;
    var self = this;
    return Promise.all(this.muat().map(function (x) { return Q(x[0], x[1]); })).then(function (h) {
      if (ctx.basi()) return;
      var users = h[0], setel = h[1], templat = h[2], audio = h[3], peta = {}; audio.forEach(function (a) { peta[a.id] = a; });
      var tabs = [['pengguna', 'Pengguna'], ['jam', 'Jam Operasional'], ['template', 'Template Rotasi'], ['akun', 'Akun Saya']];
      var isi = '';
      if (st.tab === 'pengguna') {
        isi = '<div class="kepala-kartu"><h2>Daftar Pengguna</h2><button class="btn primer" type="button" data-aksi="tambah">' + ikon('user-plus') + 'Tambah Pengguna</button></div>' +
          '<section class="kartu" style="overflow:hidden"><div class="tabel-wrap"><table class="tabel"><thead><tr><th>Nama</th><th>Username</th><th>Peran</th><th>Status</th><th>Login terakhir</th><th class="kanan">Aksi</th></tr></thead><tbody>' +
          users.map(function (u) {
            return '<tr data-u="' + esc(u.username) + '"><td><b style="font-weight:500">' + esc(u.nama) + '</b>' + (u.saya ? ' <span class="muted kecil">(Anda)</span>' : '') + '</td><td class="muted">' + esc(u.username) + '</td>' +
              '<td><span class="pill ' + (u.peran === 'Admin' ? 'teal' : 's-nonaktif') + '">' + esc(u.peran) + '</span></td>' +
              '<td><span class="status-teks ' + (u.status === 'Aktif' ? 'hijau' : 'abu') + '"><span class="titik ' + (u.status === 'Aktif' ? 'hijau' : '') + '"></span>' + esc(u.status) + '</span></td>' +
              '<td class="muted num kecil">' + esc(u.loginTerakhir ? String(u.loginTerakhir).slice(0, 16) : '—') + '</td>' +
              '<td class="kanan" style="white-space:nowrap"><button class="btn hantu abu kecil" type="button" data-aksi="edit">Edit</button>' +
              (u.status === 'Aktif' ? '<button class="btn hantu abu kecil" type="button" data-aksi="reset">Reset PIN</button>' + (u.saya ? '' : '<button class="btn hantu merah kecil" type="button" data-aksi="nonaktif">Nonaktifkan</button>')
                : '<button class="btn hantu kecil" type="button" data-aksi="aktif">Aktifkan</button>') + '</td></tr>';
          }).join('') + '</tbody></table></div></section>' +
          '<div class="banner biru">' + ikon('info') + '<span><b>Operator</b> hanya bisa membuka Mode Player dan melihat jadwal hari ini. Buat satu akun Operator untuk perangkat pemutar toko; sesi perangkat bertahan 30 hari.</span></div>';
      } else if (st.tab === 'jam') {
        isi = '<section class="kartu pad" style="max-width:760px"><form class="form" novalidate data-form-setel>' +
          '<div class="field"><label for="p-nama">Nama toko</label><input class="input" id="p-nama" name="Nama_Toko" value="' + esc(setel.Nama_Toko) + '"><div class="pesan-galat" data-galat="Nama_Toko"></div></div>' +
          '<div class="baris-2"><div class="field"><label for="p-buka">Jam buka</label><input class="input tab-num" type="time" id="p-buka" name="Jam_Buka" value="' + esc(setel.Jam_Buka) + '"><div class="pesan-galat" data-galat="Jam_Buka"></div></div>' +
          '<div class="field"><label for="p-tutup">Jam tutup</label><input class="input tab-num" type="time" id="p-tutup" name="Jam_Tutup" value="' + esc(setel.Jam_Tutup) + '"><div class="pesan-galat" data-galat="Jam_Tutup"></div></div></div>' +
          '<div class="field"><label for="p-vol">Volume awal Mode Player: <b data-vol>' + esc(setel.Volume_Default) + '%</b></label><input type="range" id="p-vol" min="0" max="100" step="5" name="Volume_Default" value="' + esc(setel.Volume_Default) + '"></div>' +
          '<div class="baris-2"><div class="field"><label for="p-sync">Sinkronisasi player</label><select class="select" id="p-sync" name="Interval_Sinkron_Menit">' + [1, 2, 5, 10, 15].map(function (n) { return '<option value="' + n + '"' + (String(n) === String(setel.Interval_Sinkron_Menit) ? ' selected' : '') + '>Tiap ' + n + ' menit</option>'; }).join('') + '</select><div class="bantuan">Seberapa cepat perubahan jadwal sampai ke player.</div></div>' +
          '<div class="field"><label for="p-tol">Toleransi terlambat (detik)</label><input class="input" type="number" min="30" max="600" id="p-tol" name="Toleransi_Terlewat_Detik" value="' + esc(setel.Toleransi_Terlewat_Detik) + '"><div class="pesan-galat" data-galat="Toleransi_Terlewat_Detik"></div><div class="bantuan">Slot yang terlewat lebih dari ini tidak diputar susulan.</div></div></div>' +
          '<div class="field"><label for="p-arsip">Simpan data jadwal & log (hari)</label><input class="input" type="number" min="14" max="365" id="p-arsip" name="Hari_Arsip" value="' + esc(setel.Hari_Arsip) + '" style="max-width:200px"><div class="pesan-galat" data-galat="Hari_Arsip"></div><div class="bantuan">Data lebih lama dipindah ke spreadsheet arsip tiap tanggal 1 agar aplikasi tetap ringan.</div></div>' +
          '<div class="kaki-aksi" style="border:0;padding:0"><button class="btn primer" type="button" data-aksi="simpanSetel">Simpan Pengaturan</button></div></form></section>';
      } else if (st.tab === 'template') {
        isi = templat.length ? '<div class="template-grid">' + templat.map(function (t) {
          return '<article class="kartu template-kartu" data-t="' + esc(t.id) + '"><div class="kepala-kartu"><h3>' + esc(t.nama) + '</h3><label class="sakelar" title="Otomatis harian"><input type="checkbox" data-otomatis' + (t.otomatis ? ' checked' : '') + ' aria-label="Otomatis harian"><span></span></label></div>' +
            '<div class="baris-t">' + ikon('clock', 'kecil') + esc(t.jamMulai + '–' + t.jamSelesai) + ' · tiap ' + t.interval + ' menit</div>' +
            '<div class="baris-t">' + ikon('calendar-days', 'kecil') + esc(t.hari.length === 7 ? 'Setiap hari' : t.hari.join(', ')) + '</div>' +
            '<div class="baris-t">' + t.urutan.map(function (id) { var a = peta[id]; return '<span class="titik ' + kelasKategori(a && a.kategori) + '" title="' + esc(a ? a.judul : id) + '"></span>'; }).join('') + ' ' + t.urutan.length + ' audio</div>' +
            '<div class="baris-t">' + (t.otomatis ? '<span class="pill teal">Otomatis harian aktif</span>' : '<span class="pill garis">Manual</span>') + '</div>' +
            '<div class="alat" style="border-top:1px solid var(--garis);padding-top:12px"><a class="btn kecil" href="#/rotasi?template=' + esc(t.id) + '&dari=' + tambahHari(Waktu.hariIni(), 1) + '">' + ikon('refresh-cw', 'kecil') + 'Pakai di Generator</a><button class="btn hantu merah kecil dorong" type="button" data-aksi="hapusT">' + ikon('trash-2', 'kecil') + 'Hapus</button></div></article>';
        }).join('') + '</div>' : '<div class="kartu">' + kosong('daftar', 'Belum ada template', 'Susun rotasi di Generator Rotasi, lalu tekan "Simpan sebagai Template".', '<a class="btn primer" href="#/rotasi">' + ikon('refresh-cw') + 'Buka Generator Rotasi</a>') + '</div>';
      } else {
        isi = '<section class="kartu pad" style="max-width:560px"><form class="form" novalidate data-form-pin><h3>Ganti PIN saya</h3>' +
          '<div class="field"><label for="a-lama">PIN lama</label><input class="input" type="password" inputmode="numeric" maxlength="6" id="a-lama" name="pinLama" autocomplete="current-password"><div class="pesan-galat" data-galat="pinLama"></div></div>' +
          '<div class="baris-2"><div class="field"><label for="a-baru">PIN baru (6 digit)</label><input class="input" type="password" inputmode="numeric" maxlength="6" id="a-baru" name="pinBaru" autocomplete="new-password"><div class="pesan-galat" data-galat="pinBaru"></div></div>' +
          '<div class="field"><label for="a-ulang">Ulangi PIN baru</label><input class="input" type="password" inputmode="numeric" maxlength="6" id="a-ulang" name="pinUlang" autocomplete="new-password"><div class="pesan-galat" data-galat="pinUlang"></div></div></div>' +
          '<div class="kaki-aksi" style="border:0;padding:0"><button class="btn primer" type="button" data-aksi="gantiPin">' + ikon('key-round') + 'Ganti PIN</button></div></form>' +
          '<div class="muted kecil" style="margin-top:18px">Versi aplikasi ' + APP_VERSI + (API.versiServer ? ' · server ' + esc(API.versiServer) : '') + '</div></section>';
      }
      ctx.el.innerHTML = '<div class="tabs" role="tablist">' + tabs.map(function (t) { return '<button type="button" role="tab" data-tab="' + t[0] + '" class="' + (st.tab === t[0] ? 'on' : '') + '" aria-selected="' + (st.tab === t[0]) + '">' + t[1] + '</button>'; }).join('') + '</div>' + isi;
      $$('[data-tab]', ctx.el).forEach(function (b) { b.onclick = function () { st.tab = b.getAttribute('data-tab'); Router.tampilkan({ diam: true }); }; });
      var vol = $('[name=Volume_Default]', ctx.el); if (vol) vol.oninput = function () { $('[data-vol]', ctx.el).textContent = vol.value + '%'; };
      var userDari = function (t) { var u = t.closest('[data-u]').getAttribute('data-u'); return users.filter(function (x) { return x.username === u; })[0]; };
      var selesai = function (r) { Toast.tampil(r.pesan, 'sukses'); Router.muatUlang(); };
      $$('[data-otomatis]', ctx.el).forEach(function (i) {
        i.onchange = function () { var id = i.closest('[data-t]').getAttribute('data-t'); T('template.otomatis', { id: id, otomatis: i.checked }, { sesudah: Halaman.pengaturan.muat() }).then(selesai, function (er) { i.checked = !i.checked; Toast.galat(er); }); };
      });
      ctx.aksi({
        tambah: function () { modalPengguna(null); },
        edit: function (t) { modalPengguna(userDari(t)); },
        reset: function (t) { modalResetPin(userDari(t)); },
        nonaktif: function (t) {
          var u = userDari(t);
          Modal.konfirmasi({ judul: 'Nonaktifkan pengguna?', bahaya: true, ok: 'Nonaktifkan', pesan: '<b>' + esc(u.nama) + '</b> tidak bisa masuk lagi dan sesi login-nya (termasuk di perangkat player) langsung berakhir.' })
            .then(function (ya) { if (ya) T('pengguna.status', { username: u.username, status: 'Nonaktif' }, { sesudah: Halaman.pengaturan.muat() }).then(selesai, Toast.galat.bind(Toast)); });
        },
        aktif: function (t) { var u = userDari(t); T('pengguna.status', { username: u.username, status: 'Aktif' }, { sesudah: Halaman.pengaturan.muat() }).then(selesai, Toast.galat.bind(Toast)); },
        simpanSetel: function (t) {
          var f = $('[data-form-setel]', ctx.el), v = nilaiForm(f); sibuk(t, true);
          T('setelan.simpan', v, { sesudah: [['setelan.ambil', {}], ['auth.boot', {}]] }).then(function (r, x) {
            sibuk(t, false); galatForm(f, {}); Toast.tampil(r.pesan, 'sukses');
            var b = Data.c[Data.kunci('auth.boot', {})]; if (b) Sesi.terapkanBoot(b.d);
          }, function (er) { sibuk(t, false); if (!galatForm(f, er)) Toast.galat(er); });
        },
        hapusT: function (t) {
          var id = t.closest('[data-t]').getAttribute('data-t'), tp = templat.filter(function (x) { return x.id === id; })[0];
          Modal.konfirmasi({ judul: 'Hapus template?', bahaya: true, ok: 'Hapus', pesan: 'Template <b>' + esc(tp.nama) + '</b> dihapus. Jadwal yang sudah dibuat dari template ini tidak berubah.' })
            .then(function (ya) { if (ya) T('template.hapus', { id: id }, { sesudah: Halaman.pengaturan.muat() }).then(selesai, Toast.galat.bind(Toast)); });
        },
        gantiPin: function (t) {
          var f = $('[data-form-pin]', ctx.el), v = nilaiForm(f), e = {};
          if (!/^\d{6}$/.test(v.pinBaru)) e.pinBaru = 'PIN harus 6 digit angka.';
          if (v.pinBaru !== v.pinUlang) e.pinUlang = 'PIN tidak sama.';
          if (Object.keys(e).length) return galatForm(f, { fields: e });
          sibuk(t, true);
          T('auth.gantiPin', { pinLama: v.pinLama, pinBaru: v.pinBaru }).then(function (r) {
            Sesi.simpan(r.token, Sesi.me); sibuk(t, false); f.reset(); galatForm(f, {}); Toast.tampil(r.pesan, 'sukses');
          }, function (er) { sibuk(t, false); if (!galatForm(f, er)) Toast.galat(er); });
        }
      });
    });
  }
});

function modalPengguna(u) {
  var baru = !u;
  var m = Modal.buka({ judul: baru ? 'Tambah Pengguna' : 'Edit Pengguna',
    isi: '<form class="form" novalidate><div class="field"><label for="u-nama">Nama <span class="wajib">*</span></label><input class="input" id="u-nama" name="nama" maxlength="80" value="' + esc(u ? u.nama : '') + '"><div class="pesan-galat" data-galat="nama"></div></div>' +
      '<div class="field"><label for="u-user">Username <span class="wajib">*</span></label><input class="input" id="u-user" name="username" maxlength="30" autocapitalize="none" spellcheck="false" placeholder="mis. kasir.pagi" value="' + esc(u ? u.username : '') + '"' + (baru ? '' : ' readonly') + '><div class="pesan-galat" data-galat="username"></div>' + (baru ? '<div class="bantuan">Huruf kecil, angka, titik, atau minus.</div>' : '') + '</div>' +
      '<div class="field"><span class="label">Peran</span>' +
      '<label class="radio-kartu"><input type="radio" name="peran" value="Operator"' + (!u || u.peran === 'Operator' ? ' checked' : '') + '><div><div class="judul-r">Operator</div><div class="sub">Kasir/petugas jaga: hanya Mode Player.</div></div></label>' +
      '<label class="radio-kartu"><input type="radio" name="peran" value="Admin"' + (u && u.peran === 'Admin' ? ' checked' : '') + '><div><div class="judul-r">Admin</div><div class="sub">Akses penuh: audio, jadwal, pengguna, pengaturan.</div></div></label></div>' +
      (baru ? '<div class="field"><label for="u-pin">PIN awal (6 digit) <span class="wajib">*</span></label><div class="alat"><input class="input tab-num" style="flex:1;letter-spacing:.2em" id="u-pin" name="pin" inputmode="numeric" maxlength="6"><button class="btn" type="button" data-acak>' + ikon('key-round') + 'Buat acak</button></div><div class="pesan-galat" data-galat="pin"></div><div class="bantuan">Sampaikan PIN ini ke pengguna; ia bisa menggantinya di menu Akun Saya (Admin) atau minta reset ke admin.</div></div>' : '') + '</form>',
    kaki: '<button class="btn" type="button" data-tutup>Batal</button><button class="btn primer" type="button" data-simpan>Simpan</button>' });
  var acak = m.$('[data-acak]');
  if (acak) acak.onclick = function () { var a = new Uint32Array(1); crypto.getRandomValues(a); m.$('[name=pin]').value = ('00000' + (a[0] % 1000000)).slice(-6); };
  m.$('[data-simpan]').onclick = function () {
    var v = nilaiForm(m.$('form')), btn = this;
    if (baru && !/^\d{6}$/.test(v.pin)) return galatForm(m.el, { fields: { pin: 'PIN harus 6 digit angka.' } });
    sibuk(btn, true);
    T('pengguna.simpan', { baru: baru, username: v.username.toLowerCase(), nama: v.nama, peran: v.peran, pin: v.pin }, { sesudah: Halaman.pengaturan.muat() })
      .then(function (r) { m.tutup(); Toast.tampil(r.pesan, 'sukses'); Router.muatUlang(); }, function (er) { sibuk(btn, false); if (!galatForm(m.el, er)) Toast.galat(er); });
  };
}
function modalResetPin(u) {
  var m = Modal.buka({ judul: 'Reset PIN ' + u.nama,
    isi: '<form class="form" novalidate><label class="radio-kartu"><input type="radio" name="cara" value="acak" checked><div><div class="judul-r">Buat PIN acak</div><div class="sub">PIN baru ditampilkan sekali setelah ini.</div></div></label>' +
      '<label class="radio-kartu"><input type="radio" name="cara" value="ketik"><div style="flex:1"><div class="judul-r">Ketik PIN baru</div><input class="input tab-num" style="margin-top:8px;letter-spacing:.2em" name="pin" inputmode="numeric" maxlength="6" placeholder="6 digit"><div class="pesan-galat" data-galat="pin"></div></div></label>' +
      '<div class="banner kuning">' + ikon('triangle-alert') + '<span>Sesi login ' + esc(u.nama) + (u.saya ? '' : ' (termasuk perangkat player)') + ' akan berakhir; ia harus masuk dengan PIN baru.</span></div></form>',
    kaki: '<button class="btn" type="button" data-tutup>Batal</button><button class="btn primer" type="button" data-simpan>' + ikon('key-round') + 'Reset PIN</button>' });
  m.$('[name=pin]').addEventListener('focus', function () { m.$('[value=ketik]').checked = true; segarkanRadioKartu(m.el); });
  m.$('[data-simpan]').onclick = function () {
    var v = nilaiForm(m.$('form')), btn = this;
    if (v.cara === 'ketik' && !/^\d{6}$/.test(v.pin)) return galatForm(m.el, { fields: { pin: 'PIN harus 6 digit angka.' } });
    sibuk(btn, true);
    T('pengguna.resetPin', { username: u.username, pin: v.cara === 'ketik' ? v.pin : '' }).then(function (r) {
      m.tutup();
      if (r.pin) Modal.buka({ judul: 'PIN baru ' + u.nama, isi: '<div class="pin-tampil">' + esc(r.pin) + '</div><div class="banner kuning">' + ikon('triangle-alert') + '<span>Catat dan sampaikan PIN ini sekarang. PIN tidak akan ditampilkan lagi.</span></div>',
        kaki: '<button class="btn primer" type="button" data-tutup>Sudah saya catat</button>' });
      else Toast.tampil(r.pesan, 'sukses');
    }, function (er) { sibuk(btn, false); if (!galatForm(m.el, er)) Toast.galat(er); });
  };
}
