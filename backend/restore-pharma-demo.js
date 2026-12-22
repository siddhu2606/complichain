import 'dotenv/config';
import crypto from 'node:crypto';
import { createConnection } from 'node:net';
import { copyFile, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Contract, JsonRpcProvider } from 'ethers';
import { DEMO_IDENTITIES, demoAddress, requiredDemoSeed } from './demo-identities.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.join(here, 'db.json');
const CONFIG_PATH = path.join(here, 'contract-config.json');
const UPLOAD_DIR = path.join(here, 'uploads');
const EXPLORER_PREFIX = process.env.MST_EXPLORER_TX_PREFIX;
const ZERO_HASH = `0x${'0'.repeat(64)}`;

const DOCUMENTS = [
  {
    id: 'pharma-demo-coa-paracetamol',
    title: 'CoA — Paracetamol IP — Batch PCM-2026-A09',
    documentType: 'COA',
    category: 'CoA',
    departmentId: 'qa',
    issuerOrgId: 'demo-priya',
    issuerName: 'Deccan Fine Chemicals Ltd. (synthetic demo identity)',
    batchId: 'PCM-2026-A09',
    versions: [{
      versionNumber: 1,
      storageName: 'pharma-demo-coa-paracetamol-v1.pdf',
      fileName: 'CoA_Paracetamol_IP_Batch_PCM2026A.pdf',
      issueOffsetDays: -1,
      expiryOffsetDays: 364,
    }],
  },
  {
    id: 'pharma-demo-gmp-solapur-unit2',
    title: 'DEMO GMP Record — Solapur Unit 2 — MH_DRUGS_881',
    documentType: 'GMP',
    category: 'GMP_LICENSE',
    departmentId: 'qa',
    issuerOrgId: 'demo-priya',
    issuerName: 'Synthetic demonstration record — not an issuing authority',
    batchId: 'MH_DRUGS_881',
    versions: [{
      versionNumber: 1,
      storageName: 'pharma-demo-gmp-solapur-unit2-v1.pdf',
      fileName: 'GMP_Certificate_Solapur_Unit2_MH_DRUGS_881.pdf',
      fromPdfDates: true,
    }],
  },
  {
    id: 'pharma-demo-sop-014',
    title: 'SOP-014 — Sterile Area Environmental Monitoring',
    documentType: 'SOP',
    category: 'SOP',
    departmentId: 'qa',
    issuerOrgId: 'demo-priya',
    issuerName: 'CompliChain synthetic demo content',
    batchId: 'SOP-014',
    versions: [
      {
        versionNumber: 1,
        storageName: 'pharma-demo-sop-014-v1.pdf',
        fileName: 'SOP_014_Sterile_Area_Environmental_Monitoring_v1_ARCHIVE.pdf',
        issueOffsetDays: -367,
        expiryOffsetDays: -2,
      },
      {
        versionNumber: 2,
        storageName: 'pharma-demo-sop-014-v2.pdf',
        fileName: 'SOP_014_Sterile_Area_Environmental_Monitoring_v2.pdf',
        issueOffsetDays: -2,
        expiryOffsetDays: 363,
      },
    ],
  },
  {
    id: 'pharma-demo-capa-cold-storage',
    title: 'CAPA-2026-04 — Cold Storage Excursion Review',
    documentType: 'CAPA',
    category: 'CAPA',
    departmentId: 'qa',
    issuerOrgId: 'demo-priya',
    issuerName: 'CompliChain synthetic demo content',
    batchId: 'CAPA-2026-04',
    versions: [{
      versionNumber: 1,
      storageName: 'pharma-demo-capa-cold-storage-v1.pdf',
      fileName: 'CAPA_2026_04_Cold_Storage_Excursion_Audit.pdf',
      issueOffsetDays: -1,
      expiryOffsetDays: 364,
    }],
  },
];

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function sortEvents(events) {
  return events.sort((left, right) =>
    left.blockNumber - right.blockNumber ||
    (left.index ?? left.logIndex ?? 0) - (right.index ?? right.logIndex ?? 0)
  );
}

function isoFromUnix(value) {
  return new Date(Number(value) * 1000).toISOString();
}

