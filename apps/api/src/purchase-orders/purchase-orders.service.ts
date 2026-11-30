import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import type { PoDraftInput, PurchaseOrderListQuery } from '@po/contracts';
import { PinoLogger } from 'nestjs-pino';
import type { Prisma } from '../generated/prisma/client.js';
import type { Principal } from '../auth/principal.js';
import { DatabaseService } from '../database/database.service.js';
import { purchaseOrderReadScope, purchaseOrderTabScope } from './purchase-order.scope.js';
import { PurchaseOrderPolicy } from './purchase-order.policy.js';
import { StorageService } from '../storage/storage.service.js';
import { storedPdfSchema } from '../storage/stored-pdf.schema.js';
import { PdfExtractionService } from './pdf-extraction.service.js';
import { OpenAiPoExtractionService } from './openai-po-extraction.service.js';
import { amountToPaise, mapDraftItems, validateSubmission } from './purchase-order.validation.js';

const itemSelect = {
  id: true,
  position: true,
  sku: true,
  description: true,
  quantity: true,
  unitPricePaise: true,
  lineTotalPaise: true,
} as const;
const orderInclude = {
  lineItems: { select: itemSelect, orderBy: { position: 'asc' as const } },
  actions: {
    orderBy: { occurredAt: 'desc' as const },
    select: {
      id: true,
      actorId: true,
      action: true,
      fromStatus: true,
      toStatus: true,
      remark: true,
      occurredAt: true,
      actor: { select: { username: true, displayName: true } },
      revision: { select: { number: true, snapshot: true } },
    },
  },
  createdBy: { select: { username: true, displayName: true } },
} as const;
type OrderRecord = Prisma.PurchaseOrderGetPayload<{ include: typeof orderInclude }>;

function serialize(order: OrderRecord) {
  return {
    id: order.id,
    poNumber: order.poNumber ?? '',
    poDate: order.poDate?.toISOString().slice(0, 10) ?? '',
    vendorName: order.vendorName ?? '',
    documentTotal:
      order.documentTotalPaise === null ? '' : (Number(order.documentTotalPaise) / 100).toFixed(2),
    currency: order.currency,
    status: order.status,
    version: order.version,
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    createdBy: order.createdBy,
    actions: order.actions.map((action) => ({
      id: action.id,
      action: action.action,
      actor: action.actor,
      fromStatus: action.fromStatus,
      toStatus: action.toStatus,
      remark: action.remark,
      occurredAt: action.occurredAt.toISOString(),
      revisionNumber: action.revision?.number ?? null,
      snapshot: action.revision?.snapshot ?? null,
    })),
    extractionStatus: order.extractionStatus,
    extractionMethod: order.extractionMethod,
    extractionPreview:
      order.extractionDiagnostics &&
      typeof order.extractionDiagnostics === 'object' &&
      !Array.isArray(order.extractionDiagnostics) &&
      'preview' in order.extractionDiagnostics
        ? order.extractionDiagnostics.preview
        : null,
    originalFile: order.originalFile
      ? (() => {
          const file = storedPdfSchema.parse(order.originalFile);
          return {
            filename: file.filename,
            sizeBytes: file.sizeBytes,
            uploadedAt: file.uploadedAt,
          };
        })()
      : null,
    items: order.lineItems.map((item) => ({
      id: item.id,
      sku: item.sku ?? '',
      description: item.description ?? '',
      quantity: item.quantity?.toString() ?? '',
      unitPrice: item.unitPricePaise === null ? '' : (Number(item.unitPricePaise) / 100).toFixed(2),
      lineTotal: item.lineTotalPaise === null ? '' : (Number(item.lineTotalPaise) / 100).toFixed(2),
    })),
  };
}

@Injectable()
export class PurchaseOrdersService {
  private readonly policy = new PurchaseOrderPolicy();

  constructor(
    private readonly db: DatabaseService,
    private readonly logger: PinoLogger,
    private readonly storage: StorageService,
    private readonly pdfExtraction: PdfExtractionService,
    private readonly openAiExtraction: OpenAiPoExtractionService,
  ) {}

  isOpenAiFallbackEnabled() {
    return this.openAiExtraction.isEnabled();
  }

