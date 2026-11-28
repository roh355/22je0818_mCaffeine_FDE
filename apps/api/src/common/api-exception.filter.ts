import {
  ArgumentsHost,
  Catch,
  HttpException,
  Injectable,
  type ExceptionFilter,
} from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { Response } from 'express';

@Catch()
@Injectable()
export class ApiExceptionFilter implements ExceptionFilter {
  constructor(private readonly logger: PinoLogger) {}

  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    if (error instanceof HttpException) {
      const body = error.getResponse();
      response.status(error.getStatus()).json(typeof body === 'string' ? { message: body } : body);
      return;
    }
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
    this.logger.error(
      { errorType: error instanceof Error ? error.name : 'Unknown', code },
      'API request failed',
    );
    if (code === 'P2002') {
      response.status(409).json({
        message: 'A purchase order with this number already exists. Choose another number.',
        fields: { poNumber: 'This PO number is already in use.' },
      });
      return;
    }
    const unavailable = [
      'P1001',
      'P1002',
      'P1008',
      'P1017',
      'P2024',
      'ECONNREFUSED',
      'ETIMEDOUT',
    ].includes(code);
    response.status(unavailable ? 503 : 500).json({
      message: unavailable
        ? 'The database is temporarily unavailable. Please try again.'
        : 'The request could not be completed. Please try again.',
    });
  }
}