function dateOffset(timestamp, offsetDays) {
  const date = new Date(Number(timestamp) * 1000);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

function parseGmpDates(buffer) {
  const text = buffer.toString('latin1');
  const issueDate = /Issue date:\s*(\d{4}-\d{2}-\d{2})/.exec(text)?.[1];
  const expiryDate = /Example expiry date:\s*(\d{4}-\d{2}-\d{2})/.exec(text)?.[1];
  if (!issueDate || !expiryDate) {
    throw new Error('The saved GMP PDF does not contain its original issue and expiry dates.');
  }
  return { issueDate, expiryDate };
}

function statusName(value) {
  return ['PENDING', 'QA_APPROVED', 'REJECTED', 'SUPERSEDED', 'REVOKED'][Number(value)] || 'UNKNOWN';
}

function approvalName(value) {
  const approval = {
    PENDING: 'PENDING_APPROVAL',
    QA_APPROVED: 'APPROVED',
    REJECTED: 'REJECTED',
    SUPERSEDED: 'APPROVED',
    REVOKED: 'REVOKED',
  }[value];
  if (!approval) throw new Error(`Unsupported on-chain document status ${value}.`);
  return approval;
}

function explorerUrl(txHash, prefix) {
  return `${prefix || EXPLORER_PREFIX || 'https://testnet.mstscan.com/tx/'}${txHash}`;
}

function assertBackendStopped() {
  const port = Number(process.env.PORT || 4000);
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    socket.setTimeout(750);
    socket.once('connect', () => {
      socket.destroy();
      reject(new Error(`Port ${port} is accepting connections. Stop the CompliChain backend before restoring db.json.`));
    });
    socket.once('error', (error) => {
      if (error.code === 'ECONNREFUSED') resolve();
      else reject(error);
    });
    socket.once('timeout', () => {
      socket.destroy();
      reject(new Error(`Could not confirm that backend port ${port} is stopped. No database changes were made.`));
    });
  });
}

async function loadDatabase() {
  const database = JSON.parse(await readFile(DB_PATH, 'utf8'));
  for (const key of ['departments', 'users', 'documents', 'versions', 'approvals', 'notifications', 'auditEvents', 'ledgerEvents']) {
    if (!Array.isArray(database[key])) throw new Error(`db.json is missing the ${key} array.`);
  }
  for (const identity of DEMO_IDENTITIES) {
    if (!database.users.some((user) => user.id === identity.id)) {
      database.users.push({
        ...identity,
        walletAddress: demoAddress(identity.id),
        isActive: true,
      });
    }
  }
  const targetIds = new Set(DOCUMENTS.map((document) => document.id));
  if (database.documents.some((document) => targetIds.has(document.id))) {
    throw new Error('At least one pharma demo document already exists in db.json. Refusing to overwrite it.');
  }
  const targetVersionIds = new Set(DOCUMENTS.flatMap((document) =>
    document.versions.map((version) => `${document.id}-v${version.versionNumber}`)
  ));
  if (database.versions.some((version) => targetVersionIds.has(version.id))) {
    throw new Error('At least one pharma demo version already exists in db.json. Refusing to overwrite it.');
  }
  return database;
}

async function inspectOnChain(contract, hash) {
  const hashBytes = `0x${hash}`;
  const record = await contract.verifyDocument(hashBytes);
  if (!record[0]) throw new Error(`Saved file hash ${hash} is not registered at the configured contract.`);

  const [logged, renewedTo, renewedFrom, decisions, supplierCoSigns] = await Promise.all([
    contract.queryFilter(contract.filters.DocumentLogged(hashBytes), 0, 'latest'),
    contract.queryFilter(contract.filters.DocumentRenewed(null, hashBytes), 0, 'latest'),
    contract.queryFilter(contract.filters.DocumentRenewed(hashBytes, null), 0, 'latest'),
    contract.queryFilter(contract.filters.DocumentDecision(hashBytes), 0, 'latest'),
    contract.queryFilter(contract.filters.SupplierCoSigned(hashBytes), 0, 'latest'),
  ]);
  const registrations = sortEvents([...logged, ...renewedTo]);
  if (registrations.length !== 1) {
    throw new Error(`Expected one registration event for ${hash}, found ${registrations.length}.`);
  }

  return {
    hash,
    record,
    registration: registrations[0],
    renewedFrom: sortEvents(renewedFrom),
    decisions: sortEvents(decisions),
    supplierCoSigns: sortEvents(supplierCoSigns),
    events: sortEvents([...registrations, ...decisions, ...supplierCoSigns]),
  };
}

