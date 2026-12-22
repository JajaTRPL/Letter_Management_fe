import { describe, expect, it } from 'vitest';
import {
    createSuratIzinPenelitianDraftPayload,
    emptySuratIzinPenelitianDraftValues,
    mapSuratIzinPenelitianDraftValues,
    SURAT_IZIN_PENELITIAN_FIELD_MAX_LENGTHS,
    SURAT_IZIN_PENELITIAN_MAHASISWA_ENDPOINTS,
} from '../surat-izin-penelitian-form';
import {
    buildSuratIzinPenelitianReviewerView,
    createSuratIzinPenelitianTextActions,
    getSuratIzinPenelitianReviewerIdentity,
    suratIzinPenelitianActionSummaryRows,
    type SuratIzinPenelitianApplication,
} from '../surat-izin-penelitian-reviewer';
import {
    getLetterLabel,
    isSuratIzinPenelitianLetter,
    isSuratTugasLetter,
    LETTER_TYPES,
    LETTER_WORKFLOW_STATUS,
} from '../letter-workflow';
import { resolveLetterRegistry, mahasiswaEndpointPrefixFor } from '../letter-registry';

const app = (overrides: Partial<SuratIzinPenelitianApplication> = {}): SuratIzinPenelitianApplication => ({
    id: 7,
    status: LETTER_WORKFLOW_STATUS.SUBMITTED,
    nama_penerima: 'Dr. Budi Santoso',
    jabatan_penerima: 'Kepala Dinas',
    nama_instansi: 'Dinas Kominfo Sleman',
    alamat_jalan: 'Jl. Magelang KM 10,',
    alamat_kelurahan: 'Tridadi',
    alamat_kecamatan: 'Sleman',
    alamat_kota_kabupaten: 'Sleman',
    alamat_provinsi: 'D.I. Yogyakarta',
    kode_pos: '55511',
    judul_proyek_akhir: 'Sistem Informasi Layanan Publik',
    objek_penelitian: 'Layanan administrasi kependudukan',
    data_dibutuhkan: 'Data jumlah pengguna layanan',
    dosen_pembimbing: 'Ir. Siti Aminah, M.T.',
    tgl_mulai: '2027-01-05',
    tgl_selesai: '2027-02-05',
    nomor_surat: null,
    mahasiswa_profile: { nama_lengkap: 'Andi', nim: '21/123456/SV/12345' },
    ...overrides,
});

describe('surat izin penelitian letter type', () => {
    it('has its own key, label and predicate, distinct from Surat Tugas', () => {
        expect(LETTER_TYPES.SURAT_IZIN_PENELITIAN).toBe('surat-izin-penelitian');
        expect(getLetterLabel('surat-izin-penelitian')).toBe('Surat Izin Penelitian');
        expect(isSuratIzinPenelitianLetter('surat-izin-penelitian')).toBe(true);
        expect(isSuratIzinPenelitianLetter('surat-tugas')).toBe(false);
        expect(isSuratTugasLetter('surat-izin-penelitian')).toBe(false);
    });

    it('resolves its own registry entry and mahasiswa endpoint prefix', () => {
        expect(resolveLetterRegistry('surat-izin-penelitian')?.key).toBe('surat-izin-penelitian');
        expect(mahasiswaEndpointPrefixFor('surat-izin-penelitian')).toBe('/api/mahasiswa/surat-izin-penelitian');
        expect(SURAT_IZIN_PENELITIAN_MAHASISWA_ENDPOINTS.detail(3)).toBe('/api/mahasiswa/surat-izin-penelitian/3');
    });
});

