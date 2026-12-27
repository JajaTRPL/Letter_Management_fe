import { renderDashboardLayout } from '../dashboard/DashboardLayout';
import { renderMahasiswaDashboard } from '../dashboard/MahasiswaDashboard';
import { renderScholarshipForm } from './ScholarshipForm';
import { renderSuratPengantarMagangForm } from './SuratPengantarMagangForm';
import { renderSuratPengantarPraktikIndustriForm } from './SuratPengantarPraktikIndustriForm';
import { renderSuratKeteranganAktifForm } from './SuratKeteranganAktifForm';
import { renderProsesLuarNegeriForm } from './ProsesLuarNegeriForm';
import { renderSuratTugasForm } from './SuratTugasForm';
import { renderSuratIzinPenelitianForm } from './SuratIzinPenelitianForm';
import { PENELITIAN_MAX_ANGGOTA_TAMBAHAN } from '../shared/penelitian-group';
import { showWarning, showInfo } from '../shared/toast';
import { apiFetch } from '../shared/api-client';
import { ADMINISTRASI_LETTER_CARDS, renderLetterCard } from '../shared/letter-presentation';
import { SPINNER_CLASS } from '../shared/design-system';
import { MAGANG_MAX_ANGGOTA_TAMBAHAN, type MagangJenisPengajuan } from '../shared/magang-group';

// Clock icon SVG reused across every duration badge state (loading/dynamic/fallback).
const CLOCK_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>';

// Swaps every duration badge to the same branded spinner used on Peminjaman
// Ruangan while `fetchDurationEstimates` is in flight, sized down to fit the badge.
const showDurationLoadingSpinners = (): void => {
    ADMINISTRASI_LETTER_CARDS.forEach((card) => {
        const el = document.getElementById(card.durationId);
        if (el) el.innerHTML = `<div class="h-3.5 w-3.5 ${SPINNER_CLASS}" aria-hidden="true"></div>`;
    });
};

export const renderAdministrasiSurat = () => {
    const content = `
        <div class="max-w-6xl mx-auto space-y-8 animate-fade-in pb-12">

            <div class="flex justify-between items-end">
                <div>
                    <h2 class="text-3xl font-bold text-gray-800 tracking-tight">Administrasi Surat</h2>
                    <p class="text-gray-500 mt-2">Pilih jenis surat yang ingin Anda ajukan.</p>
                </div>
                <button id="btn-back-dashboard-dokumen" class="flex items-center gap-2 px-5 py-2.5 bg-white border border-gray-200 text-gray-600 font-semibold rounded-xl hover:bg-gray-50 hover:text-teal-600 hover:border-teal-200 transition-all shadow-sm text-sm">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>
                    Kembali ke Dashboard
                </button>
            </div>

            <!-- Jenis Surat Grid. Each card's distinct accent + icon identity is
                 presentation-only metadata in letter-presentation; the page keeps
                 the card/duration ids and click → form dispatch below. -->
            <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
                ${ADMINISTRASI_LETTER_CARDS.map(renderLetterCard).join('')}
            </div>
        </div>
    `;

    renderDashboardLayout('Administrasi Surat', content, 'mahasiswa', 'administrasi');
    showDurationLoadingSpinners();

    setTimeout(() => {
        document.getElementById('btn-back-dashboard-dokumen')?.addEventListener('click', () => {
            renderMahasiswaDashboard();
        });

        // Fetch dynamic duration estimates
        fetchDurationEstimates();

        const handleCardClick = async (callback?: () => void) => {
            try {
                const res = await apiFetch('/api/profile');
                if (res.ok) {
                    const data = await res.json();
                    if (data.completeness && !data.completeness.is_complete) {
                        showWarning('⚠️ Mohon lengkapi profil Anda terlebih dahulu sebelum mengajukan surat.', 4000);

                        import('./ProfilMahasiswa').then(({ renderProfilMahasiswa }) => {
                            renderProfilMahasiswa();
                        });
                        return;
                    }
                }
            } catch (e) {
                console.error('Error checking completeness:', e);
            }
            if (callback) callback();
            else {
                showInfo('Fitur surat ini segera hadir.', 2000);
            }
        };

        // Bind all cards
        document.querySelectorAll('.doc-card').forEach(card => {
            card.addEventListener('click', () => {
                if (card.id === 'card-beasiswa') {
                    handleCardClick(() => renderScholarshipForm());
                } else if (card.id === 'card-magang') {
                    handleCardClick(async () => {
                        const jenis = await chooseMagangJenis();
                        if (jenis) renderSuratPengantarMagangForm({ jenis });
                    });
                } else if (card.id === 'card-praktik-industri') {
                    handleCardClick(async () => {
                        const jenis = await chooseLetterJenis('Surat Pengantar Praktik Industri', MAGANG_MAX_ANGGOTA_TAMBAHAN);
                        if (jenis) renderSuratPengantarPraktikIndustriForm({ jenis });
                    });
                } else if (card.id === 'card-aktif') {
                    handleCardClick(() => renderSuratKeteranganAktifForm());
                } else if (card.id === 'card-luar-negeri') {
                    handleCardClick(() => renderProsesLuarNegeriForm());
                } else if (card.id === 'card-surat-tugas') {
                    handleCardClick(() => renderSuratTugasForm());
                } else if (card.id === 'card-surat-izin-penelitian') {
                    handleCardClick(async () => {
                        const jenis = await chooseLetterJenis('Surat Izin Penelitian', PENELITIAN_MAX_ANGGOTA_TAMBAHAN, 'Setiap anggota memiliki judul penelitian sendiri.');
                        if (jenis) renderSuratIzinPenelitianForm({ jenis });
                    });
                } else {
                    handleCardClick();
                }
            });
        });
    }, 100);
};

