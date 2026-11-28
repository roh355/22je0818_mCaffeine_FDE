import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { createCanvas } from '@napi-rs/canvas';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist';
import { createWorker, OEM, PSM, type Worker, type Word } from 'tesseract.js';

const require = createRequire(import.meta.url);
const LANGUAGE_PATH = join(dirname(require.resolve('@tesseract.js-data/eng')), '4.0.0_best_int');
const OCR_TIMEOUT_MS = 90_000;
const MAX_PAGE_PIXELS = 8_000_000;
const MAX_PAGE_DIMENSION = 4096;

export interface OcrPage {
  pageNumber: number;
  scale: number;
  words: Pick<Word, 'text' | 'bbox'>[];
  confidence: number;
}

export interface OcrResult {
  pages: OcrPage[];
  warnings: string[];
}

@Injectable()
export class PdfOcrService {
  private readonly logger = new Logger(PdfOcrService.name);
  private running = false;

  async recognize(document: PDFDocumentProxy, pageNumbers: number[]): Promise<OcrResult> {
    // Bound CPU/memory use rather than starting a WASM engine for every concurrent upload.
    if (this.running)
      return { pages: [], warnings: ['OCR is busy. Review or enter the PO details manually.'] };

    this.running = true;
    const result: OcrResult = { pages: [], warnings: [] };
    let worker: Worker | undefined;
    let renderTask: RenderTask | undefined;
    let cancelled = false;
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const work = async () => {
      const initialized = await createWorker('eng', OEM.LSTM_ONLY, {
        langPath: LANGUAGE_PATH,
        cacheMethod: 'none',
        // Tesseract also rejects its job promise; avoid an uncaught exception from its callback.
        errorHandler: () => {},
      });
      if (cancelled) {
        await initialized.terminate();
        return;
      }
      worker = initialized;
      await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO, user_defined_dpi: '216' });
      for (const pageNumber of pageNumbers) {
        if (cancelled) return;
        const page = await document.getPage(pageNumber);
        const base = page.getViewport({ scale: 1 });
        const scale = Math.min(
          3,
          Math.sqrt(MAX_PAGE_PIXELS / (base.width * base.height)),
          MAX_PAGE_DIMENSION / Math.max(base.width, base.height),
        );
        const viewport = page.getViewport({ scale });
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        try {
          if (cancelled) return;
          renderTask = page.render({
            canvas: canvas as unknown as Parameters<PDFPageProxy['render']>[0]['canvas'],
            viewport,
          });
          await renderTask.promise;
          renderTask = undefined;
          if (cancelled) return;
          const { data } = await worker.recognize(
            canvas.toBuffer('image/png'),
            {},
            {
              text: true,
              blocks: true,
            },
          );
          if (cancelled) return;
          result.pages.push({
            pageNumber,
            scale,
            words: (data.blocks ?? []).flatMap((block) =>
              block.paragraphs.flatMap((paragraph) =>
                paragraph.lines.flatMap((line) =>
                  line.words.map(({ text, bbox }) => ({ text, bbox })),
                ),
              ),
            ),
            confidence: data.confidence,
          });
        } finally {
          // Release the raster before rendering the next page.
          canvas.width = 1;
          canvas.height = 1;
          page.cleanup();
        }
      }
    };

    try {
      await Promise.race([
        work(),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            timedOut = true;
            reject(new Error('OCR timed out'));
          }, OCR_TIMEOUT_MS);
        }),
      ]);
    } catch {
      this.logger.warn(timedOut ? 'PDF OCR exceeded its time limit' : 'PDF OCR failed');
      result.warnings.push(
        timedOut
          ? 'OCR reached its time limit. Some pages may be missing; review or enter the details manually.'
          : 'OCR could not finish. Review or enter the PO details manually.',
      );
    } finally {
      cancelled = true;
      clearTimeout(timer);
      renderTask?.cancel();
      await worker?.terminate();
      this.running = false;
    }
    return result;
  }
}
