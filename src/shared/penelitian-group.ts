import { escapeFormHtml } from './form-primitives';
import { magangGroupMembersOf, type MagangGroupMember, type MagangGroupSource, type MagangJenisPengajuan } from './magang-group';

/**
 * Surat Izin Penelitian for a group (kelompok). Same idea as the group Magang
 * letter, plus one judul per student. The browser sends NIM + judul; names and
 * prodi always come from the database.
 */
export type PenelitianGroupMember = MagangGroupMember & { judul: string };

export type PenelitianGroupSource = MagangGroupSource & { ethical_clearance?: boolean | null };

export type PenelitianGroupDraft = {
    jenis: MagangJenisPengajuan;
    anggota: readonly PenelitianGroupMember[];
    ethicalClearance: boolean;
};

/** Members added on top of the applicant. Mirrors the backend limit. */
export const PENELITIAN_MAX_ANGGOTA_TAMBAHAN = 10;

/** For groups, objek_penelitian completes "untuk proyek akhir ..." in the letter. */
export const KELOMPOK_OBJEK_LABEL = 'Tempat/Objek Penelitian';

export const PENELITIAN_LOOKUP_NIM_ENDPOINT = (nim: string): string =>
    `/api/mahasiswa/surat-izin-penelitian/lookup-nim?nim=${encodeURIComponent(nim)}`;

export function isPenelitianKelompok(source?: MagangGroupSource | null): boolean {
    return source?.jenis_pengajuan === 'kelompok';
}

export function penelitianGroupMembersOf(source?: MagangGroupSource | null): PenelitianGroupMember[] {
    const raw = Array.isArray(source?.anggota_kelompok) ? source.anggota_kelompok : [];
    const titles = new Map(raw
        .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
        .map((item) => [String(item.nim ?? ''), String(item.judul ?? '')]));

    return magangGroupMembersOf(source).map((member) => ({ ...member, judul: titles.get(member.nim) ?? '' }));
}

export function penelitianLetterLabel(source?: MagangGroupSource | null): string {
    return isPenelitianKelompok(source) ? 'Surat Izin Penelitian (Kelompok)' : 'Surat Izin Penelitian';
}

/** Read-only table for the summary, detail and review pages, in letter order. */
export function renderPenelitianGroupTable(
    applicant: { nama: string; nim: string; judul: string },
    members: readonly PenelitianGroupMember[],
): string {
    const rows = [applicant, ...members];

    return `
        <div class="overflow-x-auto rounded-xl border border-gray-200">
            <table class="w-full text-sm text-left">
                <thead class="bg-gray-50 text-xs font-bold uppercase tracking-wider text-gray-500">
                    <tr>
                        <th scope="col" class="px-4 py-3 w-12">No</th>
                        <th scope="col" class="px-4 py-3">Nama</th>
                        <th scope="col" class="px-4 py-3">NIM</th>
                        <th scope="col" class="px-4 py-3">Judul Penelitian</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-gray-100">
                    ${rows.map((row, index) => `
                        <tr class="align-top">
                            <td class="px-4 py-3 text-gray-500">${index + 1}</td>
                            <td class="px-4 py-3 font-semibold text-gray-800">
                                ${escapeFormHtml(row.nama || '-')}
                                ${index === 0 ? '<span class="ml-2 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-700">Pengaju</span>' : ''}
                            </td>
                            <td class="px-4 py-3 text-gray-700">${escapeFormHtml(row.nim || '-')}</td>
                            <td class="px-4 py-3 text-gray-700">${escapeFormHtml(row.judul || '-')}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;
}
