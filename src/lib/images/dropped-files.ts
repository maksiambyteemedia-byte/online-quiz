/** Which dropped files are pictures. Windows gives iPhone photos (HEIC) no type at all. */
export function isPictureFile(file: { name: string; type: string }): boolean {
  return file.type.startsWith("image/") || (!file.type && /\.(heic|heif)$/i.test(file.name));
}

/** Checks what was dropped or pasted where only pictures belong. */
export function pickPictures<F extends { name: string; type: string }>(
  files: readonly F[],
  max: number,
): { ok: true; files: F[] } | { ok: false; error: string } {
  if (files.length === 0 || !files.every(isPictureFile)) {
    return { ok: false, error: "Only pictures can be added here (JPG, PNG or WebP)." };
  }
  if (files.length > max) {
    return {
      ok: false,
      error: max === 1 ? "Add one picture at a time." : `Only ${max} more photos fit here.`,
    };
  }
  return { ok: true, files: [...files] };
}
