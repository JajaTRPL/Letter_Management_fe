import { apiFetch } from '../shared/api-client';
import {
    renderReviewerShell,
    type ReviewerShellAction,
    APPROVE_ACTION_BUTTON_CLASS,
    APPROVE_ACTION_HEADER_CLASS,
    APPROVE_ACTION_CONFIRM_CLASS,
} from '../shared/reviewer-shell';
import {
    buildSuratIzinPenelitianReviewerView,
    createSuratIzinPenelitianTextActions,
    getSuratIzinPenelitianReviewerIdentity,
    suratIzinPenelitianActionSummaryRows,
    type SuratIzinPenelitianApplication,
    type SuratIzinPenelitianReviewResponse,
} from '../shared/surat-izin-penelitian-reviewer';
import { getLetterStatusLabel, LETTER_WORKFLOW_STATUS } from '../shared/letter-workflow';
import {
    activePageForReviewerOrigin,
    goToReviewerOrigin,
    resolveReviewerOrigin,
    type ReviewerNavigationOptions,
} from '../shared/reviewer-navigation';
import { TENDIK_READ_ONLY_MESSAGE, tendikViewerCanAct } from '../shared/tendik-viewer-access';

export const renderReviewSuratIzinPenelitian = async (
    applicationId: number,
    options?: ReviewerNavigationOptions,
): Promise<void> => {
    const origin = resolveReviewerOrigin(options);
    const role = localStorage.getItem('auth_role') || 'tendik';

    await renderReviewerShell<SuratIzinPenelitianApplication>({
        role,
        activePage: activePageForReviewerOrigin(origin),
        loadApplication: () => loadSuratIzinPenelitianApplication(applicationId),
        buildView: (app) => {
            const identity = getSuratIzinPenelitianReviewerIdentity(app);
            const endpointPrefix = `/api/tendik/surat-izin-penelitian/${applicationId}`;
            const isTendikStage = app.status === LETTER_WORKFLOW_STATUS.SUBMITTED;
            const viewerCanAct = tendikViewerCanAct(app);
            const canAct = isTendikStage && viewerCanAct;
            const actions = canAct
                ? [
                    ...createSuratIzinPenelitianTextActions({
                        audience: 'tendik',
                        prefix: 'surat-izin-penelitian',
                        endpointPrefix,
                        identity,
                    }),
                    createApproveAction(app, identity, endpointPrefix),
                ]
                : undefined;

            return buildSuratIzinPenelitianReviewerView(app, {
                subtitle: 'Data pengajuan ditampilkan untuk verifikasi Tendik.',
                statusContext: 'tendik-review',
                backButtonId: 'back-to-document-list',
                backButtonLabel: 'Kembali ke daftar dokumen',
                generatedPreviewRootId: 'surat-izin-penelitian-tendik-generated-letter-preview',
                generatedPreviewEndpointUrl: `${endpointPrefix}/generated-preview`,
                actionTitle: 'Tindakan Verifikasi',
                unavailableMessage: isTendikStage && !viewerCanAct
                    ? TENDIK_READ_ONLY_MESSAGE
                    : `Pengajuan berada pada status ${statusLabel(app)}, sehingga tindakan Tendik tidak tersedia.`,
                actions,
                actionNote: canAct
                    ? 'Pastikan data pengajuan sudah sesuai sebelum melanjutkan. Nomor Surat wajib diisi manual saat menyetujui pengajuan.'
                    : undefined,
            });
        },
        goBack: () => goToReviewerOrigin(origin, role),
    });
};

async function loadSuratIzinPenelitianApplication(applicationId: number): Promise<SuratIzinPenelitianApplication> {
    const response = await apiFetch(`/api/tendik/surat-izin-penelitian/${applicationId}`);
    const data = await response.json() as SuratIzinPenelitianReviewResponse;
    if (!response.ok) {
        throw new Error(data.message || 'Gagal mengambil data pengajuan Surat Izin Penelitian');
    }
    return data.application;
}

function createApproveAction(
    app: SuratIzinPenelitianApplication,
    identity: ReturnType<typeof getSuratIzinPenelitianReviewerIdentity>,
    endpointPrefix: string,
): ReviewerShellAction {
    return {
        buttonId: 'surat-izin-penelitian-approve-btn',
        buttonText: 'Setujui dan Teruskan ke Pimpinan',
        buttonClass: APPROVE_ACTION_BUTTON_CLASS,
        endpointUrl: `${endpointPrefix}/approve`,
        successFallback: 'Pengajuan berhasil diverifikasi dan diteruskan.',
        modal: {
            id: 'surat-izin-penelitian-approval-modal',
            title: 'Konfirmasi Persetujuan',
            headerClass: APPROVE_ACTION_HEADER_CLASS,
            cancelId: 'surat-izin-penelitian-cancel-approve',
            confirmId: 'surat-izin-penelitian-confirm-approve',
            confirmText: 'Ya, Teruskan ke Ketua Program Studi',
            confirmClass: APPROVE_ACTION_CONFIRM_CLASS,
            notices: [{
                title: 'Dokumen telah diverifikasi',
                message: 'Anda akan meneruskan pengajuan surat ini ke Ketua Program Studi (Kaprodi/Sekprodi). Pastikan semua data sudah benar dan lengkap.',
                classes: 'bg-amber-50 border border-amber-100 text-amber-900',
            }],
            summaryRows: suratIzinPenelitianActionSummaryRows(app, identity),
            fields: [{
                id: 'surat-izin-penelitian-nomor-surat',
                payloadKey: 'nomor_surat',
                label: 'Nomor Surat Izin Penelitian',
                type: 'text',
                placeholder: 'Contoh: 123/UN1.P.III/TM.03/2026',
                helper: 'Nomor surat diinput manual oleh Tendik dan akan digunakan pada dokumen final.',
                requiredMessage: 'Nomor Surat Izin Penelitian wajib diisi manual oleh Tendik.',
            }],
        },
    };
}

function statusLabel(app: SuratIzinPenelitianApplication): string {
    return getLetterStatusLabel(app.status, 'tendik-review') || '-';
}
