/** The file types an import takes, for every picker that starts one. */
export const IMPORT_ACCEPT =
  ".mmst,.mmap,.mmp,.md,.markdown,.json,.opml,.mm,.mmd,.mermaid,.xmind,.smmx,.docx,.xlsx,.itmz,.mind,.mup,.textpack,.textbundle";

/** Ask for files to import. Must run in a click or key handler, or the browser blocks the picker. */
export function pickImportFiles(onFiles: (files: File[]) => void): void {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = IMPORT_ACCEPT;
  input.multiple = true;
  input.onchange = () => {
    if (input.files?.length) onFiles([...input.files]);
  };
  input.click();
}
