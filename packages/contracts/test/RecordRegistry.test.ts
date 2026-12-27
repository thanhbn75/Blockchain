import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { getAddress, zeroAddress, zeroHash } from "viem";
import { RECORD_ROLES } from "@hoso/shared/types";

const FOLDER_ID = `0x${"11".repeat(32)}` as const;
const OTHER_FOLDER_ID = `0x${"12".repeat(32)}` as const;
const DOC_ID = `0x${"22".repeat(32)}` as const;
const OTHER_DOC_ID = `0x${"23".repeat(32)}` as const;
const MISSING_ID = `0x${"99".repeat(32)}` as const;
const HASH_V1 = `0x${"aa".repeat(32)}` as const;
const HASH_V2 = `0x${"bb".repeat(32)}` as const;
const HASH_V3 = `0x${"cc".repeat(32)}` as const;

describe("RecordRegistry", async function () {
  const { viem, networkHelpers } = await network.create();
  const [owner, alice, bob, stranger] = await viem.getWalletClients();

  async function deployFixture() {
    const registry = await viem.deployContract("RecordRegistry");
    return { registry };
  }

  async function seededFixture() {
    const registry = await viem.deployContract("RecordRegistry");
    await registry.write.registerFolder([FOLDER_ID], { account: owner.account });
    await registry.write.registerDocument([DOC_ID, FOLDER_ID, HASH_V1], {
      account: owner.account,
    });
    return { registry };
  }

  describe("Folder and document registration", () => {
    it("registers a folder, registers a document at version 1, and emits events", async () => {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      await viem.assertions.emitWithArgs(
        registry.write.registerFolder([FOLDER_ID], { account: owner.account }),
        registry,
        "FolderRegistered",
        [FOLDER_ID, getAddress(owner.account.address)],
      );

      await viem.assertions.emitWithArgs(
        registry.write.registerDocument([DOC_ID, FOLDER_ID, HASH_V1], {
          account: owner.account,
        }),
        registry,
        "DocumentRegistered",
        [DOC_ID, FOLDER_ID, getAddress(owner.account.address), HASH_V1],
      );

      const [cipherHash, author, createdAt] = await registry.read.getVersion([DOC_ID, 1]);
      assert.equal(cipherHash, HASH_V1);
      assert.equal(getAddress(author), getAddress(owner.account.address));
      assert.ok(createdAt > 0n);

      assert.equal(await registry.read.getRole([DOC_ID, owner.account.address]), RECORD_ROLES.EDIT);
      assert.equal(await registry.read.hasAccess([DOC_ID, owner.account.address, RECORD_ROLES.VIEW]), true);
      assert.equal(await registry.read.hasAccess([DOC_ID, owner.account.address, RECORD_ROLES.EDIT]), true);
    });

    it("reverts on zero IDs, zero cipherHash, duplicate IDs, missing folder, or non-folder-owner", async () => {
      const { registry } = await networkHelpers.loadFixture(seededFixture);

      await viem.assertions.revertWithCustomError(
        registry.write.registerFolder([zeroHash], { account: owner.account }),
        registry,
        "NotAllowed",
      );
      await viem.assertions.revertWithCustomError(
        registry.write.registerFolder([FOLDER_ID], { account: alice.account }),
        registry,
        "AlreadyExists",
      );

      await viem.assertions.revertWithCustomError(
        registry.write.registerDocument([zeroHash, FOLDER_ID, HASH_V1], { account: owner.account }),
        registry,
        "NotAllowed",
      );
      await viem.assertions.revertWithCustomError(
        registry.write.registerDocument([OTHER_DOC_ID, zeroHash, HASH_V1], { account: owner.account }),
        registry,
        "NotAllowed",
      );
      await viem.assertions.revertWithCustomError(
        registry.write.registerDocument([OTHER_DOC_ID, FOLDER_ID, zeroHash], { account: owner.account }),
        registry,
        "NotAllowed",
      );
      await viem.assertions.revertWithCustomError(
        registry.write.registerDocument([DOC_ID, FOLDER_ID, HASH_V2], { account: owner.account }),
        registry,
        "AlreadyExists",
      );
      await viem.assertions.revertWithCustomError(
        registry.write.registerDocument([OTHER_DOC_ID, OTHER_FOLDER_ID, HASH_V1], { account: owner.account }),
        registry,
        "NotFound",
      );
      await viem.assertions.revertWithCustomError(
        registry.write.registerDocument([OTHER_DOC_ID, FOLDER_ID, HASH_V1], { account: stranger.account }),
        registry,
        "NotOwner",
      );
    });
  });

  describe("Non-existent document and version lookups", () => {
    it("reverts on non-existent docId/folderId and handles view defaults safely", async () => {
      const { registry } = await networkHelpers.loadFixture(seededFixture);

      await viem.assertions.revertWithCustomError(
        registry.write.addVersion([MISSING_ID, HASH_V2], { account: owner.account }),
        registry,
        "NotFound",
      );
      await viem.assertions.revertWithCustomError(
        registry.write.grantAccess([MISSING_ID, alice.account.address, RECORD_ROLES.VIEW, 0n], {
          account: owner.account,
        }),
        registry,
        "NotFound",
      );
      await viem.assertions.revertWithCustomError(
        registry.write.grantFolderAccess([MISSING_ID, alice.account.address, RECORD_ROLES.VIEW, 0n], {
          account: owner.account,
        }),
        registry,
        "NotFound",
      );
      await viem.assertions.revertWithCustomError(
        registry.write.revokeAccess([MISSING_ID, alice.account.address], { account: owner.account }),
        registry,
        "NotFound",
      );
      await viem.assertions.revertWithCustomError(
        registry.write.revokeFolderAccess([MISSING_ID, alice.account.address], { account: owner.account }),
        registry,
        "NotFound",
      );

      await viem.assertions.revertWithCustomError(
        registry.read.getVersion([MISSING_ID, 1]),
        registry,
        "NotFound",
      );
      await viem.assertions.revertWithCustomError(
        registry.read.getVersion([DOC_ID, 0]),
        registry,
        "NotFound",
      );
      await viem.assertions.revertWithCustomError(
        registry.read.getVersion([DOC_ID, 2]),
        registry,
        "NotFound",
      );

      assert.equal(await registry.read.getRole([MISSING_ID, owner.account.address]), RECORD_ROLES.NONE);
      assert.equal(await registry.read.getRole([DOC_ID, zeroAddress]), RECORD_ROLES.NONE);
      assert.equal(await registry.read.hasAccess([MISSING_ID, owner.account.address, RECORD_ROLES.VIEW]), false);
      assert.equal(await registry.read.hasAccess([DOC_ID, owner.account.address, RECORD_ROLES.NONE]), false);
    });
  });

  describe("Access grants, validation, and revocations", () => {
    it("reverts when a non-owner tries to grant or revoke document or folder access", async () => {
      const { registry } = await networkHelpers.loadFixture(seededFixture);

      await viem.assertions.revertWithCustomError(
        registry.write.grantAccess([DOC_ID, bob.account.address, RECORD_ROLES.VIEW, 0n], {
          account: stranger.account,
        }),
        registry,
        "NotOwner",
      );
      await viem.assertions.revertWithCustomError(
        registry.write.grantFolderAccess([FOLDER_ID, bob.account.address, RECORD_ROLES.VIEW, 0n], {
          account: stranger.account,
        }),
        registry,
        "NotOwner",
      );
      await viem.assertions.revertWithCustomError(
        registry.write.revokeAccess([DOC_ID, alice.account.address], { account: stranger.account }),
        registry,
        "NotOwner",
      );
      await viem.assertions.revertWithCustomError(
        registry.write.revokeFolderAccess([FOLDER_ID, alice.account.address], { account: stranger.account }),
        registry,
        "NotOwner",
      );
    });

    it("validates grantee, role, and expiry on grant and revoke", async () => {
      const { registry } = await networkHelpers.loadFixture(seededFixture);
      const now = await networkHelpers.time.latest();

      await viem.assertions.revertWithCustomError(
        registry.write.grantAccess([DOC_ID, zeroAddress, RECORD_ROLES.VIEW, 0n], { account: owner.account }),
        registry,
        "InvalidGrantee",
      );
      await viem.assertions.revertWithCustomError(
        registry.write.grantAccess([DOC_ID, owner.account.address, RECORD_ROLES.VIEW, 0n], {
          account: owner.account,
        }),
        registry,
        "InvalidGrantee",
      );
      await viem.assertions.revertWithCustomError(
        registry.write.grantAccess([DOC_ID, alice.account.address, RECORD_ROLES.NONE, 0n], {
          account: owner.account,
        }),
        registry,
        "InvalidRole",
      );
      await viem.assertions.revertWithCustomError(
        registry.write.grantAccess([DOC_ID, alice.account.address, RECORD_ROLES.VIEW, BigInt(now)], {
          account: owner.account,
        }),
        registry,
        "InvalidExpiry",
      );
      await viem.assertions.revertWithCustomError(
        registry.write.revokeAccess([DOC_ID, zeroAddress], { account: owner.account }),
        registry,
        "InvalidGrantee",
      );
      await viem.assertions.revertWithCustomError(
        registry.write.revokeFolderAccess([FOLDER_ID, owner.account.address], { account: owner.account }),
        registry,
        "InvalidGrantee",
      );
    });

    it("denies addVersion for VIEW and allows addVersion for EDIT and owner", async () => {
      const { registry } = await networkHelpers.loadFixture(seededFixture);

      await viem.assertions.emitWithArgs(
        registry.write.grantAccess([DOC_ID, alice.account.address, RECORD_ROLES.VIEW, 0n], {
          account: owner.account,
        }),
        registry,
        "AccessGranted",
        [DOC_ID, getAddress(alice.account.address), RECORD_ROLES.VIEW, 0n],
      );

      assert.equal(await registry.read.hasAccess([DOC_ID, alice.account.address, RECORD_ROLES.VIEW]), true);
      assert.equal(await registry.read.hasAccess([DOC_ID, alice.account.address, RECORD_ROLES.EDIT]), false);

      await viem.assertions.revertWithCustomError(
        registry.write.addVersion([DOC_ID, HASH_V2], { account: alice.account }),
        registry,
        "NotAllowed",
      );

      await registry.write.grantAccess([DOC_ID, bob.account.address, RECORD_ROLES.EDIT, 0n], {
        account: owner.account,
      });

      await viem.assertions.revertWithCustomError(
        registry.write.addVersion([DOC_ID, zeroHash], { account: bob.account }),
        registry,
        "NotAllowed",
      );

      await viem.assertions.emitWithArgs(
        registry.write.addVersion([DOC_ID, HASH_V2], { account: bob.account }),
        registry,
        "VersionAdded",
        [DOC_ID, 2, HASH_V2, getAddress(bob.account.address)],
      );

      const [v2Hash, v2Author, v2CreatedAt] = await registry.read.getVersion([DOC_ID, 2]);
      assert.equal(v2Hash, HASH_V2);
      assert.equal(getAddress(v2Author), getAddress(bob.account.address));
      assert.ok(v2CreatedAt > 0n);

      await viem.assertions.emitWithArgs(
        registry.write.revokeAccess([DOC_ID, bob.account.address], { account: owner.account }),
        registry,
        "AccessRevoked",
        [DOC_ID, getAddress(bob.account.address)],
      );

      assert.equal(await registry.read.getRole([DOC_ID, bob.account.address]), RECORD_ROLES.NONE);
      await viem.assertions.revertWithCustomError(
        registry.write.addVersion([DOC_ID, HASH_V3], { account: bob.account }),
        registry,
        "NotAllowed",
      );
    });

    it("expires document and folder permissions after advancing block time", async () => {
      const { registry } = await networkHelpers.loadFixture(seededFixture);
      const now = await networkHelpers.time.latest();
      const docExpiry = BigInt(now + 120);
      const folderExpiry = BigInt(now + 240);

      await registry.write.grantAccess([DOC_ID, alice.account.address, RECORD_ROLES.EDIT, docExpiry], {
        account: owner.account,
      });
      await registry.write.grantFolderAccess([FOLDER_ID, bob.account.address, RECORD_ROLES.VIEW, folderExpiry], {
        account: owner.account,
      });

      assert.equal(await registry.read.getRole([DOC_ID, alice.account.address]), RECORD_ROLES.EDIT);
      assert.equal(await registry.read.getRole([DOC_ID, bob.account.address]), RECORD_ROLES.VIEW);

      await networkHelpers.time.increaseTo(docExpiry);
      assert.equal(await registry.read.getRole([DOC_ID, alice.account.address]), RECORD_ROLES.NONE);
      assert.equal(await registry.read.hasAccess([DOC_ID, alice.account.address, RECORD_ROLES.VIEW]), false);
      await viem.assertions.revertWithCustomError(
        registry.write.addVersion([DOC_ID, HASH_V2], { account: alice.account }),
        registry,
        "NotAllowed",
      );
      assert.equal(await registry.read.getRole([DOC_ID, bob.account.address]), RECORD_ROLES.VIEW);

      await networkHelpers.time.increaseTo(folderExpiry);
      assert.equal(await registry.read.getRole([DOC_ID, bob.account.address]), RECORD_ROLES.NONE);
    });

    it("inherits folder permissions and keeps folder access when file access is revoked", async () => {
      const { registry } = await networkHelpers.loadFixture(seededFixture);

      await viem.assertions.emitWithArgs(
        registry.write.grantFolderAccess([FOLDER_ID, alice.account.address, RECORD_ROLES.VIEW, 0n], {
          account: owner.account,
        }),
        registry,
        "FolderAccessGranted",
        [FOLDER_ID, getAddress(alice.account.address), RECORD_ROLES.VIEW, 0n],
      );

      // Folder VIEW applies to existing documents in the folder.
      assert.equal(await registry.read.getRole([DOC_ID, alice.account.address]), RECORD_ROLES.VIEW);
      assert.equal(await registry.read.hasAccess([DOC_ID, alice.account.address, RECORD_ROLES.VIEW]), true);

      // Granting file EDIT elevates effective role to EDIT; revoking file access leaves folder VIEW intact.
      await registry.write.grantAccess([DOC_ID, alice.account.address, RECORD_ROLES.EDIT, 0n], {
        account: owner.account,
      });
      assert.equal(await registry.read.getRole([DOC_ID, alice.account.address]), RECORD_ROLES.EDIT);

      await registry.write.revokeAccess([DOC_ID, alice.account.address], { account: owner.account });
      assert.equal(await registry.read.getRole([DOC_ID, alice.account.address]), RECORD_ROLES.VIEW);
      assert.equal(await registry.read.hasAccess([DOC_ID, alice.account.address, RECORD_ROLES.VIEW]), true);
      assert.equal(await registry.read.hasAccess([DOC_ID, alice.account.address, RECORD_ROLES.EDIT]), false);

      // Folder EDIT overrides file VIEW (higher role wins).
      await registry.write.grantAccess([DOC_ID, bob.account.address, RECORD_ROLES.VIEW, 0n], {
        account: owner.account,
      });
      await registry.write.grantFolderAccess([FOLDER_ID, bob.account.address, RECORD_ROLES.EDIT, 0n], {
        account: owner.account,
      });
      assert.equal(await registry.read.getRole([DOC_ID, bob.account.address]), RECORD_ROLES.EDIT);

      // Revoking folder access emits FolderAccessRevoked and drops bob back to file VIEW.
      await viem.assertions.emitWithArgs(
        registry.write.revokeFolderAccess([FOLDER_ID, bob.account.address], { account: owner.account }),
        registry,
        "FolderAccessRevoked",
        [FOLDER_ID, getAddress(bob.account.address)],
      );
      assert.equal(await registry.read.getRole([DOC_ID, bob.account.address]), RECORD_ROLES.VIEW);
    });
  });
});
