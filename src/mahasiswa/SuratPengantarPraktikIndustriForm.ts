import { renderDashboardLayout } from '../dashboard/DashboardLayout';
import { renderCancelledBanner, startRevisionEntry } from '../shared/revision-cancellation';
import { LETTER_TYPES } from '../shared/letter-workflow';
import { describeApiError, describeFetchFailure } from '../shared/api-error';
import { renderDashboardLoadingState } from '../shared/ui-primitives';
import { apiFetch } from '../shared/api-client';
import { attachProtectedPdfViewer, renderProtectedPdfViewer } from '../shared/protected-pdf-viewer';
import {
    attachSupportingDocumentGallery,
    renderSupportingDocumentGallery,
} from '../shared/supporting-document-gallery';
import { praktikIndustriSupportingDescriptors } from '../shared/praktik-industri-supporting-documents';
import {
    formatDetailDateTime,
    renderDetailHeaderCard,
    renderDetailInfoCard,
} from '../shared/mahasiswa-letter-detail';
import {
    mergeMahasiswaProfileDisplay,
    type MahasiswaProfileDisplay,
} from '../shared/mahasiswa-profile-source';
import {
    activePageForDetailOrigin,
    backLabelForDetailOrigin,
    goToMahasiswaDetailOrigin,
    type MahasiswaDetailOrigin,
    type MahasiswaDetailNavigationOptions,
    resolveDetailOrigin,
} from './detail-navigation';
import {
    ACTIVE_READONLY_LETTER_STATUSES,
    getLetterStatusLabel,
    getLetterStatusTone,
    isStudentReviewStage,
    LETTER_WORKFLOW_STATUS,
} from '../shared/letter-workflow';
import { showError, showSuccess, showWarning } from '../shared/toast';
import {
    attachBlurDigitsOnly,
    attachBlurTitleCase,
    cleanAddressPart,
    cleanJabatanPenerima,
    titleCaseIndonesian,
} from '../shared/formatters';
import {
    escapeFormAttribute,
    escapeFormHtml,
    renderFormActionFooter,
    renderFormField,
} from '../shared/form-primitives';
import {
    attachSupportingDocumentUploadSection,
    createSupportingDocumentUploadState,
    renderSupportingDocumentUploadSection,
    validateSupportingDocumentUploads,
    type SupportingDocumentUploadState,
} from '../shared/supporting-document-upload';
import type { SupportingDocumentMetadataMap } from '../shared/supporting-document-metadata';
import {
    canDownloadFinalForMahasiswa,
    canPreviewFinalForMahasiswa,
    resolveMahasiswaRetentionState,
    retentionAwareSupportingDescriptors,
    type LetterRetentionSummary,
} from '../shared/retention-state';
import {
    createPraktikIndustriDraftPayload,
    emptyPraktikIndustriDraftValues,
    PRAKTIK_INDUSTRI_MAHASISWA_ENDPOINTS,
    PRAKTIK_INDUSTRI_SUPPORTING_DOCUMENT_UPLOADS,
    praktikIndustriExistingSupportingDocumentValues,
    mapPraktikIndustriDraftValues,
    type PraktikIndustriDraftValues,
} from '../shared/praktik-industri-form';
import { renderLetterApprovalTimeline } from '../shared/letter-approval-timeline';
import {
    MAGANG_MAX_ANGGOTA_TAMBAHAN,
    magangGroupMembersOf,
    magangJenisOf,
    normalizeMagangNim,
    renderMagangGroupMembersTable,
    type MagangGroupMember,
    type MagangJenisPengajuan,
} from '../shared/magang-group';
import { PRAKTIK_INDUSTRI_LOOKUP_NIM_ENDPOINT, praktikIndustriLetterLabel } from '../shared/praktik-industri-group';

type PraktikIndustriApplication = {
    id: number;
    status: string;
    jenis_pengajuan?: string | null;
    anggota_kelompok?: unknown;
    nama_penerima?: string | null;
    jabatan_penerima?: string | null;
    nama_perusahaan?: string | null;
    alamat_jalan?: string | null;
    alamat_kelurahan?: string | null;
    alamat_kecamatan?: string | null;
    alamat_kota_kabupaten?: string | null;
    alamat_provinsi?: string | null;
    kode_pos?: string | null;
    tgl_mulai?: string | null;
    tgl_selesai?: string | null;
    peran?: string | null;
    dosen_pembimbing_dpa?: string | null;
    supporting_documents?: SupportingDocumentMetadataMap | null;
    revision_note?: string | null;
    rejection_reason?: string | null;
    created_at?: string | null;
    submitted_at?: string | null;
    student_reviewed_at?: string | null;
    retention_summary?: LetterRetentionSummary | null;
    mahasiswa_profile?: StudentProfile | null;
    user?: StudentUser | null;
};

type StudentProfile = {
    nim?: string | null;
    fakultas?: string | null;
    program_studi?: string | null;
};

type StudentUser = {
    name?: string | null;
    email?: string | null;
    study_program?: {
        name?: string | null;
        department?: {
            faculty?: {
                name?: string | null;
            } | null;
        } | null;
    } | null;
};

type ProfileViewData = MahasiswaProfileDisplay;
type PraktikIndustriFormData = PraktikIndustriDraftValues;

const activeReadonlyStatuses: readonly string[] = ACTIVE_READONLY_LETTER_STATUSES;

let currentStep = 1;
let application: PraktikIndustriApplication | null = null;
let formData: PraktikIndustriFormData = emptyFormData();
let profileData: ProfileViewData = emptyProfileData();
let supportingDocumentUploadState: SupportingDocumentUploadState = createSupportingDocumentUploadState();
let hasAcceptedStatement = false;
let isSubmitting = false;
let jenisPengajuan: MagangJenisPengajuan = 'individu';
let anggotaKelompok: MagangGroupMember[] = [];
let groupLookupResult: MagangGroupMember | null = null;
let groupLookupError = '';
let groupLookupBusy = false;
let groupNimInput = '';
let revokeGeneratedLetterPreview: (() => void) | null = null;
const GENERATED_LETTER_PREVIEW_ROOT_ID = 'praktik-industri-mahasiswa-generated-letter-preview';

// Uploaded supporting document (proposal) preview — owner-side. Uses the shared
// supporting-document gallery against the dedicated, role-scoped preview
// endpoint (NOT /api/storage). Mirrors the Tendik/Akademik reviewer pages.
let revokeSupportingGallery: (() => void) | null = null;
const SUPPORTING_GALLERY_ROOT_ID = 'praktik-industri-mahasiswa-supporting-gallery';

let revokeSupportingDocumentUploadInputs: (() => void) | null = null;

const cleanupGeneratedLetterPreview = (): void => {
    if (!revokeGeneratedLetterPreview) return;
    revokeGeneratedLetterPreview();
    revokeGeneratedLetterPreview = null;
};

const cleanupProposalPreview = (): void => {
    if (!revokeSupportingGallery) return;
    revokeSupportingGallery();
    revokeSupportingGallery = null;
};

const cleanupSupportingDocumentUploadInputs = (): void => {
    if (!revokeSupportingDocumentUploadInputs) return;
    revokeSupportingDocumentUploadInputs();
    revokeSupportingDocumentUploadInputs = null;
};

const renderGeneratedLetterPreviewCard = (): string => renderProtectedPdfViewer(GENERATED_LETTER_PREVIEW_ROOT_ID, {
    title: 'Pratinjau Surat Pengantar Praktik Industri',
    subtitle: 'Pratinjau PDF dokumen pengajuan',
    loading: 'Memuat pratinjau surat...',
});

export type PraktikIndustriFormOptions = {
    /** Chosen in the Individu / Kelompok modal. Omitted when reopening a draft or revision. */
    jenis?: MagangJenisPengajuan;
};

