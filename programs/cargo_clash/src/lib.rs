//! Cargo Clash: a two-player kart brawl whose match state lives on a MagicBlock
//! Ephemeral Rollup. The rollup validates every move, pickup, ram and bank; MagicBlock
//! VRF rolls what is inside each crate; the final result commits back to Solana.

use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::anchor::{commit, delegate, ephemeral, vrf, vrf_callback};
use ephemeral_rollups_sdk::cpi::DelegateConfig;
use ephemeral_rollups_sdk::ephem::MagicIntentBundleBuilder;
use ephemeral_rollups_sdk::vrf::{
    self as mb_vrf,
    consts::program_identity_pubkey,
    instructions::{create_request_randomness_ix_const, RequestRandomnessParams},
    types::SerializableAccountMeta,
};

pub mod constants;
pub mod errors;
pub mod state;

use constants::*;
use errors::ClashError;
use state::{crate_state, phase, Match, DRAW, NO_WINNER};

declare_id!("2LZZrTNnSzsv7FDDLmZDZAkr49LR5mXqVFF5668XeUsL");

/// Scoped VRF requester identity for this program, derived at compile time (SDK 0.18+).
const PROGRAM_IDENTITY: Pubkey = program_identity_pubkey(&crate::ID);

#[ephemeral]
#[program]
pub mod cargo_clash {
    use super::*;

    // ---------------- base layer ----------------

    /// Host creates the match account on Solana.
    pub fn create_match(ctx: Context<CreateMatch>, match_id: u64) -> Result<()> {
        let m = &mut ctx.accounts.game;
        m.host = ctx.accounts.host.key();
        m.match_id = match_id;
        m.bump = ctx.bumps.game;
        m.phase = phase::LOBBY;
        m.winner = NO_WINNER;
        m.cargo.state = crate_state::ROLLING;
        Ok(())
    }

    /// Host hands the match account to the Ephemeral Rollup.
    pub fn delegate_match(ctx: Context<DelegateMatch>, match_id: u64) -> Result<()> {
        let host = ctx.accounts.host.key();
        ctx.accounts.delegate_game(
            &ctx.accounts.host,
            &[MATCH_SEED, host.as_ref(), &match_id.to_le_bytes()],
            DelegateConfig {
                validator: ctx.accounts.validator.as_ref().map(|v| v.key()),
                ..Default::default()
            },
        )?;
        Ok(())
    }

    // ---------------- ephemeral rollup ----------------

    /// A player takes a seat and binds their browser match key. Both the wallet and the
    /// match key sign, so the key is provably authorised by the wallet. The second join
    /// starts the round.
    pub fn join(ctx: Context<Join>) -> Result<()> {
        let clock = Clock::get()?;
        let m = &mut ctx.accounts.game;
        require!(m.phase == phase::LOBBY, ClashError::NotInLobby);
        let wallet = ctx.accounts.wallet.key();
        let key = ctx.accounts.match_key.key();
        require!(
            !m.seats.iter().any(|s| s.joined && (s.wallet == wallet || s.key == key)),
            ClashError::AlreadyJoined
        );
        let i = (0..2).find(|&i| !m.seats[i].joined).ok_or(ClashError::MatchFull)?;
        let seat = &mut m.seats[i];
        seat.wallet = wallet;
        seat.key = key;
        seat.joined = true;
        seat.x = SPAWNS[i].0;
        seat.y = SPAWNS[i].1;
        seat.last_slot = clock.slot;

        if m.seats.iter().all(|s| s.joined) {
            m.phase = phase::PLAYING;
            m.started_at = clock.unix_timestamp;
            m.deadline = clock.unix_timestamp + ROUND_SECONDS;
            m.cargo.state = crate_state::ROLLING;
            m.cargo.ready_slot = clock.slot;
            m.seats[0].last_slot = clock.slot;
            m.seats[1].last_slot = clock.slot;
        }
        Ok(())
    }

