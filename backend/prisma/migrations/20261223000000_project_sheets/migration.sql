-- Notion-like planning sheets within each project.
CREATE TABLE `project_sheets` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `project_id` INTEGER NOT NULL,
  `title` VARCHAR(200) NOT NULL,
  `icon` VARCHAR(16) NOT NULL DEFAULT '📄',
  `content` LONGTEXT NOT NULL,
  `is_pinned` BOOLEAN NOT NULL DEFAULT false,
  `created_by_id` INTEGER NULL,
  `updated_by_id` INTEGER NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,

  INDEX `project_sheets_project_id_is_pinned_updated_at_idx`(`project_id`, `is_pinned`, `updated_at`),
  INDEX `project_sheets_created_by_id_idx`(`created_by_id`),
  INDEX `project_sheets_updated_by_id_idx`(`updated_by_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `project_sheets`
  ADD CONSTRAINT `project_sheets_project_id_fkey`
    FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `project_sheets_created_by_id_fkey`
    FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `project_sheets_updated_by_id_fkey`
    FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
