//! BREACH on Solana: seal each daily vault before anyone plays, record every finished run,
//! then reveal the seed so anyone can recompute every score.
//!
//! - commit_day(day, seed_hash): the server locks in sha256(seed) for the day. The layout is now fixed.
//! - record_run(...): the server writes a receipt per finished run (score, outcome, hash of the moves).
//! - reveal_day(day, seed): the program itself checks sha256(seed) == seed_hash, then stores the seed.
//!   With the seed + the move log anyone can replay a run (server/src/engine) and check its score.
pub mod error;
pub mod state;

use anchor_lang::prelude::*;

pub use error::BreachError;
pub use state::*;

declare_id!("D9JGQ2LQygPuwZfWAwQT6SS6abU8Ebew1NcAhXNUSBzq");

pub const CONFIG_SEED: &[u8] = b"config";
pub const DAY_SEED: &[u8] = b"day";
pub const RUN_SEED: &[u8] = b"run";

fn valid_day(day: u32) -> bool {
    let (y, m, d) = (day / 10000, (day / 100) % 100, day % 100);
    (2024..=2100).contains(&y) && (1..=12).contains(&m) && (1..=31).contains(&d)
}

#[program]
pub mod breach {
    use super::*;

    /// One-time setup: whoever calls this becomes the authority (the BREACH server key).
    pub fn initialize(ctx: Context<Initialize>) -> Result<()> {
        let c = &mut ctx.accounts.config;
        c.authority = ctx.accounts.authority.key();
        c.bump = ctx.bumps.config;
        Ok(())
    }

    pub fn commit_day(ctx: Context<CommitDay>, day: u32, seed_hash: [u8; 32]) -> Result<()> {
        require!(valid_day(day), BreachError::BadDay);
        let v = &mut ctx.accounts.vault_day;
        v.day = day;
        v.seed_hash = seed_hash;
        v.seed = [0; 32];
        v.revealed = false;
        v.committed_at = Clock::get()?.unix_timestamp;
        v.revealed_at = 0;
        v.runs_recorded = 0;
        v.best_human_score = 0;
        v.best_human = String::new();
        v.byte_best_score = 0;
        v.bump = ctx.bumps.vault_day;
        emit!(DayCommitted { day, seed_hash });
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn record_run(
        ctx: Context<RecordRun>,
        run_id: String,
        day: u32,
        player_kind: u8,
        player: String,
        moves_hash: [u8; 32],
        score: u64,
        status: u8,
        floors_cleared: u8,
    ) -> Result<()> {
        require!(!run_id.is_empty() && run_id.len() <= 16, BreachError::BadRunId);
        require!(player.len() <= 32, BreachError::BadPlayer);
        require!(player_kind <= 1 && status <= 2 && floors_cleared <= 10, BreachError::BadField);
        let v = &mut ctx.accounts.vault_day;
        require!(!v.revealed, BreachError::DayRevealed);

        let r = &mut ctx.accounts.receipt;
        r.run_id = run_id.clone();
        r.day = day;
        r.player_kind = player_kind;
        r.player = player.clone();
        r.moves_hash = moves_hash;
        r.score = score;
        r.status = status;
        r.floors_cleared = floors_cleared;
        r.recorded_at = Clock::get()?.unix_timestamp;
        r.bump = ctx.bumps.receipt;

        v.runs_recorded = v.runs_recorded.saturating_add(1);
        if player_kind == 0 && score > v.best_human_score {
            v.best_human_score = score;
            v.best_human = player;
        }
        if player_kind == 1 && score > v.byte_best_score {
            v.byte_best_score = score;
        }
        emit!(RunRecorded { day, run_id, score, status });
        Ok(())
    }

    pub fn reveal_day(ctx: Context<RevealDay>, day: u32, seed: [u8; 32]) -> Result<()> {
        let v = &mut ctx.accounts.vault_day;
        require!(!v.revealed, BreachError::AlreadyRevealed);
        // The check that makes the commitment honest: the program, not the server, compares the hashes.
        let h = solana_sha256_hasher::hash(&seed).to_bytes();
        require!(h == v.seed_hash, BreachError::SeedMismatch);
        v.seed = seed;
        v.revealed = true;
        v.revealed_at = Clock::get()?.unix_timestamp;
        emit!(DayRevealed { day, seed });
        Ok(())
    }
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(init, payer = authority, space = 8 + Config::INIT_SPACE, seeds = [CONFIG_SEED], bump)]
    pub config: Account<'info, Config>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(day: u32)]
pub struct CommitDay<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = authority @ BreachError::Unauthorized)]
    pub config: Account<'info, Config>,
    // `init` fails if the day already exists: a committed vault can never be replaced.
    #[account(init, payer = authority, space = 8 + VaultDay::INIT_SPACE, seeds = [DAY_SEED, &day.to_le_bytes()], bump)]
    pub vault_day: Account<'info, VaultDay>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(run_id: String, day: u32)]
pub struct RecordRun<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = authority @ BreachError::Unauthorized)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [DAY_SEED, &day.to_le_bytes()], bump = vault_day.bump)]
    pub vault_day: Account<'info, VaultDay>,
    // One receipt per run id, never overwritten.
    #[account(init, payer = authority, space = 8 + RunReceipt::INIT_SPACE, seeds = [RUN_SEED, run_id.as_bytes()], bump)]
    pub receipt: Account<'info, RunReceipt>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(day: u32)]
pub struct RevealDay<'info> {
    pub authority: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = authority @ BreachError::Unauthorized)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [DAY_SEED, &day.to_le_bytes()], bump = vault_day.bump)]
    pub vault_day: Account<'info, VaultDay>,
}

#[event]
pub struct DayCommitted {
    pub day: u32,
    pub seed_hash: [u8; 32],
}

#[event]
pub struct RunRecorded {
    pub day: u32,
    pub run_id: String,
    pub score: u64,
    pub status: u8,
}

#[event]
pub struct DayRevealed {
    pub day: u32,
    pub seed: [u8; 32],
}
