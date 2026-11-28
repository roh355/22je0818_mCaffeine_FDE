import { createCanvas } from '@napi-rs/canvas';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

type FixturePage = string | { jpeg: Buffer; width: number; height: number };

// Small PDF builder for native, image-only, mixed, and multi-page regression inputs.
export function fixturePdf(pages: FixturePage[]): Buffer {
  const objects: Buffer[] = [];
  const add = (value: string | Buffer) => {
    objects.push(typeof value === 'string' ? Buffer.from(value) : value);
    return objects.length;
  };
  const stream = (header: string, data: Buffer) =>
    Buffer.concat([
      Buffer.from(`<< ${header} /Length ${data.length} >>\nstream\n`),
      data,
      Buffer.from('\nendstream'),
    ]);
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('');
  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pageIds = pages.map((page) => {
    let content: Buffer;
    let resources = `/Font << /F1 ${fontId} 0 R >>`;
    const width = typeof page === 'string' ? 600 : page.width;
    const height = typeof page === 'string' ? 800 : page.height;
    if (typeof page === 'string') content = Buffer.from(page);
    else {
      const imageId = add(
        stream(
          `/Type /XObject /Subtype /Image /Width ${Math.round(page.width * 3)} /Height ${Math.round(page.height * 3)} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,
          page.jpeg,
        ),
      );
      resources += ` /XObject << /Scan ${imageId} 0 R >>`;
      content = Buffer.from(`q ${width} 0 0 ${height} 0 0 cm /Scan Do Q`);
    }
    const contentId = add(stream('', content));
    return add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << ${resources} >> /Contents ${contentId} 0 R >>`,
    );
  });
  objects[1] = Buffer.from(
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`,
  );
  const parts = [Buffer.from('%PDF-1.4\n')];
  const offsets = [0];
  let offset = parts[0]!.length;
  objects.forEach((object, index) => {
    offsets.push(offset);
    const part = Buffer.concat([
      Buffer.from(`${index + 1} 0 obj\n`),
      object,
      Buffer.from('\nendobj\n'),
    ]);
    parts.push(part);
    offset += part.length;
  });
  parts.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
        .slice(1)
        .map((position) => `${position.toString().padStart(10, '0')} 00000 n \n`)
        .join(
          '',
        )}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF`,
    ),
  );
  return Buffer.concat(parts);
}

export async function rasterizePage(buffer: Buffer) {
  const loading = getDocument({ data: new Uint8Array(buffer), useSystemFonts: true });
  try {
    const pdf = await loading.promise;
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 3 });
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    try {
      await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise;
      return {
        jpeg: canvas.toBuffer('image/jpeg'),
        width: canvas.width / 3,
        height: canvas.height / 3,
      };
    } finally {
      canvas.width = 1;
      canvas.height = 1;
    }
  } finally {
    await loading.destroy();
  }
}
