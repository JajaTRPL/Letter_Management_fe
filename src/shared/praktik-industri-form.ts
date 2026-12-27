import {
    getSelectedSupportingDocumentFile,
    perDocumentMaxBytes,
    type SupportingDocumentUploadDefinition,
    type SupportingDocumentUploadState,
} from './supporting-document-upload';
import {
    existingSupportingDocumentValue,
    type SupportingDocumentMetadataMap,
} from './supporting-document-metadata';
import type { MagangGroupMember, MagangJenisPengajuan } from './magang-group';
import { cleanAddressPart, cleanJabatanPenerima } from './formatters';

export interface PraktikIndustriDraftValues {
    jabatan_penerima: string;
    nama_perusahaan: string;
    alamat_jalan: string;
    alamat_kelurahan: string;
    alamat_kecamatan: string;
    alamat_kota_kabupaten: string;
    alamat_provinsi: string;
    kode_pos: string;
    peran: string;
    tgl_mulai: string;
    tgl_selesai: string;
    dosen_pembimbing_dpa: string;
}

export interface PraktikIndustriDraftSource {
    supporting_documents?: SupportingDocumentMetadataMap | null;
    nama_penerima?: string | null;
    jabatan_penerima?: string | null;
    nama_perusahaan?: string | null;
    alamat_jalan?: string | null;
    alamat_kelurahan?: string | null;
    alamat_kecamatan?: string | null;
    alamat_kota_kabupaten?: string | null;
    alamat_provinsi?: string | null;
    kode_pos?: string | null;
    peran?: string | null;
    tgl_mulai?: string | null;
    tgl_selesai?: string | null;
    dosen_pembimbing_dpa?: string | null;
}

export const PRAKTIK_INDUSTRI_MAHASISWA_ENDPOINTS = {
    applications: '/api/mahasiswa/surat-pengantar-praktik-industri/applications',
    draft: '/api/mahasiswa/surat-pengantar-praktik-industri/draft',
    submit: '/api/mahasiswa/surat-pengantar-praktik-industri/submit',
    detail: (applicationId: number | string): string => `/api/mahasiswa/surat-pengantar-praktik-industri/${applicationId}`,
} as const;

export const PRAKTIK_INDUSTRI_SUPPORTING_DOCUMENT_UPLOADS: readonly SupportingDocumentUploadDefinition[] = [
    {
        key: 'proposal',
        inputName: 'proposal_kegiatan_praktik_industri',
        label: 'Proposal Kegiatan Praktik Industri',
        requiredOnSubmit: true,
        accept: 'application/pdf',
        maxSizeBytes: perDocumentMaxBytes(1),
    },
];

export function emptyPraktikIndustriDraftValues(): PraktikIndustriDraftValues {
    return {
        jabatan_penerima: '',
        nama_perusahaan: '',
        alamat_jalan: '',
        alamat_kelurahan: '',
        alamat_kecamatan: '',
        alamat_kota_kabupaten: '',
        alamat_provinsi: '',
        kode_pos: '',
        peran: '',
        tgl_mulai: '',
        tgl_selesai: '',
        dosen_pembimbing_dpa: '',
    };
}

export function mapPraktikIndustriDraftValues(source: PraktikIndustriDraftSource): PraktikIndustriDraftValues {
    return {
        jabatan_penerima: cleanJabatanPenerima(source.jabatan_penerima) || cleanJabatanPenerima(source.nama_penerima),
        nama_perusahaan: valueOrEmpty(source.nama_perusahaan),
        alamat_jalan: cleanAddressPart(source.alamat_jalan),
        alamat_kelurahan: cleanAddressPart(source.alamat_kelurahan),
        alamat_kecamatan: cleanAddressPart(source.alamat_kecamatan),
        alamat_kota_kabupaten: cleanAddressPart(source.alamat_kota_kabupaten),
        alamat_provinsi: cleanAddressPart(source.alamat_provinsi),
        kode_pos: cleanAddressPart(source.kode_pos),
        peran: valueOrEmpty(source.peran),
        tgl_mulai: isoDateOnly(source.tgl_mulai),
        tgl_selesai: isoDateOnly(source.tgl_selesai),
        dosen_pembimbing_dpa: valueOrEmpty(source.dosen_pembimbing_dpa),
    };
}

export function praktikIndustriExistingSupportingDocumentValues(
    source: PraktikIndustriDraftSource,
): SupportingDocumentUploadState['existingValues'] {
    return {
        proposal: existingSupportingDocumentValue({
            metadata: source.supporting_documents,
            documentKey: 'proposal',
        }),
    };
}

export type PraktikIndustriDraftGroup = {
    jenis: MagangJenisPengajuan;
    anggota: readonly MagangGroupMember[];
};

export function createPraktikIndustriDraftPayload(
    values: PraktikIndustriDraftValues,
    uploadState: SupportingDocumentUploadState,
    group?: PraktikIndustriDraftGroup,
): FormData {
    const body = new FormData();

    // Only NIMs go up: the backend re-reads names and prodi from the database.
    if (group) {
        body.append('jenis_pengajuan', group.jenis);
        body.append(
            'anggota_kelompok',
            JSON.stringify(group.jenis === 'kelompok' ? group.anggota.map((member) => member.nim) : []),
        );
    }

    body.append('jabatan_penerima', cleanJabatanPenerima(values.jabatan_penerima));
    body.append('nama_perusahaan', values.nama_perusahaan);
    body.append('alamat_jalan', cleanAddressPart(values.alamat_jalan));
    body.append('alamat_kelurahan', cleanAddressPart(values.alamat_kelurahan));
    body.append('alamat_kecamatan', cleanAddressPart(values.alamat_kecamatan));
    body.append('alamat_kota_kabupaten', cleanAddressPart(values.alamat_kota_kabupaten));
    body.append('alamat_provinsi', cleanAddressPart(values.alamat_provinsi));
    body.append('kode_pos', cleanAddressPart(values.kode_pos));
    body.append('peran', values.peran);
    body.append('tgl_mulai', values.tgl_mulai);
    body.append('tgl_selesai', values.tgl_selesai);
    body.append('dosen_pembimbing_dpa', values.dosen_pembimbing_dpa);

    // The form asks for one recipient (jabatan); nama_penerima mirrors it.
    body.append('nama_penerima', cleanJabatanPenerima(values.jabatan_penerima));

    for (const definition of PRAKTIK_INDUSTRI_SUPPORTING_DOCUMENT_UPLOADS) {
        const file = getSelectedSupportingDocumentFile(uploadState, definition.key);
        if (file) body.append(definition.inputName, file);
    }

    return body;
}

function isoDateOnly(value?: string | null): string {
    const match = valueOrEmpty(value).match(/\d{4}-\d{2}-\d{2}/);
    return match ? match[0] : '';
}

function valueOrEmpty(value?: string | null): string {
    return value ? String(value) : '';
}
