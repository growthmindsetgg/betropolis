use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer, Transfer};

declare_id!("3JZLP2dzfkKQVgzxuLpH95KzczaxUqSiVPaLpiq5XtXC");

const MAX_TEXT: usize = 120;

#[program]
pub mod betropolis {
    use super::*;

    // ---------------------------------------------------------------
    // A) Parimutuel prediction markets
    // ---------------------------------------------------------------

    pub fn create_market(ctx: Context<CreateMarket>, market_id: u64, question: String, close_ts: i64) -> Result<()> {
        require!(question.len() <= MAX_TEXT, BetError::TextTooLong);
        let m = &mut ctx.accounts.market;
        m.authority = ctx.accounts.authority.key();
        m.market_id = market_id;
        m.question = question;
        m.close_ts = close_ts;
        m.yes_pool = 0;
        m.no_pool = 0;
        m.resolved = false;
        m.outcome = None;
        m.bump = ctx.bumps.market;
        Ok(())
    }

    pub fn place_bet(ctx: Context<PlaceBet>, side: bool, amount: u64) -> Result<()> {
        require!(amount > 0, BetError::ZeroAmount);
        let market = &mut ctx.accounts.market;
        require!(!market.resolved, BetError::MarketResolved);
        require!(Clock::get()?.unix_timestamp < market.close_ts, BetError::MarketClosed);

        transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                Transfer { from: ctx.accounts.bettor.to_account_info(), to: market.to_account_info() },
            ),
            amount,
        )?;

        let pos = &mut ctx.accounts.position;
        if pos.market == Pubkey::default() {
            pos.market = market.key();
            pos.bettor = ctx.accounts.bettor.key();
            pos.bump = ctx.bumps.position;
        }
        if side {
            market.yes_pool = market.yes_pool.checked_add(amount).ok_or(BetError::MathOverflow)?;
            pos.yes_amount = pos.yes_amount.checked_add(amount).ok_or(BetError::MathOverflow)?;
        } else {
            market.no_pool = market.no_pool.checked_add(amount).ok_or(BetError::MathOverflow)?;
            pos.no_amount = pos.no_amount.checked_add(amount).ok_or(BetError::MathOverflow)?;
        }
        emit!(BetPlaced { market: market.key(), bettor: pos.bettor, side, amount });
        Ok(())
    }

    /// HACKATHON SIMPLIFICATION: the authority may resolve at any time, including
    /// before `close_ts`, so demos don't need to wait for a real deadline.
    /// A production version would require `now >= close_ts` and a trusted oracle.
    pub fn resolve_market(ctx: Context<ResolveMarket>, outcome: bool) -> Result<()> {
        let m = &mut ctx.accounts.market;
        require!(!m.resolved, BetError::MarketResolved);
        m.resolved = true;
        m.outcome = Some(outcome);
        emit!(MarketResolved { market: m.key(), outcome });
        Ok(())
    }

    pub fn claim(ctx: Context<Claim>) -> Result<()> {
        let market = &ctx.accounts.market;
        let pos = &mut ctx.accounts.position;
        require!(market.resolved, BetError::NotResolved);
        require!(!pos.claimed, BetError::AlreadyClaimed);
        let outcome = market.outcome.ok_or(BetError::NotResolved)?;

        let (stake, winning_pool) = if outcome {
            (pos.yes_amount, market.yes_pool)
        } else {
            (pos.no_amount, market.no_pool)
        };
        let payout: u64 = if winning_pool == 0 {
            // Nobody backed the winning side: refund everyone's stake.
            pos.yes_amount.checked_add(pos.no_amount).ok_or(BetError::MathOverflow)?
        } else {
            let total = (market.yes_pool as u128).checked_add(market.no_pool as u128).ok_or(BetError::MathOverflow)?;
            let p = (stake as u128)
                .checked_mul(total).ok_or(BetError::MathOverflow)?
                .checked_div(winning_pool as u128).ok_or(BetError::MathOverflow)?;
            u64::try_from(p).map_err(|_| BetError::MathOverflow)?
        };

        pos.claimed = true;
        if payout > 0 {
            let from = market.to_account_info();
            let to = ctx.accounts.bettor.to_account_info();
            move_lamports(&from, &to, payout)?;
        }
        emit!(Claimed { market: market.key(), bettor: pos.bettor, payout });
        Ok(())
    }

    // ---------------------------------------------------------------
    // B) Head-to-head escrow (bar challenges)
    // ---------------------------------------------------------------

    pub fn create_challenge(
        ctx: Context<CreateChallenge>,
        challenge_id: u64,
        terms: String,
        stake: u64,
        opponent: Option<Pubkey>,
        arbiter: Pubkey,
    ) -> Result<()> {
        require!(terms.len() <= MAX_TEXT, BetError::TextTooLong);
        require!(stake > 0, BetError::ZeroAmount);
        let challenger = ctx.accounts.challenger.key();
        require!(arbiter != challenger, BetError::InvalidParty);
        require!(opponent != Some(challenger) && opponent != Some(arbiter), BetError::InvalidParty);

        transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                Transfer { from: ctx.accounts.challenger.to_account_info(), to: ctx.accounts.challenge.to_account_info() },
            ),
            stake,
        )?;

        let c = &mut ctx.accounts.challenge;
        c.challenger = challenger;
        c.challenge_id = challenge_id;
        c.terms = terms;
        c.stake = stake;
        c.opponent = opponent;
        c.arbiter = arbiter;
        c.state = ChallengeState::Open;
        c.bump = ctx.bumps.challenge;
        Ok(())
    }

    pub fn accept_challenge(ctx: Context<AcceptChallenge>) -> Result<()> {
        let opp = ctx.accounts.opponent.key();
        let c = &mut ctx.accounts.challenge;
        require!(c.state == ChallengeState::Open, BetError::BadState);
        if let Some(expected) = c.opponent {
            require_keys_eq!(expected, opp, BetError::InvalidParty);
        }
        require!(opp != c.challenger && opp != c.arbiter, BetError::InvalidParty);

        transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                Transfer { from: ctx.accounts.opponent.to_account_info(), to: c.to_account_info() },
            ),
            c.stake,
        )?;
        c.opponent = Some(opp);
        c.state = ChallengeState::Accepted;
        Ok(())
    }

    pub fn settle_challenge(ctx: Context<SettleChallenge>, winner_is_challenger: bool) -> Result<()> {
        let c = &mut ctx.accounts.challenge;
        require!(c.state == ChallengeState::Accepted, BetError::BadState);
        let winner_key = if winner_is_challenger { c.challenger } else { c.opponent.ok_or(BetError::BadState)? };
        require_keys_eq!(ctx.accounts.winner.key(), winner_key, BetError::InvalidParty);

        let pot = c.stake.checked_mul(2).ok_or(BetError::MathOverflow)?;
        c.state = ChallengeState::Settled;
        let from = c.to_account_info();
        let to = ctx.accounts.winner.to_account_info();
        move_lamports(&from, &to, pot)?;
        emit!(ChallengeSettled { challenge: c.key(), winner: winner_key, payout: pot });
        Ok(())
    }

    pub fn cancel_challenge(ctx: Context<CancelChallenge>) -> Result<()> {
        let c = &mut ctx.accounts.challenge;
        require!(c.state == ChallengeState::Open, BetError::BadState);
        c.state = ChallengeState::Cancelled;
        let stake = c.stake;
        let from = c.to_account_info();
        let to = ctx.accounts.challenger.to_account_info();
        move_lamports(&from, &to, stake)
    }
}