function ledgerEntry(documentId, action, event, versionNumber, details, prefix) {
  const timestamp = event.args.timestamp;
  const txHash = event.transactionHash;
  const index = event.index ?? event.logIndex ?? 0;
  return {
    id: `restore-${txHash}-${index}-${documentId}-${action}`,
    documentId,
    source: 'LEDGER',
    action,
    timestamp: isoFromUnix(timestamp),
    transactionId: txHash,
    explorerUrl: explorerUrl(txHash, prefix),
    version: versionNumber,
    details,
    sample: false,
  };
}

function restoredEventAction(event) {
  const name = event.fragment.name;
  if (name === 'DocumentLogged') return 'FINGERPRINT_REGISTERED';
  if (name === 'DocumentRenewed') return 'DOCUMENT_RENEWED';
  if (name === 'SupplierCoSigned') return 'SUPPLIER_COSIGNED';
  if (name === 'DocumentDecision') {
    return {
      1: 'DOCUMENT_APPROVED',
      2: 'DOCUMENT_REJECTED',
      4: 'DOCUMENT_REVOKED',
    }[Number(event.args.status)] || 'DOCUMENT_DECISION';
  }
  throw new Error(`Unsupported registry event ${name}.`);
}

function eventDetails(event, hash) {
  const name = event.fragment.name;
  if (name === 'DocumentLogged') {
    return {
      sha256Hash: hash,
      uploaderWallet: event.args.uploaderWallet,
      entityAddress: event.args.entity,
      supplierWallet: event.args.supplierWallet,
      category: event.args.category,
    };
  }
  if (name === 'DocumentRenewed') {
    return {
      sha256Hash: hash,
      previousHash: String(event.args.previousDocumentHash).slice(2).toLowerCase(),
      uploaderWallet: event.args.uploaderWallet,
      entityAddress: event.args.entity,
      supplierWallet: event.args.supplierWallet,
    };
  }
  if (name === 'DocumentDecision') {
    return {
      sha256Hash: hash,
      chainStatus: statusName(event.args.status),
      reasonHash: event.args.reasonHash,
      qaSignerWallet: event.args.qaSignerWallet,
    };
  }
  return {
    sha256Hash: hash,
    supplierWallet: event.args.supplierWallet,
    supplierSignatureHash: event.args.supplierSignatureHash,
  };
}

function makeVersion(documentDefinition, versionDefinition, inspected, bytes, previousVersionId, previousHash, prefix) {
  const record = inspected.record;
  const registration = inspected.registration;
  const createdAt = isoFromUnix(registration.args.timestamp);
  const gmpDates = versionDefinition.fromPdfDates ? parseGmpDates(bytes) : null;
  const issueDate = gmpDates?.issueDate || dateOffset(
    registration.args.timestamp,
    versionDefinition.issueOffsetDays
  );
  const expiryDate = gmpDates?.expiryDate || dateOffset(
    registration.args.timestamp,
    versionDefinition.expiryOffsetDays
  );
  const fileId = `${documentDefinition.id}-v${versionDefinition.versionNumber}`;

  return {
    id: fileId,
    documentId: documentDefinition.id,
    versionNumber: versionDefinition.versionNumber,
    versionLabel: `v${versionDefinition.versionNumber}.0`,
    sha256Hash: inspected.hash,
    storageKey: path.join('uploads', versionDefinition.storageName),
    previousVersionId,
    previousHash,
    createdAt,
    issueDate,
    expiryDate,
    fileName: versionDefinition.fileName,
    fileSize: bytes.length,
    documentType: documentDefinition.documentType,
    category: record[4],
    batchId: documentDefinition.batchId,
    entityAddress: record[2],
    supplierWallet: record[3],
    supplierCoSigned: Boolean(record[15]),
    supplierTxHash: inspected.supplierCoSigns[0]?.transactionHash || null,
    blockchainStatus: 'REGISTERED',
    txHash: registration.transactionHash,
    explorerUrl: explorerUrl(registration.transactionHash, prefix),
    chainStatus: statusName(record[7]),
    seedTag: 'complichain-pharma-demo-v1',
  };
}

