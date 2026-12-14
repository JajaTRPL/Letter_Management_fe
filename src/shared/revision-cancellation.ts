/**
 * "Lanjutkan revisi?" — shown when a student opens a letter that is in
 * Revision. Continue → the normal revision form. Don't continue → a second,
 * explicit confirmation, then the letter is cancelled on the server: it
 * becomes "Dibatalkan" (kept in history), its generated letter and supporting
 * documents are deleted, and the student may file the same letter again.
 *
 * Same visual pattern as shared/confirm-modal.ts.
 */
import { apiFetch } from './api-client';
import { describeApiError, describeFetchFailure } from './api-error';
import { confirmModal } from './confirm-modal';
import { showError, showSuccess } from './toast';

export type RevisionChoice = 'continue' | 'cancel';

export const revisionCancellationEndpoint = (letterType: string, applicationId: number | string): string =>
    `/api/mahasiswa/letters/${encodeURIComponent(letterType)}/${encodeURIComponent(String(applicationId))}/cancel-revision`;

/** Resolves 'continue', 'cancel', or null when the dialog is dismissed. */
export const chooseRevisionAction = (): Promise<RevisionChoice | null> => new Promise((resolve) => {
    document.getElementById('revision-choice-root')?.remove();

    const root = document.createElement('div');
    root.id = 'revision-choice-root';
    root.innerHTML = `
        <div data-revision-choice-overlay class="fixed inset-0 z-[230] bg-black/50"></div>
        <section role="dialog" aria-modal="true" aria-labelledby="revision-choice-title" class="fixed left-1/2 top-1/2 z-[231] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-6 shadow-2xl">
            <h2 id="revision-choice-title" class="text-lg font-bold text-gray-900">Lanjutkan revisi?</h2>
            <p class="mt-3 text-sm text-gray-600">Pengajuan ini diminta untuk direvisi. Anda dapat melanjutkan perbaikan, atau tidak melanjutkan dan membatalkan pengajuan ini.</p>
            <p class="mt-2 text-sm text-gray-600">Jika dibatalkan, surat dan dokumen pendukung pengajuan ini akan dihapus, dan Anda dapat mengajukan surat yang sama kembali dari awal.</p>
            <div class="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <button id="revision-choice-cancel" type="button" class="rounded-xl border border-red-200 px-4 py-2.5 text-sm font-bold text-red-600 hover:bg-red-50">Tidak, Batalkan Pengajuan</button>
                <button id="revision-choice-continue" type="button" class="rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-800">Ya, Lanjutkan Revisi</button>
            </div>
        </section>
    `;
    document.body.appendChild(root);

    const settle = (result: RevisionChoice | null): void => {
        document.removeEventListener('keydown', onKeydown);
        root.remove();
        resolve(result);
    };
    const onKeydown = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') settle(null);
    };

    root.querySelector('[data-revision-choice-overlay]')?.addEventListener('click', () => settle(null));
    root.querySelector('#revision-choice-continue')?.addEventListener('click', () => settle('continue'));
    root.querySelector('#revision-choice-cancel')?.addEventListener('click', () => settle('cancel'));
    document.addEventListener('keydown', onKeydown);

    root.querySelector<HTMLButtonElement>('#revision-choice-continue')?.focus();
});

export type RevisionEntryOptions = {
    letterType: string;
    applicationId: number | string;
    /** Open the normal revision form. */
    onContinue: () => void;
    /** Called after the server cancelled the letter (e.g. re-render the detail). */
    onCancelled: () => void;
};

let cancelling = false;

/**
 * Entry point for every "Perbaiki Pengajuan" button of a letter in Revision.
 * Dismissing either dialog changes nothing.
 */
export const startRevisionEntry = async (options: RevisionEntryOptions): Promise<void> => {
    const choice = await chooseRevisionAction();
    if (choice === 'continue') {
        options.onContinue();
        return;
    }
    if (choice !== 'cancel' || cancelling) return;

    const confirmed = await confirmModal({
        title: 'Batalkan pengajuan ini?',
        body: 'Pengajuan akan berstatus "Dibatalkan". Surat dan dokumen pendukung yang sudah diunggah akan dihapus permanen dan tidak dapat dikembalikan.\n\nAnda dapat mengajukan surat yang sama kembali setelah ini.',
        confirmLabel: 'Ya, Batalkan Pengajuan',
        cancelLabel: 'Kembali',
        confirmTone: 'bg-red-600 hover:bg-red-700',
    });
    if (!confirmed) return;

    cancelling = true;
    try {
        const response = await apiFetch(revisionCancellationEndpoint(options.letterType, options.applicationId), {
            method: 'POST',
        });
        if (!response.ok) {
            throw new Error(await describeApiError(response));
        }
        const payload = await response.json().catch(() => ({}));
        showSuccess(payload?.message || 'Pengajuan dibatalkan. Anda dapat mengajukan surat yang sama kembali.');
        options.onCancelled();
    } catch (error) {
        console.error(error);
        showError(describeFetchFailure(error, 'Gagal membatalkan pengajuan.'));
    } finally {
        cancelling = false;
    }
};

/** Detail-page notice for a letter the student cancelled. Static text only. */
export const renderCancelledBanner = (): string => `
    <div role="status" class="rounded-2xl border border-gray-200 bg-gray-50 px-5 py-4">
        <p class="text-sm font-bold text-gray-800">Pengajuan Dibatalkan</p>
        <p class="mt-1 text-sm text-gray-600">Anda memilih tidak melanjutkan revisi. Surat dan dokumen pendukung pengajuan ini telah dihapus. Anda dapat mengajukan surat yang sama kembali dari menu Administrasi Surat.</p>
    </div>
`;
