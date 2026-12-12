import { escapeFormHtml } from './form-primitives';

/**
 * Surat Pengantar Magang can be filed for one student (individu) or for a
 * group (kelompok). It stays one letter type: same workflow, same endpoints.
 * The group's extra members are a snapshot the backend re-reads from the
 * database by NIM; the browser only ever sends NIMs.
 */
export type MagangJenisPengajuan = 'individu' | 'kelompok';

export type MagangGroupMember = {
    nim: string;
    nama: string;
    prodi: string;
    kode_prodi?: string | null;
};

export type MagangGroupSource = {
    jenis_pengajuan?: string | null;
    anggota_kelompok?: unknown;
};

/** Members added on top of the applicant (the applicant is always row 1). Mirrors the backend limit. */
export const MAGANG_MAX_ANGGOTA_TAMBAHAN = 10;

export const MAGANG_LOOKUP_NIM_ENDPOINT = (nim: string): string =>
    `/api/mahasiswa/surat-pengantar-magang/lookup-nim?nim=${encodeURIComponent(nim)}`;

export const normalizeMagangNim = (nim: string): string => nim.replace(/\s+/g, '').toUpperCase();

export function magangJenisOf(source?: MagangGroupSource | null): MagangJenisPengajuan {
    return source?.jenis_pengajuan === 'kelompok' ? 'kelompok' : 'individu';
}

export function isMagangKelompok(source?: MagangGroupSource | null): boolean {
    return magangJenisOf(source) === 'kelompok';
}

export function magangGroupMembersOf(source?: MagangGroupSource | null): MagangGroupMember[] {
    if (!isMagangKelompok(source)) return [];
    const raw = source?.anggota_kelompok;
    if (!Array.isArray(raw)) return [];

    return raw
        .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
        .map((item) => ({
            nim: String(item.nim ?? ''),
            nama: String(item.nama ?? ''),
            prodi: String(item.prodi ?? ''),
            kode_prodi: item.kode_prodi ? String(item.kode_prodi) : null,
        }))
        .filter((member) => member.nim !== '');
}

export function magangLetterLabel(source?: MagangGroupSource | null): string {
    return isMagangKelompok(source) ? 'Surat Pengantar Magang (Kelompok)' : 'Surat Pengantar Magang';
}

export function magangJenisLabel(source?: MagangGroupSource | null): string {
    return isMagangKelompok(source) ? 'Kelompok' : 'Individu';
}

/**
 * Read-only member table for detail, review and summary pages. The applicant
 * is shown first, the way the letter prints it.
 */
export function renderMagangGroupMembersTable(
    applicant: { nama: string; nim: string; prodi: string },
    members: readonly MagangGroupMember[],
): string {
    const rows = [
        { ...applicant, isApplicant: true },
        ...members.map((member) => ({ ...member, isApplicant: false })),
    ];

    return `
        <div class="overflow-x-auto rounded-xl border border-gray-200">
            <table class="w-full text-sm text-left">
                <thead class="bg-gray-50 text-xs font-bold uppercase tracking-wider text-gray-500">
                    <tr>
                        <th scope="col" class="px-4 py-3 w-12">No</th>
                        <th scope="col" class="px-4 py-3">Nama</th>
                        <th scope="col" class="px-4 py-3">NIM</th>
                        <th scope="col" class="px-4 py-3">Program Studi</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-gray-100">
                    ${rows.map((row, index) => `
                        <tr>
                            <td class="px-4 py-3 text-gray-500">${index + 1}</td>
                            <td class="px-4 py-3 font-semibold text-gray-800">
                                ${escapeFormHtml(row.nama || '-')}
                                ${row.isApplicant ? '<span class="ml-2 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-700">Pengaju</span>' : ''}
                            </td>
                            <td class="px-4 py-3 text-gray-700">${escapeFormHtml(row.nim || '-')}</td>
                            <td class="px-4 py-3 text-gray-700">${escapeFormHtml(row.prodi || '-')}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;
}
