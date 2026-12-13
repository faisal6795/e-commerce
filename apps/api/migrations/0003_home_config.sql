CREATE TABLE `home_config` (
	`store_id` text PRIMARY KEY NOT NULL,
	`live` text,
	`draft` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE cascade
);
