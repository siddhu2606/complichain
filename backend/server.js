import 'dotenv/config';
import crypto from 'node:crypto';
import { access, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import multer from 'multer';
import QRCode from 'qrcode';
import { AbiCoder, Contract, JsonRpcProvider, ZeroAddress, isAddress, keccak256, toUtf8Bytes } from 'ethers';
import { DEMO_IDENTITIES, demoAddress, demoWallet, requiredDemoSeed } from './demo-identities.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.join(here, 'db.json');
const DB_TEMP_PATH = path.join(here, 'db.json.tmp');
const UPLOAD_DIR = path.join(here, 'uploads');
const CONFIG_PATH = path.join(here, 'contract-config.json');
const PORT = Number(process.env.PORT || 4000);
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ZERO_HASH = `0x${'0'.repeat(64)}`;
const APPROVAL_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'REVOKED'];
const BLOCKCHAIN_STATUSES = ['NOT_SUBMITTED', 'PENDING', 'REGISTERED', 'FAILED', 'UNKNOWN'];
const EXPIRY_STATES = ['VALID', 'EXPIRING', 'EXPIRED'];
const DOCUMENT_TYPES = [
  'CERTIFICATION',
  'LICENSE',
  'AUDIT_REPORT',
  'REGULATORY_APPROVAL',
  'POLICY',
  'COA',
  'GMP',
  'SOP',
  'CAPA',
];
const REMINDER_OFFSETS = [60, 30, 7, 0];

const DEPARTMENTS = [
  { id: 'qa', name: 'Quality Assurance' },
  { id: 'ra', name: 'Regulatory Affairs' },
  { id: 'ehs', name: 'Environment, Health & Safety' },
  { id: 'it', name: 'IT & Information Security' },
  { id: 'fin', name: 'Finance & Legal' },
  { id: 'scm', name: 'Supply Chain' },
];

const INITIAL_USERS = DEMO_IDENTITIES.map((user) => ({
  ...user,
  walletAddress: demoAddress(user.id),
  isActive: true,
}));

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let db;
let persistQueue = Promise.resolve();
let persistedDatabaseContents = null;
const sessions = new Map();
let chainConnection;

function initialDatabase() {
  return {
    schemaVersion: 2,
    seededAt: new Date().toISOString(),
    departments: DEPARTMENTS,
    users: INITIAL_USERS,
    documents: [],
    versions: [],
    approvals: [],
    notifications: [],
    auditEvents: [],
    ledgerEvents: [],
  };
}

async function loadDatabase() {
  await mkdir(UPLOAD_DIR, { recursive: true });
  requiredDemoSeed();
  try {
    const contents = await readFile(DB_PATH, 'utf8');
    db = JSON.parse(contents);
    persistedDatabaseContents = contents;
    for (const key of ['departments', 'users', 'documents', 'versions', 'approvals', 'notifications', 'auditEvents', 'ledgerEvents']) {
      if (!Array.isArray(db[key])) throw new Error(`db.json is missing the ${key} array.`);
    }
    let changed = false;
    for (const expected of INITIAL_USERS) {
      const existing = db.users.find((user) => user.id === expected.id || user.email === expected.email);
      if (existing) {
        if (!existing.walletAddress) changed = true;
        Object.assign(existing, expected, { isActive: existing.isActive !== false });
      } else {
        db.users.push(expected);
        changed = true;
      }
    }
    if (Number(db.schemaVersion || 1) < 2) changed = true;
    db.schemaVersion = Math.max(Number(db.schemaVersion || 1), 2);
    if (changed) await saveDatabase();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    db = initialDatabase();
    await saveDatabase();
  }
}

