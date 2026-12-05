CREATE TABLE `review_bank_lines` (
	`owner_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`generation` text NOT NULL,
	`line_id` text NOT NULL,
	`ordinal` integer NOT NULL,
	`date` text NOT NULL,
	`description` text NOT NULL,
	`reference` text NOT NULL,
	`money_out_sen` integer NOT NULL,
	`money_in_sen` integer NOT NULL,
	`balance_sen` integer NOT NULL,
	`party_key` text,
	`category` text DEFAULT 'Other' NOT NULL,
	`proof_state` text DEFAULT 'provisional' NOT NULL,
	`proof_reasons` text DEFAULT '[]' NOT NULL,
	`review_category` text,
	`link_mode` text DEFAULT 'auto' NOT NULL,
	`note` text,
	PRIMARY KEY(`owner_id`, `company_id`, `period`, `generation`, `line_id`),
	FOREIGN KEY (`owner_id`,`company_id`,`period`,`generation`) REFERENCES `review_statement_generations`(`owner_id`,`company_id`,`period`,`generation`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "review_lines_valid_ordinal" CHECK(typeof("review_bank_lines"."ordinal") = 'integer' AND "review_bank_lines"."ordinal" >= 0),
	CONSTRAINT "review_lines_valid_amounts" CHECK(
    typeof("review_bank_lines"."money_out_sen") = 'integer' AND "review_bank_lines"."money_out_sen" >= 0 AND typeof("review_bank_lines"."money_in_sen") = 'integer' AND "review_bank_lines"."money_in_sen" >= 0
    AND (("review_bank_lines"."money_out_sen" > 0 AND "review_bank_lines"."money_in_sen" = 0) OR ("review_bank_lines"."money_in_sen" > 0 AND "review_bank_lines"."money_out_sen" = 0))
    AND typeof("review_bank_lines"."balance_sen") = 'integer'
  ),
	CONSTRAINT "review_lines_valid_category" CHECK("review_bank_lines"."category" IN ('Sales', 'Purchases', 'Rent', 'Utilities', 'Wages', 'EPF and SOCSO', 'Transport', 'Repairs and maintenance', 'Professional fees', 'Bank charges', 'Platform fees', 'Petty cash', 'Drawings (personal)', 'Other')),
	CONSTRAINT "review_lines_valid_proof_state" CHECK("review_bank_lines"."proof_state" IN ('matched', 'partly_matched', 'missing_proof', 'no_proof_expected', 'provisional')),
	CONSTRAINT "review_lines_valid_queue_category" CHECK("review_bank_lines"."review_category" IN ('missing_proof', 'flagged', 'payment_purpose')),
	CONSTRAINT "review_lines_valid_link_mode" CHECK("review_bank_lines"."link_mode" IN ('auto', 'manual'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `review_lines_source_order` ON `review_bank_lines` (`owner_id`,`company_id`,`period`,`generation`,`ordinal`);--> statement-breakpoint
CREATE INDEX `review_lines_queue_order` ON `review_bank_lines` (`owner_id`,`company_id`,`period`,`generation`,`review_category`,`date`,`ordinal`);--> statement-breakpoint
CREATE TABLE `review_check_jobs` (
	`owner_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`job_id` text NOT NULL,
	`kind` text NOT NULL,
	`input_revision` integer NOT NULL,
	`input_generation` text,
	`file_version_id` text,
	`status` text DEFAULT 'queued' NOT NULL,
	`attempt` integer DEFAULT 0 NOT NULL,
	`lease_token` text,
	`lease_expires_at` text,
	`last_error` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`owner_id`, `company_id`, `period`, `job_id`),
	FOREIGN KEY (`owner_id`,`company_id`,`period`) REFERENCES `review_months`(`owner_id`,`company_id`,`period`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`owner_id`,`company_id`,`period`,`input_generation`) REFERENCES `review_statement_generations`(`owner_id`,`company_id`,`period`,`generation`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`owner_id`,`company_id`,`period`,`file_version_id`) REFERENCES `review_file_versions`(`owner_id`,`company_id`,`period`,`file_version_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "review_jobs_valid_kind" CHECK("review_check_jobs"."kind" IN ('parse', 'extract', 'recompute')),
	CONSTRAINT "review_jobs_valid_status" CHECK("review_check_jobs"."status" IN ('queued', 'running', 'completed', 'failed')),
	CONSTRAINT "review_jobs_valid_revision" CHECK(typeof("review_check_jobs"."input_revision") = 'integer' AND "review_check_jobs"."input_revision" >= 0),
	CONSTRAINT "review_jobs_valid_attempt" CHECK(typeof("review_check_jobs"."attempt") = 'integer' AND "review_check_jobs"."attempt" >= 0),
	CONSTRAINT "review_jobs_valid_input" CHECK(
    ("review_check_jobs"."kind" IN ('parse', 'extract') AND "review_check_jobs"."file_version_id" IS NOT NULL)
    OR ("review_check_jobs"."kind" = 'recompute' AND "review_check_jobs"."file_version_id" IS NULL AND "review_check_jobs"."input_generation" IS NOT NULL)
  ),
	CONSTRAINT "review_jobs_valid_lease" CHECK(
    ("review_check_jobs"."status" = 'running' AND "review_check_jobs"."lease_token" IS NOT NULL AND "review_check_jobs"."lease_expires_at" IS NOT NULL)
    OR ("review_check_jobs"."status" <> 'running' AND "review_check_jobs"."lease_token" IS NULL AND "review_check_jobs"."lease_expires_at" IS NULL)
  )
);
--> statement-breakpoint
CREATE UNIQUE INDEX `review_jobs_file_input` ON `review_check_jobs` (`owner_id`,`company_id`,`period`,`kind`,`file_version_id`,`input_revision`) WHERE "review_check_jobs"."file_version_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `review_jobs_generation_input` ON `review_check_jobs` (`owner_id`,`company_id`,`period`,`kind`,`input_generation`,`input_revision`) WHERE "review_check_jobs"."file_version_id" IS NULL;--> statement-breakpoint
CREATE INDEX `review_jobs_claimable` ON `review_check_jobs` (`owner_id`,`company_id`,`period`,`status`,`lease_expires_at`,`created_at`);--> statement-breakpoint
CREATE TABLE `review_client_responses` (
	`owner_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`generation` text NOT NULL,
	`line_id` text NOT NULL,
	`response_id` text NOT NULL,
	`response` text NOT NULL,
	`recorded_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`owner_id`, `company_id`, `period`, `generation`, `line_id`, `response_id`),
	FOREIGN KEY (`owner_id`,`company_id`,`period`,`generation`,`line_id`) REFERENCES `review_bank_lines`(`owner_id`,`company_id`,`period`,`generation`,`line_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `review_decisions` (
	`owner_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`generation` text NOT NULL,
	`line_id` text NOT NULL,
	`decision_id` text NOT NULL,
	`action` text NOT NULL,
	`verification_reference` text,
	`note` text,
	`assumption` text,
	`category` text NOT NULL,
	`actor` text NOT NULL,
	`decided_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`basis_fingerprint` text NOT NULL,
	`input_basis` text NOT NULL,
	`superseded_at` text,
	PRIMARY KEY(`owner_id`, `company_id`, `period`, `generation`, `line_id`, `decision_id`),
	FOREIGN KEY (`owner_id`,`company_id`,`period`,`generation`,`line_id`) REFERENCES `review_bank_lines`(`owner_id`,`company_id`,`period`,`generation`,`line_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "review_decisions_valid_action" CHECK("review_decisions"."action" IN ('resolve', 'dismiss', 'assume')),
	CONSTRAINT "review_decisions_valid_category" CHECK("review_decisions"."category" IN ('Sales', 'Purchases', 'Rent', 'Utilities', 'Wages', 'EPF and SOCSO', 'Transport', 'Repairs and maintenance', 'Professional fees', 'Bank charges', 'Platform fees', 'Petty cash', 'Drawings (personal)', 'Other')),
	CONSTRAINT "review_decisions_recorded_reason" CHECK(
    length(trim(coalesce("review_decisions"."note", ''))) > 0
    OR ("review_decisions"."action" = 'resolve' AND length(trim(coalesce("review_decisions"."verification_reference", ''))) > 0)
  )
);
--> statement-breakpoint
CREATE UNIQUE INDEX `review_decisions_active` ON `review_decisions` (`owner_id`,`company_id`,`period`,`generation`,`line_id`) WHERE "review_decisions"."superseded_at" IS NULL;--> statement-breakpoint
CREATE TABLE `review_draft_items` (
	`owner_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`generation` text NOT NULL,
	`line_id` text NOT NULL,
	`ordinal` integer NOT NULL,
	`question` text NOT NULL,
	`date` text NOT NULL,
	`amount_sen` integer NOT NULL,
	`party` text NOT NULL,
	`review_category` text NOT NULL,
	`requested_action` text,
	PRIMARY KEY(`owner_id`, `company_id`, `period`, `generation`, `line_id`),
	FOREIGN KEY (`owner_id`,`company_id`,`period`,`generation`,`line_id`) REFERENCES `review_bank_lines`(`owner_id`,`company_id`,`period`,`generation`,`line_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`owner_id`,`company_id`,`period`,`generation`) REFERENCES `review_drafts`(`owner_id`,`company_id`,`period`,`generation`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "review_draft_items_valid_ordinal" CHECK(typeof("review_draft_items"."ordinal") = 'integer' AND "review_draft_items"."ordinal" >= 0),
	CONSTRAINT "review_draft_items_valid_amount" CHECK(typeof("review_draft_items"."amount_sen") = 'integer'),
	CONSTRAINT "review_draft_items_valid_category" CHECK("review_draft_items"."review_category" IN ('missing_proof', 'flagged', 'payment_purpose')),
	CONSTRAINT "review_draft_items_valid_question" CHECK(length(trim("review_draft_items"."question")) > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `review_draft_items_order` ON `review_draft_items` (`owner_id`,`company_id`,`period`,`generation`,`ordinal`);--> statement-breakpoint
CREATE TABLE `review_drafts` (
	`owner_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`generation` text NOT NULL,
	`version` integer NOT NULL,
	`status` text DEFAULT 'not_sent' NOT NULL,
	PRIMARY KEY(`owner_id`, `company_id`, `period`, `generation`),
	FOREIGN KEY (`owner_id`,`company_id`,`period`,`generation`) REFERENCES `review_statement_generations`(`owner_id`,`company_id`,`period`,`generation`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "review_drafts_valid_version" CHECK(typeof("review_drafts"."version") = 'integer' AND "review_drafts"."version" >= 1),
	CONSTRAINT "review_drafts_valid_status" CHECK("review_drafts"."status" = 'not_sent')
);
--> statement-breakpoint
CREATE TABLE `review_evidence_allocations` (
	`owner_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`generation` text NOT NULL,
	`line_id` text NOT NULL,
	`file_version_id` text NOT NULL,
	`file_kind` text DEFAULT 'proof' NOT NULL,
	`amount_sen` integer NOT NULL,
	`origin` text NOT NULL,
	PRIMARY KEY(`owner_id`, `company_id`, `period`, `generation`, `line_id`, `file_version_id`),
	FOREIGN KEY (`owner_id`,`company_id`,`period`,`generation`,`line_id`) REFERENCES `review_bank_lines`(`owner_id`,`company_id`,`period`,`generation`,`line_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`owner_id`,`company_id`,`period`,`file_kind`,`file_version_id`) REFERENCES `review_file_versions`(`owner_id`,`company_id`,`period`,`kind`,`file_version_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "review_allocations_proof_kind" CHECK("review_evidence_allocations"."file_kind" = 'proof'),
	CONSTRAINT "review_allocations_valid_amount" CHECK(typeof("review_evidence_allocations"."amount_sen") = 'integer' AND "review_evidence_allocations"."amount_sen" >= 1),
	CONSTRAINT "review_allocations_valid_origin" CHECK("review_evidence_allocations"."origin" IN ('auto', 'manual'))
);
--> statement-breakpoint
CREATE INDEX `review_allocations_proof_amount` ON `review_evidence_allocations` (`owner_id`,`company_id`,`period`,`generation`,`file_version_id`);--> statement-breakpoint
CREATE TABLE `review_evidence_candidates` (
	`owner_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`generation` text NOT NULL,
	`line_id` text NOT NULL,
	`file_version_id` text NOT NULL,
	`file_kind` text DEFAULT 'proof' NOT NULL,
	`reason` text NOT NULL,
	PRIMARY KEY(`owner_id`, `company_id`, `period`, `generation`, `line_id`, `file_version_id`),
	FOREIGN KEY (`owner_id`,`company_id`,`period`,`generation`,`line_id`) REFERENCES `review_bank_lines`(`owner_id`,`company_id`,`period`,`generation`,`line_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`owner_id`,`company_id`,`period`,`file_kind`,`file_version_id`) REFERENCES `review_file_versions`(`owner_id`,`company_id`,`period`,`kind`,`file_version_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "review_candidates_proof_kind" CHECK("review_evidence_candidates"."file_kind" = 'proof')
);
--> statement-breakpoint
CREATE TABLE `review_file_versions` (
	`owner_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`file_version_id` text NOT NULL,
	`kind` text NOT NULL,
	`slot_id` text NOT NULL,
	`version` integer NOT NULL,
	`filename` text NOT NULL,
	`content_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`digest` text NOT NULL,
	`object_key` text NOT NULL,
	`storage` text NOT NULL,
	`predecessor_id` text,
	`current` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`owner_id`, `company_id`, `period`, `file_version_id`),
	FOREIGN KEY (`owner_id`,`company_id`,`period`) REFERENCES `review_months`(`owner_id`,`company_id`,`period`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`owner_id`,`company_id`,`period`,`slot_id`,`kind`,`predecessor_id`) REFERENCES `review_file_versions`(`owner_id`,`company_id`,`period`,`slot_id`,`kind`,`file_version_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "review_files_valid_kind" CHECK("review_file_versions"."kind" IN ('statement', 'proof')),
	CONSTRAINT "review_files_valid_version" CHECK(typeof("review_file_versions"."version") = 'integer' AND "review_file_versions"."version" >= 1),
	CONSTRAINT "review_files_valid_size" CHECK(typeof("review_file_versions"."size_bytes") = 'integer' AND "review_file_versions"."size_bytes" >= 0),
	CONSTRAINT "review_files_valid_digest" CHECK(length("review_file_versions"."digest") = 64 AND "review_file_versions"."digest" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "review_files_valid_storage" CHECK("review_file_versions"."storage" IN ('staged', 'available')),
	CONSTRAINT "review_files_valid_current" CHECK("review_file_versions"."current" IN (0, 1) AND ("review_file_versions"."current" = 0 OR "review_file_versions"."storage" = 'available')),
	CONSTRAINT "review_files_valid_predecessor" CHECK(
    ("review_file_versions"."version" = 1 AND "review_file_versions"."predecessor_id" IS NULL)
    OR ("review_file_versions"."version" > 1 AND "review_file_versions"."predecessor_id" IS NOT NULL AND "review_file_versions"."predecessor_id" <> "review_file_versions"."file_version_id")
  )
);
--> statement-breakpoint
CREATE UNIQUE INDEX `review_files_object_key` ON `review_file_versions` (`object_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `review_files_slot_kind_version_id` ON `review_file_versions` (`owner_id`,`company_id`,`period`,`slot_id`,`kind`,`file_version_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `review_files_kind_version_id` ON `review_file_versions` (`owner_id`,`company_id`,`period`,`kind`,`file_version_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `review_files_slot_version` ON `review_file_versions` (`owner_id`,`company_id`,`period`,`slot_id`,`version`);--> statement-breakpoint
CREATE UNIQUE INDEX `review_files_current_slot` ON `review_file_versions` (`owner_id`,`company_id`,`period`,`slot_id`) WHERE "review_file_versions"."current" = 1;--> statement-breakpoint
CREATE INDEX `review_files_current_digest` ON `review_file_versions` (`owner_id`,`company_id`,`period`,`kind`,`current`,`digest`);--> statement-breakpoint
CREATE TABLE `review_months` (
	`owner_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`statement_generation` text,
	`statement_file_version_id` text,
	`statement_source` text,
	`opening_balance_sen` integer,
	`closing_balance_sen` integer,
	`signed_at` text,
	`signed_by` text,
	PRIMARY KEY(`owner_id`, `company_id`, `period`),
	FOREIGN KEY (`owner_id`,`company_id`) REFERENCES `companies`(`owner_id`,`company_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`owner_id`,`company_id`,`period`,`statement_generation`,`statement_file_version_id`) REFERENCES `review_statement_generations`(`owner_id`,`company_id`,`period`,`generation`,`file_version_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "review_months_valid_period" CHECK(
    "review_months"."period" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'
    AND length(CAST("review_months"."period" AS BLOB)) = 7
    AND substr("review_months"."period", 1, 4) <> '0000'
    AND substr("review_months"."period", 6, 2) BETWEEN '01' AND '12'
  ),
	CONSTRAINT "review_months_valid_revision" CHECK(typeof("review_months"."revision") = 'integer' AND "review_months"."revision" >= 0),
	CONSTRAINT "review_months_complete_statement" CHECK(
    ("review_months"."statement_generation" IS NULL AND "review_months"."statement_file_version_id" IS NULL
      AND "review_months"."statement_source" IS NULL AND "review_months"."opening_balance_sen" IS NULL AND "review_months"."closing_balance_sen" IS NULL)
    OR ("review_months"."statement_generation" IS NOT NULL AND "review_months"."statement_file_version_id" IS NOT NULL
      AND "review_months"."statement_source" IS NOT NULL AND "review_months"."statement_source" IN ('csv', 'pdf')
      AND typeof("review_months"."opening_balance_sen") = 'integer' AND typeof("review_months"."closing_balance_sen") = 'integer')
  ),
	CONSTRAINT "review_months_complete_signature" CHECK(
    ("review_months"."signed_at" IS NULL AND "review_months"."signed_by" IS NULL)
    OR ("review_months"."signed_at" IS NOT NULL AND "review_months"."signed_by" IS NOT NULL AND "review_months"."statement_generation" IS NOT NULL)
  )
);
--> statement-breakpoint
CREATE TABLE `review_proof_readings` (
	`owner_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`file_version_id` text NOT NULL,
	`file_kind` text DEFAULT 'proof' NOT NULL,
	`reading_revision` integer NOT NULL,
	`type` text NOT NULL,
	`date` text,
	`total_sen` integer,
	`party` text,
	`document_number` text,
	`approval_signature` integer,
	`confidence` text NOT NULL,
	`raw_fields` text,
	`readability` text NOT NULL,
	`usable_for_matching` integer NOT NULL,
	`reason` text,
	`model_version` text NOT NULL,
	`prompt_version` text NOT NULL,
	`schema_version` text NOT NULL,
	PRIMARY KEY(`owner_id`, `company_id`, `period`, `file_version_id`, `reading_revision`),
	FOREIGN KEY (`owner_id`,`company_id`,`period`,`file_kind`,`file_version_id`) REFERENCES `review_file_versions`(`owner_id`,`company_id`,`period`,`kind`,`file_version_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "review_readings_proof_kind" CHECK("review_proof_readings"."file_kind" = 'proof'),
	CONSTRAINT "review_readings_valid_revision" CHECK(typeof("review_proof_readings"."reading_revision") = 'integer' AND "review_proof_readings"."reading_revision" >= 0),
	CONSTRAINT "review_readings_valid_type" CHECK("review_proof_readings"."type" IN ('sales_invoice', 'delivery_order', 'supplier_invoice', 'receipt', 'bill', 'payment_voucher', 'quotation', 'other')),
	CONSTRAINT "review_readings_valid_total" CHECK("review_proof_readings"."total_sen" IS NULL OR typeof("review_proof_readings"."total_sen") = 'integer'),
	CONSTRAINT "review_readings_valid_signature" CHECK("review_proof_readings"."approval_signature" IN (0, 1)),
	CONSTRAINT "review_readings_valid_readability" CHECK("review_proof_readings"."readability" IN ('readable', 'unreadable')),
	CONSTRAINT "review_readings_valid_usability" CHECK(
    "review_proof_readings"."usable_for_matching" IN (0, 1) AND ("review_proof_readings"."usable_for_matching" = 0 OR "review_proof_readings"."readability" = 'readable')
  )
);
--> statement-breakpoint
CREATE TABLE `review_sign_offs` (
	`owner_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`generation` text NOT NULL,
	`checked_revision` integer NOT NULL,
	`signed_at` text NOT NULL,
	`signed_by` text NOT NULL,
	PRIMARY KEY(`owner_id`, `company_id`, `period`),
	FOREIGN KEY (`owner_id`,`company_id`,`period`,`generation`) REFERENCES `review_statement_generations`(`owner_id`,`company_id`,`period`,`generation`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "review_sign_offs_valid_revision" CHECK(typeof("review_sign_offs"."checked_revision") = 'integer' AND "review_sign_offs"."checked_revision" >= 0)
);
--> statement-breakpoint
CREATE TABLE `review_statement_generations` (
	`owner_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`generation` text NOT NULL,
	`file_version_id` text NOT NULL,
	`file_kind` text DEFAULT 'statement' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`owner_id`, `company_id`, `period`, `generation`),
	FOREIGN KEY (`owner_id`,`company_id`,`period`) REFERENCES `review_months`(`owner_id`,`company_id`,`period`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`owner_id`,`company_id`,`period`,`file_kind`,`file_version_id`) REFERENCES `review_file_versions`(`owner_id`,`company_id`,`period`,`kind`,`file_version_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "review_generations_statement_kind" CHECK("review_statement_generations"."file_kind" = 'statement')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `review_generations_statement` ON `review_statement_generations` (`owner_id`,`company_id`,`period`,`generation`,`file_version_id`);--> statement-breakpoint
CREATE TABLE `review_upload_operations` (
	`owner_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`operation_id` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`payload_fingerprint` text NOT NULL,
	`kind` text NOT NULL,
	`target_slot_id` text,
	`expected_predecessor_id` text,
	`expected_generation` text,
	`batch_id` text,
	`item_id` text,
	`staged_object_id` text,
	`state` text NOT NULL,
	`result` text,
	`error` text,
	`expires_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`owner_id`, `company_id`, `period`, `operation_id`),
	FOREIGN KEY (`owner_id`,`company_id`,`period`) REFERENCES `review_months`(`owner_id`,`company_id`,`period`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`owner_id`,`company_id`,`period`,`expected_predecessor_id`) REFERENCES `review_file_versions`(`owner_id`,`company_id`,`period`,`file_version_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`owner_id`,`company_id`,`period`,`expected_generation`) REFERENCES `review_statement_generations`(`owner_id`,`company_id`,`period`,`generation`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "review_operations_valid_kind" CHECK("review_upload_operations"."kind" IN ('statement', 'proof', 'sample', 'batch', 'confirm', 'cancel', 'retry', 'link', 'decision', 'draft', 'sign_off', 'advance')),
	CONSTRAINT "review_operations_valid_state" CHECK("review_upload_operations"."state" IN ('reserved', 'staged', 'validating', 'awaiting_confirmation', 'applied', 'cancelled', 'failed'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `review_operations_idempotency` ON `review_upload_operations` (`owner_id`,`company_id`,`period`,`idempotency_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `review_operations_batch_item` ON `review_upload_operations` (`owner_id`,`company_id`,`period`,`batch_id`,`item_id`);--> statement-breakpoint
CREATE INDEX `review_operations_reservations` ON `review_upload_operations` (`owner_id`,`company_id`,`period`,`kind`,`state`,`expires_at`,`target_slot_id`);--> statement-breakpoint
CREATE TABLE `review_warnings` (
	`owner_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`generation` text NOT NULL,
	`line_id` text NOT NULL,
	`code` text NOT NULL,
	`reason` text NOT NULL,
	`input_basis` text NOT NULL,
	PRIMARY KEY(`owner_id`, `company_id`, `period`, `generation`, `line_id`, `code`),
	FOREIGN KEY (`owner_id`,`company_id`,`period`,`generation`,`line_id`) REFERENCES `review_bank_lines`(`owner_id`,`company_id`,`period`,`generation`,`line_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "review_warnings_valid_code" CHECK("review_warnings"."code" IN ('possible_duplicate', 'amount_mismatch', 'unsigned_voucher', 'unusually_large'))
);