describe('surat-izin-penelitian-form adapter', () => {
    it('starts empty and maps API values with ISO dates and cleaned address parts', () => {
        expect(Object.values(emptySuratIzinPenelitianDraftValues()).every((v) => v === '')).toBe(true);

        const mapped = mapSuratIzinPenelitianDraftValues({
            ...app(),
            tgl_mulai: '2027-01-05T00:00:00.000000Z',
            alamat_provinsi: 'D.I. Yogyakarta;',
        });
        expect(mapped.tgl_mulai).toBe('2027-01-05');
        expect(mapped.alamat_jalan).toBe('Jl. Magelang KM 10');
        expect(mapped.alamat_provinsi).toBe('D.I. Yogyakarta');
        expect(mapped.judul_proyek_akhir).toBe('Sistem Informasi Layanan Publik');
    });

    it('builds a draft payload with every field and no supporting documents', () => {
        const values = mapSuratIzinPenelitianDraftValues(app());
        values.nama_penerima = 'Yth. Dr. Budi Santoso';
        values.kode_pos = '55511,';
        const body = createSuratIzinPenelitianDraftPayload(values);

        expect(body.get('nama_penerima')).toBe('Dr. Budi Santoso');
        expect(body.get('kode_pos')).toBe('55511');
        expect(body.get('nama_instansi')).toBe('Dinas Kominfo Sleman');
        expect(body.get('data_dibutuhkan')).toBe('Data jumlah pengguna layanan');
        expect(body.get('tgl_selesai')).toBe('2027-02-05');
        expect([...body.keys()]).toHaveLength(15);
        expect([...body.values()].some((v) => typeof v !== 'string')).toBe(false);
    });

    it('mirrors the backend length limits', () => {
        expect(SURAT_IZIN_PENELITIAN_FIELD_MAX_LENGTHS.data_dibutuhkan).toBe(600);
        expect(SURAT_IZIN_PENELITIAN_FIELD_MAX_LENGTHS.kode_pos).toBe(10);
        expect(SURAT_IZIN_PENELITIAN_FIELD_MAX_LENGTHS.judul_proyek_akhir).toBe(300);
    });
});

describe('surat-izin-penelitian-reviewer', () => {
    const options = {
        subtitle: 'x',
        statusContext: 'tendik-review' as const,
        backButtonId: 'back',
        backButtonLabel: 'Kembali',
        generatedPreviewRootId: 'preview-root',
        generatedPreviewEndpointUrl: '/api/tendik/surat-izin-penelitian/7/generated-preview',
        actionTitle: 'Tindakan',
    };

    it('shows recipient, address and research data without a supporting-document card', () => {
        const view = buildSuratIzinPenelitianReviewerView(app(), options);
        expect(view.title).toBe('Review Surat Izin Penelitian');
        const labels = view.detailRows.map((r) => r.label);
        expect(labels).toEqual(expect.arrayContaining(['Nama Penerima', 'Nama Instansi', 'Kode Pos', 'Dosen Pembimbing', 'Nomor Surat']));
        const blocks = Object.fromEntries((view.detailTextBlocks || []).map((b) => [b.label, b.value]));
        expect(blocks['Alamat Jalan']).toBe('Jl. Magelang KM 10');
        expect(blocks['Judul Proyek Akhir']).toBe('Sistem Informasi Layanan Publik');
        expect(view.supportingGalleryRootId).toBeUndefined();
        expect(view.supportingDocuments).toBeUndefined();
        expect(view.generatedPreview?.endpointUrl).toBe(options.generatedPreviewEndpointUrl);
    });

    it('hides the generated preview for drafts', () => {
        expect(buildSuratIzinPenelitianReviewerView(app({ status: 'Draft' }), options).generatedPreview).toBeUndefined();
    });

    it('builds revise/reject actions and summary rows for this letter', () => {
        const identity = getSuratIzinPenelitianReviewerIdentity(app());
        expect(identity.studentName).toBe('Andi');
        const actions = createSuratIzinPenelitianTextActions({
            audience: 'tendik',
            prefix: 'surat-izin-penelitian',
            endpointPrefix: '/api/tendik/surat-izin-penelitian/7',
            identity,
        });
        expect(actions.map((a) => a.endpointUrl)).toEqual([
            '/api/tendik/surat-izin-penelitian/7/revise',
            '/api/tendik/surat-izin-penelitian/7/reject',
        ]);
        const summary = suratIzinPenelitianActionSummaryRows(app(), identity);
        expect(summary.find((r) => r.label === 'Jenis Surat')?.value).toBe('Surat Izin Penelitian');
        expect(summary.find((r) => r.label === 'Tujuan')?.value).toBe('Dinas Kominfo Sleman');
    });
});