function saveDatabase() {
  const contents = `${JSON.stringify(db, null, 2)}\n`;
  persistQueue = persistQueue.catch(() => {}).then(async () => {
    let currentContents = null;
    try {
      currentContents = await readFile(DB_PATH, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (currentContents !== persistedDatabaseContents) {
      const error = new Error('db.json changed outside this backend process; refusing to overwrite newer data.');
      error.code = 'DATABASE_CHANGED_EXTERNALLY';
      throw error;
    }
    await writeFile(DB_TEMP_PATH, contents, 'utf8');
    await rename(DB_TEMP_PATH, DB_PATH);
    persistedDatabaseContents = contents;
  });
  return persistQueue;
}

function uuid() {
  return crypto.randomUUID();
}

function fail(status, code, message) {
  throw new ApiError(status, code, message);
}

function publicUser(user) {
  const department = db.departments.find((entry) => entry.id === user.departmentId);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    departmentId: user.departmentId,
    departmentName: department ? department.name : '',
    walletAddress: user.walletAddress,
    signerType: 'SERVER_CONTROLLED_DEMO_WALLET',
  };
}

function actorName(actorId) {
  if (!actorId) return 'System';
  const user = db.users.find((entry) => entry.id === actorId);
  return user ? user.name : 'Unknown user';
}

function can(user, action) {
  const permissions = {
    upload: ['ADMIN', 'COMPLIANCE_OFFICER', 'DEPARTMENT_USER', 'SUPPLIER'],
    decide: ['ADMIN', 'COMPLIANCE_OFFICER'],
    revoke: ['ADMIN', 'COMPLIANCE_OFFICER'],
    viewAudit: ['ADMIN', 'COMPLIANCE_OFFICER', 'AUDITOR'],
    viewAllDepartments: ['ADMIN', 'COMPLIANCE_OFFICER', 'AUDITOR'],
  };
  return (permissions[action] || []).includes(user.role);
}

function visibleDocuments(user) {
  return can(user, 'viewAllDepartments')
    ? db.documents
    : db.documents.filter((document) => document.departmentId === user.departmentId);
}

function getDocument(user, id) {
  const document = visibleDocuments(user).find((entry) => entry.id === id);
  if (!document) fail(404, 'NOT_FOUND', 'Document not found, or you do not have access to it.');
  return document;
}

function daysUntil(dateString) {
  if (!dateString) return null;
  const [year, month, day] = dateString.split('-').map(Number);
  const target = Date.UTC(year, month - 1, day);
  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((target - today) / 86400000);
}

function expiryState(dateString) {
  const remaining = daysUntil(dateString);
  if (remaining === null) return 'VALID';
  if (remaining < 0) return 'EXPIRED';
  if (remaining <= 30) return 'EXPIRING';
  return 'VALID';
}

function isAuditReady(document) {
  return document.approvalStatus === 'APPROVED' && expiryState(document.expiryDate) !== 'EXPIRED';
}

function documentView(document) {
  const department = db.departments.find((entry) => entry.id === document.departmentId);
  const uploader = db.users.find((entry) => entry.id === document.uploadedBy);
  return {
    ...document,
    departmentName: department ? department.name : '',
    uploadedByName: uploader ? uploader.name : 'Unknown',
    expiryState: expiryState(document.expiryDate),
    daysToExpiry: daysUntil(document.expiryDate),
    supplierCoSigned: document.supplierCoSigned === true,
    supplierWallet: document.supplierWallet || null,
  };
}

function eventView(event) {
  const document = event.documentId
    ? db.documents.find((entry) => entry.id === event.documentId)
    : null;
  return {
    ...event,
    actorName: actorName(event.actorId),
    documentTitle: document ? document.title : null,
  };
}

function addAudit(actorId, action, documentId, details = {}, correlationId = uuid()) {
  const event = {
    id: uuid(),
    actorId,
    action,
    documentId,
    timestamp: new Date().toISOString(),
    correlationId,
    details,
  };
  db.auditEvents.push(event);
  return event;
}

function runReminderJob() {
  const now = Date.now();
  let changed = false;
  for (const notification of db.notifications) {
    if (notification.status !== 'SCHEDULED' || new Date(notification.scheduledAt).getTime() > now) continue;
    notification.status = 'SENT';
    notification.sentAt = new Date().toISOString();
    const version = db.versions.find((entry) =>
      entry.documentId === notification.documentId && entry.versionNumber === notification.versionNumber
    );
    addAudit(null, 'REMINDER_SENT', notification.documentId, {
      offsetDays: notification.offsetDays,
      expiryDate: version ? version.expiryDate : null,
    });
    changed = true;
  }
  return changed;
}

async function requireAuth(req, res, next) {
  try {
    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const userId = sessions.get(token);
    const user = userId && db.users.find((entry) => entry.id === userId && entry.isActive);
    if (!user) fail(401, 'UNAUTHENTICATED', 'Your session has ended. Please sign in again.');
    req.user = user;
    if (runReminderJob()) await saveDatabase();
    next();
  } catch (error) {
    next(error);
  }
}

function requireRole(user, action, message) {
  if (!can(user, action)) fail(403, 'FORBIDDEN', message);
}

function parsePage(value, fallback, max = 5000) {
  const parsed = Number(value || fallback);
  return Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, max) : fallback;
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function parseBoolean(value) {
  return value === true || value === 'true' || value === '1' || value === 1;
}

function fileType(buffer) {
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') return 'PDF';
  if (buffer.length >= 4 && buffer[0] === 0x89 && buffer.subarray(1, 4).toString('ascii') === 'PNG') return 'PNG';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'JPEG';
  if (buffer.length >= 4 && buffer.subarray(0, 4).toString('hex') === '504b0304') return 'DOCX';
  return null;
}

function extensionFor(type) {
  return { PDF: '.pdf', PNG: '.png', JPEG: '.jpg', DOCX: '.docx' }[type];
}

function cleanFileName(name) {
  const base = path.basename(name || 'document').replace(/[^\w.-]/g, '_').slice(0, 180);
  return base || 'document';
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function toBytes32(hash) {
  return `0x${hash}`;
}

function categoryFor(documentType, title = '') {
  if (documentType === 'COA') return 'CoA';
  if (documentType === 'GMP' || (documentType === 'CERTIFICATION' && /gmp/i.test(title))) return 'GMP_LICENSE';
  if (documentType === 'SOP') return 'SOP';
  if (documentType === 'CAPA') return 'CAPA';
  if (documentType === 'LICENSE') return 'FDA_LICENSE';
  return documentType;
}

function validateDocumentType(value) {
  if (!DOCUMENT_TYPES.includes(value)) {
    fail(400, 'INVALID_DOCUMENT_TYPE', `Choose a supported document type: ${DOCUMENT_TYPES.join(', ')}.`);
  }
}

function validateDates(issueDate, expiryDate) {
  if (!validDate(issueDate) || !validDate(expiryDate)) {
    fail(400, 'DATES_REQUIRED', 'A valid issue date and expiry date are required.');
  }
  if (expiryDate <= issueDate) fail(400, 'DATE_ORDER', 'Expiry date must be after the issue date.');
}

function reminderSchedule(expiryDate) {
  const [year, month, day] = expiryDate.split('-').map(Number);
  const expiryAt = Date.UTC(year, month - 1, day, 3, 30, 0);
  return REMINDER_OFFSETS.map((offsetDays) => ({
    offsetDays,
    scheduledAt: new Date(expiryAt - offsetDays * 86400000).toISOString(),
  }));
}

function addReminders(document, version) {
  const now = Date.now();
  for (const reminder of reminderSchedule(version.expiryDate)) {
    if (new Date(reminder.scheduledAt).getTime() <= now) continue;
    db.notifications.push({
      id: uuid(),
      documentId: document.id,
      versionNumber: version.versionNumber,
      offsetDays: reminder.offsetDays,
      scheduledAt: reminder.scheduledAt,
      sentAt: null,
      status: 'SCHEDULED',
      retryCount: 0,
    });
  }
}

function cancelReminders(documentId) {
  for (const notification of db.notifications) {
    if (notification.documentId === documentId && notification.status === 'SCHEDULED') {
      notification.status = 'CANCELLED';
    }
  }
}

function attentionFor(document) {
  const reasons = [];
  let level = null;
  const raise = (nextLevel, reason) => {
    reasons.push(reason);
    const rank = { HIGH: 3, MEDIUM: 2, LOW: 1 };
    if (!level || rank[nextLevel] > rank[level]) level = nextLevel;
  };
  const remaining = daysUntil(document.expiryDate);
  const active = ['APPROVED', 'PENDING_APPROVAL'].includes(document.approvalStatus);

  if (active && remaining !== null && remaining < 0) {
    raise('HIGH', `Expired ${-remaining} day${remaining === -1 ? '' : 's'} ago and no renewal has been uploaded`);
  } else if (document.approvalStatus === 'APPROVED' && remaining !== null && remaining <= 14) {
    raise('HIGH', `Expires ${remaining === 0 ? 'today' : `in ${remaining} day${remaining === 1 ? '' : 's'}`} and no renewal has been uploaded`);
  } else if (document.approvalStatus === 'APPROVED' && remaining !== null && remaining <= 30) {
    raise('MEDIUM', `Expires in ${remaining} days and no renewal has been uploaded`);
  }

  if (document.approvalStatus === 'PENDING_APPROVAL' && document.submittedAt) {
    const waited = Math.floor((Date.now() - new Date(document.submittedAt).getTime()) / 86400000);
    if (waited >= 5) raise('MEDIUM', `Waiting ${waited} days for an approval decision (target: 5 days)`);
  }
  if (document.approvalStatus === 'REJECTED') raise('MEDIUM', 'Rejected and not yet re-uploaded');
  if (document.approvalStatus === 'DRAFT') {
    const age = Math.floor((Date.now() - new Date(document.createdAt).getTime()) / 86400000);
    if (age >= 7) raise('LOW', `Draft for ${age} days and not submitted for approval`);
  }
  return level ? { level, reasons } : null;
}

function countBy(documents, getter, values) {
  const output = Object.fromEntries(values.map((value) => [value, 0]));
  for (const document of documents) output[getter(document)] += 1;
  return output;
}

function explorerUrl(txHash, prefix) {
  return `${prefix || process.env.MST_EXPLORER_TX_PREFIX || 'https://testnet.mstscan.com/tx/'}${txHash}`;
}

async function chainResources(write = false, identityId) {
  if (!chainConnection) {
    chainConnection = (async () => {
      let config;
      try {
        config = JSON.parse(await readFile(CONFIG_PATH, 'utf8'));
      } catch (error) {
        if (error.code === 'ENOENT') {
          fail(503, 'CONTRACT_NOT_DEPLOYED', 'Deploy the registry first; backend/contract-config.json is missing.');
        }
        throw error;
      }
      if (!config.address || !Array.isArray(config.abi)) {
        fail(503, 'INVALID_CONTRACT_CONFIG', 'contract-config.json must contain the deployed address and ABI.');
      }
      const chainId = Number(process.env.MST_CHAIN_ID || config.chainId || 91562037);
      const rpcUrl = process.env.MST_RPC_URL || config.rpcUrl || 'https://testnetrpc.mstblockchain.com';
      const provider = new JsonRpcProvider(rpcUrl, chainId);
      const network = await provider.getNetwork();
      if (network.chainId !== BigInt(chainId)) {
        provider.destroy();
        fail(503, 'CHAIN_ID_MISMATCH', `The MST RPC returned chain ID ${network.chainId}; expected ${chainId}.`);
      }
      return { config, provider, chainId };
    })();
  }

  let resources;
  try {
    resources = await chainConnection;
  } catch (error) {
    chainConnection = null;
    if (error instanceof ApiError) throw error;
    fail(503, 'MST_RPC_UNAVAILABLE', 'Cannot connect to the configured MST RPC. Check MST_RPC_URL and the network status.');
  }

  if (!write) return { ...resources, contract: new Contract(resources.config.address, resources.config.abi, resources.provider) };
  if (!identityId) fail(500, 'SIGNER_ID_REQUIRED', 'A demo signer identity is required for this transaction.');
  const signer = demoWallet(identityId).connect(resources.provider);
  return { ...resources, signer, contract: new Contract(resources.config.address, resources.config.abi, signer) };
}

async function waitForTransaction(transaction) {
  const receipt = await transaction.wait();
  if (!receipt || Number(receipt.status) !== 1) {
    fail(502, 'TRANSACTION_FAILED', 'The MST transaction was mined unsuccessfully.');
  }
  return receipt;
}

async function lookupOnChain(hash) {
  const { contract, config } = await chainResources(false);
  const documentHash = toBytes32(hash);
  const record = await contract.verifyDocument(documentHash);
  const [logged, renewed, decisions, supplierCoSigns] = await Promise.all([
    contract.queryFilter(contract.filters.DocumentLogged(documentHash), 0, 'latest'),
    contract.queryFilter(contract.filters.DocumentRenewed(null, documentHash), 0, 'latest'),
    contract.queryFilter(contract.filters.DocumentDecision(documentHash), 0, 'latest'),
    contract.queryFilter(contract.filters.SupplierCoSigned(documentHash), 0, 'latest'),
  ]);
  const registrations = [...logged, ...renewed]
    .sort((a, b) => a.blockNumber - b.blockNumber || a.index - b.index)
    .at(-1);
  const latestEvent = [...logged, ...renewed, ...decisions, ...supplierCoSigns]
    .sort((a, b) => a.blockNumber - b.blockNumber || a.index - b.index)
    .at(-1);
  const decisionEvent = decisions.at(-1);
  const supplierEvent = supplierCoSigns.at(-1);
  const txHash = latestEvent ? latestEvent.transactionHash : null;
  return {
    exists: record[0],
    uploaderWallet: record[1],
    entityAddress: record[2],
    supplierWallet: record[3],
    category: record[4],
    versionNumber: Number(record[5]),
    previousHash: record[6],
    chainStatus: Number(record[7]),
    createdAt: Number(record[8]),
    timestamp: Number(record[9]),
    qaTimestamp: Number(record[10]),
    supplierCoSignedAt: Number(record[11]),
    qaApproverAddress: record[12],
    reasonHash: record[13],
    supplierSignatureHash: record[14],
    supplierCoSigned: record[15],
    txHash,
    explorerUrl: txHash ? explorerUrl(txHash, config.explorerTxPrefix) : null,
    registrationTxHash: registrations ? registrations.transactionHash : null,
    registrationExplorerUrl: registrations ? explorerUrl(registrations.transactionHash, config.explorerTxPrefix) : null,
    decisionTxHash: decisionEvent ? decisionEvent.transactionHash : null,
    decisionExplorerUrl: decisionEvent ? explorerUrl(decisionEvent.transactionHash, config.explorerTxPrefix) : null,
    supplierTxHash: supplierEvent ? supplierEvent.transactionHash : null,
    supplierExplorerUrl: supplierEvent ? explorerUrl(supplierEvent.transactionHash, config.explorerTxPrefix) : null,
    registryAddress: config.address,
  };
}

function statusName(chainStatus) {
  return ['PENDING', 'QA_APPROVED', 'REJECTED', 'SUPERSEDED', 'REVOKED'][chainStatus] || 'UNKNOWN';
}

function chainEvent(documentId, action, txHash, versionNumber, details = {}) {
  db.ledgerEvents.push({
    id: uuid(),
    documentId,
    source: 'LEDGER',
    action,
    timestamp: new Date().toISOString(),
    transactionId: txHash,
    explorerUrl: explorerUrl(txHash),
    version: versionNumber,
    details,
    sample: false,
  });
}

function fileUpload(req, res, next) {
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_FILE_BYTES, files: 1 },
  }).single('file')(req, res, next);
}

