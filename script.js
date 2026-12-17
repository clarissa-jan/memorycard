/* =========================================================
   Magicard — Logika Aplikasi (JavaScript Murni)
   Semua data akun, materi, dan rekor tersimpan di localStorage.
   ========================================================= */

// Materi bawaan sebagai contoh awal untuk pengguna baru
const MATERI_BAWAAN = [
  ["Phishing", "Penipuan pencuri data"],
  ["Malware", "Program jahat"],
  ["Firewall", "Penyaring lalu lintas jaringan"],
  ["OTP", "Kode sekali pakai"],
  ["Backup", "Salinan cadangan data"],
  ["Enkripsi", "Mengacak data agar rahasia"],
  ["Ransomware", "Mengunci data lalu minta tebusan"],
  ["2FA", "Login dengan dua langkah verifikasi"]
];

const KUNCI_TEMA = "magicard:tema";
const KUNCI_MUTE = "magicard:mute";

// Pembantu singkat mengambil elemen berdasarkan id
const el = id => document.getElementById(id);

// State utama aplikasi
let user = null;
let akun = null;
let indeksMateriAktif = 0;
let dataAktif = [...MATERI_BAWAAN];
let judulAktif = "Keamanan Siber Dasar";
let indeksEdit = null; // null berarti buat baru, angka berarti edit materi

// State mode belajar (flashcard)
let daftarFlashcard = [];
let indeksFlashcard = 0;

// State game memori
let level = 4;
let pasang = 4;
let dibuka = [];
let langkah = 0;
let cocok = 0;
let waktu = 0;
let jumlahHint = 0;
let dijeda = false;
let kunci = false;
let timer = null;
let jedaFlip = null;
let jedaHint = null;
let kesalahanPerPasangan = {};

// =========================================================
// 1. TEMA GELAP/TERANG & EFEK SUARA (WEB AUDIO API)
// =========================================================

let suaraMati = false;
let konteksAudio = null;

function terapkanTema(tema) {
  const gelap = tema === "gelap";
  document.documentElement.setAttribute("data-tema", gelap ? "gelap" : "terang");
  const tombol = el("tombol-tema");
  tombol.textContent = gelap ? "☀️" : "🌙";
  tombol.setAttribute("aria-pressed", String(gelap));
  tombol.setAttribute("aria-label", gelap ? "Aktifkan mode terang" : "Aktifkan mode gelap");
  try { localStorage.setItem(KUNCI_TEMA, gelap ? "gelap" : "terang"); } catch (e) {}
}

function muatPreferensiTampilan() {
  let tema = "terang";
  try {
    tema = localStorage.getItem(KUNCI_TEMA) || "terang";
    suaraMati = localStorage.getItem(KUNCI_MUTE) === "1";
  } catch (e) {}
  terapkanTema(tema);
  perbaruiTombolSuara();
}

function perbaruiTombolSuara() {
  const tombol = el("tombol-suara");
  tombol.textContent = suaraMati ? "🔇" : "🔊";
  tombol.setAttribute("aria-pressed", String(suaraMati));
  tombol.setAttribute("aria-label", suaraMati ? "Nyalakan suara" : "Matikan suara");
}

function putarNada(frekuensi, durasi, tipe = "sine", tunda = 0, volume = 0.12) {
  if (suaraMati) return;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  if (!konteksAudio) konteksAudio = new AudioCtx();
  if (konteksAudio.state === "suspended") konteksAudio.resume().catch(() => {});

  const mulaiWaktu = konteksAudio.currentTime + tunda;
  const oskilator = konteksAudio.createOscillator();
  const penguat = konteksAudio.createGain();
  oskilator.type = tipe;
  oskilator.frequency.setValueAtTime(frekuensi, mulaiWaktu);

  penguat.gain.setValueAtTime(volume, mulaiWaktu);
  penguat.gain.exponentialRampToValueAtTime(0.001, mulaiWaktu + durasi);

  oskilator.connect(penguat);
  penguat.connect(konteksAudio.destination);
  oskilator.start(mulaiWaktu);
  oskilator.stop(mulaiWaktu + durasi);
}

function suaraBenar() {
  putarNada(523.25, 0.12, "triangle", 0);
  putarNada(659.25, 0.18, "triangle", 0.09);
}

function suaraSalah() {
  putarNada(240, 0.14, "sawtooth", 0, 0.07);
  putarNada(190, 0.18, "sawtooth", 0.11, 0.07);
}

function suaraMenang() {
  [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
    putarNada(f, 0.22, "triangle", idx * 0.1, 0.13);
  });
}

