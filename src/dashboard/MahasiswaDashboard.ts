import { renderDashboardLayout } from './DashboardLayout';
import { LETTER_TYPES } from '../shared/letter-workflow';
import { startRevisionEntry } from '../shared/revision-cancellation';
import { renderProfilMahasiswa } from '../mahasiswa/ProfilMahasiswa';
import { renderScholarshipDetail, renderScholarshipForm } from '../mahasiswa/ScholarshipForm';
import { renderSuratPengantarMagangDetail } from '../mahasiswa/SuratPengantarMagangForm';
import { renderSuratKeteranganAktifDetail } from '../mahasiswa/SuratKeteranganAktifForm';
import { renderProsesLuarNegeriDetail } from '../mahasiswa/ProsesLuarNegeriForm';
import { renderSuratTugasDetail } from '../mahasiswa/SuratTugasForm';
import { renderSuratIzinPenelitianDetail } from '../mahasiswa/SuratIzinPenelitianForm';
import { renderSuratPengantarPraktikIndustriDetail } from '../mahasiswa/SuratPengantarPraktikIndustriForm';
import { getGreetingName } from '../utils/nameHelper';
import {
    canCompleteSubmission,
    getLetterLabel,
    getLetterStatusLabel,
    getLetterStatusTone,
    isAktifLetter,
    isLegacyBeasiswaFallback,
    isMagangLetter,
    isProsesLuarNegeriLetter,
    isSuratTugasLetter,
    isSuratIzinPenelitianLetter,
    isPraktikIndustriLetter,
    LETTER_WORKFLOW_STATUS,
} from '../shared/letter-workflow';
import { showSuccess, showError } from '../shared/toast';
import { apiFetch, loadProtectedImageObjectUrl, revokeProtectedImageObjectUrl } from '../shared/api-client';
import { buttonClass, cx, surfaceClass, textClass, SPINNER_CLASS } from '../shared/design-system';
import {
    buildTrackingStages,
    dashboardSectionIcon,
    renderDashboardSectionHeader,
    renderDashboardStatCard,
    renderDashboardStatGrid,
    renderTrackingCard,
} from '../shared/ui-primitives';
import { MAHASISWA_LETTER_ENDPOINTS, mahasiswaEndpointPrefixFor } from '../shared/letter-registry';
import { loadMahasiswaApplications } from '../shared/mahasiswa-application-list';
import { getMahasiswaBookings } from '../mahasiswa/peminjaman/api';
import { isActivePeminjamanBooking, renderPeminjamanTrackingCards } from '../mahasiswa/peminjaman/views';
import type { MahasiswaBooking } from '../mahasiswa/peminjaman/types';
import { isMahasiswaPeminjamanEnabled } from '../shared/feature-flags';

// Endpoint identity is centralized in the shared letter registry so the
// dashboard, Riwayat, and the /complete resolver stay in lockstep. There is no
// backend `/api/mahasiswa/dashboard` aggregate endpoint, so we Promise.allSettled
// the per-type list endpoints and tag each row with letter_type for downstream
// dispatch (detail navigation, label rendering).

const openLetterDetailForType = (id: string, letterType?: string): void => {
    if (!id) return;
    if (isMagangLetter(letterType)) {
        renderSuratPengantarMagangDetail(id, { origin: 'riwayat' });
    } else if (isAktifLetter(letterType)) {
        renderSuratKeteranganAktifDetail(id, { origin: 'riwayat' });
    } else if (isProsesLuarNegeriLetter(letterType)) {
        renderProsesLuarNegeriDetail(id, { origin: 'riwayat' });
    } else if (isSuratTugasLetter(letterType)) {
        renderSuratTugasDetail(id, { origin: 'riwayat' });
    } else if (isSuratIzinPenelitianLetter(letterType)) {
        renderSuratIzinPenelitianDetail(id, { origin: 'riwayat' });
    } else if (isPraktikIndustriLetter(letterType)) {
        renderSuratPengantarPraktikIndustriDetail(id, { origin: 'riwayat' });
    } else if (isLegacyBeasiswaFallback(letterType)) {
        renderScholarshipDetail(id, { origin: 'riwayat' });
    }
};

let mahasiswaDashboardAvatarObjectUrl: string | null = null;

