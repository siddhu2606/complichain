import { randomBytes } from 'node:crypto';
import { Wallet } from 'ethers';

const wallet = Wallet.createRandom();
const demoSignerSeed = randomBytes(32).toString('hex');

console.log('');
console.log('CompliChain MST testnet wallet');
console.log('Address:     ' + wallet.address);
console.log('Private key: ' + wallet.privateKey);
console.log('');
console.log('Copy the private key into backend/.env as MST_PRIVATE_KEY.');
console.log('');
console.log('Demo signer seed: ' + demoSignerSeed);
console.log('Copy the seed into backend/.env as DEMO_SIGNER_SEED and keep the same seed permanently.');
console.log('Changing or losing it changes every demo user wallet and prevents those identities from signing.');
console.log('');
console.log('These server-derived wallets are demonstration identities, not human-controlled or validated Part 11 signatures.');
console.log('Keep both values secret. Fund the deployer wallet before deploying; the deploy script funds demo signers.');
