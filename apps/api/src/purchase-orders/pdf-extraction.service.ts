import { Injectable } from '@nestjs/common';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PoDraftInput } from '@po/contracts';

const MAX_PDF_PAGES = 20;
const MAX_EXTRACTED_TEXT = 1_000_000;
const MONEY = String.raw`(?:₹\s*|INR\s*)?[\d,]+(?:\.\d{1,2})?`;
const ITEM_ROW = new RegExp(
  String.raw`^([A-Z0-9][A-Z0-9._/-]{0,99})\s+(.+?)\s+([\d,]+(?:\.\d+)?)\s+${MONEY}\s+${MONEY}\s*$`,
  'i',
);

interface TextLine {
  x: number;
  y: number;
  text: string;
}

export interface PdfExtractionResult {
  status: 'EXTRACTED' | 'UNREADABLE';
  method: 'TEXT_LAYER' | 'MANUAL';
  fields: PoDraftInput;
  warnings: string[];
  pageCount: number;
  textCharacterCount: number;
}

function moneyValue(value: string): string {
  return value.replace(/^(?:₹|INR)\s*/i, '').replaceAll(',', '');
}

function parseDate(value: string): string | null {
  const trimmed = value.trim().replaceAll('/', '-');
  let match = /^(\d{1,2})[-.](\d{1,2})[-.](\d{4})$/.exec(trimmed);
  if (match) {
    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
      ? `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`
      : null;
  }
  match = /^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})$/.exec(trimmed);
  if (!match) return null;
  const month = new Date(`${match[2]} 1, ${match[3]} UTC`).getUTCMonth() + 1;
  const day = Number(match[1]);
  const year = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return Number.isNaN(month) || date.getUTCDate() !== day
    ? null
    : `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
}

function makeLines(items: readonly unknown[]): TextLine[] {
  const groups: { x: number; y: number; parts: { x: number; text: string }[] }[] = [];
  for (const value of items) {
    if (!value || typeof value !== 'object' || !('str' in value) || !('transform' in value))
      continue;
    const item = value as { str: unknown; transform: unknown };
    if (typeof item.str !== 'string' || !item.str.trim() || !Array.isArray(item.transform))
      continue;
    const [x, y] = item.transform.slice(4, 6);
    if (typeof x !== 'number' || typeof y !== 'number') continue;
    const existing = groups.find((line) => Math.abs(line.y - y) <= 2);
    if (existing) {
      existing.x = Math.min(existing.x, x);
      existing.parts.push({ x, text: item.str.trim() });
    } else {
      groups.push({ x, y, parts: [{ x, text: item.str.trim() }] });
    }
  }
  return groups
    .map((line) => ({
      x: line.x,
      y: line.y,
      text: line.parts
        .sort((left, right) => left.x - right.x)
        .map((part) => part.text)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
    }))
    .sort((left, right) => right.y - left.y || left.x - right.x);
}

function parseLines(
  lines: readonly TextLine[],
  pageCount: number,
  textCharacterCount: number,
): PdfExtractionResult {
  const warnings: string[] = [];
  const fields: PoDraftInput = {
    poNumber: '',
    poDate: '',
    vendorName: '',
    documentTotal: '',
    items: [],
  };
  const fullText = lines.map((line) => line.text).join('\n');
  const numberMatch = /\bP\.?\s*O\.?\s*(?:Number|No\.?|#)\s*[:#]?\s*([A-Z0-9][A-Z0-9/-]*)/i.exec(
    fullText,
  );
  if (numberMatch) fields.poNumber = numberMatch[1]!.toUpperCase();

  const dateMatch = /\bPO\s*Date\s*:\s*([^\n]+)/i.exec(fullText);
  if (dateMatch) {
    const dateText = /\d{1,2}(?:[-./ ]\w{1,9}){1,2}/.exec(dateMatch[1]!)?.[0];
    if (dateText) fields.poDate = parseDate(dateText) ?? '';
  }

  const vendorMatch = /\bVendor\s*:\s*(.*?)(?=\s+Delivery\s*:|\n|$)/i.exec(fullText);
  if (vendorMatch) fields.vendorName = vendorMatch[1]!.trim();

  const totalMatch = /\bPO\s*TOTAL\s*:?\s*((?:₹|INR\s*)?[\d,]+(?:\.\d{1,2})?)/i.exec(fullText);
  if (totalMatch) fields.documentTotal = moneyValue(totalMatch[1]!);

  const tableStart = lines.findIndex((line) =>
    /\bSKU\b.*\bDescription\b.*\bQty\b/i.test(line.text),
  );
  const totalLine = lines.findIndex((line) => /\bPO\s*TOTAL\b/i.test(line.text));
  let skippedRows = false;
  if (tableStart >= 0) {
    const end = totalLine > tableStart ? totalLine : lines.length;
    for (const line of lines.slice(tableStart + 1, end)) {
      const row = ITEM_ROW.exec(line.text);
      if (row) {
        fields.items.push({
          sku: row[1]!.trim(),
          description: row[2]!.trim(),
          quantity: row[3]!.replaceAll(',', ''),
          unitPrice: moneyValue(
            row[0]!.match(new RegExp(`(${MONEY})\\s+${MONEY}\\s*$`, 'i'))?.[1] ?? '',
          ),
        });
      } else if (line.x > 75 && fields.items.length > 0) {
        const last = fields.items.at(-1)!;
        last.description = `${last.description} ${line.text}`.trim();
      } else if (line.text.trim()) {
        skippedRows = true;
      }
    }
  }

  const hasReadableFields = Boolean(
    fields.poNumber ||
    fields.poDate ||
    fields.vendorName ||
    fields.documentTotal ||
    fields.items.length,
  );
  if (!hasReadableFields)
    warnings.push('No usable PO fields could be read. Fill in the PO manually.');
  if (!fields.poNumber) warnings.push('PO number was not found.');
  if (!fields.poDate) warnings.push('PO date was not recognized.');
  if (!fields.vendorName) warnings.push('Vendor was not found.');
  if (!fields.documentTotal) warnings.push('PO total was not found.');
  if (!fields.items.length) warnings.push('No line items were recognized.');
  if (skippedRows)
    warnings.push('Some text in the line item table could not be read. Review the source PDF.');

  if (fields.documentTotal && fields.items.length) {
    const lineTotal = fields.items.reduce((sum, item) => {
      const quantity = Number(item.quantity);
      const unitPricePaise = Math.round(Number(item.unitPrice) * 100);
      return sum + Math.round(quantity * unitPricePaise);
    }, 0);
    const printedTotalPaise = Math.round(Number(fields.documentTotal) * 100);
    if (Math.abs(lineTotal - printedTotalPaise) > 100)
      warnings.push(
        'The extracted line items do not match the printed PO total. Review the amounts.',
      );
  }

  return {
    status: hasReadableFields ? 'EXTRACTED' : 'UNREADABLE',
    method: hasReadableFields ? 'TEXT_LAYER' : 'MANUAL',
    fields,
    warnings,
    pageCount,
    textCharacterCount,
  };
}

@Injectable()
export class PdfExtractionService {
  async extract(buffer: Buffer): Promise<PdfExtractionResult> {
    const loadingTask = getDocument({ data: new Uint8Array(buffer), useSystemFonts: true });
    try {
      const document = await loadingTask.promise;
      if (document.numPages > MAX_PDF_PAGES)
        throw new Error(`PDF has more than ${MAX_PDF_PAGES} pages.`);
      const lines: TextLine[] = [];
      let textCharacterCount = 0;
      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
        const page = await document.getPage(pageNumber);
        const content = await page.getTextContent();
        const pageLines = makeLines(content.items);
        lines.push(...pageLines);
        textCharacterCount += pageLines.reduce((sum, line) => sum + line.text.length, 0);
        if (textCharacterCount > MAX_EXTRACTED_TEXT)
          throw new Error('PDF contains too much extracted text.');
      }
      return parseLines(lines, document.numPages, textCharacterCount);
    } finally {
      await loadingTask.destroy();
    }
  }
}
