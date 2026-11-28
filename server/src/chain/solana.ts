// Talks to the BREACH Anchor program (program/programs/breach) on Solana devnet.
//   commitDay  -> seals sha256(seed) for the day before anyone plays (VaultDay PDA)
//   recordRun  -> writes a receipt for a finished run (RunReceipt PDA)
//   revealDay  -> publishes the seed; the program checks sha256(seed) == seed_hash
// Instruction data is built by hand: 8-byte Anchor discriminator (from target/idl/breach.json) + Borsh args.
//
// Config (env): BREACH_PROGRAM_ID, BREACH_AUTHORITY_KEY (JSON array of 64 numbers, a DEVNET-ONLY key),
// SOLANA_RPC_URL (default devnet). Without a key the game still works, it just doesn't write on-chain.
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";

const DISC = {
  initialize: [175, 175, 109, 31, 13, 152, 155, 237],
  commit_day: [55, 233, 51, 36, 42, 117, 242, 239],
  record_run: [203, 171, 212, 47, 170, 30, 0, 146],
  reveal_day: [155, 131, 157, 152, 0, 246, 8, 16],
} as const;

export const DEFAULT_PROGRAM_ID = "D9JGQ2LQygPuwZfWAwQT6SS6abU8Ebew1NcAhXNUSBzq";
export const DEFAULT_RPC = "https://api.devnet.solana.com";
const STATUS = { escaped: 0, cashed_out: 1, busted: 2 } as const;

// ---- tiny Borsh writer ----
class W {
  private parts: Uint8Array[] = [];
  bytes(b: Uint8Array | readonly number[]) { this.parts.push(Uint8Array.from(b)); return this; }
  u8(n: number) { return this.bytes([n & 255]); }
  u32(n: number) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return this.bytes(b); }
  u64(n: number | bigint) { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(n), true); return this.bytes(b); }
  str(s: string) { const b = new TextEncoder().encode(s); return this.u32(b.length).bytes(b); }
  done() { const out = new Uint8Array(this.parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of this.parts) { out.set(p, o); o += p.length; } return out; }
}
const hex32 = (h: string) => {
  if (!/^[0-9a-f]{64}$/i.test(h)) throw new Error("expected 32-byte hex");
  return Uint8Array.from(h.match(/../g)!.map((x) => parseInt(x, 16)));
};
const le32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; };
const enc = (s: string) => new TextEncoder().encode(s);
/** Cut a string to at most `max` UTF-8 bytes without splitting a character. */
export function clipBytes(s: string, max: number) {
  let out = "";
  for (const ch of s) { if (enc(out + ch).length > max) break; out += ch; }
  return out;
}

export type ChainRun = {
  run_id: string;
  day: number;
  mode: "human" | "byte";
  player: string;
  moves_hash: string; // hex
  score: number;
  status: "escaped" | "cashed_out" | "busted";
  floors_cleared: number;
};

export class BreachChain {
  readonly programId: PublicKey;
  readonly cluster: string;
  private conn: Connection;
  private auth: Keypair;

  private constructor(conn: Connection, auth: Keypair, programId: PublicKey, cluster: string) {
    this.conn = conn; this.auth = auth; this.programId = programId; this.cluster = cluster;
  }

  /** Returns null (chain off) when no authority key is configured. */
  static async fromEnv(env = process.env): Promise<BreachChain | null> {
    const raw = env.BREACH_AUTHORITY_KEY?.trim();
    if (!raw) return null;
    const auth = await Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
    const rpc = env.SOLANA_RPC_URL?.trim() || DEFAULT_RPC;
    const cluster = rpc.includes("devnet") ? "devnet" : rpc.includes("mainnet") ? "mainnet-beta" : "custom";
    return new BreachChain(new Connection(rpc, "confirmed"), auth, new PublicKey(env.BREACH_PROGRAM_ID?.trim() || DEFAULT_PROGRAM_ID), cluster);
  }

  /** Read-only client (no key needed): for the public verify script. */
  static async readOnly(rpc = DEFAULT_RPC, programId = DEFAULT_PROGRAM_ID) {
    const cluster = rpc.includes("devnet") ? "devnet" : rpc.includes("mainnet") ? "mainnet-beta" : "custom";
    return new BreachChain(new Connection(rpc, "confirmed"), await Keypair.generate(), new PublicKey(programId), cluster);
  }

  get authority() { return this.auth.publicKey; }
  explorerTx(sig: string) { return `https://explorer.solana.com/tx/${sig}?cluster=${this.cluster}`; }
  explorerAccount(a: string) { return `https://explorer.solana.com/address/${a}?cluster=${this.cluster}`; }

