// LiteSVM tests: run the compiled program in-process, no validator needed. `anchor build && cargo test`.
use {
    anchor_lang::{
        prelude::Pubkey,
        solana_program::{instruction::Instruction, system_program},
        AccountDeserialize, InstructionData, ToAccountMetas,
    },
    breach::{state::*, CONFIG_SEED, DAY_SEED, RUN_SEED},
    litesvm::LiteSVM,
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
};

const DAY: u32 = 20261129;
const SEED: [u8; 32] = [7u8; 32];

struct T {
    svm: LiteSVM,
    auth: Keypair,
}

fn pda(seeds: &[&[u8]]) -> Pubkey {
    Pubkey::find_program_address(seeds, &breach::id()).0
}
fn config() -> Pubkey { pda(&[CONFIG_SEED]) }
fn day_pda(day: u32) -> Pubkey { pda(&[DAY_SEED, &day.to_le_bytes()]) }
fn run_pda(id: &str) -> Pubkey { pda(&[RUN_SEED, id.as_bytes()]) }
fn sha(b: &[u8]) -> [u8; 32] { solana_sha256_hasher::hash(b).to_bytes() }

impl T {
    fn new() -> T {
        let mut svm = LiteSVM::new();
        let so = include_bytes!(concat!(env!("CARGO_TARGET_TMPDIR"), "/../deploy/breach.so"));
        svm.add_program(breach::id(), so).unwrap();
        let auth = Keypair::new();
        svm.airdrop(&auth.pubkey(), 10_000_000_000).unwrap();
        let mut t = T { svm, auth };
        let a = t.auth.pubkey();
        t.send(&t.auth.insecure_clone(), breach::instruction::Initialize {}.data(),
            breach::accounts::Initialize { authority: a, config: config(), system_program: system_program::ID }.to_account_metas(None))
            .unwrap();
        t
    }
    fn send(&mut self, signer: &Keypair, data: Vec<u8>, metas: Vec<anchor_lang::prelude::AccountMeta>) -> Result<(), String> {
        let ix = Instruction::new_with_bytes(breach::id(), &data, metas);
        let bh = self.svm.latest_blockhash();
        let msg = Message::new_with_blockhash(&[ix], Some(&signer.pubkey()), &bh);
        let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), &[signer]).unwrap();
        let r = self.svm.send_transaction(tx).map(|_| ()).map_err(|e| format!("{:?}", e.meta.logs));
        self.svm.expire_blockhash();
        r
    }
    fn commit(&mut self, signer: &Keypair, day: u32, hash: [u8; 32]) -> Result<(), String> {
        self.send(signer, breach::instruction::CommitDay { day, seed_hash: hash }.data(),
            breach::accounts::CommitDay { authority: signer.pubkey(), config: config(), vault_day: day_pda(day), system_program: system_program::ID }.to_account_metas(None))
    }
    fn record(&mut self, signer: &Keypair, id: &str, kind: u8, player: &str, score: u64, status: u8) -> Result<(), String> {
        self.send(signer,
            breach::instruction::RecordRun { run_id: id.into(), day: DAY, player_kind: kind, player: player.into(), moves_hash: sha(b"scan,open_door:left"), score, status, floors_cleared: 3 }.data(),
            breach::accounts::RecordRun { authority: signer.pubkey(), config: config(), vault_day: day_pda(DAY), receipt: run_pda(id), system_program: system_program::ID }.to_account_metas(None))
    }
    fn reveal(&mut self, signer: &Keypair, seed: [u8; 32]) -> Result<(), String> {
        self.send(signer, breach::instruction::RevealDay { day: DAY, seed }.data(),
            breach::accounts::RevealDay { authority: signer.pubkey(), config: config(), vault_day: day_pda(DAY) }.to_account_metas(None))
    }
    fn day(&self) -> VaultDay {
        let a = self.svm.get_account(&day_pda(DAY)).unwrap();
        VaultDay::try_deserialize(&mut &a.data[..]).unwrap()
    }
    fn stranger(&mut self) -> Keypair {
        let k = Keypair::new();
        self.svm.airdrop(&k.pubkey(), 1_000_000_000).unwrap();
        k
    }
}

