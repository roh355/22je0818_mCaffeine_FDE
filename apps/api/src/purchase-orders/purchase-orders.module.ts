import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { PurchaseOrdersController } from './purchase-orders.controller.js';
import { PurchaseOrdersService } from './purchase-orders.service.js';
import { StorageModule } from '../storage/storage.module.js';
import { PdfExtractionService } from './pdf-extraction.service.js';

@Module({
  imports: [AuthModule, DatabaseModule, StorageModule],
  controllers: [PurchaseOrdersController],
  providers: [PurchaseOrdersService, PdfExtractionService],
})
export class PurchaseOrdersModule {}
