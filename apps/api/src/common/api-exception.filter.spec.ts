import { describe, expect, it, vi } from 'vitest';
import { ApiExceptionFilter } from './api-exception.filter.js';

function host(response: { status: ReturnType<typeof vi.fn>; json: ReturnType<typeof vi.fn> }) {
  return {
    switchToHttp: () => ({ getResponse: () => response }),
  } as never;
}

describe('API exception responses', () => {
  const logger = { error: vi.fn() };
  const filter = new ApiExceptionFilter(logger as never);

  it('maps duplicate PO constraints to a safe field error without exposing row details', () => {
    const response = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    filter.catch(
      Object.assign(new Error('PO-SECRET belongs to creator2'), { code: 'P2002' }),
      host(response),
    );
    expect(response.status).toHaveBeenCalledWith(409);
    expect(response.json).toHaveBeenCalledWith({
      message: 'A purchase order with this number already exists. Choose another number.',
      fields: { poNumber: 'This PO number is already in use.' },
    });
    expect(JSON.stringify(response.json.mock.calls)).not.toMatch(/PO-SECRET|creator2/);
  });

  it('hides unexpected diagnostic details and logs only a safe error type and code', () => {
    logger.error.mockClear();
    const response = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    filter.catch(new Error('database host private.internal password'), host(response));
    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      message: 'The request could not be completed. Please try again.',
    });
    expect(JSON.stringify(response.json.mock.calls)).not.toMatch(/private.internal|password/);
    expect(logger.error).toHaveBeenCalledWith(
      { errorType: 'Error', code: '' },
      'API request failed',
    );
  });
});
