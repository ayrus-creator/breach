use anchor_lang::prelude::*;

#[error_code]
pub enum BreachError {
    #[msg("Only the BREACH server authority can do this")]
    Unauthorized,
    #[msg("This day's seed was already revealed")]
    AlreadyRevealed,
    #[msg("sha256(seed) does not match the committed seed hash")]
    SeedMismatch,
    #[msg("Day must be a date like 20261129")]
    BadDay,
    #[msg("run_id must be 1-16 characters")]
    BadRunId,
    #[msg("player name must be at most 32 bytes")]
    BadPlayer,
    #[msg("player_kind must be 0 (human) or 1 (Byte); status 0-2; floors_cleared 0-10")]
    BadField,
    #[msg("Receipts can only be recorded before the day is revealed")]
    DayRevealed,
}