// The existing artwork, kept as-is — only the card around it changed. Decorative
// (the count and its label carry the meaning), so the alt text is empty.
const STAT_ICON_PROSES = '<img src="proses-logo.png" alt="" class="w-14 h-14" />';
const STAT_ICON_REVISI = '<img src="revisi-logo.png" alt="" class="w-14 h-14" />';
const STAT_ICON_SELESAI = '<img src="selesai-logo.png" alt="" class="w-14 h-14" />';

const escapeHtml = (value: unknown): string => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

// ──────────────────────────────────────────────────────────────────────────
// Global Pengajuan tracking adapter.
//
// The Mahasiswa dashboard aggregates submissions across multiple letter types
// (Beasiswa, SKA, PLN, Magang, Surat Tugas) and merges active Peminjaman
// Ruangan into the same tracking area. Count cards remain surat-only because
// the request types use different workflow vocabularies.
//
// `toTrackingItem` is the normalization point. Adding a new request type
// later means: tag the row with `letter_type` at fetch time, ensure
// `openLetterDetailForType` knows how to route it, and (only if you want a
// Beasiswa-style rich timeline for it) extend the renderer dispatch below.
// The generic card already handles every non-Beasiswa type today.
//
// CTAs are kept type-safe: complete/fix-revision wire to Scholarship-specific
// endpoints and stay Beasiswa-only. Other types get "Lihat Detail" only; the
// detail page owns type-specific next actions.
// ──────────────────────────────────────────────────────────────────────────

interface TrackingItem {
    id: string;
    rawLetterType: string;
    label: string;
    status: string;
    statusLabel: string;
    statusTone: string;
    submittedAt: string | null;
    createdAt: string | null;
    revisionNote: string | null;
    raw: any;
    isBeasiswa: boolean;
    canComplete: boolean;
    canFixRevision: boolean;
}

const toTrackingItem = (app: any): TrackingItem => {
    const rawLetterType = app?.letter_type || '';
    const isBeasiswa = isLegacyBeasiswaFallback(rawLetterType);
    const status = String(app?.status ?? '');
    return {
        id: String(app?.id ?? ''),
        rawLetterType,
        label: app?.scholarship_name || getLetterLabel(rawLetterType),
        status,
        statusLabel: getLetterStatusLabel(status, 'student-list'),
        statusTone: getLetterStatusTone(status, 'student-dashboard'),
        submittedAt: app?.submitted_at ?? null,
        createdAt: app?.created_at ?? null,
        revisionNote: app?.revision_note ?? null,
        raw: app,
        isBeasiswa,
        // Ready_For_Student_Review → "Selesaikan Pengajuan" for EVERY letter
        // type (Beasiswa/SKA/PLN/Magang), each wired to its own /complete
        // endpoint via completeLetterReview(). Previously restricted to Beasiswa.
        canComplete: canCompleteSubmission(status),
        // Direct dashboard fix-revision shortcut stays Beasiswa-only (it opens
        // the Beasiswa form). Other types surface the revision note + "Lihat
        // Detail", and fix from the detail page's "Perbaiki Pengajuan".
        canFixRevision: isBeasiswa && status === LETTER_WORKFLOW_STATUS.REVISION,
    };
};

// Shared workflow progress timeline. Six nodes reflecting the actual
// administrative letter workflow, identical across all four letter types
// (Beasiswa/SKA/PLN/Magang):
//   Diajukan → Tendik → Prodi → Departemen → Tinjau Dokumen → Selesai
// Driven purely by `status`. `Ready_For_Student_Review` gets its own
// "Tinjau Dokumen" node (it's still actionable — the student must review and
// click "Selesaikan Pengajuan") and is NOT collapsed into "Selesai".
const LETTER_STAGE_LABELS = ['Diajukan', 'Tendik', 'Prodi', 'Departemen', 'Tinjau<br>Dokumen', 'Selesai'];

