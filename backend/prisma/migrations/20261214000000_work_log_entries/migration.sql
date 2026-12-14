-- Structured daily work log. Team Chat messages stay in daily_updates.
CREATE TABLE `work_log_entries` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `user_id` INTEGER NOT NULL,
  `work_date` VARCHAR(10) NOT NULL,
  `task_title` VARCHAR(255) NOT NULL,
  `hours` DECIMAL(4, 2) NOT NULL,
  `project_id` INTEGER NULL,
  `product_name` VARCHAR(150) NOT NULL,
  `notes` VARCHAR(1000) NULL,
  `video_url` VARCHAR(500) NULL,
  `task_url` VARCHAR(500) NULL,
  `task_id` INTEGER NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,

  INDEX `work_log_entries_user_id_work_date_idx`(`user_id`, `work_date`),
  INDEX `work_log_entries_work_date_idx`(`work_date`),
  INDEX `work_log_entries_project_id_idx`(`project_id`),
  INDEX `work_log_entries_task_id_idx`(`task_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `work_log_entries`
  ADD CONSTRAINT `work_log_entries_user_id_fkey`
    FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `work_log_entries_project_id_fkey`
    FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `work_log_entries_task_id_fkey`
    FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
