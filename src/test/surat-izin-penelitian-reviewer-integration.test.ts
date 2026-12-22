// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    flush, setAuthRole, clickById, setInputValue, isHidden, hasElement, bodyHtml, resetDom, type ApiCall,
} from './reviewer-test-harness';

const m = vi.hoisted(() => ({
    apiCalls: [] as ApiCall[],
    viewerUrls: [] as string[],
    detailJson: {} as unknown,
}));

vi.mock('../shared/api-client', () => ({
    apiFetch: vi.fn(async (url: string, options: { method?: string; body?: unknown } = {}) => {
        m.apiCalls.push({ url, method: options.method, body: options.body });
        const isGet = !options.method || options.method === 'GET';
        const payload = isGet ? m.detailJson : { message: 'ok' };
        return {
            ok: true,
            status: 200,
            headers: { get: () => 'application/json' },
            json: async () => payload,
            text: async () => JSON.stringify(payload),
            blob: async () => new Blob(),
        } as unknown as Response;
    }),
    loadProtectedImageObjectUrl: vi.fn(async () => null),
    revokeProtectedImageObjectUrl: vi.fn(),
}));
vi.mock('../dashboard/DashboardLayout', () => ({
    renderDashboardLayout: vi.fn((_t: string, content: string) => { document.body.innerHTML = `<div id="app-root">${content}</div>`; }),
}));
vi.mock('../shared/protected-pdf-viewer', () => ({
    renderProtectedPdfViewer: (id: string) => `<div id="${id}" data-protected-pdf-viewer></div>`,
    attachProtectedPdfViewer: vi.fn((opts: { endpointUrl: string }) => { m.viewerUrls.push(opts.endpointUrl); return () => undefined; }),
}));
vi.mock('../shared/reviewer-navigation', () => ({
    resolveReviewerOrigin: () => 'dokumen',
    activePageForReviewerOrigin: () => 'dokumen',
    goToReviewerOrigin: vi.fn(async () => undefined),
}));
vi.mock('../shared/toast', () => ({ showError: vi.fn(), showSuccess: vi.fn(), showWarning: vi.fn() }));

import { renderReviewSuratIzinPenelitian } from '../tendik/ReviewSuratIzinPenelitian';
import { renderReviewSuratIzinPenelitianAkademik } from '../akademik/ReviewSuratIzinPenelitianAkademik';

const detail = (overrides: Record<string, unknown> = {}) => ({
    application: {
        id: 7,
        status: 'Submitted',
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
        nomor_surat: null,
        submitted_at: '2026-12-20T10:00:00Z',
        mahasiswa_profile: { nama_lengkap: 'Andi', nim: '24123456' },
        user: { name: 'Andi', email: 'andi@ugm.ac.id' },
        ...overrides,
    },
});

const patch = (action: string): ApiCall | undefined =>
    m.apiCalls.find((c) => c.method === 'PATCH' && c.url.includes(`/${action}`));
const payloadOf = (call?: ApiCall): Record<string, unknown> =>
    call?.body ? JSON.parse(String(call.body)) : {};

beforeEach(() => {
    resetDom();
    m.apiCalls = [];
    m.viewerUrls = [];
});

describe('Surat Izin Penelitian reviewer (Tendik)', () => {
    beforeEach(() => { setAuthRole('tendik'); m.detailJson = detail(); });

    it('loads from its own endpoint and shows the letter data without a supporting gallery', async () => {
        await renderReviewSuratIzinPenelitian(7);
        expect(m.apiCalls[0].url).toBe('/api/tendik/surat-izin-penelitian/7');
        const html = bodyHtml();
        expect(html).toContain('Review Surat Izin Penelitian');
        expect(html).toContain('Dinas Kominfo Sleman');
        expect(html).toContain('Sistem Informasi Layanan Publik');
        expect(html).not.toContain('supporting-gallery');
        expect(m.viewerUrls).toContain('/api/tendik/surat-izin-penelitian/7/generated-preview');
    });

    it('approve sends nomor_surat to the surat-izin-penelitian endpoint', async () => {
        await renderReviewSuratIzinPenelitian(7);
        clickById('surat-izin-penelitian-approve-btn');
        expect(isHidden('surat-izin-penelitian-approval-modal')).toBe(false);
        setInputValue('surat-izin-penelitian-nomor-surat', 'IP/1');
        clickById('surat-izin-penelitian-confirm-approve');
        await flush();
        const call = patch('approve');
        expect(call?.url).toBe('/api/tendik/surat-izin-penelitian/7/approve');
        expect(payloadOf(call)).toEqual({ nomor_surat: 'IP/1' });
    });

    it('revise sends the note to its own endpoint', async () => {
        await renderReviewSuratIzinPenelitian(7);
        clickById('surat-izin-penelitian-revise-btn');
        setInputValue('surat-izin-penelitian-revision-note', 'Lengkapi alamat.');
        clickById('surat-izin-penelitian-confirm-revise');
        await flush();
        expect(patch('revise')?.url).toBe('/api/tendik/surat-izin-penelitian/7/revise');
        expect(payloadOf(patch('revise'))).toEqual({ note: 'Lengkapi alamat.' });
    });

    it('is read-only when the viewer is not assigned', async () => {
        m.detailJson = detail({ viewer_can_act: false });
        await renderReviewSuratIzinPenelitian(7);
        expect(hasElement('surat-izin-penelitian-approve-btn')).toBe(false);
    });
});

describe('Surat Izin Penelitian reviewer (Akademik)', () => {
    it('Prodi paraf routes to the akademik endpoint without number input or signature choice', async () => {
        setAuthRole('akademik', 'kaprodi');
        m.detailJson = detail({ status: 'Approved_Tendik' });
        await renderReviewSuratIzinPenelitianAkademik(7);
        expect(m.apiCalls[0].url).toBe('/api/akademik/surat-izin-penelitian/7');
        expect(hasElement('surat-izin-penelitian-nomor-surat')).toBe(false);
        expect(hasElement('surat-izin-penelitian-akademik-signature-variant')).toBe(false);
        clickById('surat-izin-penelitian-akademik-approve-btn');
        clickById('surat-izin-penelitian-akademik-confirm-approve');
        await flush();
        expect(patch('approve')?.url).toBe('/api/akademik/surat-izin-penelitian/7/approve');
        expect(payloadOf(patch('approve'))).not.toHaveProperty('signature_variant');
    });

    it('Kadep approval offers only the stamped signature and sends it', async () => {
        setAuthRole('akademik', 'kadep');
        m.detailJson = detail({ status: 'Approved_Kaprodi' });
        await renderReviewSuratIzinPenelitianAkademik(7);
        const radios = document.getElementsByName('surat-izin-penelitian-akademik-signature-variant');
        expect(Array.from(radios).map((r) => (r as HTMLInputElement).value)).toEqual(['stamped']);
        clickById('surat-izin-penelitian-akademik-approve-btn');
        clickById('surat-izin-penelitian-akademik-confirm-approve');
        await flush();
        expect(payloadOf(patch('approve'))).toEqual({ signature_variant: 'stamped' });
    });

    it('stays read-only outside the reviewer stage', async () => {
        setAuthRole('akademik', 'kaprodi');
        m.detailJson = detail({ status: 'Submitted' });
        await renderReviewSuratIzinPenelitianAkademik(7);
        expect(hasElement('surat-izin-penelitian-akademik-approve-btn')).toBe(false);
    });
});