function requireUpload(req) {
  if (!req.file) fail(400, 'FILE_REQUIRED', 'Choose a file first.');
  if (!req.file.buffer.length) fail(400, 'FILE_EMPTY', 'That file is empty.');
  return req.file;
}

async function uploadNewDocument(req, res) {
  const user = req.user;
  requireRole(user, 'upload', 'Your role cannot upload documents.');
  const file = requireUpload(req);
  const detectedType = fileType(file.buffer);
  if (!detectedType) fail(415, 'UNSUPPORTED_FILE', 'The file contents must be PDF, PNG, JPEG or DOCX; changing its extension is not enough.');

  const title = String(req.body.title || '').trim();
  const issuerName = String(req.body.issuerName || '').trim();
  const batchId = String(req.body.batchId || '').trim();
  const documentType = String(req.body.documentType || '');
  const departmentId = can(user, 'viewAllDepartments') ? String(req.body.departmentId || '') : user.departmentId;
  if (!title) fail(400, 'TITLE_REQUIRED', 'Give the document a title.');
  if (!issuerName) fail(400, 'ISSUER_REQUIRED', 'Say who issued the document.');
  if (!db.departments.some((department) => department.id === departmentId)) {
    fail(400, 'DEPARTMENT_REQUIRED', 'Choose a valid department.');
  }
  validateDocumentType(documentType);
  validateDates(req.body.issueDate, req.body.expiryDate);

  const id = uuid();
  const versionId = uuid();
  const now = new Date().toISOString();
  const fileName = cleanFileName(file.originalname);
  const fileExtension = extensionFor(detectedType);
  const storageKey = path.join('uploads', `${versionId}${fileExtension}`);
  const filePath = path.join(here, storageKey);
  const sha256Hash = sha256(file.buffer);
  const category = categoryFor(documentType, title);
  const supplierAccount = db.users.find((entry) => entry.id === 'deccan-supplier');
  const defaultEntityAddress = documentType === 'COA'
    ? (user.role === 'SUPPLIER' ? user.walletAddress : supplierAccount.walletAddress)
    : user.walletAddress;
  const chain = await chainResources(true, user.id);
  const entityAddress = String(req.body.entityAddress || '').trim() || defaultEntityAddress;
  if (!isAddress(entityAddress)) fail(400, 'INVALID_ENTITY_ADDRESS', 'Supplier/entity wallet address is not a valid EVM address.');
  const supplierWallet = documentType === 'COA'
    ? (String(req.body.supplierWallet || entityAddress).trim() || entityAddress)
    : ZeroAddress;
  if (!isAddress(supplierWallet)) fail(400, 'INVALID_SUPPLIER_ADDRESS', 'Supplier wallet must be a valid EVM address.');

  let chainCommitted = false;
  try {
    const transaction = await chain.contract.logDocument(
      toBytes32(sha256Hash),
      chain.signer.address,
      entityAddress,
      supplierWallet,
      category,
      1
    );
    await waitForTransaction(transaction);
    chainCommitted = true;
    await writeFile(filePath, file.buffer);

    const submit = parseBoolean(req.body.submit);
    const document = {
      id,
      title,
      documentType,
      category,
      departmentId,
      issuerOrgId: String(req.body.issuerOrgId || `entity-${entityAddress.toLowerCase()}`),
      issuerName,
      batchId,
      entityAddress,
      supplierWallet,
      supplierCoSigned: false,
      uploadedBy: user.id,
      uploaderWallet: chain.signer.address,
      createdAt: now,
      submittedAt: submit ? now : null,
      currentVersionId: versionId,
      versionNumber: 1,
      versionLabel: 'v1.0',
      sha256Hash,
      storageKey,
      issueDate: req.body.issueDate,
      expiryDate: req.body.expiryDate,
      fileName,
      fileSize: file.size,
      approvalStatus: submit ? 'PENDING_APPROVAL' : 'DRAFT',
      blockchainStatus: 'REGISTERED',
      txHash: transaction.hash,
      explorerUrl: explorerUrl(transaction.hash, chain.config.explorerTxPrefix),
    };
    const version = {
      id: versionId,
      documentId: id,
      versionNumber: 1,
      versionLabel: 'v1.0',
      sha256Hash,
      storageKey,
      previousVersionId: null,
      previousHash: null,
      createdAt: now,
      issueDate: req.body.issueDate,
      expiryDate: req.body.expiryDate,
      fileName,
      fileSize: file.size,
      documentType,
      category,
      batchId,
      entityAddress,
      supplierWallet,
      blockchainStatus: 'REGISTERED',
      txHash: transaction.hash,
      explorerUrl: explorerUrl(transaction.hash, chain.config.explorerTxPrefix),
      chainStatus: 'PENDING',
    };
    const correlationId = uuid();
    db.documents.push(document);
    db.versions.push(version);
    chainEvent(id, 'FINGERPRINT_REGISTERED', transaction.hash, 1, { sha256Hash, category });
    addAudit(user.id, 'DOCUMENT_UPLOADED', id, {
      version: 1,
      versionLabel: 'v1.0',
      fileName,
      fileType: detectedType,
      sha256: sha256Hash,
      entityAddress,
      supplierWallet,
      txHash: transaction.hash,
      explorerUrl: document.explorerUrl,
    }, correlationId);
    if (submit) {
      addAudit(user.id, 'DOCUMENT_SUBMITTED', id, { version: 1 }, correlationId);
      addReminders(document, version);
    }
    await saveDatabase();
    res.status(201).json(documentView(document));
  } finally {
    if (!chainCommitted) {
      await unlink(filePath).catch((error) => {
        if (error.code !== 'ENOENT') console.error(`Could not remove failed upload ${filePath}: ${error.message}`);
      });
    }
  }
}

