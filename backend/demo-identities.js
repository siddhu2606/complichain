import { createHmac } from 'node:crypto';
import { Wallet } from 'ethers';

export const DEMO_IDENTITIES = [
  { id: 'ananya', name: 'Ananya Rao', email: 'ananya.rao@complichain.demo', role: 'COMPLIANCE_OFFICER', departmentId: 'ra', canApprove: true },
  { id: 'rohan', name: 'Rohan Mehta', email: 'rohan.mehta@complichain.demo', role: 'ADMIN', departmentId: 'it', canApprove: true },
  { id: 'priya', name: 'Priya Nair', email: 'priya.nair@complichain.demo', role: 'DEPARTMENT_USER', departmentId: 'qa', canApprove: false },
  { id: 'arjun', name: 'Arjun Verma', email: 'arjun.verma@complichain.demo', role: 'DEPARTMENT_USER', departmentId: 'ehs', canApprove: false },
  { id: 'kabir', name: 'Kabir Shah', email: 'kabir.shah@complichain.demo', role: 'AUDITOR', departmentId: 'fin', canApprove: false },
  { id: 'deccan-supplier', name: 'Deccan Fine Chemicals Ltd.', email: 'lab@deccanfinechem.demo', role: 'SUPPLIER', departmentId: 'scm', canApprove: false },
];

export function requiredDemoSeed(seed = process.env.DEMO_SIGNER_SEED) {
  if (typeof seed !== 'string' || !/^[0-9a-fA-F]{64}$/.test(seed)) {
    throw new Error('Set DEMO_SIGNER_SEED to a persistent 32-byte hex secret in backend/.env. Generate one with `npm run wallet`.');
  }
  return seed.toLowerCase();
}

export function demoWalletPrivateKey(identityId, seed = process.env.DEMO_SIGNER_SEED) {
  const secret = Buffer.from(requiredDemoSeed(seed), 'hex');
  const digest = createHmac('sha256', secret).update(`complichain-demo-signer-v1:${identityId}`).digest('hex');
  return `0x${digest}`;
}

export function demoWallet(identityId, seed = process.env.DEMO_SIGNER_SEED) {
  return new Wallet(demoWalletPrivateKey(identityId, seed));
}

export function demoAddress(identityId, seed = process.env.DEMO_SIGNER_SEED) {
  return demoWallet(identityId, seed).address;
}