    /// One accepted move for the signer's seat. Checks the speed bound, then resolves
    /// pickup, ram and bank in that order. Nothing scores at or after the deadline.
    pub fn step(ctx: Context<Step>, seq: u32, x: u16, y: u16) -> Result<()> {
        let clock = Clock::get()?;
        let m = &mut ctx.accounts.game;
        require!(m.phase == phase::PLAYING, ClashError::NotPlaying);
        let me = m.seat_of_key(&ctx.accounts.match_key.key()).ok_or(ClashError::NotAPlayer)?;
        let other = 1 - me;

        // Replay and rate checks
        require!(seq > m.seats[me].seq, ClashError::StaleSequence);
        let slots = clock.slot.saturating_sub(m.seats[me].last_slot);
        require!(slots >= 1, ClashError::TooFast);

        // Arena bounds
        let (xi, yi) = (x as i32, y as i32);
        require!(
            xi >= KART_RADIUS && xi <= ARENA_W - KART_RADIUS && yi >= KART_RADIUS && yi <= ARENA_H - KART_RADIUS,
            ClashError::OutOfArena
        );

        // Speed bound: distance <= speed * time, with a small tolerance for jitter
        let carrying = m.cargo.state == crate_state::CARRIED && m.cargo.carrier as usize == me;
        let speed = if carrying { MAX_SPEED * CARRIER_SPEED_PCT / 100 } else { MAX_SPEED };
        let elapsed_ms = (slots.min(MAX_SLOTS_PER_STEP) as i32) * SLOT_MS;
        let max_dist = speed * elapsed_ms / 1000 * (100 + MOVE_TOLERANCE_PCT) / 100 + 2;
        let (px, py) = (m.seats[me].x as i32, m.seats[me].y as i32);
        let (dx, dy) = (xi - px, yi - py);
        require!(dx * dx + dy * dy <= max_dist * max_dist, ClashError::MoveTooFar);

        m.seats[me].seq = seq;
        m.seats[me].last_slot = clock.slot;
        m.seats[me].x = x;
        m.seats[me].y = y;

        if clock.unix_timestamp >= m.deadline {
            return Ok(()); // position updates only; the round is over
        }

        let dist2 = |ax: i32, ay: i32, bx: i32, by: i32| (ax - bx) * (ax - bx) + (ay - by) * (ay - by);

        // Pickup
        if m.cargo.state == crate_state::LOOSE
            && clock.slot >= m.seats[me].cooldown_until
            && dist2(xi, yi, m.cargo.x as i32, m.cargo.y as i32) <= PICKUP_RADIUS * PICKUP_RADIUS
        {
            m.cargo.state = crate_state::CARRIED;
            m.cargo.carrier = me as u8;
            emit!(Pickup { seat: me as u8, rarity: m.cargo.rarity });
        }
        // Ram: the other seat carries, we are close, and we moved toward them
        else if m.cargo.state == crate_state::CARRIED && m.cargo.carrier as usize == other {
            let (ox, oy) = (m.seats[other].x as i32, m.seats[other].y as i32);
            let toward = dx * (ox - px) + dy * (oy - py) > 0;
            let moved2 = dx * dx + dy * dy;
            if dist2(xi, yi, ox, oy) <= RAM_RADIUS * RAM_RADIUS
                && moved2 >= RAM_MIN_STEP * RAM_MIN_STEP
                && toward
            {
                m.cargo.state = crate_state::LOOSE;
                m.cargo.x = ((xi + ox) / 2) as u16;
                m.cargo.y = ((yi + oy) / 2) as u16;
                m.seats[other].cooldown_until = clock.slot + PICKUP_COOLDOWN_SLOTS;
                emit!(Steal { by: me as u8, from: other as u8, rarity: m.cargo.rarity });
            }
        }

        // Bank
        let (bx, by, bw, bh) = BANK;
        if m.cargo.state == crate_state::CARRIED
            && m.cargo.carrier as usize == me
            && xi >= bx && xi <= bx + bw && yi >= by && yi <= by + bh
        {
            let r = m.cargo.rarity as usize;
            let pts = RARITY_POINTS[r];
            m.seats[me].score = m.seats[me].score.saturating_add(pts);
            m.seats[me].haul[r] = m.seats[me].haul[r].saturating_add(1);
            m.cargo.state = crate_state::ROLLING;
            m.cargo.pending = false;
            m.cargo.ready_slot = clock.slot + RESPAWN_DELAY_SLOTS;
            emit!(Bank { seat: me as u8, rarity: r as u8, points: pts });
        }
        Ok(())
    }