async function renewDocument(req, res) {
  const user = req.user;
  requireRole(user, 'upload', 'Your role cannot upload documents.');
  const file = requireUpload(req);
  const detectedType = fileType(file.buffer);
  if (!detectedType) fail(415, 'UNSUPPORTED_FILE', 'The file contents must be PDF, PNG, JPEG or DOCX; changing its extension is not enough.');

  const document = getDocument(user, req.params.id);
  if (document.approvalStatus === 'REVOKED') {
    fail(409, 'REVOKED', 'A revoked document cannot be renewed. Upload it as a new document instead.');
  }
  validateDates(req.body.issueDate, req.body.expiryDate);

  const sha256Hash = sha256(file.buffer);
  if (db.versions.some((version) => version.documentId === document.id && version.sha256Hash === sha256Hash)) {
    fail(409, 'DUPLICATE_FILE', 'This exact file is already stored as a version of this document.');
  }

  const previousVersion = db.versions.find((version) => version.id === document.currentVersionId);
  if (!previousVersion) fail(500, 'VERSION_MISSING', 'The current document version is missing from db.json.');
  const nextVersionNumber = document.versionNumber + 1;
  const versionId = uuid();
  const now = new Date().toISOString();
  const fileName = cleanFileName(file.originalname);
  const storageKey = path.join('uploads', `${versionId}${extensionFor(detectedType)}`);
  const filePath = path.join(here, storageKey);
  const chain = await chainResources(true, user.id);
  const entityAddress = String(req.body.entityAddress || document.entityAddress || user.walletAddress).trim();
  if (!isAddress(entityAddress)) fail(400, 'INVALID_ENTITY_ADDRESS', 'Supplier/entity wallet address is not a valid EVM address.');
  const supplierWallet = document.documentType === 'COA'
    ? String(req.body.supplierWallet || document.supplierWallet || entityAddress).trim()
    : ZeroAddress;
  if (!isAddress(supplierWallet)) fail(400, 'INVALID_SUPPLIER_ADDRESS', 'Supplier wallet must be a valid EVM address.');
  const category = categoryFor(document.documentType, document.title);

  let chainCommitted = false;
  try {
    const transaction = await chain.contract.renewDocument(
      toBytes32(sha256Hash),
      toBytes32(previousVersion.sha256Hash),
      chain.signer.address,
      entityAddress,
      supplierWallet,
      category,
      nextVersionNumber
    );
    await waitForTransaction(transaction);
    chainCommitted = true;
    await writeFile(filePath, file.buffer);

    const version = {
      id: versionId,
      documentId: document.id,
      versionNumber: nextVersionNumber,
      versionLabel: `v${nextVersionNumber}.0`,
      sha256Hash,
      storageKey,
      previousVersionId: previousVersion.id,
      previousHash: previousVersion.sha256Hash,
      createdAt: now,
      issueDate: req.body.issueDate,
      expiryDate: req.body.expiryDate,
      fileName,
      fileSize: file.size,
      documentType: document.documentType,
      category,
      batchId: String(req.body.batchId || document.batchId || '').trim(),
      entityAddress,
      supplierWallet,
      supplierCoSigned: false,
      uploaderWallet: chain.signer.address,
      blockchainStatus: 'REGISTERED',
      txHash: transaction.hash,
      explorerUrl: explorerUrl(transaction.hash, chain.config.explorerTxPrefix),
      chainStatus: 'PENDING',
    };
    previousVersion.chainStatus = 'SUPERSEDED';
    cancelReminders(document.id);
    Object.assign(document, {
      currentVersionId: versionId,
      versionNumber: nextVersionNumber,
      versionLabel: version.versionLabel,
      sha256Hash,
      storageKey,
      issueDate: req.body.issueDate,
      expiryDate: req.body.expiryDate,
      fileName,
      fileSize: file.size,
      category,
      batchId: version.batchId,
      entityAddress,
      approvalStatus: 'PENDING_APPROVAL',
      blockchainStatus: 'REGISTERED',
      submittedAt: now,
      txHash: transaction.hash,
      explorerUrl: version.explorerUrl,
    });
    db.versions.push(version);
    chainEvent(document.id, 'DOCUMENT_RENEWED', transaction.hash, nextVersionNumber, {
      previousHash: previousVersion.sha256Hash,
      sha256Hash,
      versionLabel: version.versionLabel,
    });
    const correlationId = uuid();
    addAudit(user.id, 'DOCUMENT_RENEWED', document.id, {
      version: nextVersionNumber,
      versionLabel: version.versionLabel,
      previousHash: previousVersion.sha256Hash,
      sha256: sha256Hash,
      txHash: transaction.hash,
      explorerUrl: version.explorerUrl,
    }, correlationId);
    addAudit(user.id, 'DOCUMENT_SUBMITTED', document.id, { version: nextVersionNumber }, correlationId);
    addReminders(document, version);
    await saveDatabase();
    res.status(201).json(documentView(document));
  } finally {
    if (!chainCommitted) {
      await unlink(filePath).catch((error) => {
        if (error.code !== 'ENOENT') console.error(`Could not remove failed renewal ${filePath}: ${error.message}`);
      });
    }
  }
}

function documentHistory(documentId) {
  const application = db.auditEvents
    .filter((event) => event.documentId === documentId)
    .map((event) => ({
      id: event.id,
      source: 'APPLICATION',
      action: event.action,
      timestamp: event.timestamp,
      actorName: actorName(event.actorId),
      details: event.details,
    }));
  const ledger = db.ledgerEvents
    .filter((event) => event.documentId === documentId)
    .map((event) => ({
      id: event.id,
      source: 'LEDGER',
      action: event.action,
      timestamp: event.timestamp,
      actorName: 'MST Blockchain',
      details: {
        transactionId: event.transactionId,
        explorerUrl: event.explorerUrl,
        version: event.version,
        ...event.details,
      },
      sample: false,
    }));
  return {
    items: [...application, ...ledger].sort((a, b) => b.timestamp.localeCompare(a.timestamp)),
    ledgerConnected: true,
  };
}

