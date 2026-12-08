-- Add optional device_name to refresh_tokens for mobile session tracking
ALTER TABLE `refresh_tokens`
  ADD COLUMN `device_name` VARCHAR(120) NULL AFTER `replaced_at`;

-- Create secret_items table for Admin-only encrypted Secret Space vault
CREATE TABLE `secret_items` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `title` VARCHAR(200) NOT NULL,
  `category` ENUM('SERVER', 'HOSTING', 'DOMAIN', 'DATABASE', 'API_KEY', 'SOCIAL', 'CLIENT', 'OTHER') NOT NULL DEFAULT 'OTHER',
  `url` VARCHAR(500) NULL,
  `username` VARCHAR(255) NULL,
  `secret_encrypted` TEXT NOT NULL,
  `notes_encrypted` TEXT NULL,
  `created_by_id` INTEGER NOT NULL,
  `updated_by_id` INTEGER NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,

  INDEX `secret_items_category_idx`(`category`),
  INDEX `secret_items_created_by_id_idx`(`created_by_id`),
  INDEX `secret_items_updated_at_idx`(`updated_at`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `secret_items`
  ADD CONSTRAINT `secret_items_created_by_id_fkey`
    FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT `secret_items_updated_by_id_fkey`
    FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
