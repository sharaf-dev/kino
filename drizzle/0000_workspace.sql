CREATE TABLE `companies` (
	`user_id` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	`contact` text NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	PRIMARY KEY(`user_id`, `id`)
);
--> statement-breakpoint
CREATE TABLE `files` (
	`user_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`id` text NOT NULL,
	`request_id` text NOT NULL,
	`fingerprint` text NOT NULL,
	`object_key` text NOT NULL,
	`name` text NOT NULL,
	`content_type` text NOT NULL,
	PRIMARY KEY(`user_id`, `company_id`, `period`, `id`),
	FOREIGN KEY (`user_id`,`company_id`,`period`) REFERENCES `workspaces`(`user_id`,`company_id`,`period`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `files_user_id_company_id_period_request_id_unique` ON `files` (`user_id`,`company_id`,`period`,`request_id`);--> statement-breakpoint
CREATE TABLE `runs` (
	`user_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`revision` text NOT NULL,
	`request_id` text NOT NULL,
	`fingerprint` text NOT NULL,
	`selection` text NOT NULL,
	`lease` text NOT NULL,
	`expires_at` integer NOT NULL,
	`status` text NOT NULL,
	PRIMARY KEY(`user_id`, `company_id`, `period`, `revision`, `request_id`),
	FOREIGN KEY (`user_id`,`company_id`,`period`) REFERENCES `workspaces`(`user_id`,`company_id`,`period`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `active_run` ON `runs` (`user_id`,`company_id`,`period`,`revision`,`selection`,`expires_at`) WHERE status = 'pending';--> statement-breakpoint
CREATE TABLE `selections` (
	`user_id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`token` text NOT NULL,
	FOREIGN KEY (`user_id`,`company_id`) REFERENCES `companies`(`user_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `workspaces` (
	`user_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`revision` text NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`state` text NOT NULL,
	PRIMARY KEY(`user_id`, `company_id`, `period`),
	FOREIGN KEY (`user_id`,`company_id`) REFERENCES `companies`(`user_id`,`id`) ON UPDATE no action ON DELETE no action
);
