-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('CREATOR', 'APPROVER', 'ADMIN');

-- CreateEnum
CREATE TYPE "PoStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "PoAction" AS ENUM ('CREATED', 'UPDATED', 'SUBMITTED', 'APPROVED', 'REJECTED', 'RESUBMITTED');

-- CreateEnum
CREATE TYPE "ExtractionMethod" AS ENUM ('TEXT_LAYER', 'MANUAL', 'OCR');

-- CreateEnum
CREATE TYPE "ExtractionStatus" AS ENUM ('PENDING', 'EXTRACTED', 'UNREADABLE', 'FAILED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "username" VARCHAR(80) NOT NULL,
    "display_name" VARCHAR(120) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "roles" "Role"[] DEFAULT ARRAY[]::"Role"[],

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "refresh_token_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_orders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "po_number" VARCHAR(100),
    "po_number_normalized" VARCHAR(100),
    "po_date" DATE,
    "vendor_name" VARCHAR(255),
    "document_total_paise" BIGINT,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "status" "PoStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by_id" UUID NOT NULL,
    "original_file_bucket" VARCHAR(63),
    "original_file_key" VARCHAR(1024),
    "original_filename" VARCHAR(255),
    "original_file_size_bytes" INTEGER,
    "original_file_content_type" VARCHAR(100),
    "original_file_sha256" CHAR(64),
    "original_file_uploaded_at" TIMESTAMPTZ(3),
    "extraction_status" "ExtractionStatus" NOT NULL DEFAULT 'PENDING',
    "extraction_diagnostics" JSONB,
    "extraction_method" "ExtractionMethod" NOT NULL DEFAULT 'MANUAL',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_order_line_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "purchase_order_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "sku" VARCHAR(100),
    "description" TEXT,
    "quantity" DECIMAL(18,4),
    "unit_price_paise" BIGINT,
    "line_total_paise" BIGINT,

    CONSTRAINT "purchase_order_line_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_order_revisions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "purchase_order_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "po_version" INTEGER NOT NULL,
    "schema_version" INTEGER NOT NULL DEFAULT 1,
    "snapshot" JSONB NOT NULL,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_order_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_order_actions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "purchase_order_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "action" "PoAction" NOT NULL,
    "from_status" "PoStatus",
    "to_status" "PoStatus" NOT NULL,
    "po_version" INTEGER NOT NULL,
    "revision_id" UUID,
    "remark" TEXT,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_order_actions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "auth_sessions_refresh_token_hash_key" ON "auth_sessions"("refresh_token_hash");

-- CreateIndex
CREATE INDEX "auth_sessions_user_id_revoked_at_idx" ON "auth_sessions"("user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "auth_sessions_expires_at_idx" ON "auth_sessions"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_orders_po_number_normalized_key" ON "purchase_orders"("po_number_normalized");

-- CreateIndex
CREATE INDEX "purchase_orders_original_file_sha256_idx" ON "purchase_orders"("original_file_sha256");

-- CreateIndex
CREATE INDEX "purchase_orders_created_by_id_updated_at_idx" ON "purchase_orders"("created_by_id", "updated_at");

-- CreateIndex
CREATE INDEX "purchase_orders_status_updated_at_idx" ON "purchase_orders"("status", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_orders_original_file_bucket_original_file_key_key" ON "purchase_orders"("original_file_bucket", "original_file_key");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_order_line_items_purchase_order_id_position_key" ON "purchase_order_line_items"("purchase_order_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_order_revisions_purchase_order_id_number_key" ON "purchase_order_revisions"("purchase_order_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_order_revisions_purchase_order_id_po_version_key" ON "purchase_order_revisions"("purchase_order_id", "po_version");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_order_revisions_id_purchase_order_id_key" ON "purchase_order_revisions"("id", "purchase_order_id");

-- CreateIndex
CREATE INDEX "purchase_order_actions_actor_id_occurred_at_idx" ON "purchase_order_actions"("actor_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_order_actions_purchase_order_id_po_version_key" ON "purchase_order_actions"("purchase_order_id", "po_version");

-- AddForeignKey
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "purchase_order_line_items" ADD CONSTRAINT "purchase_order_line_items_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "purchase_order_revisions" ADD CONSTRAINT "purchase_order_revisions_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "purchase_order_actions" ADD CONSTRAINT "purchase_order_actions_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_orders"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "purchase_order_actions" ADD CONSTRAINT "purchase_order_actions_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "purchase_order_actions" ADD CONSTRAINT "purchase_order_actions_revision_id_purchase_order_id_fkey" FOREIGN KEY ("revision_id", "purchase_order_id") REFERENCES "purchase_order_revisions"("id", "purchase_order_id") ON DELETE RESTRICT ON UPDATE RESTRICT;