const buildLetterStages = (status: string) => {
    const {
        SUBMITTED, APPROVED_TENDIK, APPROVED_KAPRODI,
        READY_FOR_STUDENT_REVIEW, COMPLETED, REVISION, REJECTED,
    } = LETTER_WORKFLOW_STATUS;

    // `completedThrough` = highest index rendered as completed (emerald).
    // `activeIndex` = the in-progress node (amber), or -1 when none.
    // `interrupt` swaps the active node for a red Revisi/Ditolak marker.
    let completedThrough = 0; // "Diajukan" is always done for any active card
    let activeIndex = 1;
    let interrupt: { label: string } | null = null;

    switch (status) {
        case SUBMITTED:                 completedThrough = 0; activeIndex = 1; break;
        case APPROVED_TENDIK:           completedThrough = 1; activeIndex = 2; break;
        case APPROVED_KAPRODI:          completedThrough = 2; activeIndex = 3; break;
        case READY_FOR_STUDENT_REVIEW:  completedThrough = 3; activeIndex = 4; break;
        case COMPLETED:                 completedThrough = 5; activeIndex = -1; break;
        case REVISION:                  completedThrough = 0; activeIndex = 1; interrupt = { label: 'Revisi' }; break;
        case REJECTED:                  completedThrough = 0; activeIndex = 1; interrupt = { label: 'Ditolak' }; break;
        default:                        completedThrough = 0; activeIndex = 1; break;
    }

    return buildTrackingStages(LETTER_STAGE_LABELS, { completedThrough, activeIndex, interrupt });
};

// Short human description of the current active stage, aligned to the six-node
// timeline wording above. Used to add a sentence of context to the card.
// Returns '' for statuses with no safe description so the caller can hide it.
const getActiveStageDescription = (status: string): string => {
    const {
        SUBMITTED, APPROVED_TENDIK, APPROVED_KAPRODI,
        READY_FOR_STUDENT_REVIEW, COMPLETED, REVISION, REJECTED,
    } = LETTER_WORKFLOW_STATUS;
    switch (status) {
        case SUBMITTED:
            return 'Sedang diverifikasi oleh Tendik.';
        case APPROVED_TENDIK:
            return 'Menunggu persetujuan Prodi.';
        case APPROVED_KAPRODI:
            return 'Menunggu persetujuan Departemen.';
        case READY_FOR_STUDENT_REVIEW:
            return 'Dokumen siap ditinjau oleh mahasiswa.';
        case COMPLETED:
            return 'Pengajuan telah selesai.';
        case REVISION:
            return 'Terdapat catatan revisi yang perlu Anda perbaiki.';
        case REJECTED:
            return 'Pengajuan ditolak.';
        default:
            return '';
    }
};

// ── Shared visual contract for every active tracking card ──────────────────
// One shell + shared partials so Beasiswa / SKA / PLN / Magang are visually
// identical: same header, timeline, meta row, body spacing, and CTA styling.
// Only the *action set* legitimately differs — Beasiswa keeps its extra
// state-specific actions (Selesaikan Pengajuan / Perbaiki Revisi), but they
// render through the same button-style constants as everything else.
// The shell itself is `renderTrackingCard` in shared/ui-primitives.

// Primary "Lihat Detail" CTA: white/outline teal (the Beasiswa style, now
// global). Filled-teal and red are reserved for the Beasiswa-only secondary
// actions that already existed.
const TRACKING_CTA_OUTLINE = buttonClass('secondary', 'sm', 'w-full');
const TRACKING_CTA_PRIMARY = buttonClass('primary', 'sm', 'w-full');
const TRACKING_CTA_DANGER = buttonClass('danger', 'sm', 'w-full');

const renderTrackingMetaRow = (item: TrackingItem): string => {
    // Tanggal diajukan: prefer submitted_at, fall back to created_at. When
    // neither is present, hide the date chip rather than show a placeholder.
    const submittedSource = item.submittedAt || item.createdAt;
    const submittedDateStr = submittedSource
        ? new Date(submittedSource).toLocaleDateString('id-ID', {
            day: 'numeric', month: 'long', year: 'numeric',
        })
        : '';
    const submittedText = submittedDateStr
        ? `<p class="${cx(textClass.helper, 'font-semibold')}">Diajukan ${escapeHtml(submittedDateStr)}</p>`
        : '';
    return `
        ${submittedText}
    `;
};