export const renderSuratPengantarPraktikIndustriForm = async (options: PraktikIndustriFormOptions = {}) => {
    resetState();
    jenisPengajuan = options.jenis ?? 'individu';
    renderLoading();

    try {
        const draftData = await fetchDraftData(options.jenis);
        profileData = mergeMahasiswaProfileDisplay({
            profile_summary: draftData.profile_summary,
            user: draftData.user,
            profile: draftData.profile,
            application: draftData.application,
        });

        if (draftData.application) {
            application = draftData.application;
            formData = mapApplicationData(draftData.application);
            // A revision keeps the type it was filed with; a plain draft
            // follows what the student just chose in the modal.
            const storedJenis = magangJenisOf(draftData.application);
            const isRevision = draftData.application.status === LETTER_WORKFLOW_STATUS.REVISION;
            jenisPengajuan = isRevision || !options.jenis ? storedJenis : options.jenis;
            anggotaKelompok = jenisPengajuan === 'kelompok' && storedJenis === 'kelompok'
                ? magangGroupMembersOf(draftData.application)
                : [];
            supportingDocumentUploadState = createSupportingDocumentUploadState(
                praktikIndustriExistingSupportingDocumentValues(draftData.application),
                draftData.application.supporting_documents,
            );
        }

        if (!application) {
            // Individu and Kelompok are independent: an in-process letter of
            // one type must not block filing the other type.
            const activeApplication = await fetchLatestActiveApplication(options.jenis);
            if (activeApplication) {
                renderSuratPengantarPraktikIndustriDetail(activeApplication.id);
                return;
            }
        }
    } catch (error) {
        console.error(error);
        showError('Gagal memuat formulir Surat Pengantar Praktik Industri.');
    }

    renderForm();
};

export const renderSuratPengantarPraktikIndustriDetail = async (applicationId: number | string, options?: MahasiswaDetailNavigationOptions) => {
    const origin = resolveDetailOrigin(options);
    const activePage = activePageForDetailOrigin(origin);

    cleanupGeneratedLetterPreview();
    cleanupProposalPreview();
    renderLoading(activePage);

    try {
        // With Global Profile.1 the Praktik Industri detail endpoint now ships an
        // additive root-level `profile_summary` block alongside the
        // legacy `application` payload. The shared merger reads from
        // `profile_summary` first, so the older parallel /api/profile
        // fetch is no longer needed.
        const response = await apiFetch(PRAKTIK_INDUSTRI_MAHASISWA_ENDPOINTS.detail(applicationId), {
            cache: 'no-store',
        });

        if (!response.ok) {
            throw new Error(await parseApiError(response));
        }

        const payload = await response.json();
        const detailApplication = payload.application as PraktikIndustriApplication;
        const viewProfile = mergeMahasiswaProfileDisplay({
            profile_summary: payload.profile_summary,
            user: detailApplication.user,
            profile: detailApplication.mahasiswa_profile,
            application: detailApplication,
        });

        renderDashboardLayout('Detail Pengajuan', renderDetailContent(detailApplication, viewProfile, origin), 'mahasiswa', activePage);
        attachDetailEvents(detailApplication, origin);
    } catch (error) {
        console.error(error);
        showError(describeFetchFailure(error, 'Gagal memuat detail pengajuan.'));
        if (origin === 'riwayat') {
            goToMahasiswaDetailOrigin(origin);
        } else {
            renderSuratPengantarPraktikIndustriForm();
        }
    }
};

const resetState = () => {
    cleanupSupportingDocumentUploadInputs();
    currentStep = 1;
    application = null;
    formData = emptyFormData();
    profileData = emptyProfileData();
    supportingDocumentUploadState = createSupportingDocumentUploadState();
    hasAcceptedStatement = false;
    isSubmitting = false;
    jenisPengajuan = 'individu';
    anggotaKelompok = [];
    groupLookupResult = null;
    groupLookupError = '';
    groupLookupBusy = false;
    groupNimInput = '';
};

function emptyFormData(): PraktikIndustriFormData {
    return emptyPraktikIndustriDraftValues();
}

function emptyProfileData(): ProfileViewData {
    return {
        fullName: '',
        nim: '',
        email: '',
        phone: '',
        faculty: '',
        studyProgram: '',
        studyProgramCode: '',
        department: '',
        tempatLahir: '',
        tanggalLahir: '',
        jenisKelamin: '',
        currentSemester: null,
    };
}

// Individu and Kelompok drafts/revisions are kept apart per jenis.
const withJenisQuery = (endpoint: string, jenis?: MagangJenisPengajuan): string => (
    jenis ? `${endpoint}?jenis=${encodeURIComponent(jenis)}` : endpoint
);

const fetchDraftData = async (jenis?: MagangJenisPengajuan) => {
    const response = await apiFetch(withJenisQuery(PRAKTIK_INDUSTRI_MAHASISWA_ENDPOINTS.draft, jenis), {
        cache: 'no-store',
    });

    if (!response.ok) {
        throw new Error(await parseApiError(response));
    }

    return await response.json();
};

const fetchLatestActiveApplication = async (jenis?: MagangJenisPengajuan): Promise<PraktikIndustriApplication | null> => {
    const response = await apiFetch(PRAKTIK_INDUSTRI_MAHASISWA_ENDPOINTS.applications, {
        cache: 'no-store',
    });

    if (!response.ok) {
        return null;
    }

    const payload = await response.json();
    const applications = (payload.applications || []) as PraktikIndustriApplication[];
    return applications.find((item) => activeReadonlyStatuses.includes(item.status)
        && (!jenis || magangJenisOf(item) === jenis)) || null;
};

// Profile display is now sourced via the shared mahasiswa-profile-source
// helper. Each caller passes whichever payload shapes it has on hand —
// /draft, /api/profile, or detail-application — and the merger picks the
// first real value for every field with a documented precedence chain.

const mapApplicationData = (app: PraktikIndustriApplication): PraktikIndustriFormData => mapPraktikIndustriDraftValues(app);

const renderLoading = (activePage = 'administrasi') => {
    cleanupSupportingDocumentUploadInputs();
    renderDashboardLayout('Formulir Surat', renderDashboardLoadingState(), 'mahasiswa', activePage);
};

const renderForm = () => {
    cleanupSupportingDocumentUploadInputs();
    const isRevision = application?.status === LETTER_WORKFLOW_STATUS.REVISION;
    const content = `
        <div class="max-w-5xl mx-auto space-y-6 animate-fade-in pb-16">
            <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <button id="btn-back-to-docs" type="button" class="inline-flex items-center gap-2 text-gray-700 hover:text-primary-teal font-semibold w-fit" aria-label="Kembali ke administrasi surat">
                    ${iconArrowLeft('20')}
                    <span>Kembali</span>
                </button>
                ${application ? `
                    <span class="${statusBadgeClass(application.status)} px-4 py-1.5 rounded-full text-xs font-bold border w-fit">
                        ${escapeHtml(statusLabel(application.status))}
                    </span>
                ` : ''}
            </div>

            <div>
                <h1 class="text-2xl font-bold text-gray-800">${escapeHtml(praktikIndustriLetterLabel({ jenis_pengajuan: jenisPengajuan }))}</h1>
                <p class="text-sm text-gray-500 mt-1">Jenis pengajuan: <span class="font-semibold text-gray-700">${jenisPengajuan === 'kelompok' ? 'Kelompok' : 'Individu'}</span></p>
            </div>

            ${isRevision ? renderRevisionBanner(application?.revision_note) : ''}
            ${renderStepper()}

            <section class="bg-white rounded-[24px] border border-gray-100 shadow-sm overflow-hidden">
                <form id="praktik-industri-form" class="p-6 md:p-10">
                    ${renderStepContent()}
                    ${renderNavigationButtons()}
                </form>
            </section>
        </div>
    `;

    renderDashboardLayout('Formulir Surat', content, 'mahasiswa', 'administrasi');
    attachFormEvents();
};

