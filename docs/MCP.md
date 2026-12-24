# Kelola greatbalivillas.com lewat Claude

Situs ini punya server MCP sendiri di `https://www.greatbalivillas.com/api/mcp`. Orang yang punya key bisa mengedit isi situs dan SEO-nya dengan ngobrol di Claude.

## Menyambungkan Claude

Bisa dipakai di semua plan Claude, termasuk Free (Free hanya boleh satu custom connector).

1. Buka Claude, masuk ke **Settings → Connectors**, klik **Add**, lalu **Add custom connector**.
2. Isi nama `Great Bali Villas` dan URL `https://www.greatbalivillas.com/api/mcp` (harus pakai `www`).
3. Klik **Continue**, pilih cara masuk **API key**, tempel key-nya, dan biarkan **Send as** di `Authorization: Bearer`.
4. Klik **Add**.

Di Claude Code:

```powershell
claude mcp add --transport http great-bali-villas https://www.greatbalivillas.com/api/mcp --header "Authorization: Bearer KEY_KAMU"
```

Key itu setara dengan akses edit ke situs. Satu orang satu key, jangan dibagikan.

## Yang bisa diminta

- "Audit SEO situsnya, mulai dari yang paling penting."
- "Perbaiki title dan description semua villa di Canggu, tunjukkan dulu sebelum dipublish."
- "Tulis artikel tentang tempat menginap di Uluwatu, dengan link ke villa kita di sana."
- "Ganti harga harian villa X jadi 2.500.000."
- "Sembunyikan villa Y dari situs."
- "Alihkan alamat lama /property/abc ke villa Z."
- "Batalkan perubahan terakhir."

Perubahan tampil di situs dalam satu sampai tiga menit dan tersimpan di riwayat, jadi bisa dibatalkan.

## Yang tidak bisa

Desain dan layout, nomor kontak, dan tabel paket di halaman Villa Management. Itu ada di kode.

## Untuk developer

Konten ada di `src/data/*.json`. Tiap perubahan dari MCP jadi satu commit di `main` bertanda `Via: Claude MCP (nama)`, lalu Vercel deploy. Jalankan `git pull` sebelum mengedit file itu di lokal.

Environment variable di Vercel (Production, tipe Sensitive), berlaku setelah redeploy:

| Nama | Isi |
| --- | --- |
| `MCP_GITHUB_TOKEN` | Fine-grained token GitHub dari akun pemilik repo, hanya repo ini, izin Contents: Read and write dan Commit statuses: Read |
| `MCP_KEYS` | Pasangan `nama:hash` dipisah koma, dari `node scripts/mcp-key.mjs <nama>` |

- **Menambah orang:** jalankan script itu lagi, tambahkan barisnya ke `MCP_KEYS`, lalu redeploy.
- **Mencabut akses:** hapus baris orang itu dari `MCP_KEYS`, lalu redeploy.
- **Batas:** 30 perubahan per jam, karena tiap perubahan membangun ulang situs.
- `MCP_GITHUB_BRANCH` (opsional) mengarahkan ke branch lain untuk pengujian, defaultnya `main`.
