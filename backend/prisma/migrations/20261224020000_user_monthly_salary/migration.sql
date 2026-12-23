-- Default monthly salary profile per user (visible only to Admins, Project Owners in finance, or self).
ALTER TABLE `users`
  ADD COLUMN `monthly_salary` DECIMAL(12, 2) NULL AFTER `bio`,
  ADD COLUMN `salary_currency` VARCHAR(8) NOT NULL DEFAULT 'BDT' AFTER `monthly_salary`;
