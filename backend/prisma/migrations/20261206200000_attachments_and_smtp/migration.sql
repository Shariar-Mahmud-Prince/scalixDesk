-- Create task_attachments table (cascades when task is deleted)
CREATE TABLE `task_attachments` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `task_id` INTEGER NOT NULL,
  `file_name` VARCHAR(255) NOT NULL,
  `stored_name` VARCHAR(255) NOT NULL,
  `file_url` VARCHAR(500) NOT NULL,
  `mime_type` VARCHAR(100) NOT NULL,
  `file_size` INTEGER NOT NULL,
  `uploaded_by_id` INTEGER NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  UNIQUE INDEX `task_attachments_stored_name_key`(`stored_name`),
  INDEX `task_attachments_task_id_idx`(`task_id`),
  INDEX `task_attachments_uploaded_by_id_idx`(`uploaded_by_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `task_attachments`
  ADD CONSTRAINT `task_attachments_task_id_fkey`
    FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `task_attachments_uploaded_by_id_fkey`
    FOREIGN KEY (`uploaded_by_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Create singleton smtp_settings table
CREATE TABLE `smtp_settings` (
  `id` INTEGER NOT NULL DEFAULT 1,
  `enabled` BOOLEAN NOT NULL DEFAULT false,
  `host` VARCHAR(255) NOT NULL DEFAULT '',
  `port` INTEGER NOT NULL DEFAULT 587,
  `secure` BOOLEAN NOT NULL DEFAULT false,
  `username` VARCHAR(255) NOT NULL DEFAULT '',
  `password_encrypted` TEXT NULL,
  `from_name` VARCHAR(120) NOT NULL DEFAULT 'ScalixDesk',
  `from_email` VARCHAR(191) NOT NULL DEFAULT '',
  `updated_at` DATETIME(3) NOT NULL,

  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