// Progress-bar + numbered-circle stepper, matching the pattern established by
// renderScholarshipStepper in ScholarshipForm.ts: a proper <nav>/<ol> with an
// aria-current step marker and a status-aware aria-label per step, instead of
// the previous unlabeled card grid.
const renderStepper = () => {
    const steps: Array<{ number: number; label: string }> = [
        { number: 1, label: 'Profil SSO' },
        { number: 2, label: 'Detail Pengajuan' },
        { number: 3, label: 'Tinjau Pengajuan' },
    ];
    const segmentWidth = steps.length > 1 ? 100 / (steps.length - 1) : 100;

    return `
        <nav class="bg-white p-8 rounded-[24px] shadow-sm border border-gray-100" aria-label="Tahap formulir Surat Pengantar Praktik Industri">
            <ol class="relative flex justify-between list-none">
                <div class="absolute top-5 left-8 right-8 h-0.5 -z-0">
                    <div class="absolute inset-0 bg-gray-100"></div>
                    <div class="absolute inset-y-0 left-0 bg-primary-teal transition-all duration-500" style="width: ${(currentStep - 1) * segmentWidth}%"></div>
                </div>

                ${steps.map(({ number, label }) => {
                    const isDone = currentStep > number;
                    const isCurrent = currentStep === number;
                    const stepStatus = isDone ? 'selesai' : isCurrent ? 'sedang berlangsung' : 'belum dimulai';
                    return `
                        <li class="relative z-10 flex flex-col items-center gap-3" ${isCurrent ? 'aria-current="step"' : ''} aria-label="Langkah ${number}: ${escapeHtml(label)}, ${stepStatus}">
                            <div class="w-10 h-10 rounded-full flex items-center justify-center border-4 border-white shadow-sm transition-all duration-300 ${isCurrent ? 'bg-primary-teal text-white scale-110 ring-4 ring-teal-50' : isDone ? 'bg-emerald-500 text-white' : 'bg-gray-100 text-gray-400'}">
                                ${isDone ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>' : `<span class="font-bold text-sm" aria-hidden="true">${number}</span>`}
                            </div>
                            <span class="text-[10px] font-bold uppercase tracking-wider ${isCurrent ? 'text-primary-teal' : 'text-gray-400'}" aria-hidden="true">
                                ${escapeHtml(label)}
                            </span>
                        </li>
                    `;
                }).join('')}
            </ol>
        </nav>
    `;
};

const renderStepContent = () => {
    if (currentStep === 1) {
        return `
            <div class="space-y-8">
                <div>
                    <h2 class="text-2xl font-bold text-gray-800">Profil SSO</h2>
                    <p class="text-sm text-gray-500 mt-2">Periksa kesesuaian data profil dengan data yang terdaftar pada sistem.</p>
                </div>
                <div class="space-y-4 max-w-4xl">
                    ${renderReadonlyField('Nama Lengkap', profileData.fullName)}
                    ${renderReadonlyField('NIM', profileData.nim)}
                    ${renderReadonlyField('Fakultas', profileData.faculty)}
                    ${renderReadonlyField('Program Studi', profileData.studyProgram)}
                    ${renderReadonlyField('Email Aktif', profileData.email)}
                </div>
            </div>
        `;
    }

    if (currentStep === 2) {
        return `
            <div class="space-y-8">
                <div>
                    <h2 class="text-2xl font-bold text-gray-800">Detail Pengajuan</h2>
                    <p class="text-sm text-gray-500 mt-2">Data di bawah ini akan digunakan untuk pengajuan Surat Pengantar Praktik Industri.</p>
                </div>

                ${jenisPengajuan === 'kelompok' ? `<div id="praktik-industri-group-section">${renderGroupSection()}</div>` : ''}

                <div class="space-y-5">
                    ${renderTextInput('jabatan_penerima', 'Jabatan Penerima / Tujuan Surat', 'Contoh: Direktur', formData.jabatan_penerima)}
                    ${renderTextInput('nama_perusahaan', 'Nama Perusahaan/Instansi', 'Contoh: Direktorat Teknologi Informasi UGM', formData.nama_perusahaan)}
                </div>

                <div class="border-t border-gray-200 pt-8 space-y-5">
                    <h3 class="text-xl font-bold text-gray-800">Alamat Perusahaan</h3>
                    ${renderTextarea('alamat_jalan', 'Jalan', 'Contoh: Jl. Grafika No. 2', formData.alamat_jalan, 'Cukup nama jalan dan nomor.')}
                    ${renderTextInput('alamat_kelurahan', 'Kelurahan/Desa', 'Contoh: Sinduadi', formData.alamat_kelurahan)}
                    ${renderTextInput('alamat_kecamatan', 'Kecamatan', 'Contoh: Mlati', formData.alamat_kecamatan)}
                    ${renderTextInput('alamat_kota_kabupaten', 'Kota/Kabupaten', 'Contoh: Sleman', formData.alamat_kota_kabupaten)}
                    ${renderTextInput('alamat_provinsi', 'Provinsi', 'Contoh: D.I. Yogyakarta', formData.alamat_provinsi)}
                    ${renderTextInput('kode_pos', 'Kode Pos', 'Contoh: 55281', formData.kode_pos)}
                </div>

                <div class="border-t border-gray-200 pt-8 space-y-5">
                    <h3 class="text-xl font-bold text-gray-800">Informasi Kegiatan</h3>
                    ${renderTextInput('peran', 'Posisi Praktik Industri', 'Contoh: Fullstack Developer Intern', formData.peran)}
                    ${renderDateInput('tgl_mulai', 'Tanggal Mulai Praktik Industri', formData.tgl_mulai)}
                    ${renderDateInput('tgl_selesai', 'Tanggal Selesai Praktik Industri', formData.tgl_selesai)}
                    ${renderTextInput('dosen_pembimbing_dpa', 'Dosen Pembimbing Praktik Industri', 'Masukkan nama lengkap Dosen Pembimbing Praktik Industri', formData.dosen_pembimbing_dpa)}
                </div>

                ${renderSupportingDocumentUploadSection(
                    PRAKTIK_INDUSTRI_SUPPORTING_DOCUMENT_UPLOADS,
                    supportingDocumentUploadState,
                    { disabled: isSubmitting },
                )}
            </div>
        `;
    }

    return `
        <div class="space-y-8">
            <div>
                <h2 class="text-2xl font-bold text-gray-800">Tinjau Pengajuan</h2>
                <p class="text-sm text-gray-500 mt-2">Periksa kembali kebenaran data yang Anda masukkan.</p>
            </div>

            <div class="space-y-6">
                ${renderReviewSection('Profil SSO', [
                    ['Nama Lengkap', profileData.fullName],
                    ['NIM', profileData.nim],
                    ['Fakultas', profileData.faculty],
                    ['Program Studi', profileData.studyProgram],
                    ['Email Aktif', profileData.email],
                ])}
                ${jenisPengajuan === 'kelompok' ? `
                    <section class="bg-[#F0F8F7] rounded-2xl p-6">
                        <h3 class="text-lg font-bold text-gray-800 mb-5">Anggota Kelompok</h3>
                        ${renderMagangGroupMembersTable(applicantRow(), anggotaKelompok)}
                    </section>
                ` : ''}
                ${renderReviewSection('Detail Pengajuan', [
                    ['Jabatan Penerima / Tujuan Surat', formData.jabatan_penerima],
                    ['Nama Perusahaan/Instansi', formData.nama_perusahaan],
                ])}
                ${renderReviewSection('Alamat Perusahaan', [
                    ['Jalan', formData.alamat_jalan],
                    ['Kelurahan/Desa', formData.alamat_kelurahan],
                    ['Kecamatan', formData.alamat_kecamatan],
                    ['Kota/Kabupaten', formData.alamat_kota_kabupaten],
                    ['Provinsi', formData.alamat_provinsi],
                    ['Kode Pos', formData.kode_pos],
                ])}
                ${renderReviewSection('Informasi Kegiatan', [
                    ['Posisi Praktik Industri', formData.peran],
                    ['Tanggal Mulai Praktik Industri', formatIndonesianDate(formData.tgl_mulai)],
                    ['Tanggal Selesai Praktik Industri', formatIndonesianDate(formData.tgl_selesai)],
                    ['Dosen Pembimbing Praktik Industri', formData.dosen_pembimbing_dpa],
                ])}
                ${renderReviewSection('Dokumen Pendukung', [
                    ['Proposal Kegiatan Praktik Industri', supportingDocumentReviewValue('proposal')],
                ])}
            </div>

            <label class="flex items-start gap-3 text-sm text-gray-700 cursor-pointer">
                <input id="agreement-checkbox" type="checkbox" ${hasAcceptedStatement ? 'checked' : ''} class="mt-1 w-4 h-4 rounded border-gray-300 text-primary-teal focus:ring-primary-teal">
                <span>Dengan ini saya menyatakan bahwa seluruh data yang saya kirimkan adalah benar dan dapat dipertanggungjawabkan.</span>
            </label>
        </div>
    `;
};

const applicantRow = () => ({
    nama: profileData.fullName,
    nim: profileData.nim,
    prodi: profileData.studyProgram,
});

const renderGroupSection = (): string => {
    const canAddMore = anggotaKelompok.length < MAGANG_MAX_ANGGOTA_TAMBAHAN;
    const applicant = applicantRow();
    const rows = [
        `<tr class="bg-white">
            <td class="px-4 py-3 text-gray-500">1</td>
            <td class="px-4 py-3 font-semibold text-gray-800">${escapeHtml(applicant.nama || '-')}
                <span class="ml-2 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-700">Pengaju</span></td>
            <td class="px-4 py-3 text-gray-700">${escapeHtml(applicant.nim || '-')}</td>
            <td class="px-4 py-3 text-gray-700">${escapeHtml(applicant.prodi || '-')}</td>
            <td class="px-4 py-3 text-right text-xs text-gray-400">Terkunci</td>
        </tr>`,
        ...anggotaKelompok.map((member, index) => `
            <tr class="bg-white">
                <td class="px-4 py-3 text-gray-500">${index + 2}</td>
                <td class="px-4 py-3 font-semibold text-gray-800">${escapeHtml(member.nama)}</td>
                <td class="px-4 py-3 text-gray-700">${escapeHtml(member.nim)}</td>
                <td class="px-4 py-3 text-gray-700">${escapeHtml(member.prodi)}</td>
                <td class="px-4 py-3 text-right">
                    <button type="button" data-remove-member="${escapeAttribute(member.nim)}" class="text-sm font-bold text-red-600 hover:underline" ${isSubmitting ? 'disabled' : ''}>Hapus</button>
                </td>
            </tr>
        `),
    ].join('');

    return `
        <div class="rounded-2xl border border-teal-100 bg-[#F0F8F7] p-6 space-y-5">
            <div class="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                <div>
                    <h3 class="text-xl font-bold text-gray-800">Anggota Kelompok</h3>
                    <p class="text-sm text-gray-600 mt-1">Anda otomatis menjadi anggota pertama. Tambahkan anggota lain dengan mengetik NIM, lalu klik Cari.</p>
                </div>
                <span class="text-xs font-bold text-teal-800 bg-white border border-teal-100 rounded-full px-3 py-1 w-fit">${anggotaKelompok.length} / ${MAGANG_MAX_ANGGOTA_TAMBAHAN} anggota tambahan</span>
            </div>

            <div class="overflow-x-auto rounded-xl border border-gray-200">
                <table class="w-full text-sm text-left">
                    <thead class="bg-gray-50 text-xs font-bold uppercase tracking-wider text-gray-500">
                        <tr>
                            <th scope="col" class="px-4 py-3 w-12">No</th>
                            <th scope="col" class="px-4 py-3">Nama</th>
                            <th scope="col" class="px-4 py-3">NIM</th>
                            <th scope="col" class="px-4 py-3">Program Studi</th>
                            <th scope="col" class="px-4 py-3"><span class="sr-only">Aksi</span></th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-gray-100">${rows}</tbody>
                </table>
            </div>

            ${canAddMore ? `
                <div class="space-y-3">
                    <label for="praktik-industri-group-nim" class="block text-sm font-semibold text-gray-700">NIM anggota</label>
                    <div class="flex flex-col gap-3 sm:flex-row">
                        <input id="praktik-industri-group-nim" type="text" maxlength="50" autocomplete="off" value="${escapeAttribute(groupNimInput)}" placeholder="Contoh: 24/535235/SV/24177" class="w-full px-4 py-2.5 bg-white border border-gray-200 rounded-lg text-sm outline-none focus:border-primary-teal focus:ring-2 focus:ring-teal-50" ${groupLookupBusy || isSubmitting ? 'disabled' : ''}>
                        <button id="praktik-industri-group-lookup" type="button" class="inline-flex items-center justify-center px-5 py-2.5 rounded-lg bg-white border border-primary-teal text-primary-teal text-sm font-bold hover:bg-teal-50 disabled:opacity-60" ${groupLookupBusy || isSubmitting ? 'disabled' : ''}>${groupLookupBusy ? 'Mencari...' : 'Cari'}</button>
                    </div>
                    ${groupLookupError ? `<p class="text-sm text-red-600" role="alert">${escapeHtml(groupLookupError)}</p>` : ''}
                    ${groupLookupResult ? `
                        <div class="flex flex-col gap-3 rounded-xl border border-teal-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
                            <div class="text-sm">
                                <p class="font-bold text-gray-800">${escapeHtml(groupLookupResult.nama)}</p>
                                <p class="text-gray-600">${escapeHtml(groupLookupResult.nim)} · ${escapeHtml(groupLookupResult.prodi)}</p>
                            </div>
                            <button id="praktik-industri-group-add" type="button" class="inline-flex items-center justify-center px-5 py-2.5 rounded-lg bg-primary-teal text-white text-sm font-bold hover:bg-teal-800">Tambahkan</button>
                        </div>
                    ` : ''}
                </div>
            ` : `<p class="text-sm text-gray-600">Jumlah anggota sudah mencapai batas maksimal.</p>`}
        </div>
    `;
};

const rerenderGroupSection = () => {
    const container = document.getElementById('praktik-industri-group-section');
    if (!container) return;
    container.innerHTML = renderGroupSection();
    attachGroupSectionEvents();
};

const attachGroupSectionEvents = () => {
    const input = document.getElementById('praktik-industri-group-nim') as HTMLInputElement | null;
    input?.addEventListener('input', () => {
        groupNimInput = input.value;
    });
    input?.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            void lookupGroupMember();
        }
    });
    document.getElementById('praktik-industri-group-lookup')?.addEventListener('click', () => {
        void lookupGroupMember();
    });
    document.getElementById('praktik-industri-group-add')?.addEventListener('click', () => {
        if (!groupLookupResult) return;
        const error = groupMemberClientError(groupLookupResult.nim);
        if (error) {
            groupLookupError = error;
        } else {
            anggotaKelompok = [...anggotaKelompok, groupLookupResult];
            groupNimInput = '';
            groupLookupError = '';
        }
        groupLookupResult = null;
        rerenderGroupSection();
        (document.getElementById('praktik-industri-group-nim') as HTMLInputElement | null)?.focus();
    });
    document.querySelectorAll<HTMLButtonElement>('[data-remove-member]').forEach((button) => {
        button.addEventListener('click', () => {
            const nim = button.dataset.removeMember || '';
            anggotaKelompok = anggotaKelompok.filter((member) => member.nim !== nim);
            groupLookupError = '';
            rerenderGroupSection();
        });
    });
};

