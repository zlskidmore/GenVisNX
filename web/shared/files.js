// ═════════════════════════════════════════════════════════════════
//  files.js · Reading a file's text, gzipped or not
// ═════════════════════════════════════════════════════════════════
//
//  Used by the pages that read VCFs: from the study's folder (a fetch
//  Response) or from "Open a VCF…" (a File from the disk). Both have
//  .text(), and both can give their bytes as a stream.
//
//  USE IT
//      import { readText } from "../../shared/files.js";
//      const text = await readText(response, "mutations.vcf.gz");
//
//  R ANALOGY
//      readLines(gzfile(path)): R unzips for you; the browser needs
//      to be told.
// ═════════════════════════════════════════════════════════════════


// ─────────────────────────────────────────────────────────────────
//  readText: the whole file as one string
// ─────────────────────────────────────────────────────────────────
//
//  blobOrResponse   a fetch Response or a File
//  name             its file name: ".gz" at the end means "unzip it"
//
//  A .gz is unzipped in the browser (DecompressionStream). VEP's bgzip
//  output is several gzip blocks in a row, which some browsers refuse;
//  if so, unzip it first (gunzip -k) or use genvisnx-mut / genvisnx-sv.
// ─────────────────────────────────────────────────────────────────
export async function readText(blobOrResponse, name) {
  if (!name.endsWith(".gz")) return blobOrResponse.text();

  // a Response has .body, a File has .stream(): either is a byte stream
  const stream = (blobOrResponse.body ?? blobOrResponse.stream())
    .pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}
