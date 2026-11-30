import {
  Body,
  BadRequestException,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  poDraftInputSchema,
  purchaseOrderListQuerySchema,
  rejectionInputSchema,
} from '@po/contracts';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthenticatedRequest } from '../auth/principal.js';
import { parseInput } from '../common/parse-input.js';
import { PurchaseOrdersService } from './purchase-orders.service.js';

const purchaseOrderIdPipe = new ParseUUIDPipe({
  exceptionFactory: () =>
    new BadRequestException(
      'This purchase order link is invalid. Return to the list and open it again.',
    ),
});

@Controller('api/purchase-orders')
export class PurchaseOrdersController {
  constructor(private readonly purchaseOrders: PurchaseOrdersService) {}

  @Get()
  list(@Req() request: AuthenticatedRequest, @Query() query: unknown) {
    return this.purchaseOrders.list(request.user!, parseInput(purchaseOrderListQuerySchema, query));
  }

  @Get('openai-fallback')
  openAiFallbackStatus() {
    return { enabled: this.purchaseOrders.isOpenAiFallbackEnabled() };
  }

  @Post()
  @Roles('CREATOR')
  createDraft(@Req() request: AuthenticatedRequest) {
    return this.purchaseOrders.createDraft(request.user!);
  }

  @Get(':id')
  get(@Req() request: AuthenticatedRequest, @Param('id', purchaseOrderIdPipe) id: string) {
    return this.purchaseOrders.get(request.user!, id);
  }

  @Patch(':id')
  @Roles('CREATOR')
  updateDraft(
    @Req() request: AuthenticatedRequest,
    @Param('id', purchaseOrderIdPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.purchaseOrders.updateDraft(request.user!, id, parseInput(poDraftInputSchema, body));
  }

  @Delete(':id')
  @Roles('CREATOR')
  deleteDraft(
    @Req() request: AuthenticatedRequest,
    @Param('id', purchaseOrderIdPipe) id: string,
  ) {
    return this.purchaseOrders.deleteDraft(request.user!, id);
  }

  @Post(':id/upload')
  @Roles('CREATOR')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  uploadPdf(
    @Req() request: AuthenticatedRequest,
    @Param('id', purchaseOrderIdPipe) id: string,
    @UploadedFile() file?: { originalname: string; buffer: Buffer },
  ) {
    if (!file) throw new BadRequestException('Choose a PDF to upload.');
    return this.purchaseOrders.uploadPdf(request.user!, id, file);
  }

  @Post(':id/fix-extraction')
  @Roles('CREATOR')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  fixExtractionWithOpenAi(
    @Req() request: AuthenticatedRequest,
    @Param('id', purchaseOrderIdPipe) id: string,
    @UploadedFile() file?: { originalname: string; buffer: Buffer },
  ) {
    return this.purchaseOrders.fixExtractionWithOpenAi(request.user!, id, file);
  }

  @Get(':id/file')
  async getPdf(@Req() request: AuthenticatedRequest, @Param('id', purchaseOrderIdPipe) id: string) {
    const file = await this.purchaseOrders.getPdf(request.user!, id);
    return new StreamableFile(file.buffer, {
      type: 'application/pdf',
      disposition: `inline; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
    });
  }

  @Post(':id/submit')
  @Roles('CREATOR')
  submit(@Req() request: AuthenticatedRequest, @Param('id', purchaseOrderIdPipe) id: string) {
    return this.purchaseOrders.submit(request.user!, id);
  }

  @Post(':id/approve')
  @Roles('APPROVER')
  approve(@Req() request: AuthenticatedRequest, @Param('id', purchaseOrderIdPipe) id: string) {
    return this.purchaseOrders.approve(request.user!, id);
  }

  @Post(':id/reject')
  @Roles('APPROVER')
  reject(
    @Req() request: AuthenticatedRequest,
    @Param('id', purchaseOrderIdPipe) id: string,
    @Body() body: unknown,
  ) {
    const { reason } = parseInput(rejectionInputSchema, body);
    return this.purchaseOrders.reject(request.user!, id, reason);
  }
}
