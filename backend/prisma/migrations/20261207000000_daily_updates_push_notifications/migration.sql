-- Extend workspace_settings with daily update reminder, retention & FCM config
ALTER TABLE `workspace_settings`
  ADD COLUMN `daily_reminder_enabled` BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN `daily_reminder_time` VARCHAR(5) NOT NULL DEFAULT '20:00',
  ADD COLUMN `daily_reminder_timezone` VARCHAR(64) NOT NULL DEFAULT 'Asia/Dhaka',
  ADD COLUMN `daily_reminder_days` JSON NULL,
  ADD COLUMN `daily_reminder_title` VARCHAR(160) NOT NULL DEFAULT 'Daily Work Update Reminder',
  ADD COLUMN `daily_reminder_body` VARCHAR(500) NOT NULL DEFAULT 'You haven''t submitted today''s work update yet. Tap to send it now.',
  ADD COLUMN `daily_auto_delete_enabled` BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN `daily_retention_days` INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN `firebase_service_account_encrypted` TEXT NULL;

-- Create daily_updates table
CREATE TABLE `daily_updates` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `user_id` INTEGER NOT NULL,
  `target_user_id` INTEGER NOT NULL,
  `work_date` VARCHAR(10) NOT NULL,
  `message` TEXT NOT NULL,
  `sender_role` ENUM('ADMIN', 'USER') NOT NULL DEFAULT 'USER',
  `is_read_by_admin` BOOLEAN NOT NULL DEFAULT false,
  `is_read_by_user` BOOLEAN NOT NULL DEFAULT true,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  INDEX `daily_updates_user_id_idx`(`user_id`),
  INDEX `daily_updates_work_date_idx`(`work_date`),
  INDEX `daily_updates_target_user_id_work_date_idx`(`target_user_id`, `work_date`),
  INDEX `daily_updates_created_at_idx`(`created_at`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `daily_updates`
  ADD CONSTRAINT `daily_updates_user_id_fkey`
    FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `daily_updates_target_user_id_fkey`
    FOREIGN KEY (`target_user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Create device_tokens table for FCM mobile/web push
CREATE TABLE `device_tokens` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `user_id` INTEGER NOT NULL,
  `token` VARCHAR(512) NOT NULL,
  `platform` ENUM('ANDROID', 'IOS', 'WEB') NOT NULL DEFAULT 'ANDROID',
  `device_name` VARCHAR(120) NULL,
  `last_active_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  UNIQUE INDEX `device_tokens_token_key`(`token`),
  INDEX `device_tokens_user_id_idx`(`user_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `device_tokens`
  ADD CONSTRAINT `device_tokens_user_id_fkey`
    FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Create notifications table for persistent in-app notification center
CREATE TABLE `notifications` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `user_id` INTEGER NOT NULL,
  `type` ENUM('TASK_ASSIGNED', 'STATUS_CHANGED', 'COMMENT', 'DAILY_REMINDER', 'DAILY_UPDATE') NOT NULL,
  `title` VARCHAR(200) NOT NULL,
  `body` TEXT NOT NULL,
  `data` JSON NULL,
  `is_read` BOOLEAN NOT NULL DEFAULT false,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  INDEX `notifications_user_id_is_read_created_at_idx`(`user_id`, `is_read`, `created_at`),
  INDEX `notifications_created_at_idx`(`created_at`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `notifications`
  ADD CONSTRAINT `notifications_user_id_fkey`
    FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
