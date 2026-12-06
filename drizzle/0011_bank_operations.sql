CREATE TABLE "bank_operations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" text DEFAULT 'sber' NOT NULL,
	"operation_id" text NOT NULL,
	"external_uuid" text,
	"account" text NOT NULL,
	"direction" text NOT NULL,
	"amount" numeric(15, 2) NOT NULL,
	"currency" text DEFAULT 'RUB' NOT NULL,
	"operation_date" date NOT NULL,
	"operation_at" timestamp,
	"document_number" text,
	"document_date" date,
	"counterparty_name" text,
	"counterparty_inn" text,
	"counterparty_account" text,
	"purpose" text,
	"payload_hash" text NOT NULL,
	"matched_invoice_id" uuid,
	"match_status" text DEFAULT 'unmatched' NOT NULL,
	"match_note" text,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_operations_direction_check" CHECK ("bank_operations"."direction" IN ('in', 'out')),
	CONSTRAINT "bank_operations_match_check" CHECK ("bank_operations"."match_status" IN ('unmatched', 'suggested', 'confirmed', 'ignored')),
	CONSTRAINT "bank_operations_amount_positive" CHECK ("bank_operations"."amount" > 0)
);
--> statement-breakpoint
ALTER TABLE "bank_operations" ADD CONSTRAINT "bank_operations_matched_invoice_id_invoices_id_fk" FOREIGN KEY ("matched_invoice_id") REFERENCES "public"."invoices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_bank_operations_source_op" ON "bank_operations" USING btree ("source","operation_id");--> statement-breakpoint
CREATE INDEX "idx_bank_operations_date" ON "bank_operations" USING btree ("operation_date");--> statement-breakpoint
CREATE INDEX "idx_bank_operations_invoice" ON "bank_operations" USING btree ("matched_invoice_id");