  async list(actor: Principal, query: PurchaseOrderListQuery) {
    const scope = purchaseOrderTabScope(actor, query.tab);
    const where: Prisma.PurchaseOrderWhereInput = {
      deletedAt: null,
      AND: [
        scope,
        ...(query.status ? [{ status: query.status }] : []),
        ...(query.search
          ? [{ poNumber: { contains: query.search, mode: 'insensitive' as const } }]
          : []),
      ],
    };
    const select = {
      id: true,
      poNumber: true,
      poDate: true,
      vendorName: true,
      documentTotalPaise: true,
      status: true,
      updatedAt: true,
      createdBy: { select: { id: true, username: true, displayName: true } },
      _count: { select: { lineItems: true } },
    } as const;
    return this.db.client.$transaction(
      async (tx) => {
        const groups: Prisma.PurchaseOrderWhereInput[] =
          query.tab === 'MINE'
            ? [['DRAFT', 'REJECTED'], ['SUBMITTED'], ['APPROVED']].map((statuses) => ({
                AND: [
                  where,
                  {
                    status: { in: statuses as ('DRAFT' | 'REJECTED' | 'SUBMITTED' | 'APPROVED')[] },
                  },
                ],
              }))
            : [where];
        const counts = await Promise.all(
          groups.map((group) => tx.purchaseOrder.count({ where: group })),
        );
        const total = counts.reduce((sum, count) => sum + count, 0);
        let skip = (query.page - 1) * query.perPage;
        let remaining = query.perPage;
        const rows: Prisma.PurchaseOrderGetPayload<{ select: typeof select }>[] = [];
        // Each state group is scoped, ordered, and paginated in SQL. Never sort a page in the UI.
        for (let index = 0; index < groups.length && remaining > 0; index++) {
          const count = counts[index]!;
          if (skip >= count) {
            skip -= count;
            continue;
          }
          const found = await tx.purchaseOrder.findMany({
            where: groups[index],
            select,
            orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
            skip,
            take: remaining,
          });
          rows.push(...found);
          remaining -= found.length;
          skip = 0;
        }
        return {
          total,
          page: query.page,
          perPage: query.perPage,
          items: rows.map((order) => ({
            id: order.id,
            poNumber: order.poNumber ?? '',
            poDate: order.poDate?.toISOString().slice(0, 10) ?? '',
            vendorName: order.vendorName ?? '',
            status: order.status,
            updatedAt: order.updatedAt.toISOString(),
            documentTotal:
              order.documentTotalPaise === null
                ? ''
                : `${order.documentTotalPaise / 100n}.${(order.documentTotalPaise % 100n).toString().padStart(2, '0')}`,
            createdBy: order.createdBy,
            itemCount: order._count.lineItems,
          })),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async get(actor: Principal, id: string) {
    const order = await this.db.client.purchaseOrder.findFirst({
      where: { id, deletedAt: null, ...purchaseOrderReadScope(actor) },
      include: orderInclude,
    });
    if (!order) throw new NotFoundException('Purchase order not found.');
    this.policy.assertReadable(actor, order);
    return serialize(order);
  }

  async getPdf(actor: Principal, id: string) {
    const order = await this.db.client.purchaseOrder.findFirst({
      where: { id, deletedAt: null, ...purchaseOrderReadScope(actor) },
      select: {
        id: true,
        createdById: true,
        status: true,
        originalFile: true,
        actions: { select: { actorId: true, action: true } },
      },
    });
    if (!order) throw new NotFoundException('Purchase order not found.');
    this.policy.assertReadable(actor, order);
    if (!order.originalFile) throw new NotFoundException('This purchase order has no PDF.');
    const stored = storedPdfSchema.parse(order.originalFile);
    return { filename: stored.filename, buffer: await this.storage.getPdf(stored.key) };
  }

  async uploadPdf(actor: Principal, id: string, file: { originalname: string; buffer: Buffer }) {
    if (file.buffer.length < 8 || file.buffer.length > 5 * 1024 * 1024)
      throw new BadRequestException('PDF files must be no larger than 5 MiB.');
    if (file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-')
      throw new BadRequestException('The selected file is not a PDF.');

    const current = await this.db.client.purchaseOrder.findUnique({
      where: { id, deletedAt: null },
      select: { id: true, createdById: true, status: true, originalFile: true },
    });
    if (!current) throw new NotFoundException('Purchase order not found.');
    this.policy.assertEditable(actor, current);
    if (current.originalFile)
      throw new ConflictException('A PDF is already attached to this purchase order.');

    let extraction;
    try {
      extraction = await this.pdfExtraction.extract(file.buffer);
    } catch {
      throw new BadRequestException(
        'The PDF could not be read. Check that it opens correctly and try again.',
      );
    }

    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const filename = basename(file.originalname.replaceAll('\\', '/'))
      .replace(/[\r\n"\\]/g, '_')
      .slice(0, 255);
    const key = `purchase-orders/${id}/original/${sha256}.pdf`;
    const stored = storedPdfSchema.parse({
      bucket: this.storage.bucketName,
      key,
      filename: filename || 'purchase-order.pdf',
      sizeBytes: file.buffer.length,
      contentType: 'application/pdf',
      sha256,
      uploadedAt: new Date().toISOString(),
    });
    await this.storage.putPdf(key, file.buffer, sha256);

    const warnings = [...extraction.warnings];
    if (extraction.fields.poNumber) {
      const duplicate = await this.db.client.purchaseOrder.findFirst({
        where: { poNumber: extraction.fields.poNumber, id: { not: id }, deletedAt: null },
        select: { id: true },
      });
      if (duplicate)
        warnings.push('Another purchase order already uses this PO number. Check for a duplicate.');
    }

    const order = await this.db.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid FOR UPDATE`;
      const locked = await tx.purchaseOrder.findUnique({ where: { id, deletedAt: null } });
      if (!locked) throw new NotFoundException('Purchase order not found.');
      this.policy.assertEditable(actor, locked);
      if (locked.originalFile)
        throw new ConflictException('A PDF is already attached to this purchase order.');
      const next = await tx.purchaseOrder.update({
        where: { id },
        data: {
          originalFile: stored as Prisma.InputJsonValue,
          extractionStatus: extraction.status,
          extractionMethod: extraction.method,
          extractionDiagnostics: {
            parser:
              extraction.method === 'OCR'
                ? 'tesseract-positioned-text-v1'
                : 'pdfjs-positioned-text-v1',
            preview: {
              status: extraction.status,
              method: extraction.method,
              fields: extraction.fields,
              warnings,
              pageCount: extraction.pageCount,
              textCharacterCount: extraction.textCharacterCount,
            },
          },
          version: { increment: 1 },
        },
      });
      await tx.purchaseOrderAction.create({
        data: {
          purchaseOrderId: id,
          actorId: actor.id,
          action: 'UPDATED',
          fromStatus: locked.status,
          toStatus: locked.status,
          poVersion: next.version,
        },
      });
      return tx.purchaseOrder.findUniqueOrThrow({ where: { id }, include: orderInclude });
    });

    this.logger.info(
      { actorId: actor.id, purchaseOrderId: id, extractionStatus: extraction.status },
      'Purchase order PDF uploaded and parsed',
    );
    return {
      purchaseOrder: serialize(order),
      extraction: { ...extraction, warnings },
    };
  }

  async fixExtractionWithOpenAi(
    actor: Principal,
    id: string,
    file?: { originalname: string; buffer: Buffer },
  ) {
    if (!this.openAiExtraction.isEnabled())
      throw new ServiceUnavailableException('OpenAI PDF fallback is not configured.');

    const current = await this.db.client.purchaseOrder.findUnique({
      where: { id, deletedAt: null },
      select: { id: true, createdById: true, status: true, originalFile: true },
    });
    if (!current) throw new NotFoundException('Purchase order not found.');
    this.policy.assertEditable(actor, current);

    const existingFile = current.originalFile ? storedPdfSchema.parse(current.originalFile) : null;
    if (!file && !existingFile) throw new BadRequestException('Choose the PDF to fix.');
    const buffer = file?.buffer ?? (await this.storage.getPdf(existingFile!.key));
    const filename = file?.originalname ?? existingFile!.filename;
    if (buffer.length < 8 || buffer.length > 5 * 1024 * 1024)
      throw new BadRequestException('PDF files must be no larger than 5 MiB.');
    if (buffer.subarray(0, 5).toString('ascii') !== '%PDF-')
      throw new BadRequestException('The selected file is not a PDF.');

    const sha256 = createHash('sha256').update(buffer).digest('hex');
    if (existingFile && existingFile.sha256 !== sha256)
      throw new ConflictException(
        'The attached PDF changed. Reload the purchase order and try again.',
      );

    const fields = await this.openAiExtraction.extract(buffer, filename);
    const warnings = ['OpenAI suggested these fields. Review them against the PDF before saving.'];
    if (fields.poNumber) {
      const duplicate = await this.db.client.purchaseOrder.findFirst({
        where: { poNumber: fields.poNumber, id: { not: id }, deletedAt: null },
        select: { id: true },
      });
      if (duplicate)
        warnings.push('Another purchase order already uses this PO number. Check for a duplicate.');
    }
    if (!fields.poNumber) warnings.push('PO number was not found.');
    if (!fields.poDate) warnings.push('PO date was not found.');
    if (!fields.vendorName) warnings.push('Vendor was not found.');
    if (!fields.documentTotal) warnings.push('Document total was not found.');
    if (!fields.items.length) warnings.push('No line items were found.');

    const safeFilename = basename(filename.replaceAll('\\', '/'))
      .replace(/[\r\n"\\]/g, '_')
      .slice(0, 255);
    const key = `purchase-orders/${id}/original/${sha256}.pdf`;
    const stored =
      existingFile ??
      storedPdfSchema.parse({
        bucket: this.storage.bucketName,
        key,
        filename: safeFilename || 'purchase-order.pdf',
        sizeBytes: buffer.length,
        contentType: 'application/pdf',
        sha256,
        uploadedAt: new Date().toISOString(),
      });
    if (!existingFile) await this.storage.putPdf(key, buffer, sha256);

    const status =
      fields.poNumber ||
      fields.poDate ||
      fields.vendorName ||
      fields.documentTotal ||
      fields.items.length
        ? 'EXTRACTED'
        : 'UNREADABLE';
    const preview = {
      status,
      method: 'OPENAI' as const,
      fields,
      warnings,
      pageCount: 0,
      textCharacterCount: 0,
    };

    const order = await this.db.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid FOR UPDATE`;
      const locked = await tx.purchaseOrder.findUnique({ where: { id, deletedAt: null } });
      if (!locked) throw new NotFoundException('Purchase order not found.');
      this.policy.assertEditable(actor, locked);
      const lockedFile = locked.originalFile ? storedPdfSchema.parse(locked.originalFile) : null;
      if (lockedFile && lockedFile.sha256 !== sha256)
        throw new ConflictException(
          'The attached PDF changed. Reload the purchase order and try again.',
        );
      const next = await tx.purchaseOrder.update({
        where: { id },
        data: {
          ...(lockedFile ? {} : { originalFile: stored as Prisma.InputJsonValue }),
          extractionStatus: status,
          extractionMethod: 'OPENAI',
          extractionDiagnostics: { parser: 'openai-responses-v1', preview },
          version: { increment: 1 },
        },
      });
      await tx.purchaseOrderAction.create({
        data: {
          purchaseOrderId: id,
          actorId: actor.id,
          action: 'UPDATED',
          fromStatus: locked.status,
          toStatus: locked.status,
          poVersion: next.version,
        },
      });
      return tx.purchaseOrder.findUniqueOrThrow({ where: { id }, include: orderInclude });
    });

    this.logger.info(
      { actorId: actor.id, purchaseOrderId: id, extractionStatus: status },
      'Purchase order PDF fallback extraction completed',
    );
    return { purchaseOrder: serialize(order), extraction: preview };
  }

  async createDraft(actor: Principal) {
    const order = await this.db.client.$transaction(async (tx) => {
      const created = await tx.purchaseOrder.create({ data: { createdById: actor.id } });
      await tx.purchaseOrderAction.create({
        data: {
          purchaseOrderId: created.id,
          actorId: actor.id,
          action: 'CREATED',
          fromStatus: null,
          toStatus: 'DRAFT',
          poVersion: 1,
        },
      });
      return tx.purchaseOrder.findUniqueOrThrow({
        where: { id: created.id },
        include: orderInclude,
      });
    });
    this.logger.info(
      { actorId: actor.id, purchaseOrderId: order.id },
      'Purchase order draft created',
    );
    return serialize(order);
  }

  async updateDraft(actor: Principal, id: string, input: PoDraftInput) {
    const order = await this.db.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid FOR UPDATE`;
      const current = await tx.purchaseOrder.findUnique({
        where: { id, deletedAt: null },
        include: orderInclude,
      });
      if (!current) throw new NotFoundException('Purchase order not found.');
      this.policy.assertEditable(actor, current);
      const number = input.poNumber ? input.poNumber.toUpperCase() : null;
      if (
        number &&
        (await tx.purchaseOrder.findFirst({
          where: { poNumber: number, id: { not: id }, deletedAt: null },
          select: { id: true },
        }))
      )
        throw new ConflictException('Another purchase order already uses this PO number.');
      const totalPaise = amountToPaise(input.documentTotal, 'documentTotal');
      const mapped = mapDraftItems(input, false);
      const next = await tx.purchaseOrder.update({
        where: { id },
        data: {
          poNumber: number,
          poDate: input.poDate ? new Date(`${input.poDate}T00:00:00.000Z`) : null,
          vendorName: input.vendorName || null,
          documentTotalPaise: totalPaise,
          version: { increment: 1 },
        },
      });
      await tx.purchaseOrderLineItem.deleteMany({ where: { purchaseOrderId: id } });
      if (mapped.items.length)
        await tx.purchaseOrderLineItem.createMany({
          data: mapped.items.map((item) => ({ ...item, purchaseOrderId: id })),
        });
      await tx.purchaseOrderAction.create({
        data: {
          purchaseOrderId: id,
          actorId: actor.id,
          action: 'UPDATED',
          fromStatus: current.status,
          toStatus: current.status,
          poVersion: next.version,
        },
      });
      return tx.purchaseOrder.findUniqueOrThrow({ where: { id }, include: orderInclude });
    });
    this.logger.info(
      { actorId: actor.id, purchaseOrderId: order.id, version: order.version },
      'Purchase order draft updated',
    );
    return serialize(order);
  }

  async deleteDraft(actor: Principal, id: string) {
    await this.db.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid FOR UPDATE`;
      const current = await tx.purchaseOrder.findUnique({
        where: { id, deletedAt: null },
        select: { id: true, createdById: true, status: true },
      });
      if (!current) throw new NotFoundException('Purchase order not found.');
      this.policy.assertEditable(actor, current);
      if (current.status !== 'DRAFT')
        throw new ConflictException('Only draft purchase orders can be deleted.');

      const updated = await tx.purchaseOrder.update({
        where: { id },
        data: { deletedAt: new Date(), version: { increment: 1 } },
      });
      await tx.purchaseOrderAction.create({
        data: {
          purchaseOrderId: id,
          actorId: actor.id,
          action: 'DELETED',
          fromStatus: 'DRAFT',
          toStatus: 'DRAFT',
          poVersion: updated.version,
          remark: 'Draft removed from the creator workspace.',
        },
      });
    });
    this.logger.info(
      { actorId: actor.id, purchaseOrderId: id },
      'Purchase order draft deleted',
    );
    return { id, deleted: true };
  }

  async submit(actor: Principal, id: string) {
    const order = await this.db.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid FOR UPDATE`;
      const current = await tx.purchaseOrder.findUnique({
        where: { id, deletedAt: null },
        include: orderInclude,
      });
      if (!current) throw new NotFoundException('Purchase order not found.');
      this.policy.assertSubmittable(actor, current);
      const input: PoDraftInput = {
        poNumber: current.poNumber ?? '',
        poDate: current.poDate?.toISOString().slice(0, 10) ?? '',
        vendorName: current.vendorName ?? '',
        documentTotal:
          current.documentTotalPaise === null
            ? ''
            : (Number(current.documentTotalPaise) / 100).toFixed(2),
        items: current.lineItems.map((item) => ({
          sku: item.sku ?? '',
          description: item.description ?? '',
          quantity: item.quantity?.toString() ?? '',
          unitPrice:
            item.unitPricePaise === null ? '' : (Number(item.unitPricePaise) / 100).toFixed(2),
        })),
      };
      const valid = validateSubmission(input);
      const nextVersion = current.version + 1;
      const updated = await tx.purchaseOrder.update({
        where: { id },
        data: { status: 'SUBMITTED', version: nextVersion },
      });
      const latest = await tx.purchaseOrderRevision.findFirst({
        where: { purchaseOrderId: id },
        orderBy: { number: 'desc' },
      });
      const snapshot = {
        poNumber: valid.poNumber,
        poDate: input.poDate,
        vendorName: input.vendorName,
        documentTotalPaise: valid.documentTotal.toString(),
        currency: 'INR',
        extractionMethod: current.extractionMethod,
        items: valid.items.map((item) => ({
          position: item.position,
          sku: item.sku,
          description: item.description,
          quantity: item.quantity,
          unitPricePaise: item.unitPricePaise?.toString(),
          lineTotalPaise: item.lineTotalPaise?.toString(),
        })),
      };
      const revision = await tx.purchaseOrderRevision.create({
        data: {
          purchaseOrderId: id,
          number: (latest?.number ?? 0) + 1,
          poVersion: nextVersion,
          snapshot,
        },
      });
      await tx.purchaseOrderAction.create({
        data: {
          purchaseOrderId: id,
          actorId: actor.id,
          action: 'SUBMITTED',
          fromStatus: current.status,
          toStatus: 'SUBMITTED',
          poVersion: updated.version,
          revisionId: revision.id,
        },
      });
      return tx.purchaseOrder.findUniqueOrThrow({ where: { id }, include: orderInclude });
    });
    this.logger.info(
      { actorId: actor.id, purchaseOrderId: order.id, version: order.version },
      'Purchase order submitted',
    );
    return serialize(order);
  }

  async approve(actor: Principal, id: string) {
    const order = await this.db.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid FOR UPDATE`;
      const current = await tx.purchaseOrder.findUnique({
        where: { id, deletedAt: null },
        include: orderInclude,
      });
      if (!current) throw new NotFoundException('Purchase order not found.');
      this.policy.assertDecidable(actor, current);
      const revision = await tx.purchaseOrderRevision.findFirst({
        where: { purchaseOrderId: id },
        orderBy: { number: 'desc' },
      });
      if (!revision)
        throw new ConflictException('This purchase order has no submission to approve.');
      const updated = await tx.purchaseOrder.update({
        where: { id },
        data: { status: 'APPROVED', version: { increment: 1 } },
      });
      await tx.purchaseOrderAction.create({
        data: {
          purchaseOrderId: id,
          actorId: actor.id,
          action: 'APPROVED',
          fromStatus: 'SUBMITTED',
          toStatus: 'APPROVED',
          poVersion: updated.version,
          revisionId: revision.id,
        },
      });
      return tx.purchaseOrder.findUniqueOrThrow({ where: { id }, include: orderInclude });
    });
    this.logger.info(
      { actorId: actor.id, purchaseOrderId: order.id, version: order.version },
      'Purchase order approved',
    );
    return serialize(order);
  }

  async reject(actor: Principal, id: string, reason: string) {
    const normalizedReason = reason.trim();
    if (!normalizedReason || normalizedReason.length > 2000)
      throw new BadRequestException('A rejection reason of 1 to 2,000 characters is required.');
    const order = await this.db.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid FOR UPDATE`;
      const current = await tx.purchaseOrder.findUnique({
        where: { id, deletedAt: null },
        include: orderInclude,
      });
      if (!current) throw new NotFoundException('Purchase order not found.');
      this.policy.assertDecidable(actor, current);
      const revision = await tx.purchaseOrderRevision.findFirst({
        where: { purchaseOrderId: id },
        orderBy: { number: 'desc' },
      });
      if (!revision)
        throw new ConflictException('This purchase order has no submission to reject.');
      const updated = await tx.purchaseOrder.update({
        where: { id },
        data: { status: 'REJECTED', version: { increment: 1 } },
      });
      await tx.purchaseOrderAction.create({
        data: {
          purchaseOrderId: id,
          actorId: actor.id,
          action: 'REJECTED',
          fromStatus: 'SUBMITTED',
          toStatus: 'REJECTED',
          poVersion: updated.version,
          revisionId: revision.id,
          remark: normalizedReason,
        },
      });
      return tx.purchaseOrder.findUniqueOrThrow({ where: { id }, include: orderInclude });
    });
    this.logger.info(
      { actorId: actor.id, purchaseOrderId: order.id, version: order.version },
      'Purchase order rejected',
    );
    return serialize(order);
  }
}