const renderRevisionNoteBox = (note: string | null): string => `
    <div class="bg-amber-50 rounded-xl p-4 flex items-start gap-3 border border-amber-100">
        <svg class="text-amber-500 mt-1 shrink-0" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
            <line x1="12" y1="9" x2="12" y2="13"></line>
            <line x1="12" y1="17" x2="12.01" y2="17"></line>
        </svg>
        <p class="text-xs font-semibold text-amber-800">Catatan Revisi: <span class="font-medium text-amber-700">${escapeHtml(note || 'Terdapat catatan revisi pada pengajuan Anda.')}</span></p>
    </div>
`;

const renderLetterTrackingCard = (item: TrackingItem): string => {
    const metaRowHtml = renderTrackingMetaRow(item);

    // The detail button shares one style for every type; only the action name
    // and data attributes differ so the existing per-type dispatch still works.
    const detailButton = item.isBeasiswa
        ? `<button data-action="open-scholarship-detail" data-id="${item.id}" class="${TRACKING_CTA_OUTLINE}">Lihat Detail</button>`
        : `<button data-action="open-letter-detail" data-origin="dashboard" data-id="${item.id}" data-letter-type="${escapeHtml(item.rawLetterType)}" class="${TRACKING_CTA_OUTLINE}">Lihat Detail</button>`;

    let bodyHtml: string;
    let actionsHtml: string;

    if (item.canComplete) {
        // Beasiswa, Ready_For_Student_Review — ready to be completed.
        bodyHtml = `
            ${metaRowHtml}
            <div class="bg-teal-50 rounded-xl p-4 flex items-start gap-3 border border-teal-100">
                <svg class="text-primary-teal mt-1 shrink-0" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                    <polyline points="14 2 14 8 20 8"></polyline>
                </svg>
                <p class="text-xs font-semibold text-teal-900">Pengajuan siap diselesaikan. <span class="font-medium text-teal-700">Buka detail untuk melihat informasi pengajuan sebelum menyelesaikan.</span></p>
            </div>
        `;
        actionsHtml = `
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                ${detailButton}
                <button data-action="complete-letter-review" data-id="${item.id}" data-letter-type="${escapeHtml(item.rawLetterType)}" class="${TRACKING_CTA_PRIMARY}">
                    Selesaikan Pengajuan
                </button>
            </div>
        `;
    } else if (item.canFixRevision) {
        // Beasiswa, Revision — student must fix and resubmit.
        bodyHtml = `
            ${metaRowHtml}
            ${renderRevisionNoteBox(item.revisionNote)}
        `;
        actionsHtml = `
            <button data-action="fix-scholarship-revision" data-id="${item.id}" class="${TRACKING_CTA_DANGER}">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>
                LIHAT CATATAN & PERBAIKI
            </button>
        `;
    } else {
        // Every other case (all SKA/PLN/Magang states, plus Beasiswa states
        // without a special action): meta + optional revision note + a short
        // stage description, with the shared outline detail button.
        const stageDescription = getActiveStageDescription(item.status)
            || 'Pengajuan sedang berjalan. Buka detail untuk melihat tahapan dan tindakan yang tersedia.';
        const revisionBox = item.status === LETTER_WORKFLOW_STATUS.REVISION
            ? renderRevisionNoteBox(item.revisionNote)
            : '';
        bodyHtml = `
            ${metaRowHtml}
            ${revisionBox}
            <p class="text-sm text-gray-600 leading-relaxed">${escapeHtml(stageDescription)}</p>
        `;
        actionsHtml = detailButton;
    }

    return renderTrackingCard({
        badgeLabel: 'Administrasi Surat',
        badgeTone: 'primary',
        title: item.label,
        subtitle: 'Pengajuan surat administrasi',
        statusLabel: item.statusLabel,
        statusToneClass: item.statusTone,
        stages: buildLetterStages(item.status),
        bodyHtml,
        actionsHtml,
    });
};

