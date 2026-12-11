// Limits on the files kept with a protected detail (docs/adr/vault-details.md), shared by the
// device flow that seals a file and the server that stores it. A scan or photo of a document
// fits well within 10 MiB.
export const PROTECTED_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const PROTECTED_FILES_PER_DETAIL = 10;
// The kinds of file the picker offers: images and PDFs, the forms a document scan takes.
export const PROTECTED_FILE_ACCEPT = "image/*,application/pdf";
