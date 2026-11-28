import type { PDFDocumentProxy } from 'pdfjs-dist';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorker, type Worker } from 'tesseract.js';
import { PdfOcrService } from './pdf-ocr.service.js';

vi.mock('tesseract.js', async (original) => ({
  ...(await original<typeof import('tesseract.js')>()),
  createWorker: vi.fn(),
}));

function setup() {
  const worker = {
    setParameters: vi.fn().mockResolvedValue({}),
    recognize: vi.fn().mockResolvedValue({ data: { blocks: [], confidence: 90 } }),
    terminate: vi.fn().mockResolvedValue({}),
  };
  vi.mocked(createWorker).mockResolvedValue(worker as unknown as Worker);
  const page = {
    getViewport: vi.fn(({ scale }: { scale: number }) => ({
      width: 100 * scale,
      height: 100 * scale,
    })),
    render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
    cleanup: vi.fn(),
  };
  const document = { getPage: vi.fn().mockResolvedValue(page) };
  return {
    worker,
    page,
    document: document as unknown as PDFDocumentProxy,
    ocr: new PdfOcrService(),
  };
}

beforeEach(() => vi.mocked(createWorker).mockReset());
afterEach(() => vi.useRealTimers());

describe('bounded local PDF OCR', () => {
  it('reuses one local worker across pages and releases it after processing', async () => {
    const { ocr, document, worker, page } = setup();
    const result = await ocr.recognize(document, [1, 2]);
    expect(createWorker).toHaveBeenCalledOnce();
    expect(vi.mocked(createWorker).mock.calls[0]?.[2]).toMatchObject({
      cacheMethod: 'none',
      langPath: expect.stringContaining('4.0.0_best_int'),
    });
    expect(result.pages.map(({ pageNumber }) => pageNumber)).toEqual([1, 2]);
    expect(worker.recognize).toHaveBeenCalledTimes(2);
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(page.cleanup).toHaveBeenCalledTimes(2);
  });

  it('preserves completed pages and returns a manual-entry warning on an engine failure', async () => {
    const { ocr, document, worker } = setup();
    worker.recognize
      .mockResolvedValueOnce({ data: { blocks: [], confidence: 90 } })
      .mockRejectedValueOnce(new Error('engine failure'));
    const result = await ocr.recognize(document, [1, 2]);
    expect(result.pages).toHaveLength(1);
    expect(result.warnings[0]).toContain('OCR could not finish');
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('terminates a stalled recognition at the time limit and bounds concurrent work', async () => {
    vi.useFakeTimers();
    const { ocr, document, worker } = setup();
    worker.recognize.mockReturnValue(new Promise(() => {}));
    const pending = ocr.recognize(document, [1]);
    await vi.advanceTimersByTimeAsync(0);
    const busy = await ocr.recognize(document, [2]);
    expect(busy.warnings[0]).toContain('OCR is busy');
    await vi.advanceTimersByTimeAsync(90_000);
    const result = await pending;
    expect(result.warnings[0]).toContain('OCR reached its time limit');
    expect(worker.terminate).toHaveBeenCalledOnce();
    worker.recognize.mockResolvedValue({ data: { blocks: [], confidence: 90 } });
    expect((await ocr.recognize(document, [1])).pages).toHaveLength(1);
  });

  it('releases a worker that finishes initializing after the timeout', async () => {
    vi.useFakeTimers();
    const { ocr, document, worker } = setup();
    let initialize!: (value: Worker) => void;
    vi.mocked(createWorker).mockReturnValue(
      new Promise((resolve) => {
        initialize = resolve;
      }),
    );
    const pending = ocr.recognize(document, [1]);
    await vi.advanceTimersByTimeAsync(90_000);
    expect((await pending).warnings[0]).toContain('time limit');
    initialize(worker as unknown as Worker);
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(document.getPage).not.toHaveBeenCalled();
  });
});