function makeApprovals(database, documentDefinition, version, inspected, prefix) {
  for (const event of inspected.decisions) {
    const chainStatus = statusName(event.args.status);
    const decision = {
      QA_APPROVED: 'APPROVED',
      REJECTED: 'REJECTED',
      REVOKED: 'REVOKED',
    }[chainStatus];
    if (!decision) continue;

    const signer = String(event.args.qaSignerWallet).toLowerCase();
    const approver = database.users.find((user) =>
      String(user.walletAddress || '').toLowerCase() === signer
    );
    const txHash = event.transactionHash;
    database.approvals.push({
      id: `restore-${txHash}-${event.index ?? event.logIndex ?? 0}`,
      documentId: documentDefinition.id,
      versionNumber: version.versionNumber,
      approverId: approver ? approver.id : null,
      decision,
      comments: '',
      reason: '',
      reasonUnavailable: true,
      reasonHash: event.args.reasonHash,
      sha256Hash: inspected.hash,
      qaSignerWallet: event.args.qaSignerWallet,
      decidedAt: isoFromUnix(event.args.timestamp),
      txHash,
      explorerUrl: explorerUrl(txHash, prefix),
    });
  }
}

async function main() {
  requiredDemoSeed();
  await assertBackendStopped();
  const database = await loadDatabase();
  const config = JSON.parse(await readFile(CONFIG_PATH, 'utf8'));
  if (!config.address || !Array.isArray(config.abi)) {
    throw new Error('contract-config.json must contain the deployed address and ABI.');
  }

  const rpcUrl = process.env.MST_RPC_URL || config.rpcUrl;
  const chainId = Number(process.env.MST_CHAIN_ID || config.chainId || 91562037);
  const provider = new JsonRpcProvider(rpcUrl, chainId);
  try {
    const network = await provider.getNetwork();
    if (network.chainId !== BigInt(chainId)) {
      throw new Error(`RPC chain ID ${network.chainId} does not match configured chain ID ${chainId}.`);
    }
    const contract = new Contract(config.address, config.abi, provider);
    const prefix = config.explorerTxPrefix || EXPLORER_PREFIX;
    const loadedFiles = new Map();

    for (const document of DOCUMENTS) {
      for (const version of document.versions) {
        const filePath = path.join(UPLOAD_DIR, version.storageName);
        const bytes = await readFile(filePath);
        const hash = sha256(bytes);
        const inspected = await inspectOnChain(contract, hash);
        if (inspected.record[4] !== document.category ||
            Number(inspected.record[5]) !== version.versionNumber) {
          throw new Error(`On-chain metadata does not match the saved ${version.fileName}.`);
        }
        loadedFiles.set(`${document.id}-v${version.versionNumber}`, { version, bytes, inspected });
      }
    }

    for (const documentDefinition of DOCUMENTS) {
      const restoredVersions = [];
      for (const versionDefinition of documentDefinition.versions) {
        const key = `${documentDefinition.id}-v${versionDefinition.versionNumber}`;
        const { bytes, inspected } = loadedFiles.get(key);
        const previous = versionDefinition.versionNumber > 1
          ? loadedFiles.get(`${documentDefinition.id}-v${versionDefinition.versionNumber - 1}`)
          : null;
        if (previous && String(inspected.record[6]).toLowerCase() !== `0x${previous.inspected.hash}`.toLowerCase()) {
          throw new Error(`On-chain version lineage does not match ${versionDefinition.fileName}.`);
        }
        const version = makeVersion(
          documentDefinition,
          versionDefinition,
          inspected,
          bytes,
          previous ? `${documentDefinition.id}-v${versionDefinition.versionNumber - 1}` : null,
          previous ? previous.inspected.hash : null,
          prefix
        );
        restoredVersions.push(version);
        database.versions.push(version);

        for (const event of inspected.events) {
          const action = restoredEventAction(event);
          database.ledgerEvents.push(ledgerEntry(
            documentDefinition.id,
            action,
            event,
            version.versionNumber,
            eventDetails(event, inspected.hash),
            prefix
          ));
        }
        for (const event of inspected.renewedFrom) {
          database.ledgerEvents.push(ledgerEntry(
            documentDefinition.id,
            'DOCUMENT_SUPERSEDED',
            event,
            version.versionNumber,
            {
              previousHash: inspected.hash,
              replacementHash: String(event.args.documentHash).slice(2).toLowerCase(),
            },
            prefix
          ));
        }
        makeApprovals(database, documentDefinition, version, inspected, prefix);
      }

      const currentVersion = restoredVersions[restoredVersions.length - 1];
      const currentInspection = loadedFiles.get(currentVersion.id).inspected;
      const record = currentInspection.record;
      const allDocumentEvents = restoredVersions.flatMap((version) => {
        const inspection = loadedFiles.get(version.id).inspected;
        return inspection.events;
      });
      const lastEvent = sortEvents(allDocumentEvents).at(-1) || currentInspection.registration;
      const supplierEvent = currentInspection.supplierCoSigns.at(-1);
      const document = {
        id: documentDefinition.id,
        seedTag: 'complichain-pharma-demo-v1',
        title: documentDefinition.title,
        documentType: documentDefinition.documentType,
        category: currentVersion.category,
        departmentId: documentDefinition.departmentId,
        issuerOrgId: documentDefinition.issuerOrgId,
        issuerName: documentDefinition.issuerName,
        batchId: documentDefinition.batchId,
        entityAddress: record[2],
        supplierWallet: record[3],
        supplierCoSigned: Boolean(record[15]),
        supplierSignatureHash: String(record[14]).toLowerCase() === ZERO_HASH ? null : record[14],
        supplierCoSignedAt: record[11] ? isoFromUnix(record[11]) : null,
        supplierTxHash: supplierEvent ? supplierEvent.transactionHash : null,
        supplierExplorerUrl: supplierEvent ? explorerUrl(supplierEvent.transactionHash, prefix) : null,
        uploadedBy: 'priya',
        uploaderWallet: record[1],
        createdAt: restoredVersions[0].createdAt,
        submittedAt: currentVersion.createdAt,
        currentVersionId: currentVersion.id,
        versionNumber: currentVersion.versionNumber,
        versionLabel: currentVersion.versionLabel,
        sha256Hash: currentVersion.sha256Hash,
        storageKey: currentVersion.storageKey,
        issueDate: currentVersion.issueDate,
        expiryDate: currentVersion.expiryDate,
        fileName: currentVersion.fileName,
        fileSize: currentVersion.fileSize,
        approvalStatus: approvalName(statusName(record[7])),
        blockchainStatus: 'REGISTERED',
        txHash: lastEvent.transactionHash,
        explorerUrl: explorerUrl(lastEvent.transactionHash, prefix),
      };
      database.documents.push(document);
      database.auditEvents.push({
        id: crypto.randomUUID(),
        actorId: null,
        action: 'LOCAL_METADATA_RESTORED_FROM_CHAIN',
        documentId: document.id,
        timestamp: new Date().toISOString(),
        correlationId: crypto.randomUUID(),
        details: {
          versionsRestored: restoredVersions.length,
          reasonPreimagesRecovered: false,
        },
      });
    }

    const gmpDocument = database.documents.find((document) => document.id === 'pharma-demo-gmp-solapur-unit2');
    for (const offsetDays of [7, 0]) {
      const [year, month, day] = gmpDocument.expiryDate.split('-').map(Number);
      const scheduledAt = new Date(Date.UTC(year, month - 1, day, 3, 30) - offsetDays * 86400000);
      database.notifications.push({
        id: crypto.randomUUID(),
        documentId: gmpDocument.id,
        versionNumber: gmpDocument.versionNumber,
        offsetDays,
        scheduledAt: scheduledAt.toISOString(),
        sentAt: null,
        status: 'SCHEDULED',
        retryCount: 0,
      });
    }

    database.schemaVersion = Math.max(Number(database.schemaVersion || 1), 2);
    const backupPath = `${DB_PATH}.restore-${Date.now()}.bak`;
    await copyFile(DB_PATH, backupPath);
    const temporaryPath = `${DB_PATH}.restore-${process.pid}.tmp`;
    try {
      await writeFile(temporaryPath, `${JSON.stringify(database, null, 2)}\n`, 'utf8');
      await rename(temporaryPath, DB_PATH);
    } finally {
      await unlink(temporaryPath).catch((error) => {
        if (error.code !== 'ENOENT') throw error;
      });
    }

    console.log(`Restored ${DOCUMENTS.length} pharma demo documents and ${database.versions.length} versions from MST records.`);
    console.log('No blockchain transactions were sent. Decision reasons and salts could not be recovered.');
    console.log(`Previous database preserved at ${backupPath}`);
  } finally {
    provider.destroy();
  }
}

main().catch((error) => {
  console.error(`Pharma metadata restore failed: ${error.message}`);
  process.exitCode = 1;
});
