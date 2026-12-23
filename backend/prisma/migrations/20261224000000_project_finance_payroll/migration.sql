-- Project Finance (Income & Expenses ledger, project budget/currency) and Monthly Salary Sheets.

ALTER TABLE `projects`
  ADD COLUMN `currency` VARCHAR(8) NOT NULL DEFAULT 'BDT' AFTER `status`,
  ADD COLUMN `budget` DECIMAL(14, 2) NULL AFTER `currency`;

CREATE TABLE `project_finance_entries` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `project_id` INTEGER NOT NULL,
  `type` ENUM('INCOME', 'EXPENSE') NOT NULL,
  `title` VARCHAR(200) NOT NULL,
  `category` VARCHAR(60) NOT NULL,
  `amount` DECIMAL(14, 2) NOT NULL,
  `entry_date` VARCHAR(10) NOT NULL,
  `status` ENUM('PAID', 'PENDING', 'CANCELLED') NOT NULL DEFAULT 'PAID',
  `payment_method` ENUM('BANK_TRANSFER', 'CASH', 'CARD', 'MOBILE_BANKING', 'PAYPAL', 'WISE', 'OTHER') NOT NULL DEFAULT 'BANK_TRANSFER',
  `reference` VARCHAR(120) NULL,
  `notes` VARCHAR(1000) NULL,
  `created_by_id` INTEGER NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,

  INDEX `project_finance_entries_project_id_entry_date_idx`(`project_id`, `entry_date`),
  INDEX `project_finance_entries_project_id_type_status_idx`(`project_id`, `type`, `status`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `project_finance_entries`
  ADD CONSTRAINT `project_finance_entries_project_id_fkey`
    FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `project_finance_entries_created_by_id_fkey`
    FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE `project_salary_entries` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `project_id` INTEGER NOT NULL,
  `pay_month` VARCHAR(7) NOT NULL,
  `user_id` INTEGER NULL,
  `payee_name` VARCHAR(120) NOT NULL,
  `payee_role` VARCHAR(100) NULL,
  `base_salary` DECIMAL(12, 2) NOT NULL,
  `bonus` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `allowance` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `deductions` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  `net_pay` DECIMAL(12, 2) NOT NULL,
  `status` ENUM('DRAFT', 'APPROVED', 'PAID') NOT NULL DEFAULT 'DRAFT',
  `payment_method` ENUM('BANK_TRANSFER', 'CASH', 'CARD', 'MOBILE_BANKING', 'PAYPAL', 'WISE', 'OTHER') NOT NULL DEFAULT 'BANK_TRANSFER',
  `reference` VARCHAR(120) NULL,
  `notes` VARCHAR(1000) NULL,
  `paid_at` DATETIME(3) NULL,
  `created_by_id` INTEGER NULL,
  `approved_by_id` INTEGER NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,

  INDEX `project_salary_entries_project_id_pay_month_idx`(`project_id`, `pay_month`),
  INDEX `project_salary_entries_user_id_idx`(`user_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `project_salary_entries`
  ADD CONSTRAINT `project_salary_entries_project_id_fkey`
    FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `project_salary_entries_user_id_fkey`
    FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `project_salary_entries_created_by_id_fkey`
    FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `project_salary_entries_approved_by_id_fkey`
    FOREIGN KEY (`approved_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
