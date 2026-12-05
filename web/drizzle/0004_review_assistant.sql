CREATE TABLE `review_assistant_chunks` (
	`run_id` integer NOT NULL,
	`ordinal` integer NOT NULL,
	`content` text NOT NULL,
	PRIMARY KEY(`run_id`, `ordinal`),
	FOREIGN KEY (`run_id`) REFERENCES `review_assistant_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `review_assistant_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`evidence_key` text NOT NULL,
	`request_id` text NOT NULL,
	`mode` text NOT NULL,
	`fingerprint` text NOT NULL,
	`revision` integer NOT NULL,
	`lease` text NOT NULL,
	`expires_at` integer NOT NULL,
	`status` text NOT NULL,
	FOREIGN KEY (`owner_id`,`company_id`) REFERENCES `companies`(`owner_id`,`company_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "review_assistant_valid_mode" CHECK("review_assistant_runs"."mode" IN ('chat', 'review')),
	CONSTRAINT "review_assistant_valid_status" CHECK("review_assistant_runs"."status" IN ('pending', 'completed'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `review_assistant_request` ON `review_assistant_runs` (`owner_id`,`company_id`,`period`,`evidence_key`,`request_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `review_assistant_pending` ON `review_assistant_runs` (`owner_id`,`company_id`,`period`,`evidence_key`) WHERE "review_assistant_runs"."status" = 'pending';--> statement-breakpoint
CREATE INDEX `review_assistant_transcript` ON `review_assistant_runs` (`owner_id`,`company_id`,`period`,`id`) WHERE "review_assistant_runs"."status" = 'completed';
--> statement-breakpoint
CREATE TRIGGER `review_assistant_cancel_on_selection`
AFTER UPDATE OF company_id, period ON workspace_selections
WHEN OLD.company_id <> NEW.company_id OR OLD.period <> NEW.period
BEGIN
  DELETE FROM review_assistant_runs
  WHERE owner_id = OLD.owner_id AND company_id = OLD.company_id AND period = OLD.period
    AND status = 'pending';
END;
