import 'dotenv/config';
import crypto from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AbiCoder, Contract, JsonRpcProvider, ZeroAddress, keccak256, toUtf8Bytes } from 'ethers';
import { DEMO_IDENTITIES, demoAddress, demoWallet, requiredDemoSeed } from './demo-identities.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.join(here, 'db.json');
const CONFIG_PATH = path.join(here, 'contract-config.json');
const DEMO_DIR = path.join(here, 'demo-docs');
const UPLOAD_DIR = path.join(here, 'uploads');
const EXPLORER_PREFIX = process.env.MST_EXPLORER_TX_PREFIX || 'https://testnet.mstscan.com/tx/';
const SEED_TAG = 'complichain-pharma-demo-v1';
const DEPARTMENTS = [
  { id: 'qa', name: 'Quality Assurance' },
  { id: 'ra', name: 'Regulatory Affairs' },
  { id: 'ehs', name: 'Environment, Health & Safety' },
  { id: 'it', name: 'IT & Information Security' },
  { id: 'fin', name: 'Finance & Legal' },
  { id: 'scm', name: 'Supply Chain' },
];

function pdfEscape(value) {
  return String(value)
    .replace(/[^\x20-\x7e]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function makePdf(lines) {
  const commands = [
    '0.72 0.08 0.08 rg',
    'BT /F1 21 Tf 52 755 Td (DEMO COPY - NOT VALID) Tj ET',
    '0 0 0 rg',
  ];
  lines.forEach((line, index) => {
    const y = 714 - (index * 27);
    commands.push(`BT /F1 ${index === 0 ? 16 : 11} Tf 52 ${y} Td (${pdfEscape(line)}) Tj ET`);
  });
  commands.push('0.72 0.08 0.08 rg');
  commands.push('BT /F1 10 Tf 52 54 Td (Synthetic example only. Not a real certificate, license, laboratory result, or regulatory record.) Tj ET');
  commands.push('BT /F1 10 Tf 52 38 Td (No real signature, statutory seal, regulator, manufacturer approval, or legal effect is represented.) Tj ET');
  const stream = commands.join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let output = '%PDF-1.4\n';
  const offsets = [0];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(output, 'ascii'));
    output += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(output, 'ascii');
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) output += `${String(offset).padStart(10, '0')} 00000 n \n`;
  output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(output, 'ascii');
}

function dateOnly(date) {
  return date.toISOString().slice(0, 10);
}

function daysFromNow(days) {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + days);
  return date;
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function bytes32(hash) {
  return `0x${hash}`;
}

function reasonCommitment(reason) {
  const salt = `0x${crypto.randomBytes(32).toString('hex')}`;
  const reasonHash = keccak256(AbiCoder.defaultAbiCoder().encode(['string', 'bytes32'], [reason, salt]));
  return { reason, salt, reasonHash };
}

async function writeDatabase(database) {
  const temporary = `${DB_PATH}.tmp`;
  await writeFile(temporary, `${JSON.stringify(database, null, 2)}\n`, 'utf8');
  await rename(temporary, DB_PATH);
}

async function waitFor(transactionPromise) {
  const transaction = await transactionPromise;
  const receipt = await transaction.wait();
  if (!receipt || Number(receipt.status) !== 1) {
    throw new Error(`Transaction ${transaction.hash} was not mined successfully.`);
  }
  return transaction.hash;
}

function addLedgerEvent(database, documentId, action, txHash, version, details = {}) {
  database.ledgerEvents.push({
    id: crypto.randomUUID(),
    documentId,
    source: 'LEDGER',
    action,
    timestamp: new Date().toISOString(),
    transactionId: txHash,
    explorerUrl: `${EXPLORER_PREFIX}${txHash}`,
    version,
    details,
    sample: false,
  });
}

function addAudit(database, actorId, action, documentId, details = {}) {
  database.auditEvents.push({
    id: crypto.randomUUID(),
    actorId,
    action,
    documentId,
    timestamp: new Date().toISOString(),
    correlationId: crypto.randomUUID(),
    details,
  });
}

