import { apiFetch } from '../shared/api-client';
import {
    renderReviewerShell,
    type ReviewerShellAction,
    APPROVE_ACTION_BUTTON_CLASS,
    APPROVE_ACTION_HEADER_CLASS,
    APPROVE_ACTION_CONFIRM_CLASS,
} from '../shared/reviewer-shell';
import {
    buildPraktikIndustriReviewerView,
    createPraktikIndustriTextActions,
    getPraktikIndustriReviewerIdentity,
    praktikIndustriActionSummaryRows,
    type PraktikIndustriApplication,
    type PraktikIndustriReviewResponse,
} from '../shared/praktik-industri-reviewer';
import { getLetterStatusLabel, LETTER_WORKFLOW_STATUS } from '../shared/letter-workflow';
import {
    activePageForReviewerOrigin,
    goToReviewerOrigin,
    resolveReviewerOrigin,
    type ReviewerNavigationOptions,
} from '../shared/reviewer-navigation';
import { TENDIK_READ_ONLY_MESSAGE, tendikViewerCanAct } from '../shared/tendik-viewer-access';

export const renderReviewSuratPengantarPraktikIndustri = async (
    applicationId: number,
    options?: ReviewerNavigationOptions,
): Promise<void> => {
    const origin = resolveReviewerOrigin(options);
    const role = localStorage.getItem('auth_role') || 'tendik';

    await renderReviewerShell<PraktikIndustriApplication>({
        role,
        activePage: activePageForReviewerOrigin(origin),
        loadApplication: () => loadPraktikIndustriApplication(applicationId),
        buildView: (app) => {
            const identity = getPraktikIndustriReviewerIdentity(app);
            const endpointPrefix = `/api/tendik/surat-pengantar-praktik-industri/${applicationId}`;
            const isTendikStage = app.status === LETTER_WORKFLOW_STATUS.SUBMITTED;
            const viewerCanAct = tendikViewerCanAct(app);
            const canAct = isTendikStage && viewerCanAct;
            const actions = canAct
                ? [
                    ...createPraktikIndustriTextActions({
                        audience: 'tendik',
                        prefix: 'praktik-industri',
                        endpointPrefix,
                        identity,
                    }),
                    createApproveAction(app, identity, endpointPrefix),
                ]
                : undefined;

            return buildPraktikIndustriReviewerView(app, {
                subtitle: 'Data pengajuan ditampilkan untuk verifikasi Tendik.',
                statusContext: 'tendik-review',
                backButtonId: 'back-to-document-list',
                backButtonLabel: 'Kembali ke daftar dokumen',
                supportingGalleryRootId: 'praktik-industri-tendik-supporting-gallery',
                generatedPreviewRootId: 'praktik-industri-tendik-generated-letter-preview',
                generatedPreviewEndpointUrl: `${endpointPrefix}/generated-preview`,
                actionTitle: 'Tindakan Verifikasi',
                unavailableMessage: isTendikStage && !viewerCanAct
                    ? TENDIK_READ_ONLY_MESSAGE
                    : `Pengajuan berada pada status ${statusLabel(app)}, sehingga tindakan Tendik tidak tersedia.`,
                actions,
                actionNote: canAct
                    ? 'Pastikan data dan proposal sudah sesuai sebelum melanjutkan. Nomor surat wajib diisi manual saat menyetujui pengajuan.'
                    : undefined,
            });
        },
        goBack: () => goToReviewerOrigin(origin, role),
    });
};

async function loadPraktikIndustriApplication(applicationId: number): Promise<PraktikIndustriApplication> {
    const response = await apiFetch(`/api/tendik/surat-pengantar-praktik-industri/${applicationId}`);
    const data = await response.json() as PraktikIndustriReviewResponse;
    if (!response.ok) {
        throw new Error(data.message || 'Gagal mengambil data pengajuan praktik industri');
    }
    return data.application;
}

function createApproveAction(
    app: PraktikIndustriApplication,
    identity: ReturnType<typeof getPraktikIndustriReviewerIdentity>,
    endpointPrefix: string,
): ReviewerShellAction {
    return {
        buttonId: 'praktik-industri-approve-btn',
        buttonText: 'Setujui dan Teruskan ke Pimpinan',
        buttonClass: APPROVE_ACTION_BUTTON_CLASS,
        endpointUrl: `${endpointPrefix}/approve`,
        successFallback: 'Pengajuan berhasil diverifikasi dan diteruskan.',
        modal: {
            id: 'praktik-industri-approval-modal',
            title: 'Konfirmasi Persetujuan',
            headerClass: APPROVE_ACTION_HEADER_CLASS,
            cancelId: 'praktik-industri-cancel-approve',
            confirmId: 'praktik-industri-confirm-approve',
            confirmText: 'Ya, Teruskan ke Ketua Program Studi',
            confirmClass: APPROVE_ACTION_CONFIRM_CLASS,
            notices: [{
                title: 'Dokumen telah diverifikasi',
                message: 'Anda akan meneruskan pengajuan surat ini ke Ketua Program Studi (Kaprodi/Sekprodi). Pastikan semua data sudah benar dan lengkap.',
                classes: 'bg-amber-50 border border-amber-100 text-amber-900',
            }],
            summaryRows: praktikIndustriActionSummaryRows(app, identity),
            fields: [{
                id: 'praktik-industri-nomor-surat-pengantar',
                payloadKey: 'nomor_surat_pengantar',
                label: 'Nomor Surat Pengantar',
                type: 'text',
                placeholder: 'Contoh: 123/UN1.P.III/TM.03/2026',
                helper: 'Nomor surat pengantar diinput manual oleh Tendik dan akan digunakan pada dokumen final.',
                requiredMessage: 'Nomor Surat Pengantar wajib diisi manual oleh Tendik.',
            }],
        },
    };
}

function statusLabel(app: PraktikIndustriApplication): string {
    return getLetterStatusLabel(app.status, 'tendik-review') || '-';
}
