use anchor_lang::prelude::*;

#[error_code]
pub enum ClashError {
    #[msg("Match is not in the lobby")]
    NotInLobby,
    #[msg("Match is full")]
    MatchFull,
    #[msg("This wallet already has a seat")]
    AlreadyJoined,
    #[msg("Match is not being played")]
    NotPlaying,
    #[msg("Signer is not a seat's match key")]
    NotAPlayer,
    #[msg("Step sequence must increase")]
    StaleSequence,
    #[msg("At least one slot must pass between steps")]
    TooFast,
    #[msg("Move is longer than the speed limit allows")]
    MoveTooFar,
    #[msg("Position is outside the arena")]
    OutOfArena,
    #[msg("A crate is already live or being rolled")]
    CrateNotNeeded,
    #[msg("Too early to roll the next crate")]
    CrateNotReady,
    #[msg("Callback does not match the live crate request")]
    StaleCallback,
    #[msg("Round has not reached its deadline")]
    RoundNotOver,
    #[msg("Invalid oracle queue")]
    BadQueue,
}
