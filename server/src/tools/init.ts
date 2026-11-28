// One-time after deploying the program: make BREACH_AUTHORITY_KEY the program's authority.
//   npm run chain:init
import { BreachChain } from "../chain/solana.js";
const chain = await BreachChain.fromEnv();
if (!chain) throw new Error("Set BREACH_AUTHORITY_KEY (the devnet authority keypair JSON).");
const sig = await chain.initialize();
console.log(sig ? `initialized: ${chain.explorerTx(sig)}` : "already initialized");
console.log(`program ${chain.programId.toBase58()}  authority ${chain.authority.toBase58()}  config ${(await chain.configPda()).toBase58()}`);