function makeDashboard(documents) {
  const now = new Date();
  const months = [];
  for (let index = 0; index < 12; index += 1) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + index, 1));
    months.push({ month: date.toISOString().slice(0, 7), count: 0, documents: [] });
  }
  for (const document of documents) {
    if (!document.expiryDate || ['REVOKED', 'REJECTED'].includes(document.approvalStatus)) continue;
    const remaining = daysUntil(document.expiryDate);
    if (remaining < 0) continue;
    const month = months.find((entry) => entry.month === document.expiryDate.slice(0, 7));
    if (!month) continue;
    month.count += 1;
    month.documents.push({
      id: document.id,
      title: document.title,
      expiryDate: document.expiryDate,
      daysToExpiry: remaining,
    });
  }
  for (const month of months) month.documents.sort((a, b) => a.daysToExpiry - b.daysToExpiry);

  const rank = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  const attention = documents
    .map((document) => ({ document, flag: attentionFor(document) }))
    .filter((entry) => entry.flag)
    .map(({ document, flag }) => ({
      documentId: document.id,
      title: document.title,
      departmentName: documentView(document).departmentName,
      daysToExpiry: daysUntil(document.expiryDate),
      ...flag,
    }))
    .sort((a, b) => rank[a.level] - rank[b.level] || (a.daysToExpiry ?? 9999) - (b.daysToExpiry ?? 9999));

  const scopedDepartments = db.departments.filter((department) =>
    documents.some((document) => document.departmentId === department.id)
  );
  const departments = scopedDepartments.map((department) => {
    const entries = documents.filter((document) => document.departmentId === department.id);
    return {
      id: department.id,
      name: department.name,
      total: entries.length,
      auditReady: entries.filter(isAuditReady).length,
      pending: entries.filter((document) => document.approvalStatus === 'PENDING_APPROVAL').length,
      expiring: entries.filter((document) => expiryState(document.expiryDate) === 'EXPIRING').length,
      expired: entries.filter((document) => expiryState(document.expiryDate) === 'EXPIRED').length,
    };
  });
  const documentIds = new Set(documents.map((document) => document.id));
  const upcomingReminders = db.notifications
    .filter((notification) => documentIds.has(notification.documentId) && notification.status === 'SCHEDULED')
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
    .slice(0, 5)
    .map((notification) => ({
      ...notification,
      documentTitle: db.documents.find((document) => document.id === notification.documentId)?.title || '',
    }));
  const recentEvents = db.auditEvents
    .filter((event) => event.documentId && documentIds.has(event.documentId))
    .slice(-80)
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 7)
    .map(eventView);

  return {
    generatedAt: now.toISOString(),
    totals: {
      documents: documents.length,
      auditReady: documents.filter(isAuditReady).length,
    },
    approval: countBy(documents, (document) => document.approvalStatus, APPROVAL_STATUSES),
    blockchain: countBy(documents, (document) => document.blockchainStatus, BLOCKCHAIN_STATUSES),
    expiry: countBy(documents, (document) => expiryState(document.expiryDate), EXPIRY_STATES),
    expiryByMonth: months,
    departments,
    attention,
    upcomingReminders,
    recentEvents,
  };
}

function publicVerification(hash, fileName, record) {
  const status = record.exists ? statusName(record.chainStatus) : 'UNKNOWN';
  const isApproved = record.exists && status === 'QA_APPROVED';
  const version = db.versions.find((entry) => entry.sha256Hash === hash);
  const document = version && db.documents.find((entry) => entry.id === version.documentId);
  const approval = record.exists
    ? db.approvals.find((entry) =>
      entry.sha256Hash === hash && String(entry.reasonHash || '').toLowerCase() === String(record.reasonHash || '').toLowerCase()
    )
    : null;
  const reasonProof = approval && approval.reason && approval.salt
    ? {
      reason: approval.reason,
      salt: approval.salt,
      reasonHash: approval.reasonHash,
      decision: approval.decision,
      verified: keccak256(AbiCoder.defaultAbiCoder().encode(['string', 'bytes32'], [approval.reason, approval.salt]))
        .toLowerCase() === String(record.reasonHash).toLowerCase(),
    }
    : null;
  const hasReasonCommitment = record.exists && String(record.reasonHash).toLowerCase() !== ZERO_HASH;
  const reasonProofStatus = !hasReasonCommitment
    ? null
    : !approval || !approval.reason || !approval.salt
      ? 'PREIMAGE_UNAVAILABLE'
      : reasonProof.verified
        ? 'VERIFIED'
        : 'MISMATCH';
  return {
    result: record.exists ? 'AUTHENTIC' : 'TAMPERED_OR_UNKNOWN',
    fileIntegrityStatus: record.exists ? 'AUTHENTIC' : 'TAMPERED_OR_UNKNOWN',
    authentic: record.exists,
    qaApproved: isApproved,
    knownHash: record.exists,
    fileName,
    documentTitle: document ? document.title : null,
    expiryDate: version ? version.expiryDate : null,
    sha256Hash: hash,
    status,
    versionNumber: record.versionNumber || null,
    versionLabel: record.versionNumber ? `v${record.versionNumber}.0` : null,
    category: record.category || null,
    timestamp: record.timestamp ? new Date(record.timestamp * 1000).toISOString() : null,
    qaTimestamp: record.qaTimestamp ? new Date(record.qaTimestamp * 1000).toISOString() : null,
    uploaderWallet: record.exists ? record.uploaderWallet : null,
    entityAddress: record.exists ? record.entityAddress : null,
    supplierWallet: record.exists ? record.supplierWallet : null,
    supplierCoSigned: record.exists && record.supplierCoSigned,
    supplierCoSignedAt: record.supplierCoSignedAt ? new Date(record.supplierCoSignedAt * 1000).toISOString() : null,
    qaApproverAddress: record.exists ? record.qaApproverAddress : null,
    previousHash: record.exists && record.previousHash !== ZERO_HASH ? record.previousHash : null,
    reasonProof,
    reasonProofStatus,
    reasonHash: record.exists ? record.reasonHash : null,
    txHash: record.txHash,
    explorerUrl: record.explorerUrl,
    registrationTxHash: record.registrationTxHash,
    registrationExplorerUrl: record.registrationExplorerUrl,
    decisionTxHash: record.decisionTxHash,
    decisionExplorerUrl: record.decisionExplorerUrl,
    supplierTxHash: record.supplierTxHash,
    supplierExplorerUrl: record.supplierExplorerUrl,
    registryAddress: record.registryAddress,
    note: record.exists
      ? 'A registered hash proves file integrity against this registry. Demo wallet addresses and server-derived signatures do not establish human identity, supplier ownership or regulatory compliance.'
      : 'The hash is not in this registry. It may be an altered file or a file that was never registered.',
  };
}

function decisionCommitment(reason) {
  const salt = `0x${crypto.randomBytes(32).toString('hex')}`;
  const reasonHash = keccak256(AbiCoder.defaultAbiCoder().encode(['string', 'bytes32'], [reason, salt]));
  return { salt, reasonHash };
}

function requireReauthentication(req) {
  const password = String((req.body || {}).confirmPassword || '');
  if (!password || password !== (process.env.DEMO_PASSWORD || 'demo1234')) {
    fail(401, 'REAUTHENTICATION_FAILED', 'Re-enter the correct password to sign this decision.');
  }
}

function requireDecisionReason(value, message) {
  const reason = String(value || '').trim();
  if (!reason) fail(400, 'REASON_REQUIRED', message);
  if (reason.length > 1000) fail(400, 'REASON_TOO_LONG', 'The decision reason must be 1,000 characters or fewer.');
  return reason;
}

const app = express();
const allowedOrigins = new Set(
  (process.env.FRONTEND_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
);

app.disable('x-powered-by');
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) return callback(null, true);
    return callback(new Error('CORS origin is not allowed.'));
  },
}));
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', async (req, res, next) => {
  try {
    let contractConfigured = true;
    try {
      await access(CONFIG_PATH);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      contractConfigured = false;
    }
    res.json({
      status: 'ok',
      chainId: Number(process.env.MST_CHAIN_ID || 91562037),
      contractConfigured,
    });
  } catch (error) {
    next(error);
  }
});

app.post('/api/v1/auth/login', async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const user = db.users.find((entry) => entry.email.toLowerCase() === email && entry.isActive);
    if (!user || password !== (process.env.DEMO_PASSWORD || 'demo1234')) {
      fail(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    }
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, user.id);
    addAudit(user.id, 'LOGIN', null, {});
    await saveDatabase();
    res.json({ token, user: publicUser(user) });
  } catch (error) {
    next(error);
  }
});