/**
 * Fetch average duration data from API and update card badges, replacing the
 * loading spinner `showDurationLoadingSpinners` painted. Every card is resolved
 * to either the dynamic value, the API's own fallback label, or (on missing
 * data / a failed request) the card's static fallback label — never left stuck
 * on the spinner.
 */
const fetchDurationEstimates = async () => {
    try {
        const res = await apiFetch('/api/surat/average-duration');
        const data: Record<string, { value: number | null; source: string; label: string | null }> = res.ok
            ? await res.json()
            : {};

        for (const card of ADMINISTRASI_LETTER_CARDS) {
            const el = document.getElementById(card.durationId);
            if (!el) continue;

            const type = card.durationId.replace('duration-', '');
            const info = data[type];

            if (info?.source === 'dynamic' && info.value !== null && info.value > 0) {
                // Round to nearest integer for clean display
                const rounded = Math.round(info.value);
                const display = rounded < 1 ? '<1' : `~${rounded}`;
                el.innerHTML = `${CLOCK_SVG} ${display} Hari Kerja`;
            } else if (info?.source === 'fallback' && info.label) {
                el.innerHTML = `${CLOCK_SVG} ${info.label}`;
            } else {
                el.innerHTML = `${CLOCK_SVG} ${card.durationLabel}`;
            }
        }
    } catch (e) {
        console.error('Duration fetch failed (using fallback):', e);
        ADMINISTRASI_LETTER_CARDS.forEach((card) => {
            const el = document.getElementById(card.durationId);
            if (el) el.innerHTML = `${CLOCK_SVG} ${card.durationLabel}`;
        });
    }
};

/**
 * Ask whether the letter is for one student or a group before opening the
 * form. Resolves null when the student cancels.
 */
export const chooseMagangJenis = (): Promise<MagangJenisPengajuan | null> => (
    chooseLetterJenis('Surat Pengantar Magang', MAGANG_MAX_ANGGOTA_TAMBAHAN)
);

const chooseLetterJenis = (
    title: string,
    maxAnggota: number,
    kelompokNote = '',
): Promise<MagangJenisPengajuan | null> => new Promise((resolve) => {
    document.getElementById('magang-jenis-root')?.remove();

    const optionButton = (jenis: MagangJenisPengajuan, title: string, description: string) => `
        <button type="button" data-magang-jenis="${jenis}" class="w-full text-left rounded-2xl border border-gray-200 p-5 hover:border-primary-teal hover:bg-teal-50/40 focus:outline-none focus:ring-2 focus:ring-teal-100 transition-colors">
            <span class="block text-base font-bold text-gray-800">${title}</span>
            <span class="block text-sm text-gray-600 mt-1">${description}</span>
        </button>
    `;

    const root = document.createElement('div');
    root.id = 'magang-jenis-root';
    root.innerHTML = `
        <div data-magang-jenis-overlay class="fixed inset-0 z-[230] bg-black/50"></div>
        <section role="dialog" aria-modal="true" aria-labelledby="magang-jenis-title" class="fixed left-1/2 top-1/2 z-[231] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-6 shadow-2xl">
            <h2 id="magang-jenis-title" class="text-lg font-bold text-gray-900">${title}</h2>
            <p class="mt-2 text-sm text-gray-600">Pilih jenis pengajuan.</p>
            <div class="mt-5 space-y-3">
                ${optionButton('individu', 'Individu', 'Surat untuk Anda sendiri.')}
                ${optionButton('kelompok', 'Kelompok', `Satu surat untuk Anda dan hingga ${maxAnggota} anggota lain. Anggota ditambahkan dengan NIM. ${kelompokNote}`.trim())}
            </div>
            <div class="mt-6 flex justify-end">
                <button id="magang-jenis-cancel" type="button" class="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-bold text-gray-600 hover:bg-gray-50">Batal</button>
            </div>
        </section>
    `;
    document.body.appendChild(root);

    const settle = (result: MagangJenisPengajuan | null): void => {
        document.removeEventListener('keydown', onKeydown);
        root.remove();
        resolve(result);
    };
    const onKeydown = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') settle(null);
    };

    root.querySelector('[data-magang-jenis-overlay]')?.addEventListener('click', () => settle(null));
    root.querySelector('#magang-jenis-cancel')?.addEventListener('click', () => settle(null));
    root.querySelectorAll<HTMLButtonElement>('[data-magang-jenis]').forEach((button) => {
        button.addEventListener('click', () => settle(button.dataset.magangJenis === 'kelompok' ? 'kelompok' : 'individu'));
    });
    document.addEventListener('keydown', onKeydown);
    root.querySelector<HTMLButtonElement>('[data-magang-jenis]')?.focus();
});