/** Browser-side checks only for quick feedback; the backend re-validates everything. */
const groupMemberClientError = (nim: string): string => {
    const normalized = normalizeMagangNim(nim);
    if (!normalized) return 'NIM wajib diisi.';
    if (normalized === normalizeMagangNim(profileData.nim || '')) {
        return 'NIM tersebut adalah NIM Anda sendiri. Pengaju otomatis menjadi anggota pertama.';
    }
    if (anggotaKelompok.some((member) => normalizeMagangNim(member.nim) === normalized)) {
        return `NIM ${normalized} sudah ada di daftar anggota.`;
    }
    if (anggotaKelompok.length >= MAGANG_MAX_ANGGOTA_TAMBAHAN) {
        return `Anggota kelompok maksimal ${MAGANG_MAX_ANGGOTA_TAMBAHAN} orang (di luar pengaju).`;
    }
    return '';
};

const lookupGroupMember = async () => {
    const input = document.getElementById('praktik-industri-group-nim') as HTMLInputElement | null;
    groupNimInput = input?.value || groupNimInput;
    groupLookupResult = null;

    const clientError = groupMemberClientError(groupNimInput);
    if (clientError) {
        groupLookupError = clientError;
        rerenderGroupSection();
        return;
    }

    groupLookupBusy = true;
    groupLookupError = '';
    rerenderGroupSection();

    try {
        const response = await apiFetch(PRAKTIK_INDUSTRI_LOOKUP_NIM_ENDPOINT(normalizeMagangNim(groupNimInput)), { cache: 'no-store' });
        if (!response.ok) {
            throw new Error(await parseApiError(response));
        }
        const payload = await response.json();
        const member = payload?.member;
        groupLookupResult = member ? {
            nim: String(member.nim ?? ''),
            nama: String(member.nama ?? ''),
            prodi: String(member.prodi ?? ''),
            kode_prodi: member.kode_prodi ? String(member.kode_prodi) : null,
        } : null;
        if (!groupLookupResult) groupLookupError = 'Data mahasiswa tidak ditemukan.';
    } catch (error) {
        groupLookupError = describeFetchFailure(error, 'Gagal mencari NIM. Silakan coba lagi.');
    } finally {
        groupLookupBusy = false;
        rerenderGroupSection();
        if (!groupLookupResult) {
            (document.getElementById('praktik-industri-group-nim') as HTMLInputElement | null)?.focus();
        }
    }
};

