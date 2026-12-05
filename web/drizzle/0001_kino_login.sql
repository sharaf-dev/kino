CREATE TABLE `kino_login_attempts` (
	`window_start` integer NOT NULL,
	`client_hash` text NOT NULL,
	`attempts` integer NOT NULL,
	PRIMARY KEY(`window_start`, `client_hash`)
);
--> statement-breakpoint
CREATE TABLE `kino_sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`credential_hash` text NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `kino_sessions_expiry` ON `kino_sessions` (`expires_at`);