  private async pda(...seeds: Uint8Array[]) { return (await PublicKey.findProgramAddress(seeds, this.programId))[0]; }
  configPda() { return this.pda(enc("config")); }
  dayPda(day: number) { return this.pda(enc("day"), le32(day)); }
  runPda(runId: string) { return this.pda(enc("run"), enc(runId)); }

  private async send(data: Uint8Array, keys: { pubkey: PublicKey; isSigner: boolean; isWritable: boolean }[]) {
    const ix = new TransactionInstruction({ programId: this.programId, keys, data });
    return sendAndConfirmTransaction(this.conn, new Transaction().add(ix), [this.auth], { commitment: "confirmed" });
  }
  private me(w = true) { return { pubkey: this.auth.publicKey, isSigner: true, isWritable: w }; }
  private sys() { return { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }; }

  async exists(a: PublicKey) { return (await this.conn.getAccountInfo(a)) !== null; }

  /** One-time: make this key the program's authority. Returns null if already initialized. */
  async initialize() {
    const config = await this.configPda();
    if (await this.exists(config)) return null;
    return this.send(new W().bytes(DISC.initialize).done(), [this.me(), { pubkey: config, isSigner: false, isWritable: true }, this.sys()]);
  }

  /** Seal the day's seed hash. Returns the tx signature, or null if the day was already committed. */
  async commitDay(day: number, seedHashHex: string) {
    const vault = await this.dayPda(day);
    if (await this.exists(vault)) return null;
    const data = new W().bytes(DISC.commit_day).u32(day).bytes(hex32(seedHashHex)).done();
    return this.send(data, [this.me(), { pubkey: await this.configPda(), isSigner: false, isWritable: false }, { pubkey: vault, isSigner: false, isWritable: true }, this.sys()]);
  }

  /** Write a run receipt. Returns the tx signature, or null if this run already has one. */
  async recordRun(r: ChainRun) {
    const receipt = await this.runPda(r.run_id);
    if (await this.exists(receipt)) return null;
    const data = new W().bytes(DISC.record_run)
      .str(r.run_id).u32(r.day).u8(r.mode === "byte" ? 1 : 0).str(clipBytes(r.player, 32))
      .bytes(hex32(r.moves_hash)).u64(Math.max(0, Math.round(r.score))).u8(STATUS[r.status]).u8(r.floors_cleared)
      .done();
    return this.send(data, [
      this.me(),
      { pubkey: await this.configPda(), isSigner: false, isWritable: false },
      { pubkey: await this.dayPda(r.day), isSigner: false, isWritable: true },
      { pubkey: receipt, isSigner: false, isWritable: true },
      this.sys(),
    ]);
  }

  async revealDay(day: number, seedHex: string) {
    const data = new W().bytes(DISC.reveal_day).u32(day).bytes(hex32(seedHex)).done();
    return this.send(data, [this.me(false), { pubkey: await this.configPda(), isSigner: false, isWritable: false }, { pubkey: await this.dayPda(day), isSigner: false, isWritable: true }]);
  }

  /** Public pointers for /api/days/today: where to see the sealed vault on the explorer. */
  async info(day: number) {
    const vault = (await this.dayPda(day)).toBase58();
    return { cluster: this.cluster, program_id: this.programId.toBase58(), vault_day: vault, explorer: this.explorerAccount(vault) };
  }

  /** RunReceipt account (for the verify script). */
  async readReceipt(runId: string) {
    const a = await this.conn.getAccountInfo(await this.runPda(runId));
    if (!a) return null;
    const d = a.data, v = new DataView(d.buffer, d.byteOffset);
    let o = 8;
    const str = () => { const n = v.getUint32(o, true); const s = new TextDecoder().decode(d.slice(o + 4, o + 4 + n)); o += 4 + n; return s; };
    const run_id = str(); const day = v.getUint32(o, true); o += 4;
    const player_kind = d[o++]; const player = str();
    const moves_hash = Array.from(d.slice(o, o + 32), (x) => x.toString(16).padStart(2, "0")).join(""); o += 32;
    const score = Number(v.getBigUint64(o, true)); o += 8;
    const status = (["escaped", "cashed_out", "busted"] as const)[d[o++]]; const floors_cleared = d[o++];
    return { run_id, day, player_kind, player, moves_hash, score, status, floors_cleared };
  }

  /** Raw VaultDay account (for the verify script). */
  async readDay(day: number) {
    const a = await this.conn.getAccountInfo(await this.dayPda(day));
    if (!a) return null;
    const d = a.data, v = new DataView(d.buffer, d.byteOffset);
    const hex = (o: number) => Array.from(d.slice(o, o + 32), (x) => x.toString(16).padStart(2, "0")).join("");
    // layout: 8 disc | day u32 | seed_hash 32 | seed 32 | revealed u8 | ...
    return { day: v.getUint32(8, true), seed_hash: hex(12), seed: hex(44), revealed: d[76] === 1 };
  }
}
