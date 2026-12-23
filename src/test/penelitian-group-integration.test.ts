// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    clickFormElement,
    findFormApiCall,
    flushFormEvents,
    resetFormDom,
    setFormInputValue,
    suratTugasDraftResponse,
    type FormApiCall,
} from './form-test-harness';

const m = vi.hoisted(() => ({
    apiCalls: [] as FormApiCall[],
    draftJson: {} as Record<string, unknown>,
    saved: {} as Record<string, unknown>,
    warnings: [] as string[],
}));

const BASE = '/api/mahasiswa/surat-izin-penelitian';
const response = (payload: unknown, ok = true): Response => ({
    ok,
    status: ok ? 200 : 422,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
    clone() { return this; },
} as unknown as Response);

vi.mock('../shared/api-client', () => ({
    apiFetch: vi.fn(async (rawUrl: string, options: { method?: string; body?: unknown } = {}) => {
        m.apiCalls.push({ url: rawUrl, method: options.method, body: options.body });
        const url = rawUrl.split('?')[0];
        if (url === `${BASE}/lookup-nim`) {
            return response({ member: { nim: 'A1', nama: 'Anggota <Satu>', prodi: 'TRE', kode_prodi: 'TRE' } });
        }
        if (url === `${BASE}/draft` && !options.method) return response(m.draftJson);
        if (url === `${BASE}/draft`) return response({ application: m.saved });
        if (url === `${BASE}/submit`) return response({ application: { ...m.saved, status: 'Submitted' } });
        if (url === `${BASE}/9`) return response({ application: { ...m.saved, status: 'Submitted' }, profile_summary: {} });
        return response({ applications: [] });
    }),
}));
vi.mock('../dashboard/DashboardLayout', () => ({
    renderDashboardLayout: vi.fn((_title: string, content: string) => {
        document.body.innerHTML = `<div id="app-root">${content}</div>`;
    }),
}));
vi.mock('../shared/protected-pdf-viewer', () => ({
    renderProtectedPdfViewer: () => '',
    attachProtectedPdfViewer: () => () => undefined,
}));
vi.mock('../shared/toast', () => ({
    showError: vi.fn(),
    showSuccess: vi.fn(),
    showWarning: vi.fn((message: string) => m.warnings.push(message)),
}));

import { renderSuratIzinPenelitianForm } from '../mahasiswa/SuratIzinPenelitianForm';
import { buildSuratIzinPenelitianReviewerView } from '../shared/surat-izin-penelitian-reviewer';

const FIELDS: Record<string, string> = {
    nama_penerima: 'Direktur Utama',
    jabatan_penerima: 'Direktur Utama',
    nama_instansi: 'RSA UGM',
    alamat_jalan: 'Jl. Kabupaten',
    alamat_kelurahan: 'Trihanggo',
    alamat_kecamatan: 'Gamping',
    alamat_kota_kabupaten: 'Sleman',
    alamat_provinsi: 'DIY',
    kode_pos: '55291',
    judul_proyek_akhir: 'Judul Pengaju',
    objek_penelitian: 'di RSA UGM',
    dosen_pembimbing: 'Ir. Dosen',
    tgl_mulai: '2026-12-10',
    tgl_selesai: '2027-02-10',
};
const member = { nim: 'A1', nama: 'Anggota <Satu>', prodi: 'TRE', kode_prodi: 'TRE', judul: 'Judul Anggota' };

const openStep2 = async (application: Record<string, unknown> | null = null) => {
    m.draftJson = suratTugasDraftResponse(application);
    await renderSuratIzinPenelitianForm({ jenis: 'kelompok' });
    clickFormElement('btn-next-step');
};

beforeEach(() => {
    resetFormDom();
    m.apiCalls = [];
    m.warnings = [];
    m.saved = { id: 9, status: 'Draft', ...FIELDS, jenis_pengajuan: 'kelompok', anggota_kelompok: [member], ethical_clearance: true };
});

