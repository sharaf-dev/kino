CREATE TABLE `review_cleanups` (
	`owner_id` text NOT NULL,
	`company_id` text NOT NULL,
	`period` text NOT NULL,
	`request_key` text NOT NULL,
	`revision` integer NOT NULL,
	`object_key` text NOT NULL,
	PRIMARY KEY(`owner_id`, `company_id`, `period`, `request_key`, `object_key`),
	FOREIGN KEY (`owner_id`,`company_id`,`period`) REFERENCES `review_months`(`owner_id`,`company_id`,`period`) ON UPDATE no action ON DELETE no action
);
