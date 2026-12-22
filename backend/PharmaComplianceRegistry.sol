// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract PharmaComplianceRegistry {
    enum Status {
        PENDING,
        QA_APPROVED,
        REJECTED,
        SUPERSEDED,
        REVOKED
    }

    struct DocumentRecord {
        address uploaderWallet;
        address entity;
        address supplierWallet;
        string category;
        uint256 version;
        bytes32 previousDocumentHash;
        Status status;
        uint64 createdAt;
        uint64 timestamp;
        uint64 qaTimestamp;
        uint64 supplierCoSignedAt;
        address qaApprover;
        bytes32 reasonHash;
        bytes32 supplierSignatureHash;
        bool supplierCoSigned;
        bool exists;
    }

    address public immutable owner;
    mapping(bytes32 => DocumentRecord) private records;
    mapping(address => bool) public authorizedUploaders;
    mapping(address => bool) public authorizedQaSigners;

    event SignerAuthorizationChanged(address indexed signer, bool canUpload, bool canApprove);
    event DocumentLogged(
        bytes32 indexed documentHash,
        address indexed uploaderWallet,
        address indexed entity,
        address supplierWallet,
        string category,
        uint256 version,
        bytes32 previousDocumentHash,
        uint64 timestamp
    );
    event DocumentDecision(
        bytes32 indexed documentHash,
        Status status,
        address indexed qaSignerWallet,
        bytes32 reasonHash,
        uint64 timestamp
    );
    event SupplierCoSigned(
        bytes32 indexed documentHash,
        address indexed supplierWallet,
        bytes32 supplierSignatureHash,
        uint64 timestamp
    );
    event DocumentRenewed(
        bytes32 indexed previousDocumentHash,
        bytes32 indexed documentHash,
        address indexed uploaderWallet,
        address entity,
        address supplierWallet,
        uint256 version,
        uint64 timestamp
    );

    error Unauthorized();
    error InvalidDocument();
    error InvalidState();

    constructor() {
        owner = msg.sender;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }

    modifier onlyUploader(address uploaderWallet) {
        if (msg.sender != uploaderWallet || !authorizedUploaders[uploaderWallet]) revert Unauthorized();
        _;
    }

    function setSignerAuthorization(address signer, bool canUpload, bool canApprove) external onlyOwner {
        if (signer == address(0)) revert InvalidDocument();
        authorizedUploaders[signer] = canUpload;
        authorizedQaSigners[signer] = canApprove;
        emit SignerAuthorizationChanged(signer, canUpload, canApprove);
    }

    function logDocument(
        bytes32 documentHash,
        address uploaderWallet,
        address entity,
        address supplierWallet,
        string calldata category,
        uint256 version
    ) external onlyUploader(uploaderWallet) {
        if (
            documentHash == bytes32(0) ||
            entity == address(0) ||
            bytes(category).length == 0 ||
            version != 1
        ) revert InvalidDocument();
        if (records[documentHash].exists) revert InvalidState();

        uint64 nowAt = uint64(block.timestamp);
        records[documentHash] = DocumentRecord({
            uploaderWallet: uploaderWallet,
            entity: entity,
            supplierWallet: supplierWallet,
            category: category,
            version: version,
            previousDocumentHash: bytes32(0),
            status: Status.PENDING,
            createdAt: nowAt,
            timestamp: nowAt,
            qaTimestamp: 0,
            supplierCoSignedAt: 0,
            qaApprover: address(0),
            reasonHash: bytes32(0),
            supplierSignatureHash: bytes32(0),
            supplierCoSigned: false,
            exists: true
        });

        emit DocumentLogged(
            documentHash,
            uploaderWallet,
            entity,
            supplierWallet,
            category,
            version,
            bytes32(0),
            nowAt
        );
    }

    function approveOrRejectDocument(
        bytes32 documentHash,
        address qaSignerWallet,
        bool approve,
        bytes32 reasonHash
    ) external {
        if (msg.sender != qaSignerWallet || !authorizedQaSigners[qaSignerWallet]) revert Unauthorized();
        DocumentRecord storage record = records[documentHash];
        if (!record.exists || record.status != Status.PENDING || reasonHash == bytes32(0)) revert InvalidState();
        if (approve && keccak256(bytes(record.category)) == keccak256(bytes("CoA")) && !record.supplierCoSigned) {
            revert InvalidState();
        }

        uint64 nowAt = uint64(block.timestamp);
        record.status = approve ? Status.QA_APPROVED : Status.REJECTED;
        record.timestamp = nowAt;
        record.qaTimestamp = nowAt;
        record.qaApprover = qaSignerWallet;
        record.reasonHash = reasonHash;

        emit DocumentDecision(documentHash, record.status, qaSignerWallet, reasonHash, nowAt);
    }

    function coSignBySupplier(
        bytes32 documentHash,
        address supplierWallet,
        bytes32 supplierSignatureHash
    ) external {
        DocumentRecord storage record = records[documentHash];
        if (
            msg.sender != supplierWallet ||
            supplierWallet == address(0) ||
            !record.exists ||
            record.status != Status.PENDING ||
            record.supplierCoSigned ||
            keccak256(bytes(record.category)) != keccak256(bytes("CoA")) ||
            supplierSignatureHash == bytes32(0) ||
            (record.supplierWallet != address(0) && record.supplierWallet != supplierWallet)
        ) revert InvalidState();

        uint64 nowAt = uint64(block.timestamp);
        record.supplierWallet = supplierWallet;
        record.supplierCoSigned = true;
        record.supplierSignatureHash = supplierSignatureHash;
        record.supplierCoSignedAt = nowAt;
        record.timestamp = nowAt;

        emit SupplierCoSigned(documentHash, supplierWallet, supplierSignatureHash, nowAt);
    }

    function renewDocument(
        bytes32 newDocumentHash,
        bytes32 previousDocumentHash,
        address uploaderWallet,
        address entity,
        address supplierWallet,
        string calldata category,
        uint256 version
    ) external onlyUploader(uploaderWallet) {
        DocumentRecord storage previous = records[previousDocumentHash];
        if (
            newDocumentHash == bytes32(0) ||
            entity == address(0) ||
            bytes(category).length == 0 ||
            !previous.exists ||
            previous.status == Status.SUPERSEDED ||
            previous.status == Status.REVOKED ||
            version != previous.version + 1 ||
            records[newDocumentHash].exists
        ) revert InvalidDocument();

        uint64 nowAt = uint64(block.timestamp);
        previous.status = Status.SUPERSEDED;
        previous.timestamp = nowAt;
        records[newDocumentHash] = DocumentRecord({
            uploaderWallet: uploaderWallet,
            entity: entity,
            supplierWallet: supplierWallet,
            category: category,
            version: version,
            previousDocumentHash: previousDocumentHash,
            status: Status.PENDING,
            createdAt: nowAt,
            timestamp: nowAt,
            qaTimestamp: 0,
            supplierCoSignedAt: 0,
            qaApprover: address(0),
            reasonHash: bytes32(0),
            supplierSignatureHash: bytes32(0),
            supplierCoSigned: false,
            exists: true
        });

        emit DocumentRenewed(
            previousDocumentHash,
            newDocumentHash,
            uploaderWallet,
            entity,
            supplierWallet,
            version,
            nowAt
        );
    }

    function revokeDocument(
        bytes32 documentHash,
        address qaSignerWallet,
        bytes32 reasonHash
    ) external {
        if (msg.sender != qaSignerWallet || !authorizedQaSigners[qaSignerWallet]) revert Unauthorized();
        DocumentRecord storage record = records[documentHash];
        if (!record.exists || record.status != Status.QA_APPROVED || reasonHash == bytes32(0)) revert InvalidState();

        uint64 nowAt = uint64(block.timestamp);
        record.status = Status.REVOKED;
        record.timestamp = nowAt;
        record.qaTimestamp = nowAt;
        record.qaApprover = qaSignerWallet;
        record.reasonHash = reasonHash;

        emit DocumentDecision(documentHash, record.status, qaSignerWallet, reasonHash, nowAt);
    }

    function verifyDocument(bytes32 documentHash)
        external
        view
        returns (
            bool exists,
            address uploaderWallet,
            address entity,
            address supplierWallet,
            string memory category,
            uint256 version,
            bytes32 previousDocumentHash,
            Status status,
            uint64 createdAt,
            uint64 timestamp,
            uint64 qaTimestamp,
            uint64 supplierCoSignedAt,
            address qaApprover,
            bytes32 reasonHash,
            bytes32 supplierSignatureHash,
            bool supplierCoSigned
        )
    {
        DocumentRecord storage record = records[documentHash];
        return (
            record.exists,
            record.uploaderWallet,
            record.entity,
            record.supplierWallet,
            record.category,
            record.version,
            record.previousDocumentHash,
            record.status,
            record.createdAt,
            record.timestamp,
            record.qaTimestamp,
            record.supplierCoSignedAt,
            record.qaApprover,
            record.reasonHash,
            record.supplierSignatureHash,
            record.supplierCoSigned
        );
    }
}
