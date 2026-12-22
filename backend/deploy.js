import 'dotenv/config';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import solc from 'solc';
import { ContractFactory, JsonRpcProvider, Wallet, parseEther } from 'ethers';
import { DEMO_IDENTITIES, demoWallet, requiredDemoSeed } from './demo-identities.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const sourcePath = path.join(here, 'PharmaComplianceRegistry.sol');
const configPath = path.join(here, 'contract-config.json');
const rpcUrl = process.env.MST_RPC_URL || 'https://testnetrpc.mstblockchain.com';
const chainId = Number(process.env.MST_CHAIN_ID || 91562037);
const privateKey = process.env.MST_PRIVATE_KEY;
const demoFunding = process.env.DEMO_WALLET_FUNDING || '0.01';

function compileContract(source) {
  const input = {
    language: 'Solidity',
    sources: {
      'PharmaComplianceRegistry.sol': { content: source },
    },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      viaIR: true,
      outputSelection: {
        '*': {
          '*': ['abi', 'evm.bytecode.object'],
        },
      },
    },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (output.errors || []).filter((entry) => entry.severity === 'error');
  if (errors.length) {
    throw new Error(errors.map((entry) => entry.formattedMessage).join('\n'));
  }
  const artifact = output.contracts?.['PharmaComplianceRegistry.sol']?.PharmaComplianceRegistry;
  if (!artifact || !artifact.evm.bytecode.object) {
    throw new Error('Solidity compilation did not produce deployment bytecode.');
  }
  return artifact;
}

async function main() {
  if (!privateKey) {
    throw new Error('Set MST_PRIVATE_KEY in backend/.env before deploying.');
  }
  requiredDemoSeed();
  if (!/^\d+(\.\d+)?$/.test(demoFunding) || Number(demoFunding) <= 0) {
    throw new Error('DEMO_WALLET_FUNDING must be a positive MST test-token amount in ether units.');
  }
  if (!Number.isInteger(chainId) || chainId <= 0) {
    throw new Error('MST_CHAIN_ID must be a positive integer.');
  }

  const provider = new JsonRpcProvider(rpcUrl, chainId);
  try {
    const network = await provider.getNetwork();
    if (network.chainId !== BigInt(chainId)) {
      throw new Error(`RPC chain ID ${network.chainId} does not match configured chain ID ${chainId}.`);
    }

    const signer = new Wallet(privateKey, provider);
    const source = await readFile(sourcePath, 'utf8');
    const artifact = compileContract(source);
    const factory = new ContractFactory(artifact.abi, `0x${artifact.evm.bytecode.object}`, signer);
    const contract = await factory.deploy();
    const deployment = contract.deploymentTransaction();
    if (!deployment) throw new Error('The deployment transaction was not created.');
    console.log(`Deployment transaction: ${deployment.hash}`);
    await contract.waitForDeployment();

    const contractAddress = await contract.getAddress();
    const config = {
      address: contractAddress,
      abi: artifact.abi,
      chainId,
      rpcUrl,
      explorerTxPrefix: process.env.MST_EXPLORER_TX_PREFIX || 'https://testnet.mstscan.com/tx/',
      deployerAddress: signer.address,
    };
    console.log(`Contract deployed: ${contractAddress}`);
    console.log(`Explorer: ${config.explorerTxPrefix}${deployment.hash}`);

    const fundingAmount = parseEther(demoFunding);
    for (const identity of DEMO_IDENTITIES) {
      const demoSigner = demoWallet(identity.id);
      const authorization = await contract.setSignerAuthorization(
        demoSigner.address,
        identity.role !== 'AUDITOR',
        identity.canApprove
      );
      const authorizationReceipt = await authorization.wait();
      if (!authorizationReceipt || Number(authorizationReceipt.status) !== 1) {
        throw new Error(`Signer authorization failed for ${identity.email}.`);
      }
      console.log(`Authorized ${identity.email}: ${demoSigner.address} — ${config.explorerTxPrefix}${authorization.hash}`);

      const balance = await provider.getBalance(demoSigner.address);
      if (balance < fundingAmount) {
        const transfer = await signer.sendTransaction({ to: demoSigner.address, value: fundingAmount });
        const fundingReceipt = await transfer.wait();
        if (!fundingReceipt || Number(fundingReceipt.status) !== 1) {
          throw new Error(`Wallet funding failed for ${identity.email}.`);
        }
        console.log(`Funded ${identity.email}: ${config.explorerTxPrefix}${transfer.hash}`);
      }
    }
    await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
    console.log(`Configuration saved to ${configPath}`);
  } finally {
    provider.destroy();
  }
}

main().catch((error) => {
  console.error(`Deployment failed: ${error.message}`);
  process.exitCode = 1;
});