app.get('/api/v1/auth/me', requireAuth, (req, res) => {
  res.json(publicUser(req.user));
});

app.get('/api/v1/departments', requireAuth, (req, res) => {
  res.json(db.departments.map(({ id, name }) => ({ id, name })));
});

app.get('/api/v1/documents', requireAuth, (req, res) => {
  const page = parsePage(req.query.page, 1);
  const pageSize = parsePage(req.query.pageSize, 10, 5000);
  const needle = String(req.query.q || '').trim().toLowerCase();
  let documents = visibleDocuments(req.user).map(documentView);
  if (needle) {
    documents = documents.filter((document) =>
      `${document.title} ${document.issuerName} ${document.departmentName}`.toLowerCase().includes(needle)
    );
  }
  for (const key of ['departmentId', 'documentType', 'approvalStatus', 'blockchainStatus']) {
    if (req.query[key]) documents = documents.filter((document) => document[key] === String(req.query[key]));
  }
  if (req.query.expiryState) {
    documents = documents.filter((document) => document.expiryState === String(req.query.expiryState));
  }
  const big = Number.MAX_SAFE_INTEGER;
  const sort = String(req.query.sort || 'expiry');
  if (sort === 'expiry') documents.sort((a, b) => (a.daysToExpiry ?? big) - (b.daysToExpiry ?? big));
  else if (sort === 'recent') documents.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  else if (sort === 'title') documents.sort((a, b) => a.title.localeCompare(b.title));
  else if (sort === 'submitted') documents.sort((a, b) => (a.submittedAt || '').localeCompare(b.submittedAt || ''));
  const total = documents.length;
  res.json({ items: documents.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total });
});

app.post(['/api/v1/documents', '/api/documents/upload'], requireAuth, fileUpload, (req, res, next) => {
  uploadNewDocument(req, res).catch(next);
});

app.post(['/api/v1/documents/verify', '/api/documents/verify'], fileUpload, async (req, res, next) => {
  try {
    const file = req.file;
    const body = req.body || {};
    const suppliedHash = String(body.sha256 || req.query.sha256 || '').trim().replace(/^0x/i, '');
    const hash = file ? sha256(file.buffer) : suppliedHash.toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(hash)) {
      fail(400, 'FILE_OR_HASH_REQUIRED', 'Upload a file or provide a 64-character SHA-256 hash.');
    }
    const record = await lookupOnChain(hash);
    res.json(publicVerification(hash, file ? cleanFileName(file.originalname) : null, record));
  } catch (error) {
    next(error);
  }
});

app.get(['/api/v1/documents/verify-hash/:hash', '/api/documents/verify-hash/:hash'], async (req, res, next) => {
  try {
    const hash = String(req.params.hash || '').replace(/^0x/i, '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(hash)) fail(400, 'INVALID_HASH', 'Provide a 64-character SHA-256 hash.');
    const record = await lookupOnChain(hash);
    res.json(publicVerification(hash, null, record));
  } catch (error) {
    next(error);
  }
});

app.get('/api/v1/documents/:id', requireAuth, (req, res) => {
  const document = getDocument(req.user, req.params.id);
  const versions = db.versions
    .filter((version) => version.documentId === document.id)
    .sort((a, b) => b.versionNumber - a.versionNumber);
  const approvals = db.approvals
    .filter((approval) => approval.documentId === document.id)
    .sort((a, b) => b.decidedAt.localeCompare(a.decidedAt))
    .map((approval) => ({ ...approval, approverName: actorName(approval.approverId) }));
  const notifications = db.notifications
    .filter((notification) => notification.documentId === document.id)
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  res.json({ ...documentView(document), attention: attentionFor(document), versions, approvals, notifications });
});

app.get(['/api/v1/documents/:id/qr', '/api/documents/:id/qr'], requireAuth, async (req, res, next) => {
  try {
    const document = getDocument(req.user, req.params.id);
    const base = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');
    const url = `${base}/verify?hash=${encodeURIComponent(document.sha256Hash)}`;
    const dataUrl = await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 2, width: 280 });
    res.json({ dataUrl, url, sha256Hash: document.sha256Hash });
  } catch (error) {
    next(error);
  }
});

app.post(['/api/v1/documents/:id/supplier-cosign', '/api/documents/:id/supplier-cosign'], requireAuth, async (req, res, next) => {
  try {
    const user = req.user;
    if (!['SUPPLIER', 'ADMIN', 'COMPLIANCE_OFFICER'].includes(user.role)) {
      fail(403, 'FORBIDDEN', 'Only a supplier or QA demo account can simulate a supplier co-sign.');
    }
    const document = getDocument(user, req.params.id);
    if (document.documentType !== 'COA' || document.approvalStatus !== 'PENDING_APPROVAL') {
      fail(409, 'INVALID_STATE', 'Only a pending CoA can be supplier co-signed.');
    }
    if (document.supplierCoSigned) fail(409, 'ALREADY_COSIGNED', 'This CoA already has a supplier co-signature.');

    const supplier = user.role === 'SUPPLIER'
      ? user
      : db.users.find((entry) => entry.id === 'deccan-supplier');
    const supplierSigner = demoWallet(supplier.id);
    if (document.supplierWallet && document.supplierWallet.toLowerCase() !== supplierSigner.address.toLowerCase()) {
      fail(403, 'SUPPLIER_WALLET_MISMATCH', 'The recorded supplier wallet does not match the demo supplier signer.');
    }
    const chain = await chainResources(true, supplier.id);
    const supplierSignatureHash = keccak256(toUtf8Bytes(
      `${document.sha256Hash}:${crypto.randomBytes(32).toString('hex')}`
    ));
    const transaction = await chain.contract.coSignBySupplier(
      toBytes32(document.sha256Hash),
      chain.signer.address,
      supplierSignatureHash
    );
    await waitForTransaction(transaction);

    const timestamp = new Date().toISOString();
    document.supplierWallet = chain.signer.address;
    document.supplierCoSigned = true;
    document.supplierSignatureHash = supplierSignatureHash;
    document.supplierCoSignedAt = timestamp;
    document.supplierTxHash = transaction.hash;
    document.supplierExplorerUrl = explorerUrl(transaction.hash, chain.config.explorerTxPrefix);
    const version = db.versions.find((entry) => entry.id === document.currentVersionId);
    if (version) Object.assign(version, {
      supplierWallet: chain.signer.address,
      supplierCoSigned: true,
      supplierTxHash: transaction.hash,
    });
    chainEvent(document.id, 'SUPPLIER_COSIGNED', transaction.hash, document.versionNumber, {
      supplierWallet: chain.signer.address,
      supplierSignatureHash,
    });
    addAudit(user.id, 'SUPPLIER_COSIGNED', document.id, {
      version: document.versionNumber,
      supplierWallet: chain.signer.address,
      supplierTxHash: transaction.hash,
      simulatedByDemoSigner: user.role !== 'SUPPLIER',
    });
    await saveDatabase();
    res.json({
      ...documentView(document),
      supplierTxHash: transaction.hash,
      supplierExplorerUrl: document.supplierExplorerUrl,
      simulatedByDemoSigner: user.role !== 'SUPPLIER',
    });
  } catch (error) {
    next(error);
  }
});

app.post([
  '/api/v1/documents/:id/versions',
  '/api/v1/documents/:id/renew',
  '/api/documents/:id/renew',
], requireAuth, fileUpload, (req, res, next) => {
  renewDocument(req, res).catch(next);
});

app.post('/api/v1/documents/:id/submit', requireAuth, async (req, res, next) => {
  try {
    requireRole(req.user, 'upload', 'Your role cannot submit documents.');
    const document = getDocument(req.user, req.params.id);
    if (!['DRAFT', 'REJECTED'].includes(document.approvalStatus)) {
      fail(409, 'INVALID_STATE', 'Only drafts and rejected documents can be submitted.');
    }
    const version = db.versions.find((entry) => entry.id === document.currentVersionId);
    if (!version) fail(500, 'VERSION_MISSING', 'The current document version is missing from db.json.');
    document.approvalStatus = 'PENDING_APPROVAL';
    document.submittedAt = new Date().toISOString();
    addAudit(req.user.id, 'DOCUMENT_SUBMITTED', document.id, { version: document.versionNumber });
    cancelReminders(document.id);
    addReminders(document, version);
    await saveDatabase();
    res.json(documentView(document));
  } catch (error) {
    next(error);
  }
});