#[test]
fn full_day_commit_record_reveal() {
    let mut t = T::new();
    let a = t.auth.insecure_clone();
    t.commit(&a, DAY, sha(&SEED)).unwrap();
    let d = t.day();
    assert_eq!(d.seed_hash, sha(&SEED));
    assert!(!d.revealed);
    assert_eq!(d.seed, [0; 32]);

    t.record(&a, "a1b2c3d4e5f6", 0, "surya", 700, 1).unwrap();
    t.record(&a, "000000000002", 0, "anon", 300, 1).unwrap();
    t.record(&a, "000000000003", 1, "Byte", 4200, 0).unwrap();
    let d = t.day();
    assert_eq!(d.runs_recorded, 3);
    assert_eq!((d.best_human_score, d.best_human.as_str()), (700, "surya"));
    assert_eq!(d.byte_best_score, 4200);

    let acc = t.svm.get_account(&run_pda("a1b2c3d4e5f6")).unwrap();
    let r = RunReceipt::try_deserialize(&mut &acc.data[..]).unwrap();
    assert_eq!((r.run_id.as_str(), r.score, r.status, r.player_kind, r.floors_cleared), ("a1b2c3d4e5f6", 700, 1, 0, 3));
    assert_eq!(r.moves_hash, sha(b"scan,open_door:left"));

    t.reveal(&a, SEED).unwrap();
    let d = t.day();
    assert!(d.revealed);
    assert_eq!(d.seed, SEED);
}

#[test]
fn a_committed_day_cannot_be_replaced() {
    let mut t = T::new();
    let a = t.auth.insecure_clone();
    t.commit(&a, DAY, sha(&SEED)).unwrap();
    assert!(t.commit(&a, DAY, sha(&[9u8; 32])).is_err());
    assert_eq!(t.day().seed_hash, sha(&SEED));
}

#[test]
fn reveal_checks_the_hash_on_chain() {
    let mut t = T::new();
    let a = t.auth.insecure_clone();
    t.commit(&a, DAY, sha(&SEED)).unwrap();
    let err = t.reveal(&a, [8u8; 32]).unwrap_err();
    assert!(err.contains("SeedMismatch"), "{err}");
    assert!(!t.day().revealed);
    t.reveal(&a, SEED).unwrap();
    assert!(t.reveal(&a, SEED).unwrap_err().contains("AlreadyRevealed"));
}

#[test]
fn only_the_authority_can_write() {
    let mut t = T::new();
    let a = t.auth.insecure_clone();
    let s = t.stranger();
    assert!(t.commit(&s, DAY, sha(&SEED)).unwrap_err().contains("Unauthorized"));
    t.commit(&a, DAY, sha(&SEED)).unwrap();
    assert!(t.record(&s, "fake", 0, "cheater", 999_999, 0).unwrap_err().contains("Unauthorized"));
    assert!(t.reveal(&s, SEED).unwrap_err().contains("Unauthorized"));
    // and nobody can take over the config by initializing again
    let sp = s.pubkey();
    assert!(t.send(&s, breach::instruction::Initialize {}.data(),
        breach::accounts::Initialize { authority: sp, config: config(), system_program: system_program::ID }.to_account_metas(None)).is_err());
}

#[test]
fn receipts_are_write_once_and_closed_after_reveal() {
    let mut t = T::new();
    let a = t.auth.insecure_clone();
    t.commit(&a, DAY, sha(&SEED)).unwrap();
    t.record(&a, "run1", 0, "x", 100, 1).unwrap();
    assert!(t.record(&a, "run1", 0, "x", 99_999, 0).is_err()); // can't overwrite a score
    t.reveal(&a, SEED).unwrap();
    assert!(t.record(&a, "run2", 0, "late", 5000, 0).unwrap_err().contains("DayRevealed"));
}

#[test]
fn input_checks() {
    let mut t = T::new();
    let a = t.auth.insecure_clone();
    assert!(t.commit(&a, 1234, sha(&SEED)).unwrap_err().contains("BadDay"));
    t.commit(&a, DAY, sha(&SEED)).unwrap();
    assert!(t.record(&a, "r", 2, "x", 1, 0).unwrap_err().contains("BadField"));
    assert!(t.record(&a, "r", 0, &"n".repeat(33), 1, 0).unwrap_err().contains("BadPlayer"));
}

#[test]
fn seed_hash_matches_the_server() {
    // server/src/engine/layout.ts: seedHash(seedHex) = sha256(bytes of the hex seed)
    let seed_hex = "07".repeat(32);
    let bytes: Vec<u8> = (0..32).map(|i| u8::from_str_radix(&seed_hex[2 * i..2 * i + 2], 16).unwrap()).collect();
    assert_eq!(sha(&bytes), sha(&SEED));
}
