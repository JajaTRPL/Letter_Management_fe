import { renderDashboardLayout } from '../dashboard/DashboardLayout';
import { renderCancelledBanner, startRevisionEntry } from '../shared/revision-cancellation';
import { LETTER_TYPES } from '../shared/letter-workflow';
import { describeApiError, describeFetchFailure } from '../shared/api-error';
import { renderDashboardLoadingState } from '../shared/ui-primitives';
import { apiFetch } from '../shared/api-client';
import { attachProtectedPdfViewer, renderProtectedPdfViewer } from '../shared/protected-pdf-viewer';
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
    canDownloadFinalForMahasiswa,
    canPreviewFinalForMahasiswa,
    resolveMahasiswaRetentionState,
    type LetterRetentionSummary,
} from '../shared/retention-state';
import {
    createSuratIzinPenelitianDraftPayload,
    emptySuratIzinPenelitianDraftValues,
    mapSuratIzinPenelitianDraftValues,
    SURAT_IZIN_PENELITIAN_ADDRESS_PART_FIELDS,
    SURAT_IZIN_PENELITIAN_FIELD_MAX_LENGTHS,
    SURAT_IZIN_PENELITIAN_MAHASISWA_ENDPOINTS,
    type SuratIzinPenelitianDraftValues,
} from '../shared/surat-izin-penelitian-form';
import { renderLetterApprovalTimeline } from '../shared/letter-approval-timeline';

// Surat Izin Penelitian dan Pengambilan Data untuk Proyek Akhir. Standalone,
// individual letter with the same Tendik -> Kaprodi -> Kadep -> mahasiswa flow
// as Surat Tugas, but without supporting documents. The recipient address uses
// the same structured parts as Surat Pengantar Magang.

type SuratIzinPenelitianApplication = {
    id: number;
    status: string;
    nama_penerima?: string | null;
    jabatan_penerima?: string | null;
    nama_instansi?: string | null;
    alamat_jalan?: string | null;
    alamat_kelurahan?: string | null;
    alamat_kecamatan?: string | null;
    alamat_kota_kabupaten?: string | null;
    alamat_provinsi?: string | null;
    kode_pos?: string | null;
    judul_proyek_akhir?: string | null;
    objek_penelitian?: string | null;
    data_dibutuhkan?: string | null;
    dosen_pembimbing?: string | null;
    tgl_mulai?: string | null;
    tgl_selesai?: string | null;
    nomor_surat?: string | null;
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
type SuratIzinPenelitianFormData = SuratIzinPenelitianDraftValues;

const activeReadonlyStatuses: readonly string[] = ACTIVE_READONLY_LETTER_STATUSES;

let currentStep = 1;
let application: SuratIzinPenelitianApplication | null = null;
let formData: SuratIzinPenelitianFormData = emptyFormData();
let profileData: ProfileViewData = emptyProfileData();
let hasAcceptedStatement = false;
let isSubmitting = false;

let revokeGeneratedLetterPreview: (() => void) | null = null;
const GENERATED_LETTER_PREVIEW_ROOT_ID = 'surat-izin-penelitian-mahasiswa-generated-letter-preview';

const cleanupGeneratedLetterPreview = (): void => {
    if (!revokeGeneratedLetterPreview) return;
    revokeGeneratedLetterPreview();
    revokeGeneratedLetterPreview = null;
};

const renderGeneratedLetterPreviewCard = (): string => renderProtectedPdfViewer(GENERATED_LETTER_PREVIEW_ROOT_ID, {
    title: 'Pratinjau Surat Izin Penelitian',
    subtitle: 'Pratinjau PDF dokumen pengajuan',
    loading: 'Memuat pratinjau surat...',
});

export const renderSuratIzinPenelitianForm = async () => {
    resetState();
    renderLoading();

    try {
        const draftData = await fetchDraftData();
        profileData = mergeMahasiswaProfileDisplay({
            profile_summary: draftData.profile_summary,
            user: draftData.user,
            profile: draftData.profile,
            application: draftData.application,
        });

        if (draftData.application) {
            application = draftData.application;
            formData = mapApplicationData(draftData.application);
        }

        if (!application) {
            const activeApplication = await fetchLatestActiveApplication();
            if (activeApplication) {
                renderSuratIzinPenelitianDetail(activeApplication.id);
                return;
            }
        }
    } catch (error) {
        console.error(error);
        showError('Gagal memuat formulir Surat Izin Penelitian.');
    }

    renderForm();
};

export const renderSuratIzinPenelitianDetail = async (applicationId: number | string, options?: MahasiswaDetailNavigationOptions) => {
    const origin = resolveDetailOrigin(options);
    const activePage = activePageForDetailOrigin(origin);

    cleanupGeneratedLetterPreview();
    renderLoading(activePage);

    try {
        const response = await apiFetch(SURAT_IZIN_PENELITIAN_MAHASISWA_ENDPOINTS.detail(applicationId), {
            cache: 'no-store',
        });

        if (!response.ok) {
            throw new Error(await parseApiError(response));
        }

        const payload = await response.json();
        const detailApplication = payload.application as SuratIzinPenelitianApplication;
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
            renderSuratIzinPenelitianForm();
        }
    }
};