app.post(['/api/v1/documents/:id/approve', '/api/documents/:id/approve'], requireAuth, async (req, res, next) => {
  try {
    requireRole(req.user, 'decide', 'Only compliance officers and administrators can approve documents.');
    requireReauthentication(req);
    const document = getDocument(req.user, req.params.id);
    if (document.approvalStatus !== 'PENDING_APPROVAL') {
      fail(409, 'INVALID_STATE', 'This document is no longer waiting for approval.');
    }
    if (document.uploadedBy === req.user.id) {
      fail(403, 'SELF_APPROVAL', 'You uploaded this document, so someone else has to approve it.');
    }
    const comments = requireDecisionReason(req.body.reason || req.body.comments, 'An approval basis or comment is required.');
    const { salt, reasonHash } = decisionCommitment(comments);
    const chain = await chainResources(true, req.user.id);
    const transaction = await chain.contract.approveOrRejectDocument(
      toBytes32(document.sha256Hash),
      chain.signer.address,
      true,
      reasonHash
    );
    await waitForTransaction(transaction);
    const decidedAt = new Date().toISOString();
    document.approvalStatus = 'APPROVED';
    document.txHash = transaction.hash;
    document.explorerUrl = explorerUrl(transaction.hash, chain.config.explorerTxPrefix);
    const approval = {
      id: uuid(),
      documentId: document.id,
      versionNumber: document.versionNumber,
      approverId: req.user.id,
      decision: 'APPROVED',
      comments,
      reason: comments,
      salt,
      reasonHash,
      sha256Hash: document.sha256Hash,
      qaSignerWallet: chain.signer.address,
      decidedAt,
      txHash: transaction.hash,
      explorerUrl: document.explorerUrl,
    };
    db.approvals.push(approval);
    const version = db.versions.find((entry) => entry.id === document.currentVersionId);
    if (version) version.chainStatus = 'QA_APPROVED';
    chainEvent(document.id, 'DOCUMENT_APPROVED', transaction.hash, document.versionNumber, {
      reasonHash,
      qaSignerWallet: chain.signer.address,
    });
    addAudit(req.user.id, 'DOCUMENT_APPROVED', document.id, {
      version: document.versionNumber,
      reasonHash,
      signedAt: decidedAt,
      qaSignerWallet: chain.signer.address,
      txHash: transaction.hash,
      explorerUrl: document.explorerUrl,
    });
    await saveDatabase();
    res.json(documentView(document));
  } catch (error) {
    next(error);
  }
});

app.post(['/api/v1/documents/:id/reject', '/api/documents/:id/reject'], requireAuth, async (req, res, next) => {
  try {
    requireRole(req.user, 'decide', 'Only compliance officers and administrators can reject documents.');
    requireReauthentication(req);
    const document = getDocument(req.user, req.params.id);
    if (document.approvalStatus !== 'PENDING_APPROVAL') {
      fail(409, 'INVALID_STATE', 'This document is no longer waiting for approval.');
    }
    if (document.uploadedBy === req.user.id) {
      fail(403, 'SELF_APPROVAL', 'You uploaded this document, so someone else has to reject it.');
    }
    const reason = requireDecisionReason(req.body.reason, 'A reason is required when rejecting.');
    const { salt, reasonHash } = decisionCommitment(reason);
    const chain = await chainResources(true, req.user.id);
    const transaction = await chain.contract.approveOrRejectDocument(
      toBytes32(document.sha256Hash),
      chain.signer.address,
      false,
      reasonHash
    );
    await waitForTransaction(transaction);
    const decidedAt = new Date().toISOString();
    document.approvalStatus = 'REJECTED';
    document.txHash = transaction.hash;
    document.explorerUrl = explorerUrl(transaction.hash, chain.config.explorerTxPrefix);
    db.approvals.push({
      id: uuid(),
      documentId: document.id,
      versionNumber: document.versionNumber,
      approverId: req.user.id,
      decision: 'REJECTED',
      comments: reason,
      reason,
      salt,
      reasonHash,
      sha256Hash: document.sha256Hash,
      qaSignerWallet: chain.signer.address,
      decidedAt,
      txHash: transaction.hash,
      explorerUrl: document.explorerUrl,
    });
    const version = db.versions.find((entry) => entry.id === document.currentVersionId);
    if (version) version.chainStatus = 'REJECTED';
    cancelReminders(document.id);
    chainEvent(document.id, 'DOCUMENT_REJECTED', transaction.hash, document.versionNumber, {
      reasonHash,
      qaSignerWallet: chain.signer.address,
    });
    addAudit(req.user.id, 'DOCUMENT_REJECTED', document.id, {
      version: document.versionNumber,
      reasonHash,
      signedAt: decidedAt,
      qaSignerWallet: chain.signer.address,
      txHash: transaction.hash,
      explorerUrl: document.explorerUrl,
    });
    await saveDatabase();
    res.json(documentView(document));
  } catch (error) {
    next(error);
  }
});

app.post('/api/v1/documents/:id/revoke', requireAuth, async (req, res, next) => {
  try {
    requireRole(req.user, 'revoke', 'Only compliance officers and administrators can revoke documents.');
    requireReauthentication(req);
    const document = getDocument(req.user, req.params.id);
    if (document.approvalStatus !== 'APPROVED') {
      fail(409, 'INVALID_STATE', 'Only approved documents can be revoked.');
    }
    const reason = requireDecisionReason(req.body.reason, 'A reason is required when revoking.');
    const { salt, reasonHash } = decisionCommitment(reason);
    const chain = await chainResources(true, req.user.id);
    const transaction = await chain.contract.revokeDocument(
      toBytes32(document.sha256Hash),
      chain.signer.address,
      reasonHash
    );
    await waitForTransaction(transaction);
    const decidedAt = new Date().toISOString();
    document.approvalStatus = 'REVOKED';
    document.txHash = transaction.hash;
    document.explorerUrl = explorerUrl(transaction.hash, chain.config.explorerTxPrefix);
    db.approvals.push({
      id: uuid(),
      documentId: document.id,
      versionNumber: document.versionNumber,
      approverId: req.user.id,
      decision: 'REVOKED',
      comments: reason,
      reason,
      salt,
      reasonHash,
      sha256Hash: document.sha256Hash,
      qaSignerWallet: chain.signer.address,
      decidedAt,
      txHash: transaction.hash,
      explorerUrl: document.explorerUrl,
    });
    const version = db.versions.find((entry) => entry.id === document.currentVersionId);
    if (version) version.chainStatus = 'REVOKED';
    cancelReminders(document.id);
    chainEvent(document.id, 'DOCUMENT_REVOKED', transaction.hash, document.versionNumber, {
      reasonHash,
      qaSignerWallet: chain.signer.address,
    });
    addAudit(req.user.id, 'DOCUMENT_REVOKED', document.id, {
      version: document.versionNumber,
      reasonHash,
      signedAt: decidedAt,
      qaSignerWallet: chain.signer.address,
      txHash: transaction.hash,
      explorerUrl: document.explorerUrl,
    });
    await saveDatabase();
    res.json(documentView(document));
  } catch (error) {
    next(error);
  }
});