const renderReadonlyField = (label: string, value: string) => {
    const id = `readonly-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    return renderFormField({
        id,
        label,
        columnsClassName: 'grid grid-cols-1 md:grid-cols-[160px_1fr] gap-2 md:gap-6 md:items-center',
        controlHtml: `<input id="${id}" type="text" value="${escapeAttribute(value || '-')}" readonly class="w-full px-4 py-2.5 bg-gray-100 border border-gray-200 rounded-lg text-gray-500 cursor-not-allowed outline-none">`,
    });
};

// Mirrors the backend `max:` rules so the browser stops input at the limit
// instead of the server rejecting it on submit.
const FIELD_MAX_LENGTH: Partial<Record<keyof PraktikIndustriFormData, number>> = { alamat_jalan: 500, kode_pos: 10 };
const maxLengthOf = (name: string, fallback: number): number =>
    FIELD_MAX_LENGTH[name as keyof PraktikIndustriFormData] ?? fallback;

const renderTextInput = (name: keyof PraktikIndustriFormData, label: string, placeholder: string, value: string) => renderFormField({
    id: name,
    label,
    controlHtml: `<input id="${name}" name="${name}" type="text" maxlength="${maxLengthOf(name, 255)}" value="${escapeAttribute(value)}" placeholder="${escapeAttribute(placeholder)}" class="w-full px-4 py-2.5 border border-gray-200 rounded-lg text-sm outline-none focus:border-primary-teal focus:ring-2 focus:ring-teal-50">`,
});

const renderTextarea = (name: keyof PraktikIndustriFormData, label: string, placeholder: string, value: string, helperText?: string) => renderFormField({
    id: name,
    label,
    align: 'start',
    helperText,
    controlHtml: `<textarea id="${name}" name="${name}" maxlength="${maxLengthOf(name, 2000)}" rows="4" placeholder="${escapeAttribute(placeholder)}" class="w-full px-4 py-2.5 border border-gray-200 rounded-lg text-sm outline-none resize-none focus:border-primary-teal focus:ring-2 focus:ring-teal-50">${escapeHtml(value)}</textarea>`,
});

const renderDateInput = (name: keyof PraktikIndustriFormData, label: string, value: string) => renderFormField({
    id: name,
    label,
    controlHtml: `<input id="${name}" name="${name}" type="date" value="${escapeAttribute(value)}" class="w-full px-4 py-2.5 border border-gray-200 rounded-lg text-sm outline-none focus:border-primary-teal focus:ring-2 focus:ring-teal-50">`,
});

const renderReviewSection = (title: string, rows: [string, string][]) => `
    <section class="bg-[#F0F8F7] rounded-2xl p-6">
        <h3 class="text-lg font-bold text-gray-800 mb-5">${escapeHtml(title)}</h3>
        <div class="space-y-3">
            ${rows.map(([label, value]) => `
                <div class="grid grid-cols-1 sm:grid-cols-[220px_1fr] gap-1 sm:gap-4 text-sm text-gray-700">
                    <span class="font-semibold">${escapeHtml(label)}</span>
                    <span class="break-words">: ${escapeHtml(value || '-')}</span>
                </div>
            `).join('')}
        </div>
    </section>
`;

const supportingDocumentReviewValue = (key: string): string => {
    const value = supportingDocumentUploadState.existingValues[key];
    return typeof value === 'string' && value.trim() !== '' ? value : '-';
};

const renderNavigationButtons = () => {
    const isSubmitStep = currentStep === 3;
    const submitDisabled = isSubmitStep && !hasAcceptedStatement;
    const nextLabel = isSubmitStep
        ? application?.status === LETTER_WORKFLOW_STATUS.REVISION ? 'Kirim Ulang Pengajuan' : 'Kirim Pengajuan'
        : 'Lanjutkan';

    return renderFormActionFooter({
        previous: {
            id: 'btn-prev-step',
            label: currentStep === 1 ? 'Batalkan' : 'Kembali',
            invisible: currentStep === 1,
        },
        next: {
            id: 'btn-next-step',
            label: nextLabel,
            disabled: submitDisabled,
            loading: isSubmitting,
        },
    });
};

const attachFormEvents = () => {
    document.getElementById('btn-back-to-docs')?.addEventListener('click', goToAdministrasiSurat);

    document.getElementById('btn-prev-step')?.addEventListener('click', () => {
        if (currentStep === 1) {
            goToAdministrasiSurat();
            return;
        }
        currentStep -= 1;
        renderForm();
    });

    document.getElementById('btn-next-step')?.addEventListener('click', async () => {
        if (currentStep === 1) {
            currentStep = 2;
            renderForm();
            return;
        }

        if (currentStep === 2) {
            collectStep2Values();
            if (!validateStep2()) {
                return;
            }
            const saved = await saveDraft();
            if (saved) {
                currentStep = 3;
                renderForm();
            }
            return;
        }

        if (!hasAcceptedStatement) {
            showWarning('Centang pernyataan kebenaran data sebelum mengirim pengajuan.');
            return;
        }

        await submitApplication();
    });

    revokeSupportingDocumentUploadInputs = attachSupportingDocumentUploadSection(
        PRAKTIK_INDUSTRI_SUPPORTING_DOCUMENT_UPLOADS,
        supportingDocumentUploadState,
        {
            disabled: isSubmitting,
            onValidationError: showWarning,
        },
    );

    document.getElementById('agreement-checkbox')?.addEventListener('change', (event) => {
        hasAcceptedStatement = (event.currentTarget as HTMLInputElement).checked;
        renderForm();
    });

    wirePhase2AFormatters();
    attachGroupSectionEvents();
};

// Phase 2A — wire approved low-risk text/digit fields. Pure inline binding;
// helpers from src/shared/formatters.ts. Only Step 2 inputs exist in the DOM
// at this point; missing-id lookups are no-ops, so a guarded query is enough.
// No keystroke transforms (would mangle in-progress acronyms); blur only.
const wirePhase2AFormatters = () => {
    const byId = (id: string) => document.getElementById(id) as HTMLInputElement | null;

    // titleCaseIndonesian — no acronym whitelist applied here.
    (['jabatan_penerima', 'peran', 'alamat_kelurahan', 'alamat_kecamatan', 'alamat_kota_kabupaten', 'alamat_provinsi'] as const)
        .forEach(id => {
            const el = byId(id);
            if (!el) return;
            el.addEventListener('blur', () => {
                const next = titleCaseIndonesian(el.value);
                if (next !== el.value) el.value = next;
            });
        });

    // titleCaseWithAcronyms — needed for institutional names (PT, CV, BCA, …).
    const namaPerusahaan = byId('nama_perusahaan');
    if (namaPerusahaan) attachBlurTitleCase(namaPerusahaan);

    // Digits-only blur normalization. No passLiteralDash — postal codes are numeric.
    const kodePos = byId('kode_pos');
    if (kodePos) attachBlurDigitsOnly(kodePos);

    // The letter template adds its own ", " between address parts and "Yth."
    // before the recipient, so strip ones the student typed (avoids ",," and
    // "Yth. Yth." in the letter). Registered after the title-case listeners
    // so it runs on their output.
    const cleanOnBlur = (id: string, clean: (value: string) => string) => {
        const el = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null;
        if (!el) return;
        el.addEventListener('blur', () => {
            const next = clean(el.value);
            if (next !== el.value) el.value = next;
        });
    };
    PRAKTIK_INDUSTRI_ADDRESS_PART_FIELDS.forEach(id => cleanOnBlur(id, cleanAddressPart));
    cleanOnBlur('jabatan_penerima', cleanJabatanPenerima);
};

const PRAKTIK_INDUSTRI_ADDRESS_PART_FIELDS = [
    'alamat_jalan',
    'alamat_kelurahan',
    'alamat_kecamatan',
    'alamat_kota_kabupaten',
    'alamat_provinsi',
    'kode_pos',
] as const;

const collectStep2Values = () => {
    formData.jabatan_penerima = cleanJabatanPenerima(readInputValue('jabatan_penerima'));
    formData.nama_perusahaan = readInputValue('nama_perusahaan');
    formData.alamat_jalan = cleanAddressPart(readInputValue('alamat_jalan'));
    formData.alamat_kelurahan = cleanAddressPart(readInputValue('alamat_kelurahan'));
    formData.alamat_kecamatan = cleanAddressPart(readInputValue('alamat_kecamatan'));
    formData.alamat_kota_kabupaten = cleanAddressPart(readInputValue('alamat_kota_kabupaten'));
    formData.alamat_provinsi = cleanAddressPart(readInputValue('alamat_provinsi'));
    formData.kode_pos = cleanAddressPart(readInputValue('kode_pos'));
    formData.peran = readInputValue('peran');
    formData.tgl_mulai = readInputValue('tgl_mulai');
    formData.tgl_selesai = readInputValue('tgl_selesai');
    formData.dosen_pembimbing_dpa = readInputValue('dosen_pembimbing_dpa');
};

const validateStep2 = () => {
    const requiredFields: [keyof PraktikIndustriFormData, string][] = [
        ['jabatan_penerima', 'Jabatan Penerima / Tujuan Surat'],
        ['nama_perusahaan', 'Nama Perusahaan/Instansi'],
        ['alamat_jalan', 'Jalan'],
        ['alamat_kelurahan', 'Kelurahan/Desa'],
        ['alamat_kecamatan', 'Kecamatan'],
        ['alamat_kota_kabupaten', 'Kota/Kabupaten'],
        ['alamat_provinsi', 'Provinsi'],
        ['kode_pos', 'Kode Pos'],
        ['peran', 'Posisi Praktik Industri'],
        ['tgl_mulai', 'Tanggal Mulai Praktik Industri'],
        ['tgl_selesai', 'Tanggal Selesai Praktik Industri'],
        ['dosen_pembimbing_dpa', 'Dosen Pembimbing Praktik Industri'],
    ];

    const missing = requiredFields.find(([key]) => !formData[key].trim());
    if (missing) {
        showWarning(`${missing[1]} wajib diisi.`);
        return false;
    }

    if (formData.tgl_selesai < formData.tgl_mulai) {
        showWarning('Tanggal Selesai Praktik Industri harus pada atau setelah Tanggal Mulai Praktik Industri.');
        return false;
    }

    if (jenisPengajuan === 'kelompok' && anggotaKelompok.length === 0) {
        showWarning('Surat kelompok wajib memiliki minimal 1 anggota selain Anda. Tambahkan anggota dengan NIM.');
        document.getElementById('praktik-industri-group-nim')?.focus();
        return false;
    }

    const uploadValidation = validateSupportingDocumentUploads(
        PRAKTIK_INDUSTRI_SUPPORTING_DOCUMENT_UPLOADS,
        supportingDocumentUploadState,
    );
    if (!uploadValidation.valid) {
        showWarning(uploadValidation.firstError || 'Dokumen pendukung wajib dilengkapi.');
        return false;
    }

    return true;
};

const saveDraft = async () => {
    isSubmitting = true;
    renderForm();

    const body = createPraktikIndustriDraftPayload(formData, supportingDocumentUploadState, {
        jenis: jenisPengajuan,
        anggota: anggotaKelompok,
    });

    try {
        const response = await apiFetch(PRAKTIK_INDUSTRI_MAHASISWA_ENDPOINTS.draft, {
            method: 'POST',
            body,
            isFormData: true,
        });

        if (!response.ok) {
            throw new Error(await parseApiError(response));
        }

        const payload = await response.json();
        application = payload.application;
        formData = mapApplicationData(payload.application);
        // Show the server's snapshot (names/prodi re-read from the database).
        jenisPengajuan = magangJenisOf(payload.application);
        anggotaKelompok = magangGroupMembersOf(payload.application);
        supportingDocumentUploadState = createSupportingDocumentUploadState(
            praktikIndustriExistingSupportingDocumentValues(payload.application),
            payload.application.supporting_documents,
        );
        return true;
    } catch (error) {
        console.error(error);
        showError(describeFetchFailure(error, 'Gagal menyimpan draf pengajuan.'));
        return false;
    } finally {
        isSubmitting = false;
        if (currentStep === 2) {
            renderForm();
        }
    }
};

const submitApplication = async () => {
    isSubmitting = true;
    renderForm();

    try {
        const response = await apiFetch(withJenisQuery(PRAKTIK_INDUSTRI_MAHASISWA_ENDPOINTS.submit, jenisPengajuan), {
            method: 'POST',
        });

        if (!response.ok) {
            throw new Error(await parseApiError(response));
        }

        const payload = await response.json();
        showSuccess('Pengajuan Surat Pengantar Praktik Industri berhasil dikirim.');
        renderSuratPengantarPraktikIndustriDetail(payload.application.id);
    } catch (error) {
        console.error(error);
        showError(describeFetchFailure(error, 'Gagal mengirim pengajuan.'));
        isSubmitting = false;
        renderForm();
    }
};

const renderProposalCard = (detailApplication: PraktikIndustriApplication): string => {
    const retention = resolveMahasiswaRetentionState(detailApplication.retention_summary);

    return `
        <div class="bg-white rounded-[24px] border border-gray-100 shadow-sm overflow-hidden">
            <div class="px-7 py-5 border-b border-gray-50">
                <h3 class="text-base font-bold text-gray-800">Dokumen Pendukung</h3>
            </div>
            <div class="p-6 md:p-7">
                ${renderSupportingDocumentGallery(
                    SUPPORTING_GALLERY_ROOT_ID,
                    retentionAwareSupportingDescriptors(
                        detailApplication.retention_summary,
                        praktikIndustriSupportingDescriptors(detailApplication),
                    ),
                    { emptyLabel: retention.supportingDocumentsEmptyLabel },
                )}
            </div>
        </div>
    `;
};

const renderDetailContent = (detailApplication: PraktikIndustriApplication, viewProfile: ProfileViewData, origin: MahasiswaDetailOrigin) => {
    const status = detailApplication.status;
    return `
    <div class="max-w-5xl mx-auto space-y-6 animate-fade-in pb-16">
        ${renderDetailHeaderCard({
            backId: 'btn-detail-back',
            backLabel: backLabelForDetailOrigin(origin),
            title: 'Detail Pengajuan',
            subtitle: praktikIndustriLetterLabel(detailApplication),
            statusLabel: statusLabel(status),
            statusBadgeClass: statusBadgeClass(status),
        })}

        ${status === LETTER_WORKFLOW_STATUS.REVISION ? renderRevisionBanner(detailApplication.revision_note) : ''}
        ${status === LETTER_WORKFLOW_STATUS.REJECTED ? renderRejectedBanner(detailApplication.rejection_reason) : ''}
        ${status === LETTER_WORKFLOW_STATUS.CANCELLED ? renderCancelledBanner() : ''}

        ${renderDetailInfoCard('Informasi Surat', [
            ['Jenis Surat', praktikIndustriLetterLabel(detailApplication)],
            ['Tanggal pengajuan', formatDetailDateTime(detailApplication.submitted_at || detailApplication.created_at)],
            ['Status', statusLabel(status)],
        ])}

        ${renderDetailInfoCard('Pemohon', [
            ['Nama', viewProfile.fullName],
            ['NIM', viewProfile.nim],
            ['Program Studi', viewProfile.studyProgram],
            ['Fakultas', viewProfile.faculty],
            ['Departemen', viewProfile.department],
            ['Email Aktif', viewProfile.email],
            ['No. Telepon', viewProfile.phone],
        ])}

        ${magangJenisOf(detailApplication) === 'kelompok' ? `
            <div class="bg-white rounded-[24px] border border-gray-100 shadow-sm overflow-hidden">
                <div class="px-7 py-5 border-b border-gray-50">
                    <h3 class="text-base font-bold text-gray-800">Anggota Kelompok</h3>
                </div>
                <div class="p-6 md:p-7">
                    ${renderMagangGroupMembersTable(
                        { nama: viewProfile.fullName, nim: viewProfile.nim, prodi: viewProfile.studyProgram },
                        magangGroupMembersOf(detailApplication),
                    )}
                </div>
            </div>
        ` : ''}

        ${renderDetailInfoCard('Detail Pengajuan', [
            ['Jabatan Penerima / Tujuan Surat', cleanJabatanPenerima(detailApplication.jabatan_penerima) || valueOrEmpty(detailApplication.nama_penerima)],
            ['Nama Perusahaan/Instansi', valueOrEmpty(detailApplication.nama_perusahaan)],
        ])}

        ${renderDetailInfoCard('Alamat Perusahaan', [
            ['Jalan', cleanAddressPart(detailApplication.alamat_jalan)],
            ['Kelurahan/Desa', cleanAddressPart(detailApplication.alamat_kelurahan)],
            ['Kecamatan', cleanAddressPart(detailApplication.alamat_kecamatan)],
            ['Kota/Kabupaten', cleanAddressPart(detailApplication.alamat_kota_kabupaten)],
            ['Provinsi', cleanAddressPart(detailApplication.alamat_provinsi)],
            ['Kode Pos', cleanAddressPart(detailApplication.kode_pos)],
        ])}

        ${renderDetailInfoCard('Informasi Kegiatan', [
            ['Posisi Praktik Industri', valueOrEmpty(detailApplication.peran)],
            ['Tanggal Mulai Praktik Industri', formatIndonesianDate(detailApplication.tgl_mulai)],
            ['Tanggal Selesai Praktik Industri', formatIndonesianDate(detailApplication.tgl_selesai)],
            ['Dosen Pembimbing Praktik Industri', valueOrEmpty(detailApplication.dosen_pembimbing_dpa)],
        ])}

        ${renderProposalCard(detailApplication)}

        ${renderDocumentReviewSection(detailApplication)}

        ${renderLetterApprovalTimeline(detailApplication)}

        ${status === LETTER_WORKFLOW_STATUS.REVISION ? `
            <div class="bg-white rounded-[24px] border border-gray-100 shadow-sm p-6 md:p-7 flex flex-col gap-3 sm:flex-row sm:justify-end">
                <button id="btn-edit-revision" type="button" class="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-primary-teal text-white font-bold rounded-xl hover:bg-teal-800 transition-colors">
                    Perbaiki Pengajuan
                </button>
            </div>
        ` : ''}
    </div>
`;
};

const attachDetailEvents = (detailApplication: PraktikIndustriApplication, origin: MahasiswaDetailOrigin) => {
    document.getElementById('btn-detail-back')?.addEventListener('click', () => {
        cleanupGeneratedLetterPreview();
        cleanupProposalPreview();
        goToMahasiswaDetailOrigin(origin);
    });
    document.getElementById('btn-edit-revision')?.addEventListener('click', () => {
        if (detailApplication.status === LETTER_WORKFLOW_STATUS.REVISION) {
            // Ask first: continue the revision, or cancel this letter.
            void startRevisionEntry({
                letterType: LETTER_TYPES.SURAT_PENGANTAR_PRAKTIK_INDUSTRI,
                applicationId: detailApplication.id,
                onContinue: () => { renderSuratPengantarPraktikIndustriForm({ jenis: magangJenisOf(detailApplication) }); },
                onCancelled: () => { void renderSuratPengantarPraktikIndustriDetail(detailApplication.id, { origin }); },
            });
        }
    });
    document.getElementById('btn-complete-application')?.addEventListener('click', () => {
        completeApplicationAfterReview(detailApplication, origin);
    });
    document.getElementById('btn-download-document')?.addEventListener('click', () => {
        downloadCompletedDocument(detailApplication);
    });

    // Uploaded proposal preview — rendered through the shared supporting-document
    // gallery against the dedicated, role-scoped preview endpoint (owner-readable).
    // Not the /api/storage attachment route; no window.open/iframe/download.
    cleanupProposalPreview();
    revokeSupportingGallery = attachSupportingDocumentGallery(
        SUPPORTING_GALLERY_ROOT_ID,
        retentionAwareSupportingDescriptors(
            detailApplication.retention_summary,
            praktikIndustriSupportingDescriptors(detailApplication),
        ),
    );

    // Attach the protected PDF.js viewer for student-review and completed states.
    // The viewer fetches the protected generated-preview endpoint as an
    // ArrayBuffer and renders via canvas — no iframe, no blob URL, no
    // legacy /preview dependency.
    if (
        canPreviewFinalForMahasiswa(detailApplication.status, detailApplication.retention_summary)
    ) {
        cleanupGeneratedLetterPreview();
        revokeGeneratedLetterPreview = attachProtectedPdfViewer({
            rootId: GENERATED_LETTER_PREVIEW_ROOT_ID,
            endpointUrl: `/api/mahasiswa/surat-pengantar-praktik-industri/${detailApplication.id}/generated-preview`,
        });
    }
};

const renderDocumentReviewSection = (detailApplication: PraktikIndustriApplication) => {
    const retention = resolveMahasiswaRetentionState(detailApplication.retention_summary);

    if (isStudentReviewStage(detailApplication.status)) {
        return `
            <section class="bg-white border border-gray-100 rounded-[24px] shadow-sm p-6 md:p-7 space-y-5">
                <div class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div>
                        <h3 class="text-lg font-bold text-gray-800">Review Dokumen</h3>
                        <p class="text-sm text-gray-600 mt-1">Periksa pratinjau di bawah sebelum menyelesaikan pengajuan.</p>
                    </div>
                    <div class="flex flex-col gap-3 sm:flex-row sm:items-center">
                        <button id="btn-complete-application" type="button" class="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-bold transition-colors bg-primary-teal text-white hover:bg-teal-800">
                            ${iconCheck('18')}
                            <span>Selesaikan Pengajuan</span>
                        </button>
                    </div>
                </div>
                ${renderGeneratedLetterPreviewCard()}
            </section>
        `;
    }

    if (detailApplication.status === LETTER_WORKFLOW_STATUS.COMPLETED) {
        if (!retention.finalDownloadAvailable) {
            return retention.noticeHtml ? `
                <section class="bg-white border border-gray-100 rounded-[24px] shadow-sm p-6 md:p-7 space-y-5">
                    <div>
                        <h3 class="text-lg font-bold text-gray-800">Dokumen Selesai</h3>
                        <p class="text-sm text-gray-600 mt-1">Pengajuan telah selesai.</p>
                    </div>
                    ${retention.noticeHtml}
                </section>
            ` : '';
        }

        return `
            <section class="bg-white border border-gray-100 rounded-[24px] shadow-sm p-6 md:p-7 space-y-5">
                <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <h3 class="text-lg font-bold text-gray-800">Dokumen Selesai</h3>
                        <p class="text-sm text-gray-600 mt-1">Pengajuan telah selesai. Dokumen dapat diunduh sebagai PDF.</p>
                    </div>
                    <button id="btn-download-document" type="button" class="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-primary-teal text-white font-bold rounded-xl hover:bg-teal-800 transition-colors">
                        ${iconDownload('18')}
                        <span>Unduh Dokumen Final</span>
                    </button>
                </div>
                ${retention.noticeHtml}
                ${renderGeneratedLetterPreviewCard()}
            </section>
        `;
    }

    return '';
};

const completeApplicationAfterReview = async (detailApplication: PraktikIndustriApplication, origin: MahasiswaDetailOrigin) => {
    if (!isStudentReviewStage(detailApplication.status)) {
        showWarning('Pengajuan belum berada pada tahap review mahasiswa.');
        return;
    }

    const button = document.getElementById('btn-complete-application') as HTMLButtonElement | null;
    setButtonLoading(button, 'Memproses...');

    try {
        const response = await apiFetch(`/api/mahasiswa/surat-pengantar-praktik-industri/${detailApplication.id}/complete`, {
            method: 'POST',
        });

        if (!response.ok) {
            throw new Error(await parseApiError(response));
        }

        const payload = await response.json();
        showSuccess('Pengajuan Surat Pengantar Praktik Industri telah diselesaikan.');
        cleanupGeneratedLetterPreview();
        renderSuratPengantarPraktikIndustriDetail(payload.application?.id || detailApplication.id, { origin });
    } catch (error) {
        console.error(error);
        showError(describeFetchFailure(error, 'Gagal menyelesaikan pengajuan. Status pengajuan tidak diubah.'));
        restoreButton(button, `${iconCheck('18')}<span>Selesaikan Pengajuan</span>`);
    }
};

const downloadCompletedDocument = async (detailApplication: PraktikIndustriApplication) => {
    if (!canDownloadFinalForMahasiswa(detailApplication.status, detailApplication.retention_summary)) {
        showWarning('Masa unduh surat resmi telah berakhir.');
        return;
    }

    const button = document.getElementById('btn-download-document') as HTMLButtonElement | null;
    setButtonLoading(button, 'Mengunduh...');

    try {
        const response = await apiFetch(`/api/mahasiswa/surat-pengantar-praktik-industri/${detailApplication.id}/final-download`, {
            cache: 'no-store',
            headers: { Accept: 'application/pdf' },
        });

        if (!response.ok) {
            throw new Error(await parseApiError(response));
        }

        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = objectUrl;
        link.download = `Surat_Pengantar_Praktik_Industri_${downloadIdentifier(detailApplication)}.pdf`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (error) {
        console.error(error);
        showWarning(describeFetchFailure(error, 'Gagal mengunduh dokumen. Silakan coba beberapa saat lagi.'));
    } finally {
        restoreButton(button, `${iconDownload('18')}<span>Unduh Dokumen Final</span>`);
    }
};

const setButtonLoading = (button: HTMLButtonElement | null, label: string) => {
    if (!button) return;
    button.disabled = true;
    button.dataset.originalLabel = button.innerHTML;
    button.innerHTML = label;
};

const restoreButton = (button: HTMLButtonElement | null, fallbackLabel: string) => {
    if (!button) return;
    button.disabled = false;
    button.innerHTML = button.dataset.originalLabel || fallbackLabel;
    delete button.dataset.originalLabel;
};

const renderRevisionBanner = (note?: string | null) => `
    <div class="bg-amber-50 border border-amber-200 rounded-2xl p-5 flex gap-3">
        <div class="text-amber-600 shrink-0">${iconAlert('22')}</div>
        <div>
            <p class="font-bold text-amber-900">Pengajuan membutuhkan revisi</p>
            <p class="text-sm text-amber-800 mt-1">${escapeHtml(note || 'Silakan periksa kembali data dan dokumen pengajuan.')}</p>
        </div>
    </div>
`;

const renderRejectedBanner = (reason?: string | null) => `
    <div class="bg-red-50 border border-red-200 rounded-2xl p-5 flex gap-3">
        <div class="text-red-600 shrink-0">${iconAlert('22')}</div>
        <div>
            <p class="font-bold text-red-900">Pengajuan ditolak</p>
            <p class="text-sm text-red-800 mt-1">${escapeHtml(reason || 'Pengajuan ini telah ditolak.')}</p>
        </div>
    </div>
`;

const statusLabel = (status: string) => {
    return getLetterStatusLabel(status);
};

const statusBadgeClass = (status: string) => {
    return getLetterStatusTone(status, 'student-detail');
};

const readInputValue = (id: string) => {
    const element = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null;
    return element?.value.trim() || '';
};

// Shared helper: backend validation/message first, then a clear Indonesian
// explanation per HTTP status (e.g. 413 when an upload is too large).
const parseApiError = (response: Response) => describeApiError(response);

const goToAdministrasiSurat = () => {
    import('./AdministrasiSurat').then(({ renderAdministrasiSurat }) => {
        renderAdministrasiSurat();
    });
};

const isoDateOnly = (value?: string | null): string => {
    const match = valueOrEmpty(value).match(/\d{4}-\d{2}-\d{2}/);
    return match ? match[0] : '';
};

const INDONESIAN_MONTHS = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

const formatIndonesianDate = (value?: string | null): string => {
    const iso = isoDateOnly(value);
    if (!iso) return '';
    const [year, month, day] = iso.split('-');
    const monthName = INDONESIAN_MONTHS[Number(month) - 1] || '';
    return monthName ? `${Number(day)} ${monthName} ${year}` : iso;
};

const valueOrEmpty = (value?: string | null) => value ? String(value) : '';
const downloadIdentifier = (detailApplication: PraktikIndustriApplication) => {
    const identifier = valueOrEmpty(detailApplication.mahasiswa_profile?.nim) || String(detailApplication.id);
    return identifier.replace(/[^a-z0-9_-]+/gi, '_').replace(/^_+|_+$/g, '') || String(detailApplication.id);
};

const escapeHtml = escapeFormHtml;
const escapeAttribute = escapeFormAttribute;

const iconCheck = (size: string) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
const iconArrowLeft = (size: string) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline></svg>`;
const iconAlert = (size: string) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`;
const iconDownload = (size: string) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>`;