export const renderMahasiswaDashboard = async () => {
    // Paint a loading placeholder immediately — the dashboard aggregates five
    // letter-type endpoints plus room bookings below (all awaited before any
    // content exists), which previously left the screen looking frozen for
    // however long that fan-out takes. Uses the same branded spinner card as
    // Peminjaman Ruangan's loading state so both pages read as one system.
    const dashboardLoadingState = `
        <div data-state="loading" class="${surfaceClass('card', 'px-6 py-16 text-center')}">
            <div class="mx-auto h-10 w-10 ${SPINNER_CLASS}" aria-hidden="true"></div>
            <p class="mt-4 text-sm font-bold text-gray-700">Memuat dashboard...</p>
        </div>
    `;
    renderDashboardLayout('Dashboard', dashboardLoadingState, 'mahasiswa', 'dashboard');

    // Aggregate all five letter types so the count cards and Recent Riwayat
    // table reflect the same total set the dedicated Riwayat page shows. The
    // fetch + normalize + newest-first sort are now owned by the shared
    // Mahasiswa application-list adapter (same source the Riwayat list uses), so
    // both surfaces stay in lockstep. The dashboard keeps its own stats, capped
    // "recent 4" preview, and rich tracking cards — those semantics are
    // unchanged; only the data acquisition is shared.
    let applications: any[] = [];
    // Track endpoints that didn't return a usable payload so we can surface a
    // visible partial-failure banner — silent undercounts must not happen.
    let failedEndpointCount = 0;

    // Peminjaman Ruangan uses its OWN status vocabulary and detail dialog —
    // it is intentionally kept out of the letter aggregate (counts, timeline,
    // letter-workflow labels) and rendered as a dedicated section below.
    // Hidden while Peminjaman for Mahasiswa is under development: skip the
    // fetch entirely so no booking section/error shows (see feature-flags.ts).
    const peminjamanEnabled = isMahasiswaPeminjamanEnabled();
    const peminjamanRequest = !peminjamanEnabled
        ? Promise.resolve({ items: [] as MahasiswaBooking[], error: null as string | null })
        : getMahasiswaBookings()
            .then((items) => ({ items, error: null as string | null }))
            .catch(() => ({
                items: [] as MahasiswaBooking[],
                error: 'Data peminjaman ruangan gagal dimuat. Coba refresh halaman.',
            }));

    try {
        const loaded = await loadMahasiswaApplications((url) => apiFetch(url, { cache: 'no-store' }));
        // Unwrap to the raw rows the existing stats/tracking/history code expects;
        // the adapter already tagged letter_type and sorted newest-first.
        applications = loaded.items.map((item) => item.raw);
        failedEndpointCount = loaded.failedEndpointCount;
    } catch (e) {
        console.error("Failed to fetch applications", e);
        // A throw here means the aggregate load hard-failed. Mark all endpoints
        // as failed so the warning banner appears.
        failedEndpointCount = MAHASISWA_LETTER_ENDPOINTS.length;
    }

    const partialFailureBanner = failedEndpointCount > 0
        ? `
            <div role="alert" class="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-4 py-3 text-xs font-semibold flex items-start gap-2">
                <svg class="shrink-0 mt-0.5 text-amber-500" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>
                <span>Sebagian data surat gagal dimuat. Total dan pelacakan aktif mungkin tidak lengkap. Coba refresh halaman.</span>
            </div>
        `
        : '';

    const { COMPLETED, REJECTED, REVISION, CANCELLED } = LETTER_WORKFLOW_STATUS;
    const diproses = applications.filter((app: any) => ![COMPLETED, REJECTED, REVISION, CANCELLED].includes(app.status)).length;
    const direvisi = applications.filter((app: any) => app.status === REVISION).length;
    const selesai = applications.filter((app: any) => app.status === COMPLETED).length;

    // Build History Rows — type-aware label and navigation so non-Beasiswa
    // entries open the right detail page when "Lihat Detail" is clicked.
    // Active Tracking — global across every aggregated letter type. An "active"
    // submission is anything not in a terminal state (COMPLETED, REJECTED);
    // REVISION is kept because the student still has work to do. The list is
    // normalized into TrackingItem and dispatched per type: Beasiswa keeps its
    // rich timeline + complete/revision CTAs (Scholarship-endpoint-specific);
    // SKA/PLN/Magang (and any future request type, e.g. Peminjaman) get a
    // neutral card whose only action is "Lihat Detail" — type-specific next
    // actions live on the dedicated detail page.
    // Active = anything not terminal. The cap (slice 0..4) keeps the dashboard
    // tidy; if the full count exceeds the cap we MUST surface that or the UI
    // implies the list is complete. Total is computed before the slice so the
    // honesty note can compare shown vs total.
    const peminjamanResult = await peminjamanRequest;
    const activePeminjaman = peminjamanResult.items
        .filter((booking) => isActivePeminjamanBooking(booking))
        .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());

    // Cancelled (student abandoned a revision) is terminal like Rejected.
    const allActive = applications.filter((app: any) => ![COMPLETED, REJECTED, CANCELLED].includes(app.status));
    const activeItems = allActive.map(toTrackingItem);
    const peminjamanTrackingHtml = peminjamanResult.error
        ? `<div role="alert" class="col-span-full rounded-2xl border border-red-100 bg-red-50 px-4 py-6 text-center text-sm font-semibold text-red-700">${escapeHtml(peminjamanResult.error)}</div>`
        : activePeminjaman.length > 0
            ? renderPeminjamanTrackingCards(activePeminjaman)
            : '';

    let trackingHtml = '';
    if (activeItems.length === 0 && activePeminjaman.length === 0 && !peminjamanResult.error) {
        trackingHtml = `
            <div class="${surfaceClass('card', 'col-span-full px-6 py-10 text-center')}">
                <p class="text-base font-bold text-gray-900">Tidak ada pengajuan aktif</p>
                <p class="${cx(textClass.helper, 'mx-auto mt-2 max-w-xl')}">Semua pengajuan Anda sedang kosong atau sudah masuk riwayat. Buat pengajuan baru saat diperlukan.</p>
                <button type="button" data-action="open-letter-form" class="${buttonClass('primary', 'sm', 'mt-5')}">Ajukan Surat Baru</button>
            </div>
        `;
    } else {
        trackingHtml = `${activeItems.map(renderLetterTrackingCard).join('')}${peminjamanTrackingHtml}`;
    }

    const content = `
        <div class="space-y-8">
            <!-- Greeting Banner -->
            <div class="bg-white rounded-[24px] p-8 text-white relative overflow-hidden shadow-lg border border-teal-800/30">
                <div class="relative z-10 flex flex-col gap-4">
                    <div class="flex flex-col md:flex-row md:items-center justify-between gap-6">
                        <div class="flex-1">
                            <h2 class="text-[32px] font-semibold text-gray-900 font-['Inter']">Halo, ${getGreetingName(localStorage.getItem('auth_name'))}! </h2>
                            <p class="mt-1 text-sm text-gray-500">${peminjamanEnabled ? 'Pantau pengajuan surat dan peminjaman ruangan Anda di sini.' : 'Pantau pengajuan surat Anda di sini.'}</p>
                        </div>
                        <div>
                            <button id="btn-lengkapi-profil" class="font-['Inter'] hidden px-6 py-2.5 bg-primary-teal text-white font-semibold rounded-xl hover:bg-black hover:text-white transition-all duration-200 shadow-sm whitespace-nowrap">
                                Lengkapi Profil
                            </button>
                        </div>
                    </div>
                    <div id="profile-reminder-section" class="hidden transition-all duration-300">
                        <p id="profile-progress-text" class="font-['Inter'] font-normal text-sm text-gray-900 mb-3">Profil kamu baru terisi 0%. Lengkapi profil untuk mempercepat proses pengajuan surat.</p>
                        <div class="w-full">
                            <div class="h-2.5 w-full bg-gray-300 rounded-full overflow-hidden">
                                <div id="profile-progress-bar" class="h-full bg-primary-teal rounded-full w-[0%] shadow-[0_0_10px_rgba(255,255,255,0.4)] transition-all duration-500"></div>
                            </div>
                        </div>
                    </div>
                </div>
                <!-- Decorative Elements -->
                <div class="absolute right-[-50px] top-[-50px] w-[300px] h-[300px] bg-white/5 rounded-full blur-3xl"></div>
                <div class="absolute left-[-20px] bottom-[-20px] w-[150px] h-[150px] bg-white/5 rounded-full blur-2xl"></div>
            </div>

            ${partialFailureBanner}

            <!-- Summary Status Cards. Same primitive as every staff dashboard,
                 so a student and the Tendik reviewing their letter are looking
                 at the same kind of card. The page wrapper owns the vertical
                 rhythm here, hence the empty spacing class. -->
            ${renderDashboardStatGrid(
                renderDashboardStatCard({ label: 'Sedang Diproses', value: diproses, tone: 'info', iconSvg: STAT_ICON_PROSES })
                + renderDashboardStatCard({ label: 'Surat Butuh Revisi', value: direvisi, tone: 'warning', iconSvg: STAT_ICON_REVISI })
                + renderDashboardStatCard({ label: 'Surat Selesai', value: selesai, tone: 'success', iconSvg: STAT_ICON_SELESAI }),
                '',
            )}

            <!-- Ajukan Surat Button -->
            <button id="btn-ajukan-surat" class="w-full py-4 bg-primary-teal text-white rounded-2xl font-bold flex items-center justify-center gap-2 hover:bg-teal-800 transition-all duration-200 shadow-sm border border-teal-700/20">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19"></line>
                    <line x1="5" y1="12" x2="19" y2="12"></line>
                </svg>
                Ajukan Surat Baru
            </button>

            <!-- Active Tracking Section. Header only, no panel: the tracking
                 cards are bordered surfaces already, and wrapping them would
                 nest a card inside a card. -->
            <div>
                ${renderDashboardSectionHeader({
                    title: 'Pelacakan Pengajuan Aktif',
                    subtitle: peminjamanEnabled
                        ? 'Surat dan peminjaman ruangan yang sedang berjalan'
                        : 'Surat yang sedang berjalan',
                    iconHtml: dashboardSectionIcon('monitor'),
                    extraClass: 'mb-6',
                })}
                <div class="grid grid-cols-1 xl:grid-cols-2 gap-6">
                    ${trackingHtml}
                </div>
            </div>
        </div>
    `;
    renderDashboardLayout('Dashboard', content, 'mahasiswa', 'dashboard');

    setTimeout(() => {
        const btnLengkapi = document.getElementById('btn-lengkapi-profil');
        if (btnLengkapi) {
            btnLengkapi.addEventListener('click', () => {
                renderProfilMahasiswa();
            });
        }

        const btnAjukan = document.getElementById('btn-ajukan-surat');
        if (btnAjukan) {
            btnAjukan.addEventListener('click', () => {
                import('../mahasiswa/AdministrasiSurat').then(({ renderAdministrasiSurat }) => {
                    renderAdministrasiSurat();
                });
            });
        }

        document.querySelectorAll('[data-action="open-letter-form"]').forEach((button) => {
            button.addEventListener('click', () => {
                import('../mahasiswa/AdministrasiSurat').then(({ renderAdministrasiSurat }) => {
                    renderAdministrasiSurat();
                });
            });
        });

        document.querySelectorAll('[data-action="fix-scholarship-revision"]').forEach((button) => {
            button.addEventListener('click', () => {
                const id = (button as HTMLElement).dataset.id;
                if (!id) {
                    renderScholarshipForm();
                    return;
                }
                // Ask first: continue the revision, or cancel this letter.
                void startRevisionEntry({
                    letterType: LETTER_TYPES.SURAT_PERMOHONAN_BEASISWA,
                    applicationId: id,
                    onContinue: () => { renderScholarshipForm(); },
                    onCancelled: () => { void renderMahasiswaDashboard(); },
                });
            });
        });

        document.querySelectorAll('[data-action="open-scholarship-detail"]').forEach((button) => {
            button.addEventListener('click', () => {
                const id = (button as HTMLElement).dataset.id;
                const origin = (button as HTMLElement).dataset.origin;
                if (!id) return;
                if (origin === 'riwayat') {
                    renderScholarshipDetail(id, { origin: 'riwayat' });
                    return;
                }
                renderScholarshipDetail(id);
            });
        });

        // Recent Riwayat row buttons — dispatch to the right detail page per letter type.
        document.querySelectorAll('[data-action="open-letter-detail"]').forEach((button) => {
            button.addEventListener('click', () => {
                const el = button as HTMLElement;
                const id = el.dataset.id;
                const letterType = el.dataset.letterType || '';
                if (id) openLetterDetailForType(id, letterType);
            });
        });

        // Peminjaman Ruangan cards → shared booking detail controller. Lazy
        // import (like page navigation) keeps the dashboard chunk lean and
        // avoids widening the static import graph.
        document.querySelectorAll('[data-action="open-peminjaman-detail"]').forEach((button) => {
            button.addEventListener('click', () => {
                const id = Number((button as HTMLElement).dataset.bookingId);
                if (!Number.isInteger(id)) return;
                import('../mahasiswa/peminjaman/detail').then(({ openPeminjamanBookingDetail }) => {
                    void openPeminjamanBookingDetail(id, {
                        onMutated: () => {
                            void renderMahasiswaDashboard();
                        },
                    });
                });
            });
        });

        // Active Tracking cap note → open Riwayat Pengajuan via the same lazy
        // import pattern the "Ajukan Surat Baru" button uses.
        document.querySelectorAll('[data-action="complete-letter-review"]').forEach((button) => {
            button.addEventListener('click', () => {
                const el = button as HTMLElement;
                const id = el.dataset.id;
                const letterType = el.dataset.letterType || '';
                if (id) completeLetterReview(id, letterType);
            });
        });

        async function fetchProfileProgress() {
            try {
                const res = await apiFetch('/api/profile', { cache: 'no-store' });
                if (res.ok) {
                    const data = await res.json();
                    const profile = data.profile;
                    const completeness = data.completeness;
                    const canonicalPercentage = completeness?.percentage;
                    const hasCanonicalPercentage = typeof canonicalPercentage === 'number'
                        && Number.isFinite(canonicalPercentage);
                    const percent = hasCanonicalPercentage
                        ? Math.min(100, Math.max(0, canonicalPercentage))
                        : completeness?.is_complete === true ? 100 : 0;
                    const isComplete = completeness?.is_complete === true;

                    if (!hasCanonicalPercentage) {
                        console.warn('Profile completeness percentage missing; using boolean fallback.');
                    }

                    const txt = document.getElementById('profile-progress-text');
                    const bar = document.getElementById('profile-progress-bar');
                    const section = document.getElementById('profile-reminder-section');

                    if (txt) txt.innerText = `Profil kamu baru terisi ${percent}%. Lengkapi profil untuk mempercepat proses pengajuan surat.`;
                    if (bar) bar.style.width = `${percent}%`;

                    if (profile?.pas_foto_path) {
                        localStorage.setItem('auth_photo', profile.pas_foto_path);
                        const headerAvatar = document.getElementById('header-user-avatar') as HTMLImageElement | null;
                        if (headerAvatar) {
                            void loadProtectedImageObjectUrl(profile.pas_foto_path).then((objectUrl) => {
                                if (!objectUrl) return;
                                revokeProtectedImageObjectUrl(mahasiswaDashboardAvatarObjectUrl);
                                mahasiswaDashboardAvatarObjectUrl = objectUrl;
                                headerAvatar.src = objectUrl;
                                headerAvatar.className = 'w-full h-full object-cover';
                            });
                        }
                    }

                    if (!isComplete) {
                        if (section) section.classList.remove('hidden');
                        if (btnLengkapi) btnLengkapi.classList.remove('hidden');
                    } else {
                        if (section) section.classList.add('hidden');
                        if (btnLengkapi) btnLengkapi.classList.add('hidden');
                    }
                }
            } catch (e) { console.error(e); }
        }
        fetchProfileProgress();
    }, 100);
};

