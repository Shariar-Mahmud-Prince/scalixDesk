-- Nested sheets, sheet revisions & comments, task subtasks, task dependencies, and task labels.

ALTER TABLE `project_sheets`
  ADD COLUMN `parent_id` INTEGER NULL AFTER `project_id`,
  ADD INDEX `project_sheets_parent_id_idx`(`parent_id`),
  ADD CONSTRAINT `project_sheets_parent_id_fkey`
    FOREIGN KEY (`parent_id`) REFERENCES `project_sheets`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE `project_sheet_revisions` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `sheet_id` INTEGER NOT NULL,
  `title` VARCHAR(200) NOT NULL,
  `icon` VARCHAR(16) NOT NULL DEFAULT '📄',
  `content` LONGTEXT NOT NULL,
  `saved_by_id` INTEGER NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  INDEX `project_sheet_revisions_sheet_id_created_at_idx`(`sheet_id`, `created_at`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `project_sheet_revisions`
  ADD CONSTRAINT `project_sheet_revisions_sheet_id_fkey`
    FOREIGN KEY (`sheet_id`) REFERENCES `project_sheets`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `project_sheet_revisions_saved_by_id_fkey`
    FOREIGN KEY (`saved_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE `project_sheet_comments` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `sheet_id` INTEGER NOT NULL,
  `user_id` INTEGER NOT NULL,
  `content` TEXT NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  INDEX `project_sheet_comments_sheet_id_created_at_idx`(`sheet_id`, `created_at`),
  INDEX `project_sheet_comments_user_id_idx`(`user_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `project_sheet_comments`
  ADD CONSTRAINT `project_sheet_comments_sheet_id_fkey`
    FOREIGN KEY (`sheet_id`) REFERENCES `project_sheets`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `project_sheet_comments_user_id_fkey`
    FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE `task_subtasks` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `task_id` INTEGER NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `is_done` BOOLEAN NOT NULL DEFAULT false,
  `position` INTEGER NOT NULL DEFAULT 0,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  INDEX `task_subtasks_task_id_position_idx`(`task_id`, `position`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `task_subtasks`
  ADD CONSTRAINT `task_subtasks_task_id_fkey`
    FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE `task_dependencies` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `task_id` INTEGER NOT NULL,
  `depends_on_id` INTEGER NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  UNIQUE INDEX `task_dependencies_task_id_depends_on_id_key`(`task_id`, `depends_on_id`),
  INDEX `task_dependencies_depends_on_id_idx`(`depends_on_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `task_dependencies`
  ADD CONSTRAINT `task_dependencies_task_id_fkey`
    FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `task_dependencies_depends_on_id_fkey`
    FOREIGN KEY (`depends_on_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE `task_labels` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(50) NOT NULL,
  `color` VARCHAR(16) NOT NULL DEFAULT '#6366f1',
  `project_id` INTEGER NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  INDEX `task_labels_project_id_idx`(`project_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `task_labels`
  ADD CONSTRAINT `task_labels_project_id_fkey`
    FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE `task_label_links` (
  `task_id` INTEGER NOT NULL,
  `label_id` INTEGER NOT NULL,

  INDEX `task_label_links_label_id_idx`(`label_id`),
  PRIMARY KEY (`task_id`, `label_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `task_label_links`
  ADD CONSTRAINT `task_label_links_task_id_fkey`
    FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `task_label_links_label_id_fkey`
    FOREIGN KEY (`label_id`) REFERENCES `task_labels`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
