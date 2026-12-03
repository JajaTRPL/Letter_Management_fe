// Info ukuran dokumen pendukung (foto profil, tanda tangan, dll) yang dipakai
// di halaman profil semua role. Batas ukuran tetap ditentukan pemanggil agar
// sama dengan validasi backend masing-masing.

export const formatBytes = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    const mb = Math.round((bytes / (1024 * 1024)) * 10) / 10;
    return `${Number.isInteger(mb) ? mb : String(mb).replace('.', ',')} MB`;
};

/** Ukuran blob di balik object URL (blob:) — null bila gagal dibaca. */
export const getObjectUrlSize = async (objectUrl: string | null | undefined): Promise<number | null> => {
    if (!objectUrl) return null;
    try {
        return (await (await fetch(objectUrl)).blob()).size;
    } catch {
        return null;
    }
};

// Bila pembulatan membuat ukuran terlihat sama dengan batas (mis. 2 MB vs 2 MB),
// tampilkan 2 desimal agar jelas memang lebih besar.
const formatSizeVsLimit = (size: number, maxBytes: number): string => {
    const rough = formatBytes(size);
    if (rough !== formatBytes(maxBytes) || size < 1024 * 1024) return rough;
    return `${(size / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
};

export const fileTooLargeMessage = (size: number, maxBytes: number): string =>
    `Ukuran file ${formatSizeVsLimit(size, maxBytes)} terlalu besar, melebihi batas ${formatBytes(maxBytes)} `
    + `(kelebihan ${formatBytes(size - maxBytes)}). Silakan kompres atau pilih file lain.`;

const CHECK_ICON = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
const ALERT_ICON = `<svg class="mt-[1px] shrink-0" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line><circle cx="12" cy="12" r="10"></circle></svg>`;

export const uploadOkInfoHtml = (prefix: string, size: number, maxBytes: number, suffix = ''): string =>
    `<span class="inline-flex items-center gap-1 font-semibold text-teal-700">${CHECK_ICON}${prefix}: ${formatBytes(size)}</span>`
    + ` <span class="text-gray-400">dari maks ${formatBytes(maxBytes)}${suffix ? ` · ${suffix}` : ''}</span>`;

export const uploadErrorInfoHtml = (message: string): string =>
    `<span class="inline-flex items-start gap-1 font-semibold text-red-600">${ALERT_ICON}<span>${message}</span></span>`;

/**
 * Satu baris info ukuran: file baru (bila ada) diutamakan, lalu file tersimpan.
 * Kosong bila tidak ada keduanya.
 */
export const uploadSizeInfoHtml = (opts: {
    pendingSize?: number | null;
    savedSize?: number | null;
    maxBytes: number;
}): string => {
    if (typeof opts.pendingSize === 'number') {
        return uploadOkInfoHtml('Ukuran file', opts.pendingSize, opts.maxBytes, 'aman diunggah');
    }
    if (typeof opts.savedSize === 'number') {
        return uploadOkInfoHtml('File tersimpan', opts.savedSize, opts.maxBytes);
    }
    return '';
};