const showToast = (text: string, success = true) => {
    if (success) {
        showSuccess(text);
    } else {
        showError(text);
    }
};

// Resolve the per-letter /complete endpoint prefix from the row's letter type.
// Each letter completes against its OWN endpoint — never the Beasiswa endpoint
// for a non-Beasiswa letter. Mirrors the prefixes the detail pages POST to.
const completeEndpointPrefixFor = (letterType: string): string | null =>
    mahasiswaEndpointPrefixFor(letterType);

const completeLetterReview = async (applicationId: string, letterType: string) => {
    const prefix = completeEndpointPrefixFor(letterType);
    if (!prefix || !applicationId) {
        showToast('Jenis surat tidak dikenali untuk diselesaikan.', false);
        return;
    }

    try {
        const res = await apiFetch(`${prefix}/${applicationId}/complete`, { method: 'POST' });

        if (!res.ok) {
            let message = 'Pengajuan belum dapat diselesaikan.';
            try {
                const data = await res.json();
                message = data.message || message;
            } catch {}
            throw new Error(message);
        }

        showToast('Pengajuan berhasil diselesaikan.');
        renderMahasiswaDashboard();
    } catch (error: any) {
        showToast(error?.message || 'Gagal menyelesaikan pengajuan.', false);
    }
};