/// Move lamports out of a program-owned PDA, never dropping below rent exemption.
fn move_lamports(from: &AccountInfo, to: &AccountInfo, amount: u64) -> Result<()> {
    let min = Rent::get()?.minimum_balance(from.data_len());
    let new_from = from.lamports().checked_sub(amount).ok_or(BetError::InsufficientVault)?;
    require!(new_from >= min, BetError::InsufficientVault);
    let new_to = to.lamports().checked_add(amount).ok_or(BetError::MathOverflow)?;
    **from.try_borrow_mut_lamports()? = new_from;
    **to.try_borrow_mut_lamports()? = new_to;
    Ok(())
}

// -------------------------------------------------------------------
// Accounts
// -------------------------------------------------------------------

#[derive(Accounts)]
#[instruction(market_id: u64)]
pub struct CreateMarket<'info> {
    #[account(
        init, payer = authority, space = 8 + Market::INIT_SPACE,
        seeds = [b"market", authority.key().as_ref(), &market_id.to_le_bytes()], bump
    )]
    pub market: Account<'info, Market>,
    #[account(mut)]
    pub authority: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct PlaceBet<'info> {
    #[account(
        mut,
        seeds = [b"market", market.authority.as_ref(), &market.market_id.to_le_bytes()], bump = market.bump
    )]
    pub market: Account<'info, Market>,
    #[account(
        init_if_needed, payer = bettor, space = 8 + Position::INIT_SPACE,
        seeds = [b"position", market.key().as_ref(), bettor.key().as_ref()], bump
    )]
    pub position: Account<'info, Position>,
    #[account(mut)]
    pub bettor: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ResolveMarket<'info> {
    #[account(mut, has_one = authority @ BetError::Unauthorized)]
    pub market: Account<'info, Market>,
    pub authority: Signer<'info>,
}