    /// Ask MagicBlock VRF to roll the next crate. Any player may call it once the crate
    /// is due; a request older than VRF_RETRY_SLOTS can be superseded by a new one.
    pub fn request_crate(ctx: Context<RequestCrate>) -> Result<()> {
        let clock = Clock::get()?;
        let game_key = ctx.accounts.game.key();
        let m = &mut ctx.accounts.game;
        require!(m.phase == phase::PLAYING, ClashError::NotPlaying);
        require!(m.seat_of_key(&ctx.accounts.payer.key()).is_some(), ClashError::NotAPlayer);
        require!(clock.unix_timestamp < m.deadline, ClashError::NotPlaying);
        require!(m.cargo.state == crate_state::ROLLING, ClashError::CrateNotNeeded);
        require!(clock.slot >= m.cargo.ready_slot, ClashError::CrateNotReady);
        if m.cargo.pending {
            require!(
                clock.slot >= m.cargo.requested_slot + VRF_RETRY_SLOTS,
                ClashError::CrateNotNeeded
            );
        }

        m.cargo.nonce = m.cargo.nonce.wrapping_add(1);
        m.cargo.pending = true;
        m.cargo.requested_slot = clock.slot;
        let nonce = m.cargo.nonce;

        let mut seed = [0u8; 32];
        seed[..8].copy_from_slice(&nonce.to_le_bytes());
        seed[8..16].copy_from_slice(&clock.slot.to_le_bytes());
        seed[16..].copy_from_slice(&game_key.to_bytes()[..16]);

        let params = RequestRandomnessParams {
            payer: ctx.accounts.payer.key(),
            oracle_queue: ctx.accounts.oracle_queue.key(),
            callback_program_id: crate::ID,
            callback_discriminator: instruction::CallbackCrate::DISCRIMINATOR.to_vec(),
            caller_seed: seed,
            accounts_metas: Some(vec![SerializableAccountMeta {
                pubkey: game_key,
                is_signer: false,
                is_writable: true,
            }]),
            callback_args: Some(nonce.to_le_bytes().to_vec()),
            ..Default::default()
        };
        let ix = create_request_randomness_ix_const(params, PROGRAM_IDENTITY);
        ctx.accounts.invoke_signed_vrf(&ctx.accounts.payer.to_account_info(), &ix)?;
        Ok(())
    }

    /// VRF callback: authenticated by #[vrf_callback], bound to the live request nonce.
    pub fn callback_crate(ctx: Context<CallbackCrate>, randomness: [u8; 32], nonce: u64) -> Result<()> {
        let m = &mut ctx.accounts.game;
        require!(
            m.phase == phase::PLAYING
                && m.cargo.state == crate_state::ROLLING
                && m.cargo.pending
                && m.cargo.nonce == nonce,
            ClashError::StaleCallback
        );
        let roll = mb_vrf::rnd::random_u8_with_range(&randomness, 0, 99);
        let rarity = rarity_from_roll(roll);
        m.cargo.state = crate_state::LOOSE;
        m.cargo.pending = false;
        m.cargo.rarity = rarity;
        m.cargo.x = CRATE_SPAWN_X;
        m.cargo.y = CRATE_SPAWN_Y;
        m.cargo.spawned = m.cargo.spawned.saturating_add(1);
        emit!(CrateRolled { nonce, roll, rarity });
        Ok(())
    }

    /// After the deadline, any player ends the match and settles it to Solana
    /// (commit + undelegate). Idempotent: once ended, it cannot be re-run on the ER
    /// because the account has left the rollup.
    pub fn finish(ctx: Context<Finish>) -> Result<()> {
        let clock = Clock::get()?;
        let m = &mut ctx.accounts.game;
        require!(m.phase == phase::PLAYING, ClashError::NotPlaying);
        require!(m.seat_of_key(&ctx.accounts.payer.key()).is_some(), ClashError::NotAPlayer);
        require!(clock.unix_timestamp >= m.deadline, ClashError::RoundNotOver);

        m.phase = phase::ENDED;
        let (a, b) = (m.seats[0].score, m.seats[1].score);
        m.winner = if a == b { DRAW } else if a > b { 0 } else { 1 };
        emit!(Finished { winner: m.winner, score0: a, score1: b });

        // Write the final state before the commit CPI reads it.
        m.exit(&crate::ID)?;
        MagicIntentBundleBuilder::new(
            ctx.accounts.payer.to_account_info(),
            ctx.accounts.magic_context.to_account_info(),
            ctx.accounts.magic_program.to_account_info(),
        )
        .commit_and_undelegate(&[ctx.accounts.game.to_account_info()])
        .build_and_invoke()?;
        Ok(())
    }
}

