// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    clickFormElement,
    findFormApiCall,
    flushFormEvents,
    formDataKeys,
    resetFormDom,
    setFormInputValue,
    suratTugasDraftResponse,
    type FormApiCall,
} from './form-test-harness';

const m = vi.hoisted(() => ({
    apiCalls: [] as FormApiCall[],
    draftJson: {} as Record<string, unknown>,
    savedApplication: {} as Record<string, unknown>,
    detailApplication: {} as Record<string, unknown>,
    warnings: [] as string[],
    viewerUrls: [] as string[],
}));

vi.mock('../shared/api-client', () => ({
    apiFetch: vi.fn(async (rawUrl: string, options: { method?: string; body?: unknown; isFormData?: boolean } = {}) => {
        // Draft/submit carry ?jenis=individu|kelompok; match on the path.
        const url = rawUrl.split('?')[0];
        m.apiCalls.push({ url: rawUrl, method: options.method, body: options.body, isFormData: options.isFormData });

        if (url === '/api/mahasiswa/surat-izin-penelitian/draft' && !options.method) {
            return response(m.draftJson);
        }
        if (url === '/api/mahasiswa/surat-izin-penelitian/applications') {
            return response({ applications: [] });
        }
        if (url === '/api/mahasiswa/surat-izin-penelitian/draft' && options.method === 'POST') {
            return response({ application: m.savedApplication });
        }
        if (url === '/api/mahasiswa/surat-izin-penelitian/submit' && options.method === 'POST') {
            return response({ application: { ...m.savedApplication, status: 'Submitted' } });
        }
        if (url === '/api/mahasiswa/surat-izin-penelitian/9') {
            return response({ application: m.detailApplication, profile_summary: {} });
        }

        return response({});
    }),
}));

vi.mock('../dashboard/DashboardLayout', () => ({
    renderDashboardLayout: vi.fn((_title: string, content: string) => {
        document.body.innerHTML = `<div id="app-root">${content}</div>`;
    }),
}));

vi.mock('../shared/protected-pdf-viewer', () => ({
    renderProtectedPdfViewer: (id: string) => `<div id="${id}" data-protected-pdf-viewer></div>`,
    attachProtectedPdfViewer: vi.fn((opts: { endpointUrl: string }) => { m.viewerUrls.push(opts.endpointUrl); return () => undefined; }),
}));

vi.mock('../shared/toast', () => ({
    showError: vi.fn(),
    showSuccess: vi.fn(),
    showWarning: vi.fn((message: string) => m.warnings.push(message)),
}));

import { renderSuratIzinPenelitianDetail, renderSuratIzinPenelitianForm } from '../mahasiswa/SuratIzinPenelitianForm';

const response = (payload: unknown): Response => ({
    ok: true,
    status: 200,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
    blob: async () => new Blob(),
} as unknown as Response);

const FIELDS: Record<string, string> = {
    nama_penerima: 'Dr. Budi Santoso',
    jabatan_penerima: 'Kepala Dinas',
    nama_instansi: 'Dinas Kominfo Sleman',
    alamat_jalan: 'Jl. Magelang KM 10',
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
};

const savedApplication = (overrides: Record<string, unknown> = {}) => ({
    id: 9,
    status: 'Draft',
    ...FIELDS,
    ...overrides,
});

const mount = async (application: Record<string, unknown> | null = null): Promise<void> => {
    m.draftJson = suratTugasDraftResponse(application);
    await renderSuratIzinPenelitianForm();
};

const fillAll = (overrides: Record<string, string> = {}): void => {
    for (const [id, value] of Object.entries({ ...FIELDS, ...overrides })) {
        setFormInputValue(id, value);
    }
};

beforeEach(() => {
    resetFormDom();
    m.apiCalls = [];
    m.savedApplication = savedApplication();
    m.detailApplication = savedApplication({ status: 'Submitted' });
    m.warnings = [];
    m.viewerUrls = [];
});