app.post('/api/v1/documents/:id/verify', requireAuth, fileUpload, async (req, res, next) => {
  try {
    const document = getDocument(req.user, req.params.id);
    const file = requireUpload(req);
    const suppliedHash = sha256(file.buffer);
    const versions = db.versions.filter((version) => version.documentId === document.id);
    const match = versions.find((version) => version.sha256Hash === suppliedHash);
    const chainRecord = await lookupOnChain(suppliedHash);
    const revocation = db.approvals.find((approval) =>
      approval.documentId === document.id && approval.decision === 'REVOKED'
    );
    const result = {
      documentId: document.id,
      documentTitle: document.title,
      checkedAt: new Date().toISOString(),
      fileName: cleanFileName(file.originalname),
      suppliedSha256: suppliedHash,
      hashIntegrity: {
        result: match && match.versionNumber === document.versionNumber
          ? 'MATCH'
          : match
            ? 'MATCH_OLD_VERSION'
            : 'MISMATCH',
        matchedVersion: match ? match.versionNumber : null,
        currentVersion: document.versionNumber,
        recordedSha256: document.sha256Hash,
      },
      approvalStatus: document.approvalStatus,
      expiryState: expiryState(document.expiryDate),
      expiryDate: document.expiryDate,
      daysToExpiry: daysUntil(document.expiryDate),
      revocation: revocation
        ? { revoked: true, reason: revocation.comments, at: revocation.decidedAt, by: actorName(revocation.approverId) }
        : { revoked: document.approvalStatus === 'REVOKED' },
      ledger: {
        compared: true,
        match: chainRecord.exists && chainRecord.entityAddress.toLowerCase() === document.entityAddress.toLowerCase(),
        transactionId: match ? match.txHash || document.txHash : null,
        blockchainStatus: chainRecord.exists ? 'REGISTERED' : 'NOT_SUBMITTED',
        chainStatus: chainRecord.exists ? statusName(chainRecord.chainStatus) : 'UNKNOWN',
        explorerUrl: match ? match.explorerUrl || document.explorerUrl : null,
      },
      chainProof: publicVerification(suppliedHash, cleanFileName(file.originalname), chainRecord),
    };
    addAudit(req.user.id, 'DOCUMENT_VERIFIED', document.id, {
      hashIntegrity: result.hashIntegrity.result,
      version: match ? match.versionNumber : null,
      suppliedSha256: suppliedHash,
      chainStatus: result.ledger.chainStatus,
    });
    await saveDatabase();
    res.json(result);
  } catch (error) {
    next(error);
  }
});

app.get('/api/v1/documents/:id/history', requireAuth, (req, res) => {
  getDocument(req.user, req.params.id);
  res.json(documentHistory(req.params.id));
});

app.get('/api/v1/documents/:id/file', requireAuth, (req, res, next) => {
  try {
    const document = getDocument(req.user, req.params.id);
    const versionId = String(req.query.versionId || document.currentVersionId);
    const version = db.versions.find((entry) =>
      entry.id === versionId && entry.documentId === document.id
    );
    if (!version) fail(404, 'NOT_FOUND', 'That document version does not exist.');
    const filePath = path.resolve(here, version.storageKey);
    if (!filePath.startsWith(`${UPLOAD_DIR}${path.sep}`)) {
      fail(500, 'INVALID_STORAGE_PATH', 'The stored document path is invalid.');
    }
    addAudit(req.user.id, 'DOCUMENT_DOWNLOADED', document.id, { version: version.versionNumber });
    saveDatabase().then(() => res.download(filePath, version.fileName, (error) => {
      if (error && !res.headersSent) next(error);
    })).catch(next);
  } catch (error) {
    next(error);
  }
});

app.get('/api/v1/dashboard', requireAuth, (req, res) => {
  let documents = visibleDocuments(req.user);
  if (req.query.departmentId) documents = documents.filter((document) => document.departmentId === String(req.query.departmentId));
  if (req.query.documentType) documents = documents.filter((document) => document.documentType === String(req.query.documentType));
  res.json(makeDashboard(documents));
});

app.get('/api/v1/renewals', requireAuth, (req, res) => {
  const result = visibleDocuments(req.user)
    .filter((document) =>
      document.expiryDate && !['REVOKED', 'REJECTED', 'DRAFT'].includes(document.approvalStatus)
    )
    .map((document) => ({
      ...documentView(document),
      reminders: db.notifications
        .filter((notification) =>
          notification.documentId === document.id && notification.versionNumber === document.versionNumber
        )
        .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)),
      renewalInReview: document.approvalStatus === 'PENDING_APPROVAL' && document.versionNumber > 1,
    }))
    .sort((a, b) => (a.daysToExpiry ?? 0) - (b.daysToExpiry ?? 0));
  res.json(result);
});

app.get('/api/v1/audit-events', requireAuth, (req, res) => {
  requireRole(req.user, 'viewAudit', 'Your role cannot view the audit trail.');
  const page = parsePage(req.query.page, 1);
  const pageSize = parsePage(req.query.pageSize, 15, 5000);
  const action = String(req.query.action || '');
  const actorId = String(req.query.actorId || '');
  const needle = String(req.query.q || '').trim().toLowerCase();
  let events = db.auditEvents.map(eventView);
  if (action) events = events.filter((event) => event.action === action);
  if (actorId) events = events.filter((event) =>
    actorId === 'system' ? !event.actorId : event.actorId === actorId
  );
  if (needle) {
    events = events.filter((event) =>
      `${event.documentTitle || ''} ${event.actorName} ${event.correlationId} ${event.action}`.toLowerCase().includes(needle)
    );
  }
  events.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  const total = events.length;
  res.json({
    items: events.slice((page - 1) * pageSize, page * pageSize),
    page,
    pageSize,
    total,
    actions: [...new Set(db.auditEvents.map((event) => event.action))].sort(),
    actors: db.users.map((user) => ({ id: user.id, name: user.name })),
  });
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'API route not found.' } });
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof multer.MulterError) {
    const tooLarge = error.code === 'LIMIT_FILE_SIZE';
    return res.status(tooLarge ? 413 : 400).json({
      error: {
        code: tooLarge ? 'FILE_TOO_LARGE' : error.code,
        message: tooLarge ? 'Files must be 10 MB or smaller.' : error.message,
      },
    });
  }
  let status = error instanceof ApiError ? error.status : 500;
  let code = error instanceof ApiError ? error.code : 'INTERNAL_ERROR';
  let message = error instanceof ApiError ? error.message : 'The server could not complete the request.';
  if (!(error instanceof ApiError)) {
    const externalCode = String(error.code || '');
    if (externalCode === 'DATABASE_CHANGED_EXTERNALLY') {
      status = 409;
      code = externalCode;
      message = 'The local database changed outside this backend. Restart the backend to load the newer data.';
      console.error(`${code}: ${error.message}`);
    } else if (error.status === 400 || externalCode === 'entity.parse.failed') {
      status = 400;
      code = 'INVALID_REQUEST';
      message = 'The request body is not valid JSON or form data.';
    } else if (externalCode === 'INSUFFICIENT_FUNDS') {
      status = 402;
      code = 'INSUFFICIENT_TEST_TOKENS';
      message = 'The MST signer wallet does not have enough testnet tokens for this transaction.';
    } else if (['CALL_EXCEPTION', 'UNPREDICTABLE_GAS_LIMIT'].includes(externalCode)) {
      status = 409;
      code = 'CHAIN_STATE_REJECTED';
      message = 'The registry rejected this action. Check the document status and version on-chain.';
    } else if (['NETWORK_ERROR', 'SERVER_ERROR', 'TIMEOUT', 'ECONNREFUSED', 'ETIMEDOUT'].includes(externalCode)) {
      status = 503;
      code = 'MST_RPC_UNAVAILABLE';
      message = 'Cannot reach the MST RPC. Check the RPC URL and network status.';
    } else {
      status = 502;
      code = 'MST_OR_STORAGE_ERROR';
      message = 'The MST transaction or local persistence failed. Check the backend log before retrying.';
    }
    console.error(`${code}: ${externalCode || 'unclassified error'}`);
  }
  return res.status(status).json({ error: { code, message } });
});

await loadDatabase();
app.listen(PORT, () => {
  console.log(`CompliChain API listening at http://localhost:${PORT}/api/v1`);
  console.log(`JSON metadata: ${DB_PATH}`);
  console.log('The API uses the demo accounts until production authentication is configured.');
});