// ---------------- accounts ----------------

#[derive(Accounts)]
#[instruction(match_id: u64)]
pub struct CreateMatch<'info> {
    #[account(mut)]
    pub host: Signer<'info>,
    #[account(
        init,
        payer = host,
        space = 8 + Match::INIT_SPACE,
        seeds = [MATCH_SEED, host.key().as_ref(), &match_id.to_le_bytes()],
        bump
    )]
    pub game: Account<'info, Match>,
    pub system_program: Program<'info, System>,
}

#[delegate]
#[derive(Accounts)]
#[instruction(match_id: u64)]
pub struct DelegateMatch<'info> {
    #[account(mut)]
    pub host: Signer<'info>,
    /// CHECK: the match PDA being delegated; seeds bind it to this host and match_id.
    #[account(mut, del, seeds = [MATCH_SEED, host.key().as_ref(), &match_id.to_le_bytes()], bump)]
    pub game: AccountInfo<'info>,
    /// CHECK: optional specific ER validator to delegate to.
    pub validator: Option<AccountInfo<'info>>,
}

#[derive(Accounts)]
pub struct Join<'info> {
    pub wallet: Signer<'info>,
    #[account(mut)]
    pub match_key: Signer<'info>,
    #[account(mut, seeds = [MATCH_SEED, game.host.as_ref(), &game.match_id.to_le_bytes()], bump = game.bump)]
    pub game: Account<'info, Match>,
}

#[derive(Accounts)]
pub struct Step<'info> {
    pub match_key: Signer<'info>,
    #[account(mut, seeds = [MATCH_SEED, game.host.as_ref(), &game.match_id.to_le_bytes()], bump = game.bump)]
    pub game: Account<'info, Match>,
}

#[vrf]
#[derive(Accounts)]
pub struct RequestCrate<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [MATCH_SEED, game.host.as_ref(), &game.match_id.to_le_bytes()], bump = game.bump)]
    pub game: Account<'info, Match>,
    /// CHECK: must be one of MagicBlock's oracle queues (ephemeral queue on the ER).
    #[account(
        mut,
        constraint = oracle_queue.key() == mb_vrf::consts::DEFAULT_EPHEMERAL_QUEUE
            || oracle_queue.key() == mb_vrf::consts::DEFAULT_QUEUE
            || oracle_queue.key() == mb_vrf::consts::DEFAULT_EPHEMERAL_TEST_QUEUE
            || oracle_queue.key() == mb_vrf::consts::DEFAULT_TEST_QUEUE
            @ ClashError::BadQueue
    )]
    pub oracle_queue: UncheckedAccount<'info>,
}

#[vrf_callback]
#[derive(Accounts)]
pub struct CallbackCrate<'info> {
    #[account(mut, seeds = [MATCH_SEED, game.host.as_ref(), &game.match_id.to_le_bytes()], bump = game.bump)]
    pub game: Account<'info, Match>,
}

#[commit]
#[derive(Accounts)]
pub struct Finish<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [MATCH_SEED, game.host.as_ref(), &game.match_id.to_le_bytes()], bump = game.bump)]
    pub game: Account<'info, Match>,
}

// ---------------- events ----------------

#[event]
pub struct Pickup { pub seat: u8, pub rarity: u8 }
#[event]
pub struct Steal { pub by: u8, pub from: u8, pub rarity: u8 }
#[event]
pub struct Bank { pub seat: u8, pub rarity: u8, pub points: u16 }
#[event]
pub struct CrateRolled { pub nonce: u64, pub roll: u8, pub rarity: u8 }
#[event]
pub struct Finished { pub winner: u8, pub score0: u16, pub score1: u16 }
