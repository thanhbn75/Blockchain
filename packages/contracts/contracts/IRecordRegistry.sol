// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/**
 * @title IRecordRegistry
 * @notice Interface quan ly thu muc, ho so, phien ban va phan quyen truy cap on-chain.
 * @dev Khop 100% voi interface trong docs/README.md va bo sung 7 custom error theo Buoc 1 docs/README-THANH.md.
 */
interface IRecordRegistry {
    /// @notice Vai tro truy cap cho ho so hoac thu muc.
    enum Role {
        NONE,
        VIEW,
        EDIT
    }

    // --- Custom Errors ---

    /// @notice Tai nguyen (folderId, docId, hoac cipherHash phien ban) da ton tai.
    error AlreadyExists();

    /// @notice Khong tim thay thu muc, ho so hoac phien ban duoc yeu cau.
    error NotFound();

    /// @notice Nguoi goi khong phai chu so huu cua thu muc hoac ho so.
    error NotOwner();

    /// @notice Nguoi goi khong du quyen thuc hien thao tac (hoac du lieu dau vao khong hop le).
    error NotAllowed();

    /// @notice Dia chi nguoi nhan quyen khong hop le (vi du: address(0) hoac trung chu so huu).
    error InvalidGrantee();

    /// @notice Vai tro cap quyen khong hop le (vi du: Role.NONE).
    error InvalidRole();

    /// @notice Moc thoi gian het han khong hop le (phai bang 0 hoac lon hon block.timestamp).
    error InvalidExpiry();

    // --- Events ---

    event FolderRegistered(bytes32 indexed folderId, address indexed owner);
    event DocumentRegistered(bytes32 indexed docId, bytes32 indexed folderId, address indexed owner, bytes32 cipherHash);
    event VersionAdded(bytes32 indexed docId, uint32 version, bytes32 cipherHash, address indexed author);
    event AccessGranted(bytes32 indexed docId, address indexed grantee, Role role, uint64 expiresAt);
    event FolderAccessGranted(bytes32 indexed folderId, address indexed grantee, Role role, uint64 expiresAt);
    event AccessRevoked(bytes32 indexed docId, address indexed grantee);
    event FolderAccessRevoked(bytes32 indexed folderId, address indexed grantee);

    // --- External Functions ---

    function registerFolder(bytes32 folderId) external;
    function registerDocument(bytes32 docId, bytes32 folderId, bytes32 cipherHash) external;
    function addVersion(bytes32 docId, bytes32 cipherHash) external;
    function grantAccess(bytes32 docId, address grantee, Role role, uint64 expiresAt) external;
    function grantFolderAccess(bytes32 folderId, address grantee, Role role, uint64 expiresAt) external;
    function revokeAccess(bytes32 docId, address grantee) external;
    function revokeFolderAccess(bytes32 folderId, address grantee) external;

    function getRole(bytes32 docId, address user) external view returns (Role);
    function hasAccess(bytes32 docId, address user, Role required) external view returns (bool);
    function getVersion(bytes32 docId, uint32 version) external view
        returns (bytes32 cipherHash, address author, uint64 createdAt);
}
