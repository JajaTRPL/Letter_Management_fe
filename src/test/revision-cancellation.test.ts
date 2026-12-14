// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
    calls: [] as Array<{ url: string; method?: string }>,
    ok: true,
    success: [] as string[],
    errors: [] as string[],
}));

vi.mock('../shared/api-client', () => ({
    apiFetch: vi.fn(async (url: string, options: { method?: string } = {}) => {
        m.calls.push({ url, method: options.method });
        return new Response(
            JSON.stringify(m.ok ? { message: 'Pengajuan dibatalkan.' } : { message: 'Tidak dapat dibatalkan.' }),
            { status: m.ok ? 200 : 409, headers: { 'Content-Type': 'application/json' } },
        );
    }),
}));

vi.mock('../shared/toast', () => ({
    showSuccess: (text: string) => m.success.push(text),
    showError: (text: string) => m.errors.push(text),
    showWarning: vi.fn(),
    showInfo: vi.fn(),
}));

import {
    chooseRevisionAction,
    renderCancelledBanner,
    revisionCancellationEndpoint,
    startRevisionEntry,
} from '../shared/revision-cancellation';
import { getLetterStatusLabel, getLetterStatusTone, LETTER_WORKFLOW_STATUS } from '../shared/letter-workflow';
import { buildLetterApprovalSteps } from '../shared/letter-approval-timeline';

const flush = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const click = (id: string): void => {
    const el = document.getElementById(id);
    if (!el) throw new Error(`#${id} not found`);
    el.click();
};

describe('revision cancellation', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
        m.calls = [];
        m.ok = true;
        m.success = [];
        m.errors = [];
    });

    it('builds the endpoint per letter type', () => {
        expect(revisionCancellationEndpoint('surat-tugas', 12))
            .toBe('/api/mahasiswa/letters/surat-tugas/12/cancel-revision');
    });

    it('choice modal resolves continue, cancel, or null on Escape', async () => {
        const a = chooseRevisionAction();
        click('revision-choice-continue');
        await expect(a).resolves.toBe('continue');

        const b = chooseRevisionAction();
        click('revision-choice-cancel');
        await expect(b).resolves.toBe('cancel');

        const c = chooseRevisionAction();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await expect(c).resolves.toBeNull();
        expect(document.getElementById('revision-choice-root')).toBeNull();
    });

    it('continuing opens the normal revision form and calls no API', async () => {
        const onContinue = vi.fn();
        const onCancelled = vi.fn();
        const done = startRevisionEntry({ letterType: 'surat-pengantar-magang', applicationId: 5, onContinue, onCancelled });
        click('revision-choice-continue');
        await done;

        expect(onContinue).toHaveBeenCalledTimes(1);
        expect(onCancelled).not.toHaveBeenCalled();
        expect(m.calls).toEqual([]);
    });

    it('cancelling asks for a second confirmation, then cancels on the server', async () => {
        const onContinue = vi.fn();
        const onCancelled = vi.fn();
        const done = startRevisionEntry({ letterType: 'surat-pengantar-magang', applicationId: 5, onContinue, onCancelled });
        click('revision-choice-cancel');
        await flush();
        expect(document.getElementById('shared-confirm-title')?.textContent).toContain('Batalkan pengajuan');
        click('shared-confirm-ok');
        await done;

        expect(m.calls).toEqual([{ url: '/api/mahasiswa/letters/surat-pengantar-magang/5/cancel-revision', method: 'POST' }]);
        expect(onCancelled).toHaveBeenCalledTimes(1);
        expect(onContinue).not.toHaveBeenCalled();
        expect(m.success).toHaveLength(1);
    });

    it('backing out of the second confirmation changes nothing', async () => {
        const onCancelled = vi.fn();
        const done = startRevisionEntry({ letterType: 'surat-tugas', applicationId: 9, onContinue: vi.fn(), onCancelled });
        click('revision-choice-cancel');
        await flush();
        click('shared-confirm-cancel');
        await done;

        expect(m.calls).toEqual([]);
        expect(onCancelled).not.toHaveBeenCalled();
    });

    it('a server refusal shows an error and keeps the page', async () => {
        m.ok = false;
        const onCancelled = vi.fn();
        const done = startRevisionEntry({ letterType: 'surat-tugas', applicationId: 9, onContinue: vi.fn(), onCancelled });
        click('revision-choice-cancel');
        await flush();
        click('shared-confirm-ok');
        await done;

        expect(m.calls).toHaveLength(1);
        expect(onCancelled).not.toHaveBeenCalled();
        expect(m.errors).toHaveLength(1);
    });

    it('labels, tones, banner and timeline know the Cancelled status', () => {
        const { CANCELLED } = LETTER_WORKFLOW_STATUS;
        expect(CANCELLED).toBe('Cancelled');
        expect(getLetterStatusLabel(CANCELLED, 'student-list')).toBe('Dibatalkan');
        expect(getLetterStatusLabel(CANCELLED)).toBe('Pengajuan Dibatalkan');
        expect(getLetterStatusLabel(CANCELLED, 'tendik-history')).toBe('Dibatalkan Mahasiswa');
        expect(getLetterStatusLabel(CANCELLED, 'akademik-review')).toBe('Dibatalkan Mahasiswa');
        expect(getLetterStatusTone(CANCELLED, 'student-history')).toContain('gray');
        expect(renderCancelledBanner()).toContain('Pengajuan Dibatalkan');

        const steps = buildLetterApprovalSteps({
            status: CANCELLED,
            submitted_at: '2026-12-01T03:00:00Z',
            revised_at: '2026-12-02T03:00:00Z',
            updated_at: '2026-12-03T03:00:00Z',
        });
        expect(steps.map((step) => step.label)).toEqual(['Diajukan', 'Dikembalikan untuk Revisi', 'Dibatalkan oleh Mahasiswa']);
        expect(steps.every((step) => step.state === 'done')).toBe(true);
    });
});