const resetState = () => {
    currentStep = 1;
    application = null;
    formData = emptyFormData();
    profileData = emptyProfileData();
    hasAcceptedStatement = false;
    isSubmitting = false;
};

function emptyFormData(): SuratIzinPenelitianFormData {
    return emptySuratIzinPenelitianDraftValues();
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

const fetchDraftData = async () => {
    const response = await apiFetch(SURAT_IZIN_PENELITIAN_MAHASISWA_ENDPOINTS.draft, { cache: 'no-store' });
    if (!response.ok) {
        throw new Error(await parseApiError(response));
    }
    return await response.json();
};

const fetchLatestActiveApplication = async (): Promise<SuratIzinPenelitianApplication | null> => {
    const response = await apiFetch(SURAT_IZIN_PENELITIAN_MAHASISWA_ENDPOINTS.applications, { cache: 'no-store' });
    if (!response.ok) {
        return null;
    }
    const payload = await response.json();
    const applications = (payload.applications || []) as SuratIzinPenelitianApplication[];
    return applications.find((item) => activeReadonlyStatuses.includes(item.status)) || null;
};

const mapApplicationData = (app: SuratIzinPenelitianApplication): SuratIzinPenelitianFormData => mapSuratIzinPenelitianDraftValues(app);

const renderLoading = (activePage = 'administrasi') => {
    renderDashboardLayout('Formulir Surat', renderDashboardLoadingState(), 'mahasiswa', activePage);
};

const renderForm = () => {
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

            ${isRevision ? renderRevisionBanner(application?.revision_note) : ''}
            ${renderStepper()}

            <section class="bg-white rounded-[24px] border border-gray-100 shadow-sm overflow-hidden">
                <form id="surat-izin-penelitian-form" class="p-6 md:p-10">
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
        <nav class="bg-white p-8 rounded-[24px] shadow-sm border border-gray-100" aria-label="Tahap formulir Surat Izin Penelitian">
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
                    <p class="text-sm text-gray-500 mt-2">Data di bawah ini akan digunakan untuk pengajuan Surat Izin Penelitian.</p>
                </div>

                <div class="space-y-5">
                    ${renderTextInput('nama_penerima', 'Nama Penerima', 'Contoh: Dr. Budi Santoso, M.T.', formData.nama_penerima)}
                    ${renderTextInput('jabatan_penerima', 'Jabatan Penerima', 'Contoh: Kepala Dinas Komunikasi dan Informatika', formData.jabatan_penerima)}
                    ${renderTextInput('nama_instansi', 'Nama Instansi', 'Contoh: Dinas Komunikasi dan Informatika Kabupaten Sleman', formData.nama_instansi)}
                </div>

                <div class="border-t border-gray-200 pt-8 space-y-5">
                    <h3 class="text-xl font-bold text-gray-800">Alamat Instansi</h3>
                    ${renderTextarea('alamat_jalan', 'Alamat Jalan', 'Contoh: Jl. Grafika No. 2', formData.alamat_jalan)}
                    ${renderTextInput('alamat_kelurahan', 'Kelurahan/Desa', 'Contoh: Sinduadi', formData.alamat_kelurahan)}
                    ${renderTextInput('alamat_kecamatan', 'Kecamatan', 'Contoh: Mlati', formData.alamat_kecamatan)}
                    ${renderTextInput('alamat_kota_kabupaten', 'Kota/Kabupaten', 'Contoh: Sleman', formData.alamat_kota_kabupaten)}
                    ${renderTextInput('alamat_provinsi', 'Provinsi', 'Contoh: D.I. Yogyakarta', formData.alamat_provinsi)}
                    ${renderTextInput('kode_pos', 'Kode Pos', 'Contoh: 55281', formData.kode_pos)}
                </div>

                <div class="border-t border-gray-200 pt-8 space-y-5">
                    <h3 class="text-xl font-bold text-gray-800">Informasi Penelitian</h3>
                    ${renderTextarea('judul_proyek_akhir', 'Judul Proyek Akhir', 'Masukkan judul proyek akhir/tugas akhir', formData.judul_proyek_akhir)}
                    ${renderTextarea('objek_penelitian', 'Objek Penelitian', 'Contoh: Sistem layanan administrasi kependudukan', formData.objek_penelitian)}
                    ${renderTextarea('data_dibutuhkan', 'Data yang Dibutuhkan', 'Contoh: Data jumlah pengguna layanan dan alur proses pelayanan', formData.data_dibutuhkan)}
                    ${renderTextInput('dosen_pembimbing', 'Dosen Pembimbing', 'Masukkan nama lengkap Dosen Pembimbing Proyek Akhir', formData.dosen_pembimbing)}
                    ${renderDateInput('tgl_mulai', 'Tanggal Mulai', formData.tgl_mulai)}
                    ${renderDateInput('tgl_selesai', 'Tanggal Selesai', formData.tgl_selesai)}
                </div>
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
                ${renderReviewSection('Tujuan Surat', [
                    ['Nama Penerima', formData.nama_penerima],
                    ['Jabatan Penerima', formData.jabatan_penerima],
                    ['Nama Instansi', formData.nama_instansi],
                ])}
                ${renderReviewSection('Alamat Instansi', [
                    ['Alamat Jalan', formData.alamat_jalan],
                    ['Kelurahan/Desa', formData.alamat_kelurahan],
                    ['Kecamatan', formData.alamat_kecamatan],
                    ['Kota/Kabupaten', formData.alamat_kota_kabupaten],
                    ['Provinsi', formData.alamat_provinsi],
                    ['Kode Pos', formData.kode_pos],
                ])}
                ${renderReviewSection('Informasi Penelitian', [
                    ['Judul Proyek Akhir', formData.judul_proyek_akhir],
                    ['Objek Penelitian', formData.objek_penelitian],
                    ['Data yang Dibutuhkan', formData.data_dibutuhkan],
                    ['Dosen Pembimbing', formData.dosen_pembimbing],
                    ['Tanggal Mulai', formatIndonesianDate(formData.tgl_mulai)],
                    ['Tanggal Selesai', formatIndonesianDate(formData.tgl_selesai)],
                ])}
            </div>

            <label class="flex items-start gap-3 text-sm text-gray-700 cursor-pointer">
                <input id="agreement-checkbox" type="checkbox" ${hasAcceptedStatement ? 'checked' : ''} class="mt-1 w-4 h-4 rounded border-gray-300 text-primary-teal focus:ring-primary-teal">
                <span>Dengan ini saya menyatakan bahwa seluruh data yang saya kirimkan adalah benar dan dapat dipertanggungjawabkan.</span>
            </label>
        </div>
    `;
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
const FIELD_MAX_LENGTH = SURAT_IZIN_PENELITIAN_FIELD_MAX_LENGTHS;
const maxLengthOf = (name: string, fallback: number): number =>
    FIELD_MAX_LENGTH[name as keyof SuratIzinPenelitianFormData] ?? fallback;

const renderTextInput = (name: keyof SuratIzinPenelitianFormData, label: string, placeholder: string, value: string) => renderFormField({
    id: name,
    label,
    controlHtml: `<input id="${name}" name="${name}" type="text" maxlength="${maxLengthOf(name, 255)}" value="${escapeAttribute(value)}" placeholder="${escapeAttribute(placeholder)}" class="w-full px-4 py-2.5 border border-gray-200 rounded-lg text-sm outline-none focus:border-primary-teal focus:ring-2 focus:ring-teal-50">`,
});

const renderTextarea = (name: keyof SuratIzinPenelitianFormData, label: string, placeholder: string, value: string) => renderFormField({
    id: name,
    label,
    align: 'start',
    controlHtml: `<textarea id="${name}" name="${name}" maxlength="${maxLengthOf(name, 2000)}" rows="4" placeholder="${escapeAttribute(placeholder)}" class="w-full px-4 py-2.5 border border-gray-200 rounded-lg text-sm outline-none resize-none focus:border-primary-teal focus:ring-2 focus:ring-teal-50">${escapeHtml(value)}</textarea>`,
});

const renderDateInput = (name: keyof SuratIzinPenelitianFormData, label: string, value: string) => renderFormField({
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

    document.getElementById('agreement-checkbox')?.addEventListener('change', (event) => {
        hasAcceptedStatement = (event.currentTarget as HTMLInputElement).checked;
        renderForm();
    });

    wireFormatters();
};

// Same blur formatters as the Magang address block: institution names keep
// acronyms, address parts and jabatan use Indonesian title-case, postal code is
// digits only. Free text (judul, objek, data) and person names are left as-is.
// Trailing ","/";" on address parts and a typed "Yth." are stripped because the
// letter template adds its own separators and salutation.
const wireFormatters = () => {
    const byId = (id: string) => document.getElementById(id) as HTMLInputElement | null;

    (['jabatan_penerima', 'alamat_kelurahan', 'alamat_kecamatan', 'alamat_kota_kabupaten', 'alamat_provinsi'] as const)
        .forEach(id => {
            const el = byId(id);
            if (!el) return;
            el.addEventListener('blur', () => {
                const next = titleCaseIndonesian(el.value);
                if (next !== el.value) el.value = next;
            });
        });

    const namaInstansi = byId('nama_instansi');
    if (namaInstansi) attachBlurTitleCase(namaInstansi);

    const kodePos = byId('kode_pos');
    if (kodePos) attachBlurDigitsOnly(kodePos);

    const cleanOnBlur = (id: string, clean: (value: string) => string) => {
        const el = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null;
        if (!el) return;
        el.addEventListener('blur', () => {
            const next = clean(el.value);
            if (next !== el.value) el.value = next;
        });
    };
    SURAT_IZIN_PENELITIAN_ADDRESS_PART_FIELDS.forEach(id => cleanOnBlur(id, cleanAddressPart));
    cleanOnBlur('nama_penerima', cleanJabatanPenerima);
};

const collectStep2Values = () => {
    for (const [key] of REQUIRED_STEP2_FIELDS) {
        formData[key] = readInputValue(key);
    }
};

const REQUIRED_STEP2_FIELDS: readonly [keyof SuratIzinPenelitianFormData, string][] = [
    ['nama_penerima', 'Nama Penerima'],
    ['jabatan_penerima', 'Jabatan Penerima'],
    ['nama_instansi', 'Nama Instansi'],
    ['alamat_jalan', 'Alamat Jalan'],
    ['alamat_kelurahan', 'Kelurahan/Desa'],
    ['alamat_kecamatan', 'Kecamatan'],
    ['alamat_kota_kabupaten', 'Kota/Kabupaten'],
    ['alamat_provinsi', 'Provinsi'],
    ['kode_pos', 'Kode Pos'],
    ['judul_proyek_akhir', 'Judul Proyek Akhir'],
    ['objek_penelitian', 'Objek Penelitian'],
    ['data_dibutuhkan', 'Data yang Dibutuhkan'],
    ['dosen_pembimbing', 'Dosen Pembimbing'],
    ['tgl_mulai', 'Tanggal Mulai'],
    ['tgl_selesai', 'Tanggal Selesai'],
];

const validateStep2 = () => {
    const missing = REQUIRED_STEP2_FIELDS.find(([key]) => !formData[key].trim());
    if (missing) {
        showWarning(`${missing[1]} wajib diisi.`);
        return false;
    }

    if (formData.tgl_selesai < formData.tgl_mulai) {
        showWarning('Tanggal Selesai harus pada atau setelah Tanggal Mulai.');
        return false;
    }

    return true;
};

const saveDraft = async () => {
    isSubmitting = true;
    renderForm();

    const body = createSuratIzinPenelitianDraftPayload(formData);

    try {
        const response = await apiFetch(SURAT_IZIN_PENELITIAN_MAHASISWA_ENDPOINTS.draft, {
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
        const response = await apiFetch(SURAT_IZIN_PENELITIAN_MAHASISWA_ENDPOINTS.submit, { method: 'POST' });

        if (!response.ok) {
            throw new Error(await parseApiError(response));
        }

        const payload = await response.json();
        showSuccess('Pengajuan Surat Izin Penelitian berhasil dikirim.');
        renderSuratIzinPenelitianDetail(payload.application.id);
    } catch (error) {
        console.error(error);
        showError(describeFetchFailure(error, 'Gagal mengirim pengajuan.'));
        isSubmitting = false;
        renderForm();
    }
};

const renderDetailContent = (detailApplication: SuratIzinPenelitianApplication, viewProfile: ProfileViewData, origin: MahasiswaDetailOrigin) => {
    const status = detailApplication.status;
    const informasiRows: [string, string][] = [
        ['Jenis Surat', 'Surat Izin Penelitian'],
        ['Tanggal pengajuan', formatDetailDateTime(detailApplication.submitted_at || detailApplication.created_at)],
        ['Status', statusLabel(status)],
    ];
    if (valueOrEmpty(detailApplication.nomor_surat)) {
        informasiRows.push(['Nomor Surat', valueOrEmpty(detailApplication.nomor_surat)]);
    }

    return `
    <div class="max-w-5xl mx-auto space-y-6 animate-fade-in pb-16">
        ${renderDetailHeaderCard({
            backId: 'btn-detail-back',
            backLabel: backLabelForDetailOrigin(origin),
            title: 'Detail Pengajuan',
            subtitle: 'Surat Izin Penelitian',
            statusLabel: statusLabel(status),
            statusBadgeClass: statusBadgeClass(status),
        })}

        ${status === LETTER_WORKFLOW_STATUS.REVISION ? renderRevisionBanner(detailApplication.revision_note) : ''}
        ${status === LETTER_WORKFLOW_STATUS.REJECTED ? renderRejectedBanner(detailApplication.rejection_reason) : ''}
        ${status === LETTER_WORKFLOW_STATUS.CANCELLED ? renderCancelledBanner() : ''}

        ${renderDetailInfoCard('Informasi Surat', informasiRows)}

        ${renderDetailInfoCard('Pemohon', [
            ['Nama', viewProfile.fullName],
            ['NIM', viewProfile.nim],
            ['Program Studi', viewProfile.studyProgram],
            ['Fakultas', viewProfile.faculty],
            ['Departemen', viewProfile.department],
            ['Email Aktif', viewProfile.email],
            ['No. Telepon', viewProfile.phone],
        ])}

        ${renderDetailInfoCard('Tujuan Surat', [
            ['Nama Penerima', valueOrEmpty(detailApplication.nama_penerima)],
            ['Jabatan Penerima', valueOrEmpty(detailApplication.jabatan_penerima)],
            ['Nama Instansi', valueOrEmpty(detailApplication.nama_instansi)],
            ['Alamat Jalan', cleanAddressPart(detailApplication.alamat_jalan)],
            ['Kelurahan/Desa', cleanAddressPart(detailApplication.alamat_kelurahan)],
            ['Kecamatan', cleanAddressPart(detailApplication.alamat_kecamatan)],
            ['Kota/Kabupaten', cleanAddressPart(detailApplication.alamat_kota_kabupaten)],
            ['Provinsi', cleanAddressPart(detailApplication.alamat_provinsi)],
            ['Kode Pos', cleanAddressPart(detailApplication.kode_pos)],
        ])}

        ${renderDetailInfoCard('Informasi Penelitian', [
            ['Judul Proyek Akhir', valueOrEmpty(detailApplication.judul_proyek_akhir)],
            ['Objek Penelitian', valueOrEmpty(detailApplication.objek_penelitian)],
            ['Data yang Dibutuhkan', valueOrEmpty(detailApplication.data_dibutuhkan)],
            ['Dosen Pembimbing', valueOrEmpty(detailApplication.dosen_pembimbing)],
            ['Tanggal Mulai', formatIndonesianDate(detailApplication.tgl_mulai)],
            ['Tanggal Selesai', formatIndonesianDate(detailApplication.tgl_selesai)],
        ])}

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

const attachDetailEvents = (detailApplication: SuratIzinPenelitianApplication, origin: MahasiswaDetailOrigin) => {
    document.getElementById('btn-detail-back')?.addEventListener('click', () => {
        cleanupGeneratedLetterPreview();
            goToMahasiswaDetailOrigin(origin);
    });
    document.getElementById('btn-edit-revision')?.addEventListener('click', () => {
        if (detailApplication.status === LETTER_WORKFLOW_STATUS.REVISION) {
            // Ask first: continue the revision, or cancel this letter.
            void startRevisionEntry({
                letterType: LETTER_TYPES.SURAT_IZIN_PENELITIAN,
                applicationId: detailApplication.id,
                onContinue: () => { renderSuratIzinPenelitianForm(); },
                onCancelled: () => { void renderSuratIzinPenelitianDetail(detailApplication.id, { origin }); },
            });
        }
    });
    document.getElementById('btn-complete-application')?.addEventListener('click', () => {
        completeApplicationAfterReview(detailApplication, origin);
    });
    document.getElementById('btn-download-document')?.addEventListener('click', () => {
        downloadCompletedDocument(detailApplication);
    });

    if (
        canPreviewFinalForMahasiswa(detailApplication.status, detailApplication.retention_summary)
    ) {
        cleanupGeneratedLetterPreview();
        revokeGeneratedLetterPreview = attachProtectedPdfViewer({
            rootId: GENERATED_LETTER_PREVIEW_ROOT_ID,
            endpointUrl: `/api/mahasiswa/surat-izin-penelitian/${detailApplication.id}/generated-preview`,
        });
    }
};

const renderDocumentReviewSection = (detailApplication: SuratIzinPenelitianApplication) => {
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

const completeApplicationAfterReview = async (detailApplication: SuratIzinPenelitianApplication, origin: MahasiswaDetailOrigin) => {
    if (!isStudentReviewStage(detailApplication.status)) {
        showWarning('Pengajuan belum berada pada tahap review mahasiswa.');
        return;
    }

    const button = document.getElementById('btn-complete-application') as HTMLButtonElement | null;
    setButtonLoading(button, 'Memproses...');

    try {
        const response = await apiFetch(`/api/mahasiswa/surat-izin-penelitian/${detailApplication.id}/complete`, {
            method: 'POST',
        });

        if (!response.ok) {
            throw new Error(await parseApiError(response));
        }

        const payload = await response.json();
        showSuccess('Pengajuan Surat Izin Penelitian telah diselesaikan.');
        cleanupGeneratedLetterPreview();
        renderSuratIzinPenelitianDetail(payload.application?.id || detailApplication.id, { origin });
    } catch (error) {
        console.error(error);
        showError(describeFetchFailure(error, 'Gagal menyelesaikan pengajuan. Status pengajuan tidak diubah.'));
        restoreButton(button, `${iconCheck('18')}<span>Selesaikan Pengajuan</span>`);
    }
};

const downloadCompletedDocument = async (detailApplication: SuratIzinPenelitianApplication) => {
    if (!canDownloadFinalForMahasiswa(detailApplication.status, detailApplication.retention_summary)) {
        showWarning('Masa unduh surat resmi telah berakhir.');
        return;
    }

    const button = document.getElementById('btn-download-document') as HTMLButtonElement | null;
    setButtonLoading(button, 'Mengunduh...');

    try {
        const response = await apiFetch(`/api/mahasiswa/surat-izin-penelitian/${detailApplication.id}/final-download`, {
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
        link.download = `Surat_Izin_Penelitian_${downloadIdentifier(detailApplication)}.pdf`;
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
            <p class="text-sm text-amber-800 mt-1">${escapeHtml(note || 'Silakan periksa kembali data pengajuan.')}</p>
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

const statusLabel = (status: string) => getLetterStatusLabel(status);

const statusBadgeClass = (status: string) => getLetterStatusTone(status, 'student-detail');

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

const downloadIdentifier = (detailApplication: SuratIzinPenelitianApplication) => {
    const identifier = valueOrEmpty(detailApplication.mahasiswa_profile?.nim) || String(detailApplication.id);
    return identifier.replace(/[^a-z0-9_-]+/gi, '_').replace(/^_+|_+$/g, '') || String(detailApplication.id);
};

const escapeHtml = escapeFormHtml;
const escapeAttribute = escapeFormAttribute;

const iconCheck = (size: string) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
const iconArrowLeft = (size: string) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline></svg>`;
const iconAlert = (size: string) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`;
const iconDownload = (size: string) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>`;
