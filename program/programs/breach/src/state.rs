use anchor_lang::prelude::*;

/// One per program. Holds the server key that may write days and receipts.
#[account]
#[derive(InitSpace)]
pub struct Config {
    pub authority: Pubkey,
    pub bump: u8,
}

/// One per daily vault. PDA ["day", day as u32 LE]. Created before anyone plays.
#[account]
#[derive(InitSpace)]
pub struct VaultDay {
    /// UTC date as YYYYMMDD, e.g. 20261129.
    pub day: u32,
    /// sha256(seed). Fixed at commit time: the vault cannot change afterwards.
    pub seed_hash: [u8; 32],
    /// The seed itself, all zeros until reveal_day.
    pub seed: [u8; 32],
    pub revealed: bool,
    pub committed_at: i64,
    pub revealed_at: i64,
    pub runs_recorded: u32,
    pub best_human_score: u64,
    #[max_len(32)]
    pub best_human: String,
    pub byte_best_score: u64,
    pub bump: u8,
}

/// One per finished run. PDA ["run", run_id].
#[account]
#[derive(InitSpace)]
pub struct RunReceipt {
    #[max_len(16)]
    pub run_id: String,
    pub day: u32,
    /// 0 = human, 1 = Byte.
    pub player_kind: u8,
    #[max_len(32)]
    pub player: String,
    /// sha256 of the canonical move log ("scan,open_door:left,..."), so anyone can replay it after reveal.
    pub moves_hash: [u8; 32],
    pub score: u64,
    /// 0 = escaped, 1 = cashed_out, 2 = busted.
    pub status: u8,
    pub floors_cleared: u8,
    pub recorded_at: i64,
    pub bump: u8,
}
