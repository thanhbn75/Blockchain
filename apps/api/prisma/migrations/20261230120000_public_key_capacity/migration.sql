-- X25519 public keys are stored as 0x-prefixed 32-byte hex strings (66 chars).
-- The original migration used VARCHAR(64), which truncated/rejected valid values.
ALTER TABLE `users` MODIFY `enc_public_key` VARCHAR(128) NULL;
