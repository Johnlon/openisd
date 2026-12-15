// Credit the compilation of catalogue records, leaving user-authored exports alone.
const catalogueCredit = "Compiled from manufacturer specifications by OpenISD. If you share this record, please credit OpenISD: https://openisd.app/";

export function creditedComment(notes: string): string {
  if (notes.includes(catalogueCredit)) return notes;
  return notes ? notes + "\n\n" + catalogueCredit : catalogueCredit;
}
