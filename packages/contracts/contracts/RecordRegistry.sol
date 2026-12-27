// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IRecordRegistry} from "./IRecordRegistry.sol";

/**
 * @title RecordRegistry
 * @notice Quan ly thu muc, ho so, phien ban va phan quyen truy cap ho so so on-chain.
 * @dev Khong dung Ownable (khong co quan tri vien toan cuc); moi quyen thuoc ve chu so huu thu muc/ho so.
 *      Chi dung mapping de tra cuu O(1), khong dung vong lap tren mang khong gioi han.
 */
contract RecordRegistry is IRecordRegistry {
    struct Folder {
        address owner;
    }

    struct Document {
        address owner;
        uint32 versionCount;
        bytes32 folderId;
    }

    struct Version {
        bytes32 cipherHash;
        address author;
        uint64 createdAt;
    }

    struct Permission {
        Role role;
        uint64 expiresAt;
    }

    mapping(bytes32 folderId => Folder) private _folders;
    mapping(bytes32 docId => Document) private _documents;
    mapping(bytes32 docId => mapping(uint32 version => Version)) private _versions;
    mapping(bytes32 docId => mapping(address grantee => Permission)) private _docPermissions;
    mapping(bytes32 folderId => mapping(address grantee => Permission)) private _folderPermissions;

    /// @notice Dang ky thu muc moi voi chu so huu la `msg.sender`.
    function registerFolder(bytes32 folderId) external override {
        if (folderId == bytes32(0)) revert NotAllowed();
        if (_folders[folderId].owner != address(0)) revert AlreadyExists();

        _folders[folderId] = Folder({owner: msg.sender});
        emit FolderRegistered(folderId, msg.sender);
    }

    /// @notice Dang ky ho so moi vao thu muc da ton tai (chi chu thu muc duoc phep) va luu phien ban 1.
    function registerDocument(bytes32 docId, bytes32 folderId, bytes32 cipherHash) external override {
        if (docId == bytes32(0) || folderId == bytes32(0) || cipherHash == bytes32(0)) {
            revert NotAllowed();
        }
        if (_documents[docId].owner != address(0)) revert AlreadyExists();

        address folderOwner = _folders[folderId].owner;
        if (folderOwner == address(0)) revert NotFound();
        if (folderOwner != msg.sender) revert NotOwner();

        _documents[docId] = Document({
            owner: msg.sender,
            versionCount: 1,
            folderId: folderId
        });
        _versions[docId][1] = Version({
            cipherHash: cipherHash,
            author: msg.sender,
            createdAt: uint64(block.timestamp)
        });

        emit DocumentRegistered(docId, folderId, msg.sender, cipherHash);
    }

    /// @notice Them phien ban moi cho ho so da ton tai (yeu cau quyen hieu luc toi thieu EDIT).
    function addVersion(bytes32 docId, bytes32 cipherHash) external override {
        Document storage doc = _documents[docId];
        if (doc.owner == address(0)) revert NotFound();
        if (cipherHash == bytes32(0)) revert NotAllowed();
        if (!_hasAccess(docId, msg.sender, Role.EDIT)) revert NotAllowed();

        uint32 nextVersion = ++doc.versionCount;
        _versions[docId][nextVersion] = Version({
            cipherHash: cipherHash,
            author: msg.sender,
            createdAt: uint64(block.timestamp)
        });

        emit VersionAdded(docId, nextVersion, cipherHash, msg.sender);
    }

    /// @notice Cap hoac cap nhat quyen truy cap tren mot ho so (chi chu so huu ho so).
    function grantAccess(bytes32 docId, address grantee, Role role, uint64 expiresAt) external override {
        address owner = _documents[docId].owner;
        _requireOwner(owner);
        _validateGrant(owner, grantee, role, expiresAt);

        _docPermissions[docId][grantee] = Permission({role: role, expiresAt: expiresAt});
        emit AccessGranted(docId, grantee, role, expiresAt);
    }

    /// @notice Cap hoac cap nhat quyen truy cap tren mot thu muc (chi chu so huu thu muc).
    function grantFolderAccess(bytes32 folderId, address grantee, Role role, uint64 expiresAt) external override {
        address owner = _folders[folderId].owner;
        _requireOwner(owner);
        _validateGrant(owner, grantee, role, expiresAt);

        _folderPermissions[folderId][grantee] = Permission({role: role, expiresAt: expiresAt});
        emit FolderAccessGranted(folderId, grantee, role, expiresAt);
    }

    /// @notice Thu hoi quyen truy cap truc tiep tren mot ho so (khong xoa quyen cap thu muc).
    function revokeAccess(bytes32 docId, address grantee) external override {
        address owner = _documents[docId].owner;
        _requireOwner(owner);
        _validateGrantee(owner, grantee);

        delete _docPermissions[docId][grantee];
        emit AccessRevoked(docId, grantee);
    }

    /// @notice Thu hoi quyen truy cap tren mot thu muc (chi chu so huu thu muc).
    function revokeFolderAccess(bytes32 folderId, address grantee) external override {
        address owner = _folders[folderId].owner;
        _requireOwner(owner);
        _validateGrantee(owner, grantee);

        delete _folderPermissions[folderId][grantee];
        emit FolderAccessRevoked(folderId, grantee);
    }

    /// @notice Tra ve quyen hieu luc cao nhat cua `user` doi voi `docId` (chu so huu luon la EDIT).
    function getRole(bytes32 docId, address user) external view override returns (Role) {
        return _getRole(docId, user);
    }

    /// @notice Kiem tra `user` co quyen hieu luc toi thieu `required` doi voi `docId` hay khong.
    function hasAccess(bytes32 docId, address user, Role required) external view override returns (bool) {
        return _hasAccess(docId, user, required);
    }

    /// @notice Doc thong tin phien ban `version` (danh so tu 1) cua `docId`.
    function getVersion(bytes32 docId, uint32 version)
        external
        view
        override
        returns (bytes32 cipherHash, address author, uint64 createdAt)
    {
        Document storage doc = _documents[docId];
        if (doc.owner == address(0)) revert NotFound();
        if (version == 0 || version > doc.versionCount) revert NotFound();

        Version storage v = _versions[docId][version];
        return (v.cipherHash, v.author, v.createdAt);
    }

    function _requireOwner(address owner) private view {
        if (owner == address(0)) revert NotFound();
        if (msg.sender != owner) revert NotOwner();
    }

    function _validateGrantee(address owner, address grantee) private pure {
        if (grantee == address(0) || grantee == owner) revert InvalidGrantee();
    }

    function _validateGrant(address owner, address grantee, Role role, uint64 expiresAt) private view {
        _validateGrantee(owner, grantee);
        if (role != Role.VIEW && role != Role.EDIT) revert InvalidRole();
        if (expiresAt != 0 && expiresAt <= block.timestamp) revert InvalidExpiry();
    }

    function _activeRole(Permission storage perm) private view returns (Role) {
        Role role = perm.role;
        if (role == Role.NONE) return Role.NONE;
        uint64 expiresAt = perm.expiresAt;
        if (expiresAt != 0 && expiresAt <= block.timestamp) return Role.NONE;
        return role;
    }

    function _getRole(bytes32 docId, address user) private view returns (Role) {
        Document storage doc = _documents[docId];
        address owner = doc.owner;
        if (owner == address(0) || user == address(0)) return Role.NONE;
        if (user == owner) return Role.EDIT;

        Role docRole = _activeRole(_docPermissions[docId][user]);
        if (docRole == Role.EDIT) return Role.EDIT;

        Role folderRole = _activeRole(_folderPermissions[doc.folderId][user]);
        return uint8(docRole) >= uint8(folderRole) ? docRole : folderRole;
    }

    function _hasAccess(bytes32 docId, address user, Role required) private view returns (bool) {
        if (required == Role.NONE) return false;
        return uint8(_getRole(docId, user)) >= uint8(required);
    }
}
