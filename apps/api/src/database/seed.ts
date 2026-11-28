import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcrypt';
import { Pool } from 'pg';
import { validateEnvironment } from '../config/environment.js';
import { PrismaClient, type Prisma } from '../generated/prisma/client.js';
import { storedPdfSchema } from '../storage/stored-pdf.schema.js';
import { seedPurchaseOrders, seedUsers, type SeedPurchaseOrder } from './seed-data.js';

// This entry point is invoked only by db:seed, never by API startup or migrations.
async function seed() {
  const config = validateEnvironment(process.env);
  const hostname = new URL(config.DATABASE_URL).hostname;
  if (config.NODE_ENV === 'production' || !['localhost', '127.0.0.1', '[::1]'].includes(hostname)) {
    throw new Error('This demo seed command is restricted to a local development database');
  }
  const password = process.env.SEED_PASSWORD;
  if (!password || password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) {
    throw new Error(
      'Set SEED_PASSWORD in the local environment: at least 12 characters and at most 72 UTF-8 bytes',
    );
  }

  const pool = new Pool({
    connectionString: config.DATABASE_URL,
    max: 2,
    connectionTimeoutMillis: 5000,
  });
  const prisma = new PrismaClient({
    adapter: new PrismaPg(pool, { disposeExternalPool: false }),
    errorFormat: 'minimal',
  });
  const storage = new S3Client({
    endpoint: config.S3_ENDPOINT,
    region: config.S3_REGION,
    forcePathStyle: config.S3_FORCE_PATH_STYLE,
    maxAttempts: 2,
    credentials: {
      accessKeyId: config.S3_ACCESS_KEY_ID,
      secretAccessKey: config.S3_SECRET_ACCESS_KEY,
    },
  });

  let createdUsers = 0;
  let createdPurchaseOrders = 0;
  try {
    for (const user of seedUsers) {
      const existing = await prisma.user.findFirst({
        where: { OR: [{ id: user.id }, { username: user.username }] },
      });
      if (existing) {
        if (existing.id !== user.id)
          throw new Error(`Seed username is already in use: ${user.username}`);
        continue; // Preserve password, roles, and other edits on repeat runs.
      }
      await prisma.user.create({
        data: { ...user, passwordHash: await bcrypt.hash(password, 12) },
      });
      createdUsers++;
    }

    for (const fixture of seedPurchaseOrders) {
      const existing = await prisma.purchaseOrder.findFirst({
        where: { OR: [{ id: fixture.id }, { poNumber: fixture.poNumber }] },
        select: { id: true },
      });
      if (existing) {
        if (existing.id !== fixture.id)
          throw new Error(`Seed PO number is already in use: ${fixture.poNumber}`);
        continue; // Preserve live edits, decisions, and append-only history.
      }

      const creatorId = seedUsers.find((user) => user.username === fixture.creatorUsername)!.id;
      const approverId = seedUsers.find((user) => user.username === 'approver1')!.id;
      const bytes = await readFile(
        fileURLToPath(new URL(`../../../../samples/${fixture.sampleFile}`, import.meta.url)),
      );
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const key = `demo-seed/v1/${fixture.id}/${sha256}.pdf`;
      const originalFile = storedPdfSchema.parse({
        bucket: config.S3_BUCKET,
        key,
        filename: fixture.sampleFile,
        sizeBytes: bytes.length,
        contentType: 'application/pdf',
        sha256,
        uploadedAt: new Date().toISOString(),
      });
      await storage.send(
        new PutObjectCommand({
          Bucket: config.S3_BUCKET,
          Key: key,
          Body: bytes,
          ContentType: 'application/pdf',
          Metadata: { 'seed-fixture': fixture.id, sha256 },
        }),
        { abortSignal: AbortSignal.timeout(10_000) },
      );

      // Storage precedes SQL. If SQL fails, rerunning reuses the same object key.
      // Do not delete an object after an uncertain commit: it may be referenced.
      const created = await prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(220818)`;
          if (
            await tx.purchaseOrder.findUnique({ where: { id: fixture.id }, select: { id: true } })
          )
            return false;
          let po = await tx.purchaseOrder.create({
            data: {
              id: fixture.id,
              poNumber: fixture.poNumber,
              poDate: new Date(`${fixture.poDate}T00:00:00.000Z`),
              vendorName: fixture.vendorName,
              documentTotalPaise: BigInt(
                fixture.printedTotalPaise ??
                  fixture.lineItems.reduce(
                    (sum, item) => sum + item.quantity * item.unitPricePaise,
                    0,
                  ),
              ),
              createdById: creatorId,
              extractionMethod: 'MANUAL',
              extractionStatus: 'EXTRACTED',
              extractionDiagnostics: {
                source: 'assessment-seed',
                synthetic: true,
                attachmentMatchesFields: false,
                note: 'Manually populated fixture; the supplied sample PDF is attached only to demonstrate file storage.',
              },
              originalFile,
              lineItems: {
                create: fixture.lineItems.map((item, index) => ({
                  sku: item.sku,
                  description: item.description,
                  position: index + 1,
                  quantity: item.quantity,
                  unitPricePaise: BigInt(item.unitPricePaise),
                  lineTotalPaise: BigInt(item.quantity * item.unitPricePaise),
                })),
              },
            },
          });
          await tx.purchaseOrderAction.create({
            data: {
              purchaseOrderId: po.id,
              actorId: creatorId,
              action: 'CREATED',
              fromStatus: null,
              toStatus: 'DRAFT',
              poVersion: po.version,
              remark: 'Created as synthetic assessment demo data',
            },
          });
          if (fixture.status === 'DRAFT') return true;

          po = await tx.purchaseOrder.update({
            where: { id: po.id, status: 'DRAFT', version: po.version },
            data: { status: 'SUBMITTED', version: { increment: 1 } },
          });
          const revision = await tx.purchaseOrderRevision.create({
            data: {
              purchaseOrderId: po.id,
              number: 1,
              poVersion: po.version,
              snapshot: await snapshot(tx, po.id),
            },
          });
          await tx.purchaseOrderAction.create({
            data: {
              purchaseOrderId: po.id,
              actorId: creatorId,
              action: 'SUBMITTED',
              fromStatus: 'DRAFT',
              toStatus: 'SUBMITTED',
              poVersion: po.version,
              revisionId: revision.id,
            },
          });
          if (fixture.status === 'SUBMITTED') return true;

          const decision = fixture.status === 'APPROVED' ? 'APPROVED' : 'REJECTED';
          po = await tx.purchaseOrder.update({
            where: { id: po.id, status: 'SUBMITTED', version: po.version },
            data: { status: decision, version: { increment: 1 } },
          });
          await tx.purchaseOrderAction.create({
            data: {
              purchaseOrderId: po.id,
              actorId: approverId,
              action: decision,
              fromStatus: 'SUBMITTED',
              toStatus: decision,
              poVersion: po.version,
              revisionId: revision.id,
              remark:
                decision === 'REJECTED'
                  ? requiredRejectionReason(fixture)
                  : 'Approved by a different user in assessment demo data',
            },
          });
          return true;
        },
        { timeout: 15_000 },
      );
      if (created) createdPurchaseOrders++;
    }
    console.log(
      `Demo seed complete: ${createdUsers} users and ${createdPurchaseOrders} purchase orders created. Existing records were preserved.`,
    );
    console.log(
      'New accounts use SEED_PASSWORD from the local environment. Sign in at /login; admin1 can manage Users.',
    );
  } finally {
    storage.destroy();
    try {
      await prisma.$disconnect();
    } finally {
      await pool.end();
    }
  }
}

function requiredRejectionReason(fixture: SeedPurchaseOrder): string {
  if (!fixture.rejectionReason?.trim()) throw new Error('Rejected seed fixtures require a reason');
  return fixture.rejectionReason;
}

async function snapshot(tx: Prisma.TransactionClient, id: string): Promise<Prisma.InputJsonObject> {
  const po = await tx.purchaseOrder.findUniqueOrThrow({
    where: { id },
    include: { lineItems: { orderBy: { position: 'asc' } } },
  });
  return {
    poNumber: po.poNumber,
    poDate: po.poDate?.toISOString().slice(0, 10) ?? null,
    vendorName: po.vendorName,
    documentTotalPaise: po.documentTotalPaise?.toString() ?? null,
    currency: po.currency,
    version: po.version,
    createdById: po.createdById,
    originalFile: po.originalFile === null ? null : storedPdfSchema.parse(po.originalFile),
    extractionMethod: po.extractionMethod,
    lineItems: po.lineItems.map((item) => ({
      position: item.position,
      sku: item.sku,
      description: item.description,
      quantity: item.quantity?.toString() ?? null,
      unitPricePaise: item.unitPricePaise?.toString() ?? null,
      lineTotalPaise: item.lineTotalPaise?.toString() ?? null,
    })),
  };
}

void seed().catch((error: unknown) => {
  // Avoid printing driver errors, connection URLs, credentials, or stack traces.
  console.error(
    'Demo seed failed. Check the environment, local services, and seed-data fixtures. No schema changes were attempted. Completed records are retained; rerunning preserves them.',
  );
  if (error instanceof Error && !('code' in error) && error.name === 'Error') {
    // Only explicitly authored configuration/collision messages are safe here.
    const safePrefixes = [
      'This demo seed',
      'Set SEED_PASSWORD',
      'Seed username',
      'Seed PO number',
      'Rejected seed',
    ];
    if (safePrefixes.some((prefix) => error.message.startsWith(prefix)))
      console.error(error.message);
  }
  process.exitCode = 1;
});
