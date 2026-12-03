// Info ukuran dokumen pendukung (pas foto & tanda tangan) di profil mahasiswa.
// Batas harus sama dengan validasi backend: ProfileController (pas_foto max:5120, tanda_tangan max:2048 KB).

import { fileTooLargeMessage, getObjectUrlSize, uploadErrorInfoHtml, uploadOkInfoHtml } from '../../../shared/upload-size-info';

export type UploadKind = 'foto' | 'ttd';

interface UploadRule {
    inputId: string;
    containerId: string;
    infoId: string;
    maxBytes: number;
    imgClass: string;
    allowedTypes: string[];
}

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export const UPLOAD_RULES: Record<UploadKind, UploadRule> = {
    foto: {
        inputId: 'input-foto',
        containerId: 'preview-foto-container',
        infoId: 'info-foto',
        maxBytes: 5 * 1024 * 1024,
        imgClass: 'h-10 w-10 object-cover',
        allowedTypes: ALLOWED_TYPES,
    },
    ttd: {
        inputId: 'input-ttd',
        containerId: 'preview-ttd-container',
        infoId: 'info-ttd',
        maxBytes: 2 * 1024 * 1024,
        imgClass: 'h-10 w-20 object-contain bg-gray-50',
        allowedTypes: ALLOWED_TYPES,
    },
};

// Tampilan terakhir yang tersimpan di server, dipakai untuk mengembalikan
// preview saat file baru ditolak atau edit dibatalkan.
const savedState: Record<UploadKind, { previewHtml: string | null; infoHtml: string }> = {
    foto: { previewHtml: null, infoHtml: '' },
    ttd: { previewHtml: null, infoHtml: '' },
};

const setInfo = (kind: UploadKind, html: string) => {
    const el = document.getElementById(UPLOAD_RULES[kind].infoId);
    if (el) el.innerHTML = html;
};

const setPreview = (kind: UploadKind, html: string) => {
    const el = document.getElementById(UPLOAD_RULES[kind].containerId);
    if (el) el.innerHTML = html;
};

const okInfo = (prefix: string, size: number, kind: UploadKind, suffix = '') =>
    uploadOkInfoHtml(prefix, size, UPLOAD_RULES[kind].maxBytes, suffix);
const errorInfo = uploadErrorInfoHtml;

/** Preview + info untuk file yang sudah tersimpan di server. */
export const renderSavedUpload = async (kind: UploadKind, objectUrl: string | null) => {
    const rule = UPLOAD_RULES[kind];
    if (!objectUrl) {
        savedState[kind] = {
            previewHtml: `<span class="text-xs text-gray-500 font-medium italic">Tersimpan, namun preview tidak tersedia.</span>`,
            infoHtml: '',
        };
    } else {
        const size = await getObjectUrlSize(objectUrl);

        savedState[kind] = {
            previewHtml: `<img src="${objectUrl}" class="${rule.imgClass} rounded-lg border border-gray-200"> <span class="text-xs text-teal-600 font-bold italic">Tersimpan</span>`,
            infoHtml: size !== null ? okInfo('File tersimpan', size, kind) : '',
        };
    }
    setPreview(kind, savedState[kind].previewHtml!);
    setInfo(kind, savedState[kind].infoHtml);
};

/** Kembalikan input file & preview ke kondisi tersimpan (mis. saat Batal). */
export const resetUpload = (kind: UploadKind) => {
    const input = document.getElementById(UPLOAD_RULES[kind].inputId) as HTMLInputElement | null;
    if (input) input.value = '';
    if (savedState[kind].previewHtml !== null) setPreview(kind, savedState[kind].previewHtml!);
    setInfo(kind, savedState[kind].infoHtml);
};

/** Pasang validasi ukuran/format + preview saat user memilih file. */
export const bindUploadInput = (kind: UploadKind) => {
    const rule = UPLOAD_RULES[kind];
    const input = document.getElementById(rule.inputId) as HTMLInputElement | null;
    if (!input || input.hasAttribute('data-upload-bound')) return;
    input.setAttribute('data-upload-bound', 'true');

    // DOM baru dirender: tampilan awal ("Unggah ...") jadi kondisi default
    // sampai renderSavedUpload mengisi file yang tersimpan.
    savedState[kind] = {
        previewHtml: document.getElementById(rule.containerId)?.innerHTML ?? null,
        infoHtml: '',
    };

    input.addEventListener('change', () => {
        const file = input.files?.[0];
        if (!file) return;

        const rejectWith = (message: string) => {
            resetUpload(kind);
            setInfo(kind, errorInfo(message));
        };

        if (!rule.allowedTypes.includes(file.type)) {
            rejectWith(`Format file tidak didukung (${file.name}). Gunakan JPG, PNG, atau WEBP.`);
            return;
        }

        if (file.size > rule.maxBytes) {
            rejectWith(fileTooLargeMessage(file.size, rule.maxBytes));
            return;
        }

        const reader = new FileReader();
        reader.onload = (e) => {
            setPreview(kind, `<img src="${e.target?.result}" class="${rule.imgClass} rounded-lg border border-gray-200"> <span class="text-xs text-teal-600 font-bold italic">Terpilih</span>`);
        };
        reader.readAsDataURL(file);
        setInfo(kind, okInfo('Ukuran file', file.size, kind, 'aman diunggah'));
    });
};
