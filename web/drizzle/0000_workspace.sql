CREATE TABLE `companies` (
	`owner_id` text NOT NULL,
	`company_id` text NOT NULL,
	`name` text NOT NULL,
	`contact_name` text NOT NULL,
	`email` text,
	`phone` text,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`owner_id`, `company_id`),
	CONSTRAINT "companies_positive_version" CHECK(typeof("companies"."version") = 'integer' AND "companies"."version" > 0)
);
--> statement-breakpoint
CREATE TABLE `company_month_summaries` (
	`owner_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`transaction_count` integer NOT NULL,
	`supporting_document_count` integer NOT NULL,
	PRIMARY KEY(`owner_id`, `company_id`, `period`),
	FOREIGN KEY (`owner_id`,`company_id`) REFERENCES `companies`(`owner_id`,`company_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "company_month_summaries_valid_period" CHECK(
    "company_month_summaries"."period" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'
    AND length(CAST("company_month_summaries"."period" AS BLOB)) = 7
    AND substr("company_month_summaries"."period", 6, 2) BETWEEN '01' AND '12'
  ),
	CONSTRAINT "company_month_summaries_valid_transaction_count" CHECK(
    typeof("company_month_summaries"."transaction_count") = 'integer' AND "company_month_summaries"."transaction_count" >= 0
  ),
	CONSTRAINT "company_month_summaries_valid_supporting_document_count" CHECK(
    typeof("company_month_summaries"."supporting_document_count") = 'integer' AND "company_month_summaries"."supporting_document_count" >= 0
  )
);
--> statement-breakpoint
CREATE TABLE `workspace_selections` (
	`owner_id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	FOREIGN KEY (`owner_id`,`company_id`) REFERENCES `companies`(`owner_id`,`company_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "workspace_selections_valid_period" CHECK(
    "workspace_selections"."period" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'
    AND length(CAST("workspace_selections"."period" AS BLOB)) = 7
    AND substr("workspace_selections"."period", 6, 2) BETWEEN '01' AND '12'
  )
);
