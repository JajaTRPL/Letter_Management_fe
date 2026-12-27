import { isMagangKelompok, type MagangGroupSource } from './magang-group';

/**
 * Surat Pengantar Praktik Industri uses the same individu / kelompok data as
 * Surat Pengantar Magang (see magang-group); only its label and endpoint differ.
 */
export const PRAKTIK_INDUSTRI_LOOKUP_NIM_ENDPOINT = (nim: string): string =>
    `/api/mahasiswa/surat-pengantar-praktik-industri/lookup-nim?nim=${encodeURIComponent(nim)}`;

export function praktikIndustriLetterLabel(source?: MagangGroupSource | null): string {
    return isMagangKelompok(source) ? 'Surat Pengantar Praktik Industri (Kelompok)' : 'Surat Pengantar Praktik Industri';
}
