-- Safely migrate TaskStatus enum value 'TODO' -> 'PENDING' without data loss
ALTER TABLE `tasks`
  MODIFY COLUMN `status` ENUM('TODO', 'PENDING', 'IN_PROGRESS', 'IN_REVIEW', 'DONE') NOT NULL DEFAULT 'PENDING';

UPDATE `tasks`
  SET `status` = 'PENDING'
  WHERE `status` = 'TODO';

ALTER TABLE `tasks`
  MODIFY COLUMN `status` ENUM('PENDING', 'IN_PROGRESS', 'IN_REVIEW', 'DONE') NOT NULL DEFAULT 'PENDING';
