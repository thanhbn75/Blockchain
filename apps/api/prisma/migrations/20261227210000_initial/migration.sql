CREATE TABLE `users` (
  `address` CHAR(42) NOT NULL,
  `enc_public_key` VARCHAR(64) NULL,
  `key_signature` VARCHAR(200) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`address`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `folders` (
  `id` CHAR(66) NOT NULL,
  `owner` CHAR(42) NOT NULL,
  `name` VARCHAR(150) NOT NULL,
  `type` ENUM('MEDICAL','ACADEMIC','LEGAL','FINANCE') NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `folders_owner_idx` (`owner`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `documents` (
  `id` CHAR(66) NOT NULL,
  `folder_id` CHAR(66) NOT NULL,
  `owner` CHAR(42) NOT NULL,
  `metadata` JSON NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `documents_folder_id_idx` (`folder_id`),
  INDEX `documents_owner_idx` (`owner`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `versions` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `document_id` CHAR(66) NOT NULL,
  `version_no` INTEGER NULL,
  `cipher_hash` CHAR(66) NOT NULL,
  `storage_path` VARCHAR(255) NOT NULL,
  `wrapped_dek` JSON NOT NULL,
  `key_epoch` INTEGER NOT NULL DEFAULT 1,
  `author` CHAR(42) NOT NULL,
  `status` ENUM('PENDING','CONFIRMED') NOT NULL DEFAULT 'PENDING',
  `important` BOOLEAN NOT NULL DEFAULT false,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `versions_status_idx` (`status`),
  UNIQUE INDEX `versions_document_id_version_no_key` (`document_id`, `version_no`),
  UNIQUE INDEX `versions_document_id_cipher_hash_key` (`document_id`, `cipher_hash`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `wrapped_keys` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `target_type` ENUM('FOLDER','DOCUMENT') NOT NULL,
  `target_id` CHAR(66) NOT NULL,
  `recipient` VARCHAR(66) NOT NULL,
  `key_epoch` INTEGER NOT NULL,
  `payload` JSON NOT NULL,
  INDEX `wrapped_keys_recipient_idx` (`recipient`),
  UNIQUE INDEX `wrapped_keys_target_type_target_id_recipient_key_epoch_key` (`target_type`, `target_id`, `recipient`, `key_epoch`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `permissions` (
  `target_type` ENUM('FOLDER','DOCUMENT') NOT NULL,
  `target_id` CHAR(66) NOT NULL,
  `grantee` CHAR(42) NOT NULL,
  `role` TINYINT UNSIGNED NOT NULL,
  `expires_at` BIGINT NOT NULL,
  `tx_hash` CHAR(66) NOT NULL,
  PRIMARY KEY (`target_type`, `target_id`, `grantee`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `anchor_batches` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `merkle_root` CHAR(64) NOT NULL,
  `txid` CHAR(64) NULL,
  `block_height` INTEGER NULL,
  `block_time` BIGINT NULL,
  `status` ENUM('PENDING','SENT','CONFIRMED') NOT NULL DEFAULT 'PENDING',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `anchor_items` (
  `batch_id` BIGINT NOT NULL,
  `version_id` BIGINT NOT NULL,
  `proof` JSON NOT NULL,
  PRIMARY KEY (`batch_id`, `version_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `sync_state` (
  `id` TINYINT UNSIGNED NOT NULL,
  `last_block` BIGINT NOT NULL,
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `audit_logs` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `actor` CHAR(42) NULL,
  `action` VARCHAR(50) NOT NULL,
  `target_id` CHAR(66) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `audit_logs_actor_created_at_idx` (`actor`, `created_at`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `folders` ADD CONSTRAINT `folders_owner_fkey` FOREIGN KEY (`owner`) REFERENCES `users`(`address`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `documents` ADD CONSTRAINT `documents_folder_id_fkey` FOREIGN KEY (`folder_id`) REFERENCES `folders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `documents` ADD CONSTRAINT `documents_owner_fkey` FOREIGN KEY (`owner`) REFERENCES `users`(`address`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `versions` ADD CONSTRAINT `versions_document_id_fkey` FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `versions` ADD CONSTRAINT `versions_author_fkey` FOREIGN KEY (`author`) REFERENCES `users`(`address`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `anchor_items` ADD CONSTRAINT `anchor_items_batch_id_fkey` FOREIGN KEY (`batch_id`) REFERENCES `anchor_batches`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `anchor_items` ADD CONSTRAINT `anchor_items_version_id_fkey` FOREIGN KEY (`version_id`) REFERENCES `versions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
