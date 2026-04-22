import sharp from "sharp";
import { PDFDocument } from "pdf-lib";

/**
 * Converts an SVG string to a PDF buffer.
 * Uses sharp to rasterize SVG → PNG at high resolution,
 * then pdf-lib to embed it as a single-page PDF.
 */
export async function svgToPdfBuffer(svgString) {
  // Rasterize at 2x for sharp, crisp output
  const pngBuffer = await sharp(Buffer.from(svgString))
    .resize({ width: 2800 }) // double the SVG width (1400px) for high DPI
    .png()
    .toBuffer();

  const meta = await sharp(pngBuffer).metadata();
  const width = meta.width || 2800;
  const height = meta.height || 1520;

  const pdfDoc = await PDFDocument.create();
  // A4 landscape is 842 x 595 pt, but we size to SVG aspect ratio
  const aspectRatio = height / width;
  const pageWidth = 800;
  const pageHeight = Math.round(pageWidth * aspectRatio);

  const page = pdfDoc.addPage([pageWidth, pageHeight]);
  const pngImage = await pdfDoc.embedPng(pngBuffer);

  page.drawImage(pngImage, {
    x: 0,
    y: 0,
    width: pageWidth,
    height: pageHeight,
  });

  return Buffer.from(await pdfDoc.save());
}
