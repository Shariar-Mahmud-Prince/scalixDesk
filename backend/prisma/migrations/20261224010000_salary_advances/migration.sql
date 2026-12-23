-- Salary advances given before payday, linked to a target payroll month.
CREATE TABLE `project_salary_advances` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `project_id` INTEGER NOT NULL,
  `user_id` INTEGER NULL,
  `payee_name` VARCHAR(120) NOT NULL,
  `pay_month` VARCHAR(7) NOT NULL,
  `advance_date` VARCHAR(10) NOT NULL,
  `amount` DECIMAL(12, 2) NOT NULL,
  `payment_method` ENUM('BANK_TRANSFER', 'CASH', 'CARD', 'MOBILE_BANKING', 'PAYPAL', 'WISE', 'OTHER') NOT NULL DEFAULT 'BANK_TRANSFER',
  `reference` VARCHAR(120) NULL,
  `reason` VARCHAR(500) NULL,
  `status` ENUM('OUTSTANDING', 'DEDUCTED', 'REPAID') NOT NULL DEFAULT 'OUTSTANDING',
  `salary_entry_id` INTEGER NULL,
  `created_by_id` INTEGER NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,

  INDEX `project_salary_advances_project_id_pay_month_idx`(`project_id`, `pay_month`),
  INDEX `project_salary_advances_user_id_idx`(`user_id`),
  INDEX `project_salary_advances_salary_entry_id_idx`(`salary_entry_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `project_salary_advances`
  ADD CONSTRAINT `project_salary_advances_project_id_fkey`
    FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `project_salary_advances_user_id_fkey`
    FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `project_salary_advances_salary_entry_id_fkey`
    FOREIGN KEY (`salary_entry_id`) REFERENCES `project_salary_entries`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `project_salary_advances_created_by_id_fkey`
    FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
