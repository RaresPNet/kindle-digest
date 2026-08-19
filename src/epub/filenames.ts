/** `text/ch01.xhtml` … `text/chNN.xhtml`, per DESIGN.md §2 layout. */
export function chapterFilename(index: number): string {
  return `ch${String(index + 1).padStart(2, "0")}.xhtml`;
}