// =========================================================
// 2. NAVIGASI ANTAR LAYAR & PENYIMPANAN LOCALSTORAGE
// =========================================================

function tampilkanLayar(idLayar) {
  // Hentikan timer game jika meninggalkan layar game
  if (idLayar !== "layar-game") {
    hentikanSemuaTimerGame();
  }
  ["layar-login", "layar-beranda", "layar-belajar", "layar-game"].forEach(id => {
    const bagian = el(id);
    const aktif = id === idLayar;
    bagian.hidden = !aktif;
    bagian.classList.toggle("aktif", aktif);
  });
}

function bacaStorage(kunci) {
  try {
    return JSON.parse(localStorage.getItem(kunci));
  } catch (e) {
    return null;
  }
}

function simpanAkun() {
  if (!user || !akun) return false;
  try {
    localStorage.setItem("akun:" + user, JSON.stringify(akun));
    return true;
  } catch (e) {
    return false;
  }
}

// Hash PIN menggunakan SHA-256 (Web Crypto API)
async function acakPin(teks) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(teks));
  return [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, "0")).join("");
}

async function masuk(event) {
  event.preventDefault();
  const nama = el("nama").value.trim().toLowerCase();
  const pin = el("pin").value;
  const pesan = el("pesan-login");

  if (!nama || pin.length < 4) {
    pesan.textContent = "Isi nama pengguna dan PIN minimal 4 karakter.";
    return;
  }

  const kode = await acakPin(nama + ":" + pin);
  const akunLama = bacaStorage("akun:" + nama);
  if (akunLama && akunLama.pin !== kode) {
    pesan.textContent = "PIN salah. Coba periksa kembali.";
    return;
  }

  user = nama;
  if (akunLama) {
    akun = akunLama;
    if (!Array.isArray(akun.riwayat)) akun.riwayat = [];
    if (!akun.rekor || typeof akun.rekor !== "object") akun.rekor = {};
  } else {
    // Akun baru mendapat 1 materi contoh agar bisa langsung mencoba
    akun = {
      pin: kode,
      riwayat: [{
        judul: "Keamanan Siber Dasar",
        teks: MATERI_BAWAAN.map(p => p.join(" = ")).join("\n"),
        tanggal: new Date().toLocaleDateString("id-ID")
      }],
      rekor: {}
    };
  }

  simpanAkun();
  pesan.textContent = "";
  el("pin").value = "";
  el("siapa").textContent = nama;
  el("badge-pengguna").textContent = "👤 " + nama;
  el("info-akun-atas").hidden = false;

  tampilBeranda();
  tampilkanLayar("layar-beranda");
}

function keluar() {
  hentikanSemuaTimerGame();
  user = null;
  akun = null;
  el("info-akun-atas").hidden = true;
  el("pesan-login").textContent = "";
  tampilkanLayar("layar-login");
}

// =========================================================
// 3. PARSER & MANAJEMEN MATERI + EKSPOR / IMPOR JSON
// =========================================================

// Memisahkan satu baris teks bebas menjadi pasangan [istilah, arti]
function pisahBaris(baris) {
  const bersih = baris.replace(/^\s*(\d+[.)]|[-•*])\s+/, "").replace(/\.\s*$/, "").trim();
  const cocokPola = bersih.match(/^(.+?)(?:\s*[=:\t]\s*|\s+[-–—]\s+|\s+(?:adalah|ialah|yaitu|merupakan|artinya)\s+)(.+)$/i)
    || bersih.match(/^(\S+)\s+(.+)$/);
  return cocokPola ? [cocokPola[1].trim(), cocokPola[2].trim()] : null;
}

function uraiTeksMateri(teks) {
  return teks.split(/\n|;|\.\s+(?=[A-Z])/).map(pisahBaris).filter(Boolean);
}