async function main() {
  const seedOnChain = process.argv.includes('--seed');
  await mkdir(DEMO_DIR, { recursive: true });
  if (seedOnChain) await mkdir(UPLOAD_DIR, { recursive: true });

  const coaLines = [
    'DEMO CERTIFICATE OF ANALYSIS',
    'Issuer label: Deccan Fine Chemicals Ltd. (synthetic demo identity)',
    'Material: Paracetamol IP - sample only',
    'Batch: PCM-2026-A09 (synthetic batch identifier)',
    'Appearance: White crystalline powder - example result',
    'Identification: Conforms - example result only',
    'Purity: 99.85%',
    'Water: 0.08% (example result; illustrative limit 0.50%)',
    'Assay method: Fictional demo method reference QC-014',
    'Disposition: Example data only; no material release is authorized',
    'No laboratory testing was performed for this sample.',
  ];
  const coaAuthentic = makePdf(coaLines);
  const coaTampered = makePdf(coaLines.map((line) => line.replace('99.85%', '99.95%')));
  const expiryInElevenDays = dateOnly(daysFromNow(11));
  const issueYesterday = dateOnly(daysFromNow(-1));
  const gmpPdf = makePdf([
    'DEMO GMP RECORD - NOT A LICENSE',
    'Reference label: MH_DRUGS_881 (synthetic; not a government-issued number)',
    'Facility: Solapur Unit 2 (fictional demo facility)',
    'Illustrative scope: Oral solid dosage sample suite',
    'Example inspection reference: DEMO-INSPECT-2026-04',
    `Issue date: ${issueYesterday}`,
    `Example expiry date: ${expiryInElevenDays}`,
    'Example renewal action: Review site evidence before this sample expiry date',
    'This page does not certify GMP compliance or authorize manufacturing.',
  ]);
  const sopV1 = makePdf([
    'DEMO STANDARD OPERATING PROCEDURE - ARCHIVE v1.0',
    'SOP-014: Sterile area environmental monitoring',
    'Owner: Quality Assurance (synthetic example)',
    'Scope: Environmental monitoring records in a sample controlled area',
    'Archived revision summary: Baseline sampling frequency and escalation flow',
    'Review interval: 12 months (illustrative)',
    'Synthetic archived version for version-lineage demonstration',
    'Not approved for operational use.',
  ]);
  const sopV2 = makePdf([
    'DEMO STANDARD OPERATING PROCEDURE - v2.0',
    'SOP-014: Sterile area environmental monitoring',
    'Owner: Quality Assurance (synthetic example)',
    'Scope: Environmental monitoring records in a sample controlled area',
    'Revision summary: Clarified alert escalation and sample review responsibilities',
    'Review interval: 12 months (illustrative)',
    'Synthetic updated version for version-lineage demonstration',
    'Not approved for operational use.',
  ]);
  const capaPdf = makePdf([
    'DEMO CAPA AUDIT RECORD - PENDING REVIEW',
    'Reference: CAPA-2026-04 (synthetic sample identifier)',
    'Subject: Cold storage excursion review',
    'Example observation: Temperature alarm acknowledged after sample target interval',
    'Example root-cause category: Escalation workflow gap',
    'Example corrective action: Quarantine and assess affected materials',
    'Example preventive action: Review monitoring alarm escalation',
    'Effectiveness check: Review three consecutive sample monitoring cycles',
    'Current workflow status: Pending QA review',
    'No real deviation, product, patient, or investigation is represented.',
  ]);

  const files = [
    ['CoA_Paracetamol_IP_Batch_PCM2026A.pdf', coaAuthentic],
    ['CoA_Paracetamol_IP_Batch_PCM2026A_TAMPERED.pdf', coaTampered],
    ['GMP_Certificate_Solapur_Unit2_MH_DRUGS_881.pdf', gmpPdf],
    ['SOP_014_Sterile_Area_Environmental_Monitoring_v1_ARCHIVE.pdf', sopV1],
    ['SOP_014_Sterile_Area_Environmental_Monitoring_v2.pdf', sopV2],
    ['CAPA_2026_04_Cold_Storage_Excursion_Audit.pdf', capaPdf],
  ];
  for (const [fileName, bytes] of files) {
    await writeFile(path.join(DEMO_DIR, fileName), bytes);
    console.log(`Created ${path.join(DEMO_DIR, fileName)}`);
  }
  console.log('The altered CoA twin is only written to demo-docs; it is never registered or seeded.');
  if (!seedOnChain) {
    console.log('To also record the sample documents in db.json and MST, run `npm run seed:pharma -- --seed`.');
    return;
  }

  requiredDemoSeed();
  let database;
  try {
    database = JSON.parse(await readFile(DB_PATH, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    database = {
      schemaVersion: 2,
      seededAt: new Date().toISOString(),
      departments: DEPARTMENTS,
      users: DEMO_IDENTITIES.map((identity) => ({
        ...identity,
        walletAddress: demoAddress(identity.id),
        isActive: true,
      })),
      documents: [],
      versions: [],
      approvals: [],
      notifications: [],
      auditEvents: [],
      ledgerEvents: [],
    };
  }
  for (const key of ['departments', 'users', 'documents', 'versions', 'approvals', 'auditEvents', 'ledgerEvents', 'notifications']) {
    if (!Array.isArray(database[key])) throw new Error(`db.json is missing the ${key} array.`);
  }
  if (database.documents.some((document) => document.seedTag === SEED_TAG)) {
    throw new Error('The pharma demo records are already present in db.json. Do not seed them a second time.');
  }
  const demoIds = new Set([
    'pharma-demo-coa-paracetamol',
    'pharma-demo-gmp-solapur-unit2',
    'pharma-demo-sop-014',
    'pharma-demo-capa-cold-storage',
  ]);
  if (database.documents.some((document) => demoIds.has(document.id))) {
    throw new Error('A pharma demo record ID already exists in db.json. Refusing to overwrite existing records.');
  }

  const config = JSON.parse(await readFile(CONFIG_PATH, 'utf8'));
  const rpcUrl = process.env.MST_RPC_URL || config.rpcUrl;
  const chainId = Number(process.env.MST_CHAIN_ID || config.chainId || 91562037);
  const provider = new JsonRpcProvider(rpcUrl, chainId);
  try {
    const network = await provider.getNetwork();
    if (network.chainId !== BigInt(chainId)) throw new Error(`RPC chain ID ${network.chainId} does not match ${chainId}.`);
    const supplier = DEMO_IDENTITIES.find((identity) => identity.id === 'deccan-supplier');
    const qa = DEMO_IDENTITIES.find((identity) => identity.id === 'ananya');
    const uploader = DEMO_IDENTITIES.find((identity) => identity.id === 'priya');
    const supplierWallet = demoWallet(supplier.id).connect(provider);
    const qaWallet = demoWallet(qa.id).connect(provider);
    const uploaderWallet = demoWallet(uploader.id).connect(provider);
    const contract = new Contract(config.address, config.abi, provider);
    const contractWith = (wallet) => new Contract(config.address, config.abi, wallet);

    const definitions = [
      { id: 'pharma-demo-coa-paracetamol', title: 'CoA — Paracetamol IP — Batch PCM-2026-A09', type: 'COA', category: 'CoA', departmentId: 'qa', issuerName: 'Deccan Fine Chemicals Ltd. (synthetic demo identity)', batchId: 'PCM-2026-A09', issueDate: dateOnly(daysFromNow(-1)), expiryDate: dateOnly(daysFromNow(364)), entityAddress: supplierWallet.address, supplierWallet: supplierWallet.address, fileName: files[0][0], bytes: coaAuthentic, uploaderId: uploader.id, submit: true, coSign: true, approval: 'APPROVED' },
      { id: 'pharma-demo-gmp-solapur-unit2', title: 'DEMO GMP Record — Solapur Unit 2 — MH_DRUGS_881', type: 'GMP', category: 'GMP_LICENSE', departmentId: 'qa', issuerName: 'Synthetic demonstration record — not an issuing authority', batchId: 'MH_DRUGS_881', issueDate: issueYesterday, expiryDate: expiryInElevenDays, entityAddress: uploaderWallet.address, supplierWallet: ZeroAddress, fileName: files[2][0], bytes: gmpPdf, uploaderId: uploader.id, submit: true, approval: 'APPROVED' },
      { id: 'pharma-demo-sop-014', title: 'SOP-014 — Sterile Area Environmental Monitoring', type: 'SOP', category: 'SOP', departmentId: 'qa', issuerName: 'CompliChain synthetic demo content', batchId: 'SOP-014', issueDate: dateOnly(daysFromNow(-2)), expiryDate: dateOnly(daysFromNow(363)), entityAddress: uploaderWallet.address, supplierWallet: ZeroAddress, fileName: files[4][0], bytes: sopV2, archivedFileName: files[3][0], archivedBytes: sopV1, uploaderId: uploader.id, submit: true, approval: 'APPROVED' },
      { id: 'pharma-demo-capa-cold-storage', title: 'CAPA-2026-04 — Cold Storage Excursion Review', type: 'CAPA', category: 'CAPA', departmentId: 'qa', issuerName: 'CompliChain synthetic demo content', batchId: 'CAPA-2026-04', issueDate: dateOnly(daysFromNow(-1)), expiryDate: dateOnly(daysFromNow(364)), entityAddress: uploaderWallet.address, supplierWallet: ZeroAddress, fileName: files[5][0], bytes: capaPdf, uploaderId: uploader.id, submit: true, approval: 'PENDING_APPROVAL' },
    ];

    const allHashes = definitions.flatMap((definition) => [
      ...(definition.archivedBytes ? [sha256(definition.archivedBytes)] : []),
      sha256(definition.bytes),
    ]);
    for (const hash of allHashes) {
      const record = await contract.verifyDocument(bytes32(hash));
      if (record[0]) throw new Error(`Hash ${hash} is already registered. Refusing to duplicate or overwrite an on-chain record.`);
    }

    const seededDocuments = [];
    for (const definition of definitions) {
      const id = definition.id;
      const versions = [];
      let priorHash = null;
      let priorApproval = null;
      let nextVersionNumber = 1;
      if (definition.archivedBytes) {
        const oldHash = sha256(definition.archivedBytes);
        const oldReason = reasonCommitment('Archived v1.0 accepted for the demonstration version lineage.');
        const oldRegisterTx = await waitFor(contractWith(uploaderWallet).logDocument(
          bytes32(oldHash), uploaderWallet.address, definition.entityAddress, definition.supplierWallet,
          definition.category, 1
        ));
        const oldApproveTx = await waitFor(contractWith(qaWallet).approveOrRejectDocument(
          bytes32(oldHash), qaWallet.address, true, oldReason.reasonHash
        ));
        priorHash = oldHash;
        priorApproval = { ...oldReason, txHash: oldApproveTx, sha256Hash: oldHash, qaSignerWallet: qaWallet.address };
        versions.push({
          id: `${id}-v1`,
          documentId: id,
          versionNumber: 1,
          versionLabel: 'v1.0',
          sha256Hash: oldHash,
          storageKey: path.join('uploads', `${id}-v1.pdf`),
          previousVersionId: null,
          previousHash: null,
          createdAt: new Date().toISOString(),
          issueDate: dateOnly(daysFromNow(-367)),
          expiryDate: dateOnly(daysFromNow(-2)),
          fileName: definition.archivedFileName,
          fileSize: definition.archivedBytes.length,
          documentType: definition.type,
          category: definition.category,
          batchId: definition.batchId,
          entityAddress: definition.entityAddress,
          supplierWallet: definition.supplierWallet,
          blockchainStatus: 'REGISTERED',
          txHash: oldRegisterTx,
          explorerUrl: `${EXPLORER_PREFIX}${oldRegisterTx}`,
          chainStatus: 'SUPERSEDED',
          seedTag: SEED_TAG,
        });
        addLedgerEvent(database, id, 'FINGERPRINT_REGISTERED', oldRegisterTx, 1, { sha256Hash: oldHash, category: definition.category });
        addLedgerEvent(database, id, 'DOCUMENT_APPROVED', oldApproveTx, 1, { reasonHash: oldReason.reasonHash, qaSignerWallet: qaWallet.address });
        priorApproval = { ...priorApproval, versionNumber: 1, decision: 'APPROVED', comments: oldReason.reason, reason: oldReason.reason, salt: oldReason.salt, reasonHash: oldReason.reasonHash, decidedAt: new Date().toISOString() };
        addAudit(database, qa.id, 'DOCUMENT_APPROVED', id, {
          version: 1,
          reasonHash: oldReason.reasonHash,
          qaSignerWallet: qaWallet.address,
          txHash: oldApproveTx,
        });
        nextVersionNumber = 2;
      }

      const currentHash = sha256(definition.bytes);
      const registerTx = definition.archivedBytes
        ? await waitFor(contractWith(uploaderWallet).renewDocument(
          bytes32(currentHash), bytes32(priorHash), uploaderWallet.address, definition.entityAddress,
          definition.supplierWallet, definition.category, nextVersionNumber
        ))
        : await waitFor(contractWith(uploaderWallet).logDocument(
          bytes32(currentHash), uploaderWallet.address, definition.entityAddress, definition.supplierWallet,
          definition.category, 1
        ));
      let supplierTxHash = null;
      let supplierSignatureHash = null;
      if (definition.coSign) {
        supplierSignatureHash = keccak256(toUtf8Bytes(`${currentHash}:${crypto.randomBytes(32).toString('hex')}`));
        supplierTxHash = await waitFor(contractWith(supplierWallet).coSignBySupplier(
          bytes32(currentHash), supplierWallet.address, supplierSignatureHash
        ));
      }
      let decision = null;
      let decisionTxHash = null;
      if (definition.approval === 'APPROVED') {
        decision = reasonCommitment('Synthetic QA review for demonstration only; not a real regulatory decision.');
        decisionTxHash = await waitFor(contractWith(qaWallet).approveOrRejectDocument(
          bytes32(currentHash), qaWallet.address, true, decision.reasonHash
        ));
      }

      const currentVersionId = `${id}-v${nextVersionNumber}`;
      const currentVersion = {
        id: currentVersionId,
        documentId: id,
        versionNumber: nextVersionNumber,
        versionLabel: `v${nextVersionNumber}.0`,
        sha256Hash: currentHash,
        storageKey: path.join('uploads', `${id}-v${nextVersionNumber}.pdf`),
        previousVersionId: definition.archivedBytes ? `${id}-v1` : null,
        previousHash: priorHash,
        createdAt: new Date().toISOString(),
        issueDate: definition.issueDate,
        expiryDate: definition.expiryDate,
        fileName: definition.fileName,
        fileSize: definition.bytes.length,
        documentType: definition.type,
        category: definition.category,
        batchId: definition.batchId,
        entityAddress: definition.entityAddress,
        supplierWallet: definition.supplierWallet,
        supplierCoSigned: definition.coSign === true,
        supplierTxHash,
        blockchainStatus: 'REGISTERED',
        txHash: registerTx,
        explorerUrl: `${EXPLORER_PREFIX}${registerTx}`,
        chainStatus: definition.approval === 'APPROVED' ? 'QA_APPROVED' : 'PENDING',
        seedTag: SEED_TAG,
      };
      versions.push(currentVersion);
      await writeFile(path.join(UPLOAD_DIR, `${id}-v${nextVersionNumber}.pdf`), definition.bytes);
      if (definition.archivedBytes) {
        await writeFile(path.join(UPLOAD_DIR, `${id}-v1.pdf`), definition.archivedBytes);
        database.approvals.push({
          id: crypto.randomUUID(),
          documentId: id,
          versionNumber: 1,
          approverId: qa.id,
          decision: 'APPROVED',
          ...priorApproval,
        });
      }
      database.versions.push(...versions);
      const document = {
        id,
        seedTag: SEED_TAG,
        title: definition.title,
        documentType: definition.type,
        category: definition.category,
        departmentId: definition.departmentId,
        issuerOrgId: `demo-${definition.uploaderId}`,
        issuerName: definition.issuerName,
        batchId: definition.batchId,
        entityAddress: definition.entityAddress,
        supplierWallet: definition.supplierWallet,
        supplierCoSigned: definition.coSign === true,
        supplierSignatureHash,
        supplierCoSignedAt: definition.coSign ? new Date().toISOString() : null,
        supplierTxHash,
        supplierExplorerUrl: supplierTxHash ? `${EXPLORER_PREFIX}${supplierTxHash}` : null,
        uploadedBy: definition.uploaderId,
        uploaderWallet: uploaderWallet.address,
        createdAt: new Date().toISOString(),
        submittedAt: definition.submit ? new Date().toISOString() : null,
        currentVersionId,
        versionNumber: nextVersionNumber,
        versionLabel: `v${nextVersionNumber}.0`,
        sha256Hash: currentHash,
        storageKey: currentVersion.storageKey,
        issueDate: definition.issueDate,
        expiryDate: definition.expiryDate,
        fileName: definition.fileName,
        fileSize: definition.bytes.length,
        approvalStatus: definition.approval,
        blockchainStatus: 'REGISTERED',
        txHash: decisionTxHash || supplierTxHash || registerTx,
        explorerUrl: `${EXPLORER_PREFIX}${decisionTxHash || supplierTxHash || registerTx}`,
      };
      database.documents.push(document);
      addLedgerEvent(database, id, definition.archivedBytes ? 'DOCUMENT_RENEWED' : 'FINGERPRINT_REGISTERED', registerTx, nextVersionNumber, {
        sha256Hash: currentHash,
        previousHash: priorHash,
        category: definition.category,
      });
      if (supplierTxHash) addLedgerEvent(database, id, 'SUPPLIER_COSIGNED', supplierTxHash, nextVersionNumber, {
        supplierWallet: supplierWallet.address,
        supplierSignatureHash,
      });
      if (supplierTxHash) addAudit(database, supplier.id, 'SUPPLIER_COSIGNED', id, {
        version: nextVersionNumber,
        supplierWallet: supplierWallet.address,
        supplierTxHash,
        simulatedByDemoSigner: true,
      });
      if (decision && decisionTxHash) {
        database.approvals.push({
          id: crypto.randomUUID(),
          documentId: id,
          versionNumber: nextVersionNumber,
          approverId: qa.id,
          decision: 'APPROVED',
          comments: decision.reason,
          reason: decision.reason,
          salt: decision.salt,
          reasonHash: decision.reasonHash,
          sha256Hash: currentHash,
          qaSignerWallet: qaWallet.address,
          decidedAt: new Date().toISOString(),
          txHash: decisionTxHash,
          explorerUrl: `${EXPLORER_PREFIX}${decisionTxHash}`,
        });
        addLedgerEvent(database, id, 'DOCUMENT_APPROVED', decisionTxHash, nextVersionNumber, {
          reasonHash: decision.reasonHash,
          qaSignerWallet: qaWallet.address,
        });
        addAudit(database, qa.id, 'DOCUMENT_APPROVED', id, {
          version: nextVersionNumber,
          reasonHash: decision.reasonHash,
          qaSignerWallet: qaWallet.address,
          txHash: decisionTxHash,
        });
      }
      addAudit(database, definition.uploaderId, definition.archivedBytes ? 'DOCUMENT_RENEWED' : 'DOCUMENT_UPLOADED', id, {
        version: nextVersionNumber,
        sha256Hash: currentHash,
        seedTag: SEED_TAG,
      });
      if (definition.approval === 'PENDING_APPROVAL') {
        addAudit(database, definition.uploaderId, 'DOCUMENT_SUBMITTED', id, { version: nextVersionNumber });
      }
      seededDocuments.push(document);
    }

    const gmpDocument = seededDocuments.find((document) => document.id === 'pharma-demo-gmp-solapur-unit2');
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
    database.seededAt = database.seededAt || new Date().toISOString();
    await writeDatabase(database);
    console.log(`Seeded ${seededDocuments.length} pharma demo records into db.json.`);
    console.log('Registered sample hashes exclude the altered CoA twin.');
    console.log('Restart an already-running backend so it reloads the seeded db.json.');
    for (const document of seededDocuments) {
      console.log(`${document.title}: ${document.explorerUrl}`);
    }
  } finally {
    provider.destroy();
  }
}

main().catch((error) => {
  console.error(`Pharma demo seeding failed: ${error.message}`);
  process.exitCode = 1;
});
