import { Injectable } from '@nestjs/common';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PoDraftInput } from '@po/contracts';
import { PdfOcrService } from './pdf-ocr.service.js';

const MAX_PDF_PAGES = 20;
const MAX_EXTRACTED_TEXT = 1_000_000;

interface TextPart {
  x: number;
  width: number;
  text: string;
}

interface TextLine {
  x: number;
  y: number;
  text: string;
  parts: TextPart[];
}

export interface PdfExtractionResult {
  status: 'EXTRACTED' | 'UNREADABLE';
  method: 'TEXT_LAYER' | 'MANUAL' | 'OCR';
  fields: PoDraftInput;
  warnings: string[];
  pageCount: number;
  textCharacterCount: number;
}

export function normalizeExtractedMoney(value: string): string {
  let normalized = value.trim();
  if (normalized.startsWith('₹')) normalized = normalized.slice(1).trim();
  else if (normalized.toUpperCase().startsWith('INR')) normalized = normalized.slice(3).trim();
  else if (normalized.toUpperCase().startsWith('RS.')) normalized = normalized.slice(3).trim();
  else if (normalized.toUpperCase().startsWith('RS')) normalized = normalized.slice(2).trim();
  return normalized.replaceAll(',', '');
}

function numericCell(value: string): number | null {
  let normalized = value.trim();
  if (normalized.startsWith('₹')) normalized = normalized.slice(1).trim();
  else if (normalized.toUpperCase().startsWith('INR')) normalized = normalized.slice(3).trim();
  else if (normalized.toUpperCase().startsWith('RS.')) normalized = normalized.slice(3).trim();
  else if (normalized.toUpperCase().startsWith('RS')) normalized = normalized.slice(2).trim();
  normalized = normalized.replaceAll(',', '');
  if (!normalized) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function valueAfterLabel(line: TextLine | undefined, label: string, stopLabels: string[] = []) {
  if (!line) return '';
  const labelIndex = line.text.toLowerCase().indexOf(label.toLowerCase());
  if (labelIndex < 0) return '';
  let result = line.text.slice(labelIndex + label.length).trim();
  const stopPosition = stopLabels
    .map((stopLabel) => result.toLowerCase().indexOf(stopLabel.toLowerCase()))
    .filter((position) => position >= 0)
    .sort((left, right) => left - right)[0];
  if (stopPosition !== undefined) result = result.slice(0, stopPosition).trim();
  while (/^[:#.]/.test(result)) result = result.slice(1).trim();
  return result;
}

function labelledValue(
  lines: readonly TextLine[],
  labels: string[],
  stopLabels: string[],
  atStart = false,
): { index: number; value: string } {
  for (const [index, line] of lines.entries()) {
    const lower = line.text.toLowerCase();
    const label = labels.find((candidate) =>
      atStart ? lower.startsWith(candidate) : lower.includes(candidate),
    );
    if (!label) continue;
    const inline = valueAfterLabel(line, label, stopLabels);
    if (inline) return { index, value: inline };
    // Boxed forms often put several labels on one row and their values below it.
    const span = headerPart(line, label);
    const next = lines[index + 1];
    if (!span || !next || Math.abs(next.y - line.y) > 60) return { index, value: '' };
    const right = Math.min(
      ...stopLabels.map((stop) => headerPart(line, stop)?.x ?? Infinity).filter((x) => x > span.x),
    );
    return { index, value: columnText(next, span.x - 3, right) };
  }
  return { index: -1, value: '' };
}

const SKU_LABELS = ['sku', 'item code'];
const DESCRIPTION_LABELS = ['item description', 'description'];
const QUANTITY_LABELS = ['qty', 'quantity'];
const PRICE_LABELS = ['unit price', 'rate'];
const TOTAL_LABELS = ['po total', 'grand total'];

function tableHeader(line: TextLine) {
  const find = (labels: string[]) => labels.map((label) => headerPart(line, label)).find(Boolean);
  const sku = find(SKU_LABELS);
  const description = find(DESCRIPTION_LABELS);
  const quantity = find(QUANTITY_LABELS);
  const unitPrice = find(PRICE_LABELS);
  const amount = headerPart(line, 'amount');
  return sku && description && quantity && unitPrice && amount
    ? { sku, description, quantity, unitPrice, amount }
    : null;
}

function headerPart(line: TextLine, label: string): TextPart | undefined {
  // OCR emits individual words, whereas PDF text may contain an entire column label.
  const singlePart = line.parts.find((part) => part.text.toLowerCase().includes(label));
  if (singlePart) return singlePart;
  for (let start = 0; start < line.parts.length; start++) {
    for (let end = start; end < Math.min(start + 3, line.parts.length); end++) {
      const parts = line.parts.slice(start, end + 1);
      if (
        parts
          .map((part) => part.text)
          .join(' ')
          .toLowerCase()
          .startsWith(label)
      ) {
        const first = parts[0]!;
        const last = parts.at(-1)!;
        return { x: first.x, width: last.x + last.width - first.x, text: label };
      }
    }
  }
  return undefined;
}

function columnText(line: TextLine, left: number, right: number): string {
  return line.parts
    .filter((part) => part.x >= left && part.x < right)
    .map((part) => part.text.trim())
    .filter(Boolean)
    .join(' ')
    .trim();
}

export function parsePoDate(value: string): string | null {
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

function makeLines(items: readonly unknown[], tolerance = 2): TextLine[] {
  const groups: { x: number; y: number; parts: TextPart[] }[] = [];
  for (const value of items) {
    if (!value || typeof value !== 'object' || !('str' in value) || !('transform' in value))
      continue;
    const item = value as { str: unknown; transform: unknown; width?: unknown };
    if (typeof item.str !== 'string' || !item.str.trim() || !Array.isArray(item.transform))
      continue;
    const [x, y] = item.transform.slice(4, 6);
    if (typeof x !== 'number' || typeof y !== 'number') continue;
    const width = typeof item.width === 'number' ? item.width : 0;
    const existing = groups.find((line) => Math.abs(line.y - y) <= tolerance);
    if (existing) {
      existing.x = Math.min(existing.x, x);
      existing.parts.push({ x, width, text: item.str.trim() });
    } else {
      groups.push({ x, y, parts: [{ x, width, text: item.str.trim() }] });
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
      parts: line.parts,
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
  const number = labelledValue(
    lines,
    [
      'po number',
      'po no.',
      'po no',
      'po #',
      'p.o. #',
      'p.o. number',
      'p.o. no.',
      'purchase order no.',
      'purchase order no',
      'purchase order number',
    ],
    ['po date', 'order date', 'currency'],
    true,
  );
  const numberMatch = /^([A-Z0-9][A-Z0-9/-]*)/i.exec(number.value);
  if (numberMatch) fields.poNumber = numberMatch[1]!.toUpperCase();

  const date = labelledValue(lines, ['po date', 'order date'], ['currency', 'po number']);
  const dateText = /\d{1,2}(?:[-./ ]\w{1,9}){1,2}/.exec(date.value)?.[0];
  if (dateText) fields.poDate = parsePoDate(dateText) ?? '';

  fields.vendorName = labelledValue(
    lines,
    ['vendor name', 'vendor', 'supplier'],
    ['delivery', 'deliver to', 'payment'],
    true,
  ).value;

  const totalField = labelledValue(lines, TOTAL_LABELS, []);
  const totalLine = totalField.index;
  const total = numericCell(totalField.value);
  if (total !== null) fields.documentTotal = total.toFixed(2);

  const tableStart = lines.findIndex((line) => tableHeader(line));
  let skippedRows = false;
  let lineAmountMismatch = false;
  if (tableStart >= 0) {
    const end = totalLine > tableStart ? totalLine : lines.length;
    const header = lines[tableStart]!;
    const columns = tableHeader(header)!;
    const {
      sku: skuHeader,
      description: descriptionHeader,
      quantity: quantityHeader,
      unitPrice: unitPriceHeader,
      amount: amountHeader,
    } = columns;
    if (!skuHeader || !descriptionHeader || !quantityHeader || !unitPriceHeader || !amountHeader) {
      skippedRows = true;
    } else {
      const serialHeader = header.parts.find((part) => /^sr[.:]?$/i.test(part.text));
      const skuLeft = serialHeader
        ? (serialHeader.x + serialHeader.width + skuHeader.x) / 2
        : Number.NEGATIVE_INFINITY;
      const skuDescriptionBoundary = (skuHeader.x + skuHeader.width + descriptionHeader.x) / 2;
      const descriptionQuantityBoundary =
        (descriptionHeader.x + descriptionHeader.width + quantityHeader.x) / 2;
      const quantityPriceBoundary =
        (quantityHeader.x + quantityHeader.width + unitPriceHeader.x) / 2;
      const priceAmountBoundary = (unitPriceHeader.x + unitPriceHeader.width + amountHeader.x) / 2;
      for (const line of lines.slice(tableStart + 1, end)) {
        if (tableHeader(line)) continue;
        const sku = columnText(line, skuLeft, skuDescriptionBoundary);
        const description = columnText(line, skuDescriptionBoundary, descriptionQuantityBoundary);
        const quantityText = columnText(line, descriptionQuantityBoundary, quantityPriceBoundary);
        const unitPriceText = columnText(line, quantityPriceBoundary, priceAmountBoundary);
        const amountText = columnText(line, priceAmountBoundary, Number.POSITIVE_INFINITY);
        const quantity = numericCell(quantityText);
        const unitPrice = numericCell(unitPriceText);
        const amount = numericCell(amountText);
        if (description && quantity !== null && unitPrice !== null && amount !== null) {
          fields.items.push({
            sku,
            description,
            quantity: quantity.toString(),
            unitPrice: unitPrice.toFixed(2),
          });
          const calculatedAmount = Math.round(quantity * unitPrice * 100);
          const printedAmountPaise = Math.round(amount * 100);
          if (Math.abs(calculatedAmount - printedAmountPaise) > 100) lineAmountMismatch = true;
        } else if (
          description &&
          fields.items.length > 0 &&
          quantity === null &&
          unitPrice === null
        ) {
          const last = fields.items.at(-1)!;
          last.description = `${last.description} ${description}`.trim();
        } else if (sku || description || quantityText || unitPriceText || amountText) {
          skippedRows = true;
        }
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
  if (!fields.items.length)
    warnings.push(
      'Line items not checked: no line items were recognized. Review or enter them manually.',
    );
  if (skippedRows)
    warnings.push('Some text in the line item table could not be read. Review the source PDF.');
  if (lineAmountMismatch)
    warnings.push('An extracted line amount differs from quantity multiplied by unit price.');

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
  constructor(private readonly ocr: PdfOcrService) {}

  async extract(buffer: Buffer): Promise<PdfExtractionResult> {
    const loadingTask = getDocument({ data: new Uint8Array(buffer), useSystemFonts: true });
    try {
      const document = await loadingTask.promise;
      if (document.numPages > MAX_PDF_PAGES)
        throw new Error(`PDF has more than ${MAX_PDF_PAGES} pages.`);
      const pages: TextLine[][] = [];
      let textCharacterCount = 0;
      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
        const page = await document.getPage(pageNumber);
        const content = await page.getTextContent();
        const pageLines = makeLines(content.items);
        pages.push(pageLines);
        textCharacterCount += pageLines.reduce((sum, line) => sum + line.text.length, 0);
        if (textCharacterCount > MAX_EXTRACTED_TEXT)
          throw new Error('PDF contains too much extracted text.');
      }
      const textResult = parseLines(pages.flat(), document.numPages, textCharacterCount);
      const fallbackPages = pages.flatMap((lines, index) => {
        const text = lines.map((line) => line.text).join(' ');
        const usableCharacters = text.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
        const needsOcr =
          textResult.status === 'UNREADABLE' ||
          (usableCharacters < 20 && parseLines(lines, 1, text.length).status === 'UNREADABLE');
        return needsOcr ? [index + 1] : [];
      });
      if (!fallbackPages.length) return textResult;

      const recognized = await this.ocr.recognize(document, fallbackPages);
      let usedOcr = false;
      for (const page of recognized.pages) {
        const lines = makeLines(
          page.words.map(({ text, bbox }) => ({
            str: text,
            width: (bbox.x1 - bbox.x0) / page.scale,
            transform: [1, 0, 0, 1, bbox.x0 / page.scale, -bbox.y1 / page.scale],
          })),
          4.5,
        );
        if (!lines.length) continue;
        pages[page.pageNumber - 1] = lines;
        usedOcr = true;
        if (page.confidence < 75)
          recognized.warnings.push(
            `OCR confidence is low on page ${page.pageNumber}. Check it against the PDF.`,
          );
      }
      const lines = pages.flat();
      textCharacterCount = lines.reduce((sum, line) => sum + line.text.length, 0);
      if (textCharacterCount > MAX_EXTRACTED_TEXT)
        throw new Error('PDF contains too much extracted text.');
      const result = parseLines(lines, document.numPages, textCharacterCount);
      if (usedOcr) {
        result.method = 'OCR';
        result.warnings.unshift(
          'Some fields were read using OCR. Check the values against the PDF before submitting.',
        );
      }
      result.warnings.push(...recognized.warnings);
      return result;
    } finally {
      await loadingTask.destroy();
    }
  }
}
