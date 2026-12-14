// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    clickFormElement,
    createFormFile,
    findFormApiCall,
    flushFormEvents,
    magangDraftApplication,
    magangDraftResponse,
    resetFormDom,
    selectFormFile,
    setFormInputValue,
    type FormApiCall,
} from './form-test-harness';

const m = vi.hoisted(() => ({
    apiCalls: [] as FormApiCall[],
    draftJson: {} as Record<string, unknown>,
    savedApplication: {} as Record<string, unknown>,
    lookup: {} as Record<string, { ok: boolean; body: unknown }>,
    warnings: [] as string[],
}));

vi.mock('../shared/api-client', () => ({
    apiFetch: vi.fn(async (url: string, options: { method?: string; body?: unknown; isFormData?: boolean } = {}) => {
        m.apiCalls.push({ url, method: options.method, body: options.body, isFormData: options.isFormData });
        // Draft/submit now carry ?jenis=individu|kelompok; match on the path.
        const path = url.split('?')[0];

        if (url.startsWith('/api/mahasiswa/surat-pengantar-magang/lookup-nim?nim=')) {
            const nim = decodeURIComponent(url.split('nim=')[1] || '');
            const result = m.lookup[nim] ?? { ok: false, body: { message: `NIM ${nim} tidak terdaftar sebagai mahasiswa.` } };
            return response(result.body, result.ok ? 200 : 422);
        }
        if (path === '/api/mahasiswa/surat-pengantar-magang/draft' && !options.method) {
            return response(m.draftJson);
        }
        if (url === '/api/mahasiswa/surat-pengantar-magang/applications') {
            return response({ applications: [] });
        }
        if (path === '/api/mahasiswa/surat-pengantar-magang/draft' && options.method === 'POST') {
            return response({ application: m.savedApplication });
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
    renderProtectedPdfViewer: (id: string) => `<div id="${id}"></div>`,
    attachProtectedPdfViewer: vi.fn(() => () => undefined),
}));

vi.mock('../shared/supporting-document-gallery', () => ({
    renderSupportingDocumentGallery: (id: string) => `<div id="${id}"></div>`,
    attachSupportingDocumentGallery: vi.fn(() => () => undefined),
}));

vi.mock('../shared/toast', () => ({
    showError: vi.fn(),
    showSuccess: vi.fn(),
    showInfo: vi.fn(),
    showWarning: vi.fn((message: string) => m.warnings.push(message)),
}));

import { renderSuratPengantarMagangForm } from '../mahasiswa/SuratPengantarMagangForm';
import { chooseMagangJenis } from '../mahasiswa/AdministrasiSurat';
import {
    magangGroupMembersOf,
    magangLetterLabel,
    renderMagangGroupMembersTable,
} from '../shared/magang-group';
import { toMahasiswaListItem } from '../shared/mahasiswa-application-list';

const response = (payload: unknown, status = 200): Response => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
    clone() { return this; },
    headers: new Headers({ 'content-type': 'application/json' }),
    blob: async () => new Blob(),
} as unknown as Response);

const member = (nim: string, nama: string, prodi = 'TRPL') => ({ nim, nama, prodi, kode_prodi: prodi });

const fillRequiredFields = (): void => {
    setFormInputValue('jabatan_penerima', 'Direktur');
    setFormInputValue('nama_perusahaan', 'PT Contoh');
    setFormInputValue('alamat_jalan', 'Jl. Grafika No. 2');
    setFormInputValue('alamat_kelurahan', 'Sinduadi');
    setFormInputValue('alamat_kecamatan', 'Mlati');
    setFormInputValue('alamat_kota_kabupaten', 'Sleman');
    setFormInputValue('alamat_provinsi', 'D.I. Yogyakarta');
    setFormInputValue('kode_pos', '55281');
    setFormInputValue('peran', 'Intern');
    setFormInputValue('tgl_mulai', '2026-06-01');
    setFormInputValue('tgl_selesai', '2026-08-31');
    setFormInputValue('dosen_pembimbing_dpa', 'Dr. Test');
    selectFormFile('proposal_kegiatan_magang', createFormFile('proposal.pdf'));
};

const addMember = async (nim: string): Promise<void> => {
    setFormInputValue('magang-group-nim', nim);
    clickFormElement('magang-group-lookup');
    await flushFormEvents();
    const add = document.getElementById('magang-group-add');
    if (add) {
        add.click();
        await flushFormEvents();
    }
};

beforeEach(() => {
    resetFormDom();
    m.apiCalls = [];
    m.draftJson = magangDraftResponse();
    m.savedApplication = magangDraftApplication();
    m.lookup = {};
    m.warnings = [];
});

describe('Surat Pengantar Magang kelompok', () => {
    it('chooser modal resolves the picked type and null on cancel', async () => {
        const picked = chooseMagangJenis();
        (document.querySelector('[data-magang-jenis="kelompok"]') as HTMLButtonElement).click();
        await expect(picked).resolves.toBe('kelompok');
        expect(document.getElementById('magang-jenis-root')).toBeNull();

        const cancelled = chooseMagangJenis();
        clickFormElement('magang-jenis-cancel');
        await expect(cancelled).resolves.toBeNull();
    });

    it('individu form has no member section', async () => {
        await renderSuratPengantarMagangForm({ jenis: 'individu' });
        clickFormElement('btn-next-step');
        expect(document.getElementById('magang-group-section')).toBeNull();
    });

    it('adds members by NIM lookup, blocks own and duplicate NIM, and sends only NIMs', async () => {
        m.lookup['24/535235/SV/24177'] = { ok: true, body: { member: member('24/535235/SV/24177', 'Dea Aulia Fauzia') } };
        m.savedApplication = magangDraftApplication({
            jenis_pengajuan: 'kelompok',
            anggota_kelompok: [member('24/535235/SV/24177', 'Dea Aulia Fauzia')],
        });

        await renderSuratPengantarMagangForm({ jenis: 'kelompok' });
        clickFormElement('btn-next-step');
        expect(document.getElementById('magang-group-section')?.textContent).toContain('Budi Santoso');

        await addMember('24/535235/sv/24177');
        expect(document.getElementById('magang-group-section')?.textContent).toContain('Dea Aulia Fauzia');

        // Own NIM and duplicate are refused without calling the API.
        const callsBefore = m.apiCalls.length;
        await addMember('24123456');
        expect(document.getElementById('magang-group-section')?.textContent).toContain('NIM Anda sendiri');
        await addMember('24/535235/SV/24177');
        expect(document.getElementById('magang-group-section')?.textContent).toContain('sudah ada di daftar anggota');
        expect(m.apiCalls.length).toBe(callsBefore);

        // Unknown NIM shows the server message.
        await addMember('24/000000/SV/00000');
        expect(document.getElementById('magang-group-section')?.textContent).toContain('tidak terdaftar');

        fillRequiredFields();
        clickFormElement('btn-next-step');
        await flushFormEvents();

        const call = findFormApiCall(m.apiCalls, '/api/mahasiswa/surat-pengantar-magang/draft', 'POST');
        expect((call?.body as FormData).get('jenis_pengajuan')).toBe('kelompok');
        expect(JSON.parse(String((call?.body as FormData).get('anggota_kelompok')))).toEqual(['24/535235/SV/24177']);
        // Review step lists the members.
        expect(document.body.textContent).toContain('Anggota Kelompok');
        expect(document.body.textContent).toContain('Dea Aulia Fauzia');
    });

    it('requires at least one member before saving a group draft', async () => {
        await renderSuratPengantarMagangForm({ jenis: 'kelompok' });
        clickFormElement('btn-next-step');
        fillRequiredFields();
        clickFormElement('btn-next-step');
        await flushFormEvents();

        expect(findFormApiCall(m.apiCalls, '/api/mahasiswa/surat-pengantar-magang/draft', 'POST')).toBeUndefined();
        expect(m.warnings.some((w) => w.includes('minimal 1 anggota'))).toBe(true);
    });

    it('removing a member updates the list', async () => {
        m.draftJson = magangDraftResponse(magangDraftApplication({
            jenis_pengajuan: 'kelompok',
            anggota_kelompok: [member('A1', 'Anggota Satu'), member('A2', 'Anggota Dua')],
        }));

        await renderSuratPengantarMagangForm({ jenis: 'kelompok' });
        clickFormElement('btn-next-step');
        (document.querySelector('[data-remove-member="A1"]') as HTMLButtonElement).click();

        const text = document.getElementById('magang-group-section')?.textContent || '';
        expect(text).not.toContain('Anggota Satu');
        expect(text).toContain('Anggota Dua');
        expect(text).toContain('1 / 10 anggota tambahan');
    });

    it('a revision keeps its stored type even if another type was picked', async () => {
        m.draftJson = magangDraftResponse(magangDraftApplication({
            status: 'Revision',
            jenis_pengajuan: 'kelompok',
            anggota_kelompok: [member('A1', 'Anggota Satu')],
        }));

        await renderSuratPengantarMagangForm({ jenis: 'individu' });
        clickFormElement('btn-next-step');
        expect(document.getElementById('magang-group-section')?.textContent).toContain('Anggota Satu');
    });

    it('asks the server for the draft of the chosen jenis only', async () => {
        await renderSuratPengantarMagangForm({ jenis: 'kelompok' });
        expect(findFormApiCall(m.apiCalls, '/api/mahasiswa/surat-pengantar-magang/draft?jenis=kelompok')).toBeDefined();
        expect(findFormApiCall(m.apiCalls, '/api/mahasiswa/surat-pengantar-magang/draft')).toBeUndefined();
    });

    it('helpers label, parse and escape group data', () => {
        expect(magangLetterLabel({ jenis_pengajuan: 'kelompok' })).toBe('Surat Pengantar Magang (Kelompok)');
        expect(magangLetterLabel({})).toBe('Surat Pengantar Magang');
        expect(magangGroupMembersOf({ jenis_pengajuan: 'individu', anggota_kelompok: [member('1', 'X')] })).toEqual([]);
        expect(magangGroupMembersOf({ jenis_pengajuan: 'kelompok', anggota_kelompok: 'bukan array' })).toEqual([]);

        const html = renderMagangGroupMembersTable({ nama: 'Pengaju', nim: '1', prodi: 'P' }, [member('2', '<b>X</b>')]);
        expect(html).toContain('&lt;b&gt;X&lt;/b&gt;');
        expect(html).toContain('Pengaju');

        expect(toMahasiswaListItem({ id: 1, letter_type: 'surat-pengantar-magang', jenis_pengajuan: 'kelompok' }).label)
            .toBe('Surat Pengantar Magang (Kelompok)');
    });
});
