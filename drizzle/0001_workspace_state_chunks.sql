CREATE TABLE `workspace_state_chunks` (
	`user_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`generation` text NOT NULL,
	`ordinal` integer NOT NULL,
	`content` text NOT NULL,
	PRIMARY KEY(`user_id`, `company_id`, `period`, `generation`, `ordinal`),
	FOREIGN KEY (`user_id`,`company_id`,`period`) REFERENCES `workspaces`(`user_id`,`company_id`,`period`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `workspaces` ADD `state_generation` text;