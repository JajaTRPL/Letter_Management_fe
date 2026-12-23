import { cleanAddressPart, cleanJabatanPenerima } from './formatters';
import type { PenelitianGroupDraft } from './penelitian-group';

// Surat Izin Penelitian (proyek akhir/TA) — individu or kelompok, no supporting
// documents. The recipient address uses the same structured parts as Surat
// Pengantar Magang so the letter template can lay them out the same way.

export interface SuratIzinPenelitianDraftValues {
    nama_penerima: string;
    jabatan_penerima: string;
    nama_instansi: string;
    alamat_jalan: string;
    alamat_kelurahan: string;
    alamat_kecamatan: string;
    alamat_kota_kabupaten: string;
    alamat_provinsi: string;
    kode_pos: string;
    judul_proyek_akhir: string;
    objek_penelitian: string;
    data_dibutuhkan: string;
    dosen_pembimbing: string;
    tgl_mulai: string;
    tgl_selesai: string;
}

export type SuratIzinPenelitianDraftSource = {
    [K in keyof SuratIzinPenelitianDraftValues]?: string | null;
};

export const SURAT_IZIN_PENELITIAN_MAHASISWA_ENDPOINTS = {
    applications: '/api/mahasiswa/surat-izin-penelitian/applications',
    draft: '/api/mahasiswa/surat-izin-penelitian/draft',
    submit: '/api/mahasiswa/surat-izin-penelitian/submit',
    detail: (applicationId: number | string): string => `/api/mahasiswa/surat-izin-penelitian/${applicationId}`,
} as const;

// Mirrors SuratIzinPenelitianApplication::FIELD_MAX_LENGTHS on the backend.
export const SURAT_IZIN_PENELITIAN_FIELD_MAX_LENGTHS: Partial<Record<keyof SuratIzinPenelitianDraftValues, number>> = {
    nama_penerima: 150,
    jabatan_penerima: 150,
    nama_instansi: 150,
    alamat_jalan: 200,
    alamat_kelurahan: 100,
    alamat_kecamatan: 100,
    alamat_kota_kabupaten: 100,
    alamat_provinsi: 100,
    kode_pos: 10,
    objek_penelitian: 300,
    judul_proyek_akhir: 300,
    dosen_pembimbing: 150,
    data_dibutuhkan: 600,
};

export const SURAT_IZIN_PENELITIAN_ADDRESS_PART_FIELDS = [
    'alamat_jalan',
    'alamat_kelurahan',
    'alamat_kecamatan',
    'alamat_kota_kabupaten',
    'alamat_provinsi',
    'kode_pos',
] as const;

const FIELD_KEYS: readonly (keyof SuratIzinPenelitianDraftValues)[] = [
    'nama_penerima',
    'jabatan_penerima',
    'nama_instansi',
    'alamat_jalan',
    'alamat_kelurahan',
    'alamat_kecamatan',
    'alamat_kota_kabupaten',
    'alamat_provinsi',
    'kode_pos',
    'judul_proyek_akhir',
    'objek_penelitian',
    'data_dibutuhkan',
    'dosen_pembimbing',
    'tgl_mulai',
    'tgl_selesai',
];

export function emptySuratIzinPenelitianDraftValues(): SuratIzinPenelitianDraftValues {
    return Object.fromEntries(FIELD_KEYS.map((key) => [key, ''])) as unknown as SuratIzinPenelitianDraftValues;
}

export function mapSuratIzinPenelitianDraftValues(source: SuratIzinPenelitianDraftSource): SuratIzinPenelitianDraftValues {
    const values = emptySuratIzinPenelitianDraftValues();
    for (const key of FIELD_KEYS) {
        values[key] = key === 'tgl_mulai' || key === 'tgl_selesai'
            ? isoDateOnly(source[key])
            : valueOrEmpty(source[key]);
    }
    for (const key of SURAT_IZIN_PENELITIAN_ADDRESS_PART_FIELDS) {
        values[key] = cleanAddressPart(values[key]);
    }
    return values;
}

export function createSuratIzinPenelitianDraftPayload(
    values: SuratIzinPenelitianDraftValues,
    group?: PenelitianGroupDraft,
): FormData {
    const body = new FormData();
    for (const key of FIELD_KEYS) {
        let value = values[key];
        if ((SURAT_IZIN_PENELITIAN_ADDRESS_PART_FIELDS as readonly string[]).includes(key)) {
            value = cleanAddressPart(value);
        } else if (key === 'nama_penerima') {
            value = cleanJabatanPenerima(value);
        }
        body.append(key, value);
    }
    if (group) {
        const isKelompok = group.jenis === 'kelompok';
        body.append('jenis_pengajuan', group.jenis);
        body.append('anggota_kelompok', JSON.stringify(
            isKelompok ? group.anggota.map(({ nim, judul }) => ({ nim, judul })) : [],
        ));
        body.append('ethical_clearance', isKelompok && group.ethicalClearance ? '1' : '0');
    }
    return body;
}

function valueOrEmpty(value?: string | null): string {
    return value ? String(value) : '';
}

function isoDateOnly(value?: string | null): string {
    const match = valueOrEmpty(value).match(/\d{4}-\d{2}-\d{2}/);
    return match ? match[0] : '';
}
