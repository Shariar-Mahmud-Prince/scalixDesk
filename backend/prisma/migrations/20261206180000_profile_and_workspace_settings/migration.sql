-- Add profile fields & JSON preferences to users
ALTER TABLE `users`
  ADD COLUMN `avatar_url` VARCHAR(500) NULL,
  ADD COLUMN `phone` VARCHAR(40) NULL,
  ADD COLUMN `bio` VARCHAR(500) NULL,
  ADD COLUMN `preferences` JSON NULL;

-- Create singleton workspace_settings table
CREATE TABLE `workspace_settings` (
  `id` INTEGER NOT NULL DEFAULT 1,
  `workspace_name` VARCHAR(120) NOT NULL DEFAULT 'ScalixDesk',
  `logo_url` VARCHAR(500) NULL,
  `departments` JSON NULL,
  `updated_at` DATETIME(3) NOT NULL,

  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