#[derive(Accounts)]
pub struct Claim<'info> {
    #[account(
        mut,
        seeds = [b"market", market.authority.as_ref(), &market.market_id.to_le_bytes()], bump = market.bump
    )]
    pub market: Account<'info, Market>,
    #[account(
        mut, has_one = market, has_one = bettor,
        seeds = [b"position", market.key().as_ref(), bettor.key().as_ref()], bump = position.bump
    )]
    pub position: Account<'info, Position>,
    #[account(mut)]
    pub bettor: Signer<'info>,
}

#[derive(Accounts)]
#[instruction(challenge_id: u64)]
pub struct CreateChallenge<'info> {
    #[account(
        init, payer = challenger, space = 8 + Challenge::INIT_SPACE,
        seeds = [b"challenge", challenger.key().as_ref(), &challenge_id.to_le_bytes()], bump
    )]
    pub challenge: Account<'info, Challenge>,
    #[account(mut)]
    pub challenger: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AcceptChallenge<'info> {
    #[account(mut)]
    pub challenge: Account<'info, Challenge>,
    #[account(mut)]
    pub opponent: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SettleChallenge<'info> {
    #[account(mut, has_one = arbiter @ BetError::Unauthorized)]
    pub challenge: Account<'info, Challenge>,
    pub arbiter: Signer<'info>,
    /// CHECK: verified in the handler to be the challenger or the opponent.
    #[account(mut)]
    pub winner: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct CancelChallenge<'info> {
    #[account(mut, has_one = challenger @ BetError::Unauthorized)]
    pub challenge: Account<'info, Challenge>,
    #[account(mut)]
    pub challenger: Signer<'info>,
}

// -------------------------------------------------------------------
// State
// -------------------------------------------------------------------

#[account]
#[derive(InitSpace)]
pub struct Market {
    pub authority: Pubkey,
    pub market_id: u64,
    #[max_len(120)]
    pub question: String,
    pub close_ts: i64,
    pub yes_pool: u64,
    pub no_pool: u64,
    pub resolved: bool,
    pub outcome: Option<bool>,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Position {
    pub market: Pubkey,
    pub bettor: Pubkey,
    pub yes_amount: u64,
    pub no_amount: u64,
    pub claimed: bool,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum ChallengeState {
    Open,
    Accepted,
    Settled,
    Cancelled,
}

#[account]
#[derive(InitSpace)]
pub struct Challenge {
    pub challenger: Pubkey,
    pub challenge_id: u64,
    #[max_len(120)]
    pub terms: String,
    pub stake: u64,
    pub opponent: Option<Pubkey>,
    pub arbiter: Pubkey,
    pub state: ChallengeState,
    pub bump: u8,
}

// -------------------------------------------------------------------
// Events & errors
// -------------------------------------------------------------------

#[event]
pub struct BetPlaced { pub market: Pubkey, pub bettor: Pubkey, pub side: bool, pub amount: u64 }
#[event]
pub struct MarketResolved { pub market: Pubkey, pub outcome: bool }
#[event]
pub struct Claimed { pub market: Pubkey, pub bettor: Pubkey, pub payout: u64 }
#[event]
pub struct ChallengeSettled { pub challenge: Pubkey, pub winner: Pubkey, pub payout: u64 }

#[error_code]
pub enum BetError {
    #[msg("Text exceeds 120 bytes")]
    TextTooLong,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Market is closed for betting")]
    MarketClosed,
    #[msg("Market already resolved")]
    MarketResolved,
    #[msg("Market not resolved yet")]
    NotResolved,
    #[msg("Already claimed")]
    AlreadyClaimed,
    #[msg("Unauthorized signer")]
    Unauthorized,
    #[msg("Arithmetic overflow")]
    MathOverflow,
    #[msg("Vault would fall below rent-exempt minimum")]
    InsufficientVault,
    #[msg("Challenge is in the wrong state for this action")]
    BadState,
    #[msg("Invalid party for this challenge")]
    InvalidParty,
}