function tampilBeranda() {
  const wadah = el("daftar-materi");
  wadah.innerHTML = "";

  const jumlahMateri = akun.riwayat.length;
  el("ringkasan-beranda").textContent = jumlahMateri
    ? `Kamu punya ${jumlahMateri} materi tersimpan. Pilih salah satu untuk belajar atau bermain.`
    : "Belum ada materi. Klik \"Buat Materi Baru\" atau impor file JSON.";

  if (!jumlahMateri) {
    const kosong = document.createElement("div");
    kosong.className = "kartu-kaca kosong-materi";
    kosong.innerHTML = "<p><strong>Belum ada materi belajar.</strong></p><p>Klik tombol <em>Buat Materi Baru</em> di atas untuk menambahkan kartu pertamamu.</p>";
    wadah.appendChild(kosong);
    return;
  }

  akun.riwayat.forEach((item, i) => {
    const pasangan = uraiTeksMateri(item.teks);
    const kartu = document.createElement("article");
    kartu.className = "kartu-kaca kartu-materi";

    const kepala = document.createElement("div");
    kepala.className = "kepala-kartu-materi";

    const judul = document.createElement("h3");
    judul.className = "judul-kartu-materi";
    judul.textContent = item.judul;

    const badge = document.createElement("span");
    badge.className = "badge-pasang";
    badge.textContent = pasangan.length + " pasang";
    kepala.append(judul, badge);

    const meta = document.createElement("p");
    meta.className = "meta-materi";
    const ringkasRekor = ambilRingkasanRekorMateri(item.judul);
    meta.textContent = `Diperbarui: ${item.tanggal} • ${ringkasRekor}`;

    const pratinjau = document.createElement("p");
    pratinjau.className = "pratinjau-materi";
    const contoh = pasangan.slice(0, 2).map(p => `${p[0]} → ${p[1]}`).join(" | ");
    pratinjau.textContent = contoh || "Materi belum valid.";

    const aksi = document.createElement("div");
    aksi.className = "aksi-kartu-materi";

    const buatTombol = (teks, kelas, fungsi) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tombol tombol-kecil " + kelas;
      btn.textContent = teks;
      btn.onclick = fungsi;
      return btn;
    };

    aksi.append(
      buatTombol("🎮 Main", "tombol-utama", () => bukaGameDariMateri(i)),
      buatTombol("📖 Belajar", "tombol-sekunder", () => bukaFlashcardDariMateri(i)),
      buatTombol("✏️ Edit", "tombol-sekunder", () => bukaModalMateri(i)),
      buatTombol("📤 Ekspor", "tombol-sekunder", () => eksporMateriJSON([item], item.judul)),
      buatTombol("🗑️ Hapus", "tombol-bahaya", () => hapusMateri(i))
    );

    kartu.append(kepala, meta, pratinjau, aksi);
    wadah.appendChild(kartu);
  });
}

function aktifkanMateri(i) {
  const item = akun.riwayat[i];
  const hasil = uraiTeksMateri(item.teks);
  if (hasil.length < 2) {
    el("pesan-beranda").textContent = `Materi "${item.judul}" minimal harus punya 2 pasangan valid.`;
    return false;
  }
  indeksMateriAktif = i;
  judulAktif = item.judul;
  dataAktif = hasil;
  el("pesan-beranda").textContent = "";
  return true;
}

function bukaModalMateri(indeks = null) {
  indeksEdit = indeks;
  el("pesan-materi").textContent = "";
  if (indeks === null) {
    el("judul-modal-materi").textContent = "Buat Materi Baru";
    el("judul").value = "";
    el("isian").value = "";
  } else {
    el("judul-modal-materi").textContent = "Edit Materi";
    el("judul").value = akun.riwayat[indeks].judul;
    el("isian").value = akun.riwayat[indeks].teks;
  }
  el("modal-materi").hidden = false;
  el("judul").focus();
}

function tutupModalMateri() {
  el("modal-materi").hidden = true;
}

function simpanFormMateri(event) {
  event.preventDefault();
  const teks = el("isian").value.trim();
  const pasangan = uraiTeksMateri(teks);
  if (pasangan.length < 2) {
    el("pesan-materi").textContent = "Isi minimal 2 pasang istilah dan arti.";
    return;
  }

  const judul = el("judul").value.trim() || pasangan[0][0];
  const entriBaru = {
    judul,
    teks,
    tanggal: new Date().toLocaleDateString("id-ID")
  };

  if (indeksEdit !== null) {
    const judulLama = akun.riwayat[indeksEdit].judul;
    akun.riwayat.splice(indeksEdit, 1);
    // Pindahkan rekor jika judul materi diubah
    if (judulLama !== judul && akun.rekor[judulLama] && !akun.rekor[judul]) {
      akun.rekor[judul] = akun.rekor[judulLama];
      delete akun.rekor[judulLama];
    }
  }

  // Cegah duplikat judul yang sama persis
  akun.riwayat = akun.riwayat.filter(r => r.judul !== judul);
  akun.riwayat.unshift(entriBaru);

  if (!simpanAkun()) {
    el("pesan-materi").textContent = "Browser gagal menyimpan data ke localStorage.";
    return;
  }

  tutupModalMateri();
  tampilBeranda();
  el("pesan-beranda").textContent = `Materi "${judul}" (${pasangan.length} pasangan) berhasil disimpan.`;
}