describe('Surat Izin Penelitian kelompok', () => {
    it('adds a member by NIM with their own judul, then saves and submits as kelompok', async () => {
        await openStep2();
        expect(findFormApiCall(m.apiCalls, `${BASE}/draft?jenis=kelompok`)).toBeDefined();
        expect(document.getElementById('data_dibutuhkan')).toBeNull();
        Object.entries(FIELDS).forEach(([id, value]) => setFormInputValue(id, value));

        clickFormElement('btn-next-step');
        expect(m.warnings.at(-1)).toContain('minimal 1 anggota');

        setFormInputValue('penelitian-group-nim', ' a1 ');
        document.getElementById('penelitian-group-nim')?.dispatchEvent(new Event('input'));
        clickFormElement('penelitian-group-lookup');
        await flushFormEvents();
        expect(m.apiCalls.at(-1)?.url).toBe(`${BASE}/lookup-nim?nim=A1`);
        document.getElementById('judul_proyek_akhir')?.dispatchEvent(new Event('input'));
        clickFormElement('penelitian-group-add');
        expect((document.getElementById('judul_proyek_akhir') as HTMLTextAreaElement).value).toBe('Judul Pengaju');
        expect(document.body.innerHTML).toContain('Anggota &lt;Satu&gt;');

        clickFormElement('btn-next-step');
        expect(m.warnings.at(-1)).toBe('Judul penelitian Anggota <Satu> wajib diisi.');

        setFormInputValue('penelitian-judul-0', 'Judul Anggota');
        document.getElementById('penelitian-judul-0')?.dispatchEvent(new Event('input'));
        const checkbox = document.getElementById('ethical_clearance') as HTMLInputElement;
        checkbox.checked = true;
        checkbox.dispatchEvent(new Event('change'));
        clickFormElement('btn-next-step');
        await flushFormEvents();

        const body = findFormApiCall(m.apiCalls, `${BASE}/draft`, 'POST')?.body as FormData;
        expect(body.get('jenis_pengajuan')).toBe('kelompok');
        expect(JSON.parse(String(body.get('anggota_kelompok')))).toEqual([{ nim: 'A1', judul: 'Judul Anggota' }]);
        expect(body.get('ethical_clearance')).toBe('1');
        expect(body.get('nama_instansi')).toBe('RSA UGM');
        expect(body.get('objek_penelitian')).toBe('di RSA UGM');

        expect(document.body.textContent).toContain('Tinjau Pengajuan');
        expect(document.body.textContent).toContain('Judul Anggota');
        const agree = document.getElementById('agreement-checkbox') as HTMLInputElement;
        agree.checked = true;
        agree.dispatchEvent(new Event('change'));
        clickFormElement('btn-next-step');
        await flushFormEvents();
        expect(findFormApiCall(m.apiCalls, `${BASE}/submit?jenis=kelompok`, 'POST')).toBeDefined();
        expect(document.body.textContent).toContain('Surat Izin Penelitian (Kelompok)');
    });

    it('restores a saved group and lets the student remove a member', async () => {
        await openStep2(m.saved);
        expect((document.getElementById('penelitian-judul-0') as HTMLTextAreaElement).value).toBe('Judul Anggota');
        expect((document.getElementById('ethical_clearance') as HTMLInputElement).checked).toBe(true);
        (document.querySelector('[data-remove-member="A1"]') as HTMLElement).click();
        expect(document.getElementById('penelitian-judul-0')).toBeNull();
    });

    it('shows reviewers every member with their judul', () => {
        const options = {
            subtitle: '', statusContext: 'tendik-review' as const, backButtonId: 'b', backButtonLabel: 'b',
            generatedPreviewRootId: 'p', generatedPreviewEndpointUrl: '/p', actionTitle: 'a',
        };
        const view = buildSuratIzinPenelitianReviewerView(m.saved as never, options);
        expect(view.title).toBe('Review Surat Izin Penelitian (Kelompok)');
        expect(view.detailSections?.[0]).toContain('Judul Anggota');
        expect(view.detailTextBlocks?.map((block) => block.label)).toEqual(['Alamat Jalan', 'Tempat/Objek Penelitian']);

        const individual = buildSuratIzinPenelitianReviewerView({ ...m.saved, jenis_pengajuan: 'individu' } as never, options);
        expect(individual.title).toBe('Review Surat Izin Penelitian');
        expect(individual.detailSections).toBeUndefined();
    });
});