describe('Surat Izin Penelitian Mahasiswa form integration', () => {
    it('mounts on its own endpoints and renders recipient, address and research fields without uploads', async () => {
        await mount();
        expect(m.apiCalls.map((call) => call.url)).toEqual([
            '/api/mahasiswa/surat-izin-penelitian/draft',
            '/api/mahasiswa/surat-izin-penelitian/applications',
        ]);

        clickFormElement('btn-next-step');
        for (const id of Object.keys(FIELDS)) {
            expect(document.getElementById(id)).not.toBeNull();
        }
        expect(document.querySelector('input[type="file"]')).toBeNull();
        expect((document.getElementById('data_dibutuhkan') as HTMLTextAreaElement).maxLength).toBe(600);
        expect((document.getElementById('kode_pos') as HTMLInputElement).maxLength).toBe(10);
    });

    it('blocks save while a required field is empty', async () => {
        await mount();
        clickFormElement('btn-next-step');
        fillAll({ data_dibutuhkan: '' });
        clickFormElement('btn-next-step');
        await flushFormEvents();

        expect(findFormApiCall(m.apiCalls, '/api/mahasiswa/surat-izin-penelitian/draft', 'POST')).toBeUndefined();
        expect(m.warnings).toContain('Data yang Dibutuhkan wajib diisi.');
    });

    it('blocks an end date before the start date', async () => {
        await mount();
        clickFormElement('btn-next-step');
        fillAll({ tgl_mulai: '2027-02-05', tgl_selesai: '2027-01-05' });
        clickFormElement('btn-next-step');
        await flushFormEvents();

        expect(findFormApiCall(m.apiCalls, '/api/mahasiswa/surat-izin-penelitian/draft', 'POST')).toBeUndefined();
        expect(m.warnings).toContain('Tanggal Selesai harus pada atau setelah Tanggal Mulai.');
    });

    it('saves the draft with exactly the letter fields, then submits', async () => {
        await mount();
        clickFormElement('btn-next-step');
        fillAll();
        clickFormElement('btn-next-step');
        await flushFormEvents();

        const call = findFormApiCall(m.apiCalls, '/api/mahasiswa/surat-izin-penelitian/draft', 'POST');
        expect(call?.isFormData).toBe(true);
        expect(formDataKeys(call?.body)).toEqual([...Object.keys(FIELDS), 'anggota_kelompok', 'ethical_clearance', 'jenis_pengajuan'].sort());
        expect(document.body.innerHTML).toContain('Sistem Informasi Layanan Publik');

        clickFormElement('agreement-checkbox');
        clickFormElement('btn-next-step');
        await flushFormEvents();
        expect(findFormApiCall(m.apiCalls, '/api/mahasiswa/surat-izin-penelitian/submit?jenis=individu', 'POST')).toBeDefined();
    });

    it('reopens a revision draft with the saved values', async () => {
        await mount(savedApplication({ status: 'Revision', revision_note: 'Perbaiki alamat.' }));
        expect(document.body.innerHTML).toContain('Perbaiki alamat.');
        clickFormElement('btn-next-step');
        expect((document.getElementById('nama_instansi') as HTMLInputElement).value).toBe('Dinas Kominfo Sleman');
        expect((document.getElementById('judul_proyek_akhir') as HTMLTextAreaElement).value).toBe('Sistem Informasi Layanan Publik');
    });
});

describe('Surat Izin Penelitian Mahasiswa detail', () => {
    it('renders the submitted data and no supporting-document card', async () => {
        await renderSuratIzinPenelitianDetail(9);
        const html = document.body.innerHTML;
        expect(html).toContain('Surat Izin Penelitian');
        expect(html).toContain('Dinas Kominfo Sleman');
        expect(html).toContain('Data jumlah pengguna layanan');
        expect(html).not.toContain('Dokumen Pendukung');
        expect(m.viewerUrls).toEqual([]);
    });

    it('previews and offers download from its own endpoints once completed', async () => {
        m.detailApplication = savedApplication({
            status: 'Completed',
            nomor_surat: 'IP/1',
            retention_summary: {
                completed_at: '2027-01-01T00:00:00.000Z',
                final_download_available: true,
                final_download_expires_at: '2027-02-01T00:00:00.000Z',
                final_download_state: 'active',
                supporting_documents_state: 'retained',
                intermediate_artifacts_state: 'retained',
            },
        });
        await renderSuratIzinPenelitianDetail(9);
        expect(document.body.innerHTML).toContain('IP/1');
        expect(document.getElementById('btn-download-document')).not.toBeNull();
        expect(m.viewerUrls).toEqual(['/api/mahasiswa/surat-izin-penelitian/9/generated-preview']);
    });
});