function hapusMateri(i) {
  const target = akun.riwayat[i];
  if (!confirm(`Hapus materi "${target.judul}"?`)) return;
  akun.riwayat.splice(i, 1);
  if (akun.rekor) delete akun.rekor[target.judul];
  simpanAkun();
  tampilBeranda();
  el("pesan-beranda").textContent = `Materi "${target.judul}" dihapus.`;
}

function eksporMateriJSON(daftar, namaFile) {
  if (!daftar.length) {
    el("pesan-beranda").textContent = "Belum ada materi untuk diekspor.";
    return;
  }
  const paket = {
    aplikasi: "Magicard",
    versi: 1,
    dieksportPada: new Date().toISOString(),
    materi: daftar
  };
  const blob = new Blob([JSON.stringify(paket, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const tautan = document.createElement("a");
  const aman = (namaFile || "semua-materi").toLowerCase().replace(/[^a-z0-9]+/g, "-");
  tautan.href = url;
  tautan.download = `magicard-${aman}.json`;
  tautan.click();
  URL.revokeObjectURL(url);
  el("pesan-beranda").textContent = `Berhasil mengekspor ${daftar.length} materi ke file JSON.`;
}

function imporMateriJSON(event) {
  const berkas = event.target.files[0];
  event.target.value = "";
  if (!berkas) return;

  const pembaca = new FileReader();
  pembaca.onload = () => {
    try {
      const isi = JSON.parse(pembaca.result);
      const daftarMasuk = Array.isArray(isi.materi)
        ? isi.materi
        : (isi && isi.judul && isi.teks ? [isi] : []);

      let jumlahMasuk = 0;
      daftarMasuk.forEach(m => {
        if (m && typeof m.judul === "string" && typeof m.teks === "string" && uraiTeksMateri(m.teks).length >= 2) {
          akun.riwayat = akun.riwayat.filter(r => r.judul !== m.judul.trim());
          akun.riwayat.unshift({
            judul: m.judul.trim().slice(0, 60),
            teks: m.teks,
            tanggal: m.tanggal || new Date().toLocaleDateString("id-ID")
          });
          jumlahMasuk++;
        }
      });

      if (!jumlahMasuk) {
        el("pesan-beranda").textContent = "File JSON tidak berisi materi Magicard yang valid.";
        return;
      }

      simpanAkun();
      tampilBeranda();
      el("pesan-beranda").textContent = `${jumlahMasuk} materi berhasil diimpor dari JSON!`;
    } catch (e) {
      el("pesan-beranda").textContent = "Gagal membaca file JSON. Pastikan format file benar.";
    }
  };
  pembaca.readAsText(berkas);
}

// =========================================================
// 4. MODE BELAJAR (FLASHCARD)
// =========================================================

function bukaFlashcardDariMateri(i) {
  if (!aktifkanMateri(i)) return;
  mulaiModeBelajar();
}

function mulaiModeBelajar() {
  el("judul-belajar").textContent = judulAktif;
  daftarFlashcard = [...dataAktif];
  indeksFlashcard = 0;
  perbaruiTampilanFlashcard(false);
  tampilkanLayar("layar-belajar");
}

function perbaruiTampilanFlashcard(terbalik = false) {
  const kartu = el("kartu-flashcard");
  const pasangan = daftarFlashcard[indeksFlashcard];
  kartu.classList.toggle("terbalik", terbalik);
  kartu.setAttribute("aria-pressed", String(terbalik));

  el("teks-flashcard-depan").textContent = pasangan[0];
  el("teks-flashcard-belakang").textContent = pasangan[1];
  el("indikator-flashcard").textContent = `Kartu ${indeksFlashcard + 1} dari ${daftarFlashcard.length}`;

  el("flashcard-sebelum").disabled = indeksFlashcard === 0;
  el("flashcard-berikut").disabled = indeksFlashcard === daftarFlashcard.length - 1;
}

function balikFlashcard() {
  const kartu = el("kartu-flashcard");
  const statusBaru = !kartu.classList.contains("terbalik");
  kartu.classList.toggle("terbalik", statusBaru);
  kartu.setAttribute("aria-pressed", String(statusBaru));
}

// =========================================================
// 5. LOGIKA GAME MEMORI (3D FLIP, HINT, JEDA, BINTANG, EVALUASI)
// =========================================================

const acakArray = arr => {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

function hentikanSemuaTimerGame() {
  clearInterval(timer);
  clearTimeout(jedaFlip);
  clearTimeout(jedaHint);
  timer = null;
  jedaFlip = null;
  jedaHint = null;
}

function bukaGameDariMateri(i) {
  if (!aktifkanMateri(i)) return;
  el("judul-game").textContent = judulAktif;
  tampilkanLayar("layar-game");
  mulaiGame(4);
}

function perbaruiTombolLevel() {
  document.querySelectorAll(".tombol-level").forEach(btn => {
    btn.classList.toggle("aktif", Number(btn.dataset.level) === level);
  });
}

function perbaruiProgres() {
  const persen = pasang ? Math.round((cocok / pasang) * 100) : 0;
  el("teks-progres").textContent = `${cocok} / ${pasang} pasangan`;
  el("isi-progres").style.width = persen + "%";
  el("bar-progres-aria").setAttribute("aria-valuenow", String(persen));
}

function mulaiGame(n) {
  hentikanSemuaTimerGame();
  el("modal-menang").hidden = true;
  el("overlay-jeda").hidden = true;

  level = n;
  pasang = Math.min(n, dataAktif.length);
  dibuka = [];
  langkah = 0;
  cocok = 0;
  waktu = 0;
  jumlahHint = 0;
  dijeda = false;
  kunci = false;
  kesalahanPerPasangan = {};

  perbaruiTombolLevel();
  el("langkah").textContent = "0";
  el("waktu").textContent = "0";
  el("tombol-jeda").textContent = "⏸️ Jeda";
  el("tombol-hint").disabled = false;

  const rekorSaatIni = ambilRekor(judulAktif, level);
  el("rekor").textContent = rekorSaatIni ? `${rekorSaatIni.langkah} lkp` : "-";
  perbaruiProgres();

  const catatanJumlah = dataAktif.length < n
    ? ` (Materi berisi ${dataAktif.length} pasang). `
    : " ";
  el("info").textContent = `Level siap!${catatanJumlah}Buka dua kartu yang cocok.`;

  // Siapkan kartu dari pasangan yang diacak
  const kartuList = [];
  acakArray([...dataAktif]).slice(0, pasang).forEach((p, id) => {
    const labelPasangan = p.join(" = ");
    p.forEach(teks => kartuList.push({ id, teks, arti: labelPasangan }));
  });

  const papan = el("papan");
  papan.innerHTML = "";
  acakArray(kartuList).forEach((k, idx) => {
    const tombol = document.createElement("button");
    tombol.type = "button";
    tombol.className = "kartu";
    tombol.dataset.idPasangan = String(k.id);
    tombol.setAttribute("aria-label", `Kartu ${idx + 1}, masih tertutup`);

    const dalam = document.createElement("span");
    dalam.className = "kartu-dalam";

    const sisiTutup = document.createElement("span");
    sisiTutup.className = "kartu-sisi kartu-tutup";
    sisiTutup.textContent = "?";

    const sisiIsi = document.createElement("span");
    sisiIsi.className = "kartu-sisi kartu-isi";
    sisiIsi.textContent = k.teks;

    dalam.append(sisiTutup, sisiIsi);
    tombol.appendChild(dalam);
    tombol.onclick = () => bukaKartu(tombol, k, idx + 1);
    papan.appendChild(tombol);
  });

  timer = setInterval(() => {
    if (!dijeda) {
      el("waktu").textContent = String(++waktu);
    }
  }, 1000);
}

function bukaKartu(tombol, dataKartu, nomorKartu) {
  if (kunci || dijeda) return;
  if (tombol.classList.contains("buka") || tombol.classList.contains("cocok")) return;

  tombol.classList.add("buka");
  tombol.setAttribute("aria-label", `Kartu ${nomorKartu}, ${dataKartu.teks}`);
  dibuka.push({ tombol, dataKartu, nomorKartu });

  if (dibuka.length < 2) return;

  el("langkah").textContent = String(++langkah);
  const [pertama, kedua] = dibuka;

  if (pertama.dataKartu.id === kedua.dataKartu.id) {
    // Pasangan cocok
    suaraBenar();
    dibuka.forEach(item => {
      item.tombol.classList.remove("buka");
      item.tombol.classList.add("cocok");
    });
    el("info").textContent = "✅ Cocok: " + pertama.dataKartu.arti;
    dibuka = [];
    cocok++;
    perbaruiProgres();
    if (cocok === pasang) {
      selesaiGame();
    }
  } else {
    // Pasangan salah: catat untuk evaluasi belajar
    suaraSalah();
    [pertama.dataKartu.arti, kedua.dataKartu.arti].forEach(arti => {
      kesalahanPerPasangan[arti] = (kesalahanPerPasangan[arti] || 0) + 1;
    });
    el("info").textContent = "❌ Belum cocok, coba ingat posisinya!";

    kunci = true;
    dibuka.forEach(item => item.tombol.classList.add("salah"));
    jedaFlip = setTimeout(() => {
      dibuka.forEach(item => {
        item.tombol.classList.remove("buka", "salah");
        item.tombol.setAttribute("aria-label", `Kartu ${item.nomorKartu}, masih tertutup`);
      });
      dibuka = [];
      kunci = false;
    }, 850);
  }
}

function toggleJeda() {
  if (cocok === pasang) return;
  dijeda = !dijeda;
  el("overlay-jeda").hidden = !dijeda;
  el("tombol-jeda").textContent = dijeda ? "▶️ Lanjut" : "⏸️ Jeda";
}

function pakaiPetunjuk() {
  if (kunci || dijeda || cocok >= pasang) return;

  // Jika sedang ada 1 kartu terbuka, tutup dulu agar papan tetap konsisten
  if (dibuka.length === 1) {
    const satu = dibuka[0];
    satu.tombol.classList.remove("buka");
    satu.tombol.setAttribute("aria-label", `Kartu ${satu.nomorKartu}, masih tertutup`);
    dibuka = [];
  }

  // Cari pasangan pertama yang belum cocok
  const semuaKartu = [...el("papan").querySelectorAll(".kartu:not(.cocok)")];
  const kelompok = {};
  let pasanganTarget = null;
  for (const kartuEl of semuaKartu) {
    const id = kartuEl.dataset.idPasangan;
    if (kelompok[id]) {
      pasanganTarget = [kelompok[id], kartuEl];
      break;
    }
    kelompok[id] = kartuEl;
  }
  if (!pasanganTarget) return;

  jumlahHint++;
  kunci = true;
  el("tombol-hint").disabled = true;
  el("info").textContent = `💡 Petunjuk aktif! (-15 poin per hint, total dipakai: ${jumlahHint}x)`;

  pasanganTarget.forEach(k => k.classList.add("petunjuk"));
  jedaHint = setTimeout(() => {
    pasanganTarget.forEach(k => k.classList.remove("petunjuk"));
    kunci = false;
    el("tombol-hint").disabled = false;
  }, 1400);
}

// Hitung bintang (1-3) berdasarkan efisiensi langkah & penggunaan hint
function hitungBintang() {
  if (langkah <= Math.ceil(pasang * 1.5) && jumlahHint === 0) return 3;
  if (langkah <= Math.ceil(pasang * 2.2)) return 2;
  return 1;
}

function selesaiGame() {
  hentikanSemuaTimerGame();
  suaraMenang();
  jalankanConfetti();

  const bintang = hitungBintang();
  const potonganHint = jumlahHint * 15;
  const poin = Math.max(pasang * 10, pasang * 100 - (langkah - pasang) * 10 - potonganHint);

  const rekorBaru = simpanRekor(judulAktif, level, { langkah, waktu, poin, bintang });
  const rekorTerkini = ambilRekor(judulAktif, level);
  el("rekor").textContent = rekorTerkini ? `${rekorTerkini.langkah} lkp` : "-";

  // Tampilkan animasi 1-3 bintang
  const wadahBintang = el("bintang-hasil");
  wadahBintang.innerHTML = "";
  for (let i = 1; i <= 3; i++) {
    const span = document.createElement("span");
    span.className = "bintang-item" + (i <= bintang ? " menyala" : "");
    span.textContent = "⭐";
    wadahBintang.appendChild(span);
  }
  wadahBintang.setAttribute("aria-label", `Mendapat ${bintang} dari 3 bintang`);

  el("lencana-rekor-baru").hidden = !rekorBaru;
  el("poin").textContent = String(poin);
  const infoHint = jumlahHint ? `, ${jumlahHint}x hint (-${potonganHint})` : "";
  el("rincian").textContent = `${langkah} langkah • ${waktu} detik • ${bintang} bintang${infoHint}`;

  // Tampilkan daftar kartu yang sering salah untuk bahan belajar mandiri
  const daftarSalah = el("daftar-salah");
  daftarSalah.innerHTML = "";
  const urutanSalah = Object.entries(kesalahanPerPasangan).sort((a, b) => b[1] - a[1]);

  if (!urutanSalah.length) {
    daftarSalah.innerHTML = "<p style='margin:0'>Luar biasa! Kamu menyelesaikan level tanpa salah pilih.</p>";
  } else {
    urutanSalah.slice(0, 5).forEach(([arti, jumlah]) => {
      const baris = document.createElement("div");
      baris.className = "item-salah";
      const teks = document.createElement("span");
      teks.textContent = arti;
      const hitung = document.createElement("span");
      hitung.className = "jumlah-salah";
      hitung.textContent = `${jumlah}x salah`;
      baris.append(teks, hitung);
      daftarSalah.appendChild(baris);
    });
  }

  el("lanjut").hidden = !(level < 8 && dataAktif.length > level);
  el("modal-menang").hidden = false;
}

// =========================================================
// 6. PAPAN REKOR PER MATERI & PER LEVEL
// =========================================================

function ambilRekor(judul, lv) {
  return akun?.rekor?.[judul]?.[String(lv)] || null;
}

function simpanRekor(judul, lv, hasil) {
  if (!akun.rekor[judul]) akun.rekor[judul] = {};
  const kunciLevel = String(lv);
  const lama = akun.rekor[judul][kunciLevel];

  const lebihBaik = !lama
    || hasil.langkah < lama.langkah
    || (hasil.langkah === lama.langkah && hasil.waktu < lama.waktu);

  if (lebihBaik) {
    akun.rekor[judul][kunciLevel] = hasil;
    simpanAkun();
    return true;
  }
  return false;
}

function ambilRingkasanRekorMateri(judul) {
  const rec = akun?.rekor?.[judul];
  if (!rec) return "Belum ada rekor";
  const daftar = [4, 6, 8].map(lv => rec[String(lv)]).filter(Boolean);
  if (!daftar.length) return "Belum ada rekor";
  const bintangMaks = Math.max(...daftar.map(r => r.bintang || 1));
  return `Rekor terbaik: ${"⭐".repeat(bintangMaks)}`;
}

function bukaModalRekor() {
  const wadah = el("isi-papan-rekor");
  wadah.innerHTML = "";
  const semuaJudul = [...new Set([
    ...akun.riwayat.map(r => r.judul),
    ...Object.keys(akun.rekor || {})
  ])];

  if (!semuaJudul.length) {
    wadah.innerHTML = "<p>Belum ada data materi atau rekor.</p>";
  } else {
    semuaJudul.forEach(judul => {
      const kartu = document.createElement("div");
      kartu.className = "kartu-rekor-materi";

      const h3 = document.createElement("h3");
      h3.textContent = judul;
      kartu.appendChild(h3);

      const grid = document.createElement("div");
      grid.className = "grid-rekor-level";

      [
        { lv: 4, nama: "Mudah (4)" },
        { lv: 6, nama: "Sedang (6)" },
        { lv: 8, nama: "Sulit (8)" }
      ].forEach(item => {
        const sel = document.createElement("div");
        sel.className = "sel-rekor";
        const r = ambilRekor(judul, item.lv);
        const label = document.createElement("strong");
        label.textContent = item.nama;
        const isi = document.createElement("div");
        isi.textContent = r
          ? `${"⭐".repeat(r.bintang)} • ${r.langkah} lkp • ${r.waktu} dtk • ${r.poin} poin`
          : "Belum dimainkan";
        sel.append(label, isi);
        grid.appendChild(sel);
      });

      kartu.appendChild(grid);
      wadah.appendChild(kartu);
    });
  }
  el("modal-rekor").hidden = false;
}

// =========================================================
// 7. ANIMASI CONFETTI SEDERHANA (CANVAS)
// =========================================================

function jalankanConfetti() {
  const kanvas = el("kanvas-confetti");
  const ctx = kanvas.getContext("2d");
  kanvas.width = window.innerWidth;
  kanvas.height = window.innerHeight;

  const warna = ["#ff4f9a", "#ffc83d", "#38d9be", "#7c5cff", "#60a5fa"];
  const partikel = Array.from({ length: 85 }, () => ({
    x: Math.random() * kanvas.width,
    y: Math.random() * -kanvas.height * 0.4,
    ukuran: 6 + Math.random() * 6,
    vx: (Math.random() - 0.5) * 4,
    vy: 3 + Math.random() * 4,
    putar: Math.random() * Math.PI * 2,
    warna: warna[Math.floor(Math.random() * warna.length)]
  }));

  let bingkai = 0;
  function gambar() {
    ctx.clearRect(0, 0, kanvas.width, kanvas.height);
    partikel.forEach(p => {
      p.x += p.vx;
      p.y += p.vy;
      p.putar += 0.08;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.putar);
      ctx.fillStyle = p.warna;
      ctx.fillRect(-p.ukuran / 2, -p.ukuran / 2, p.ukuran, p.ukuran * 0.6);
      ctx.restore();
    });
    if (++bingkai < 110) {
      requestAnimationFrame(gambar);
    } else {
      ctx.clearRect(0, 0, kanvas.width, kanvas.height);
    }
  }
  requestAnimationFrame(gambar);
}

// =========================================================
// 8. PENGHUBUNG EVENT & INISIALISASI
// =========================================================

document.addEventListener("DOMContentLoaded", () => {
  muatPreferensiTampilan();

  // Kontrol atas
  el("tombol-tema").onclick = () => {
    const saatIni = document.documentElement.getAttribute("data-tema");
    terapkanTema(saatIni === "gelap" ? "terang" : "gelap");
  };
  el("tombol-suara").onclick = () => {
    suaraMati = !suaraMati;
    try { localStorage.setItem(KUNCI_MUTE, suaraMati ? "1" : "0"); } catch (e) {}
    perbaruiTombolSuara();
  };
  el("tombol-keluar").onclick = keluar;

  // Login & Beranda
  el("form-login").onsubmit = masuk;
  el("tombol-buat").onclick = () => bukaModalMateri(null);
  el("tombol-buka-rekor").onclick = bukaModalRekor;
  el("tombol-ekspor-semua").onclick = () => eksporMateriJSON(akun.riwayat, "semua-materi");
  el("tombol-impor").onclick = () => el("input-impor").click();
  el("input-impor").onchange = imporMateriJSON;

  // Modal materi & rekor
  el("form-materi").onsubmit = simpanFormMateri;
  el("tutup-modal-materi").onclick = tutupModalMateri;
  el("batal-materi").onclick = tutupModalMateri;
  el("tutup-modal-rekor").onclick = () => { el("modal-rekor").hidden = true; };

  // Mode Belajar (Flashcard)
  el("kembali-dari-belajar").onclick = () => { tampilBeranda(); tampilkanLayar("layar-beranda"); };
  el("kartu-flashcard").onclick = balikFlashcard;
  el("flashcard-balik").onclick = balikFlashcard;
  el("flashcard-sebelum").onclick = () => {
    if (indeksFlashcard > 0) {
      indeksFlashcard--;
      perbaruiTampilanFlashcard(false);
    }
  };
  el("flashcard-berikut").onclick = () => {
    if (indeksFlashcard < daftarFlashcard.length - 1) {
      indeksFlashcard++;
      perbaruiTampilanFlashcard(false);
    }
  };
  el("tombol-acak-flashcard").onclick = () => {
    acakArray(daftarFlashcard);
    indeksFlashcard = 0;
    perbaruiTampilanFlashcard(false);
  };
  el("tombol-ke-game").onclick = () => {
    el("judul-game").textContent = judulAktif;
    tampilkanLayar("layar-game");
    mulaiGame(4);
  };

  // Mode Game Memori
  el("kembali-dari-game").onclick = () => { tampilBeranda(); tampilkanLayar("layar-beranda"); };
  el("tombol-ke-belajar").onclick = mulaiModeBelajar;
  document.querySelectorAll(".tombol-level").forEach(btn => {
    btn.onclick = () => mulaiGame(Number(btn.dataset.level));
  });
  el("tombol-acak-ulang").onclick = () => mulaiGame(level);
  el("tombol-jeda").onclick = toggleJeda;
  el("tombol-lanjut-jeda").onclick = toggleJeda;
  el("tombol-hint").onclick = pakaiPetunjuk;

  // Modal Menang
  el("tombol-ulang-level").onclick = () => mulaiGame(level);
  el("lanjut").onclick = () => mulaiGame(level + 2);
  el("tombol-ulangi-flashcard").onclick = () => {
    el("modal-menang").hidden = true;
    mulaiModeBelajar();
  };
  el("tombol-tutup-menang").onclick = () => {
    el("modal-menang").hidden = true;
    tampilBeranda();
    tampilkanLayar("layar-beranda");
  };

  // Aksesibilitas keyboard (Escape untuk tutup modal, panah & spasi di flashcard)
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      el("modal-materi").hidden = true;
      el("modal-rekor").hidden = true;
      el("modal-menang").hidden = true;
    }
    if (!el("layar-belajar").hidden && el("modal-materi").hidden) {
      if (e.code === "Space" && document.activeElement?.tagName !== "BUTTON") {
        e.preventDefault();
        balikFlashcard();
      } else if (e.key === "ArrowRight") {
        el("flashcard-berikut").click();
      } else if (e.key === "ArrowLeft") {
        el("flashcard-sebelum").click();
      }
    }
  });
});
