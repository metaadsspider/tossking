import React from 'react';
import { Link } from 'react-router-dom';
import { useDB } from '../store/db';
import { Icon, Logo } from '../components/ui';
import { RulesList } from '../components/Rules';

const SECTIONS = [
  {
    t: '1. Eligibility — Legal Jurisdictions Only',
    body: (
      <>
        <p>
          This platform offers real-money betting games. Access is strictly limited to persons who satisfy
          <b> all</b> of the following conditions:
        </p>
        <ul>
          <li>You are at least <b>18 years of age</b> (or the age of majority where you live, whichever is higher).</li>
          <li>
            Online gambling / betting with real money is <b>legal in the country and state where you are
            located</b> when you use this platform.
          </li>
          <li>You are not a resident of, and are not physically located in, any jurisdiction where online gambling is prohibited or restricted (for example, in India states such as Telangana, Andhra Pradesh, Tamil Nadu and any other state or territory that bans real-money online gaming, and any other country or region that prohibits it).</li>
          <li>You are not accessing the platform on behalf of another person, and you are not excluded from gambling by any self-exclusion programme, court order or employer/regulator restriction.</li>
        </ul>
        <p>
          <b>It is your sole responsibility to know and follow the gambling laws of your jurisdiction.</b> The
          operator does not, and cannot, verify the legality of betting in every location. If betting is illegal
          where you are, you must stop using this platform immediately. Accounts found to be opened from a
          prohibited jurisdiction may be suspended and balances frozen or forfeited, and winnings may be voided.
        </p>
      </>
    ),
  },
  {
    t: '2. How the Platform Works',
    body: (
      <ul>
        <li><b>Coins:</b> The wallet currency is "coins". 1 coin = ₹1 for deposits and withdrawals.</li>
        <li><b>Deposits:</b> You pay real money to the owner's official UPI ID shown in the Deposit section, then submit the amount, transaction reference (UTR) and a genuine payment screenshot. The owner manually verifies the payment and credits coins to your wallet, usually within a few minutes.</li>
        <li><b>Betting:</b> You place bets on the available games. All bets are settled <b>automatically and instantly</b> by the platform.</li>
        <li><b>Payout rate:</b> Every winning bet is credited at the platform's <b>95% payout rate</b> — for example, a winning 100-coin coin-toss bet returns 100 × 1.95 = 195 coins (stake + 95% profit). Losing bets deduct the stake from your wallet.</li>
        <li><b>Withdrawals:</b> You submit the amount and your payment details; the owner pays you 1 coin = ₹1 after verification.</li>
      </ul>
    ),
  },
  {
    t: '3. Accounts & Temporary Credentials',
    body: (
      <>
        <ul>
          <li>Accounts are created by the owner after your first deposit is verified. The owner issues you a <b>User ID and a temporary password</b>.</li>
          <li>You must log in and <b>change your temporary password immediately</b>. You are responsible for all activity on your account after your first login.</li>
          <li><b>One account per person.</b> Multiple accounts, shared accounts, or accounts operated for/by third parties are prohibited and may be suspended with balances frozen.</li>
          <li>Keep your password confidential. The operator is not liable for losses caused by unauthorised access resulting from your negligence.</li>
        </ul>
      </>
    ),
  },
  {
    t: '4. Deposits & Payment Rules',
    body: (
      <ul>
        <li>Only pay through the official payment details displayed inside the platform. Payments to any other number or UPI ID are at your own risk.</li>
        <li>Every screenshot you submit must be <b>genuine and unedited</b>. Submitting fake, edited, recycled or someone else's payment proof is fraud: the deposit will be rejected and the account may be permanently suspended.</li>
        <li>Minimum and maximum deposit limits are shown in the Deposit section and may be changed from time to time.</li>
        <li>Coins are credited only after the owner confirms receipt of the actual money in the owner's account. The screenshot alone is not proof of payment.</li>
        <li>Deposited coins have no cash value until used on the platform; they are a credit balance for betting only.</li>
      </ul>
    ),
  },
  {
    t: '5. Betting, Results & Fair Play',
    body: (
      <ul>
        <li>All game results are generated automatically using the device's cryptographically secure random number generator (crypto RNG) at the moment the bet is placed. Neither the owner nor the player can influence the outcome of an individual toss or roll.</li>
        <li>A bet is final once placed and the result is declared. <b>No bets can be cancelled, refunded or reversed</b> after the result, except where a clear technical malfunction occurred, in which case the affected bets may be voided and stakes returned.</li>
        <li>Attempting to manipulate results, exploit bugs, use automated tools/scripts, or abuse the deposit/withdrawal flow is prohibited. The operator may void affected bets, confiscate related balances and suspend the accounts involved.</li>
        <li>Game rules, payout rates and minimum/maximum bet limits are displayed in the app and may be updated. Changes apply to bets placed after the update.</li>
      </ul>
    ),
  },
  {
    t: '6. Withdrawals',
    body: (
      <ul>
        <li>Withdrawal requests must include the exact amount and correct payment details (UPI ID or bank account). The account holder name should match your legal name.</li>
        <li>You may only withdraw coins you actually hold. The system checks your balance at submission; requests above your available balance are rejected with an error.</li>
        <li>When you submit a request, the amount is <b>immediately held (deducted) from your wallet</b> so it cannot be bet or withdrawn again. If the owner rejects the request (e.g. incorrect details), the held coins are refunded to your wallet.</li>
        <li>The owner pays approved withdrawals manually, normally within the time stated in the app. Repeatedly submitting wrong details or abusive chargeback claims can lead to suspension.</li>
        <li>Minimum and maximum withdrawal limits apply as displayed in the app.</li>
      </ul>
    ),
  },
  {
    t: '7. Prohibited Conduct',
    body: (
      <ul>
        <li>Underage gambling (under 18) — strictly prohibited.</li>
        <li>Playing from a jurisdiction where gambling is illegal.</li>
        <li>Fake payment proofs, payment fraud, or use of stolen payment instruments.</li>
        <li>Multiple accounts, collusion, automation, result manipulation or bug exploitation.</li>
        <li>Harassment of the owner or other players, or any unlawful activity through the platform.</li>
      </ul>
    ),
  },
  {
    t: '8. Responsible Gambling',
    body: (
      <>
        <p>
          Betting is entertainment, not income. Never bet money you cannot afford to lose, never chase
          losses, and never borrow to bet.
        </p>
        <ul>
          <li>Set yourself a fixed budget and time limit before you play.</li>
          <li>You can ask the owner to <b>set a betting/limit cap or suspend (self-exclude) your account</b> at any time. The request takes effect immediately and a self-exclusion lasts at least 30 days.</li>
          <li>If gambling stops being fun, stop. Talk to someone you trust, or contact a local problem-gambling helpline.</li>
        </ul>
      </>
    ),
  },
  {
    t: '9. Suspension, Freezing & Closure',
    body: (
      <p>
        The owner may suspend an account, freeze a balance, or void transactions if these terms are breached,
        if fraudulent activity is suspected, if a payment is reversed/charge-backed, or if the law requires it.
        Where funds are proven to be legitimate and no terms were breached, they will be returned to the
        player's verified payment account. Accounts dormant for a long period may be closed after notice.
      </p>
    ),
  },
  {
    t: '10. Liability & Changes',
    body: (
      <>
        <ul>
          <li>The service is provided "as is". To the maximum extent permitted by law, the operator is not liable for indirect or consequential losses, and total liability per player is limited to the coins held in that player's wallet at the time the claim arose.</li>
          <li>Internet/technical failures, device problems and network outages are outside the operator's control; affected bets may be voided and stakes refunded at the operator's discretion.</li>
          <li>These terms may be updated at any time. Continued use of the platform after an update means you accept the updated terms. Check this page regularly.</li>
          <li>These terms are governed by the laws applicable in the operator's jurisdiction; any dispute will be resolved there, to the extent local law permits.</li>
        </ul>
      </>
    ),
  },
];

export default function Terms() {
  const db = useDB();
  const siteName = db.settings.siteName;

  return (
    <div>
      <div className="user-head" style={{ position: 'static', maxWidth: 820, margin: '0 auto', borderRadius: 0 }}>
        <Link to="/login" className="btn btn-ghost btn-sm" style={{ textDecoration: 'none' }}>
          <Icon name="chevronRight" size={14} style={{ transform: 'rotate(180deg)' }} />
          Back
        </Link>
        <div className="spacer" />
        <Logo size={26} textClass="logo-t" />
      </div>

      <div className="doc">
        <div className="doc-head">
          <Logo size={44} withText={false} />
          <h1 style={{ fontSize: 24, marginTop: 12 }}>{siteName} — Terms &amp; Conditions</h1>
          <div className="updated">Please read carefully before using this platform. Last updated: December 2025.</div>
          <div style={{ marginTop: 14 }}>
            <span className="age-pill">
              <Icon name="shield" size={12} /> STRICTLY 18+ · ONLY WHERE GAMBLING IS LEGAL
            </span>
          </div>
        </div>

        <div className="note-box red" style={{ marginBottom: 8 }}>
          <Icon name="alert" size={16} />
          <span>
            <b>Legal warning:</b> real-money betting is a regulated (and in many places prohibited) activity.
            By creating or using an account you declare that betting is legal in your jurisdiction and that you
            accept full legal responsibility for your own compliance.
          </span>
        </div>

        <section>
          <h2>
            <span className="n">★</span>
            Strict Platform Rules (zero tolerance)
          </h2>
          <p>These rules apply to every player. Breaking any of them means your ID is banned.</p>
          <RulesList settings={db.settings} />
        </section>

        {SECTIONS.map((s) => (
          <section key={s.t}>
            <h2>
              <span className="n">{s.t.split('.')[0]}.</span>
              {s.t.replace(/^\d+\.\s*/, '')}
            </h2>
            {s.body}
          </section>
        ))}

        <div className="note-box mt16">
          <Icon name="info" size={16} />
          <span>
            Questions about these terms, deposits or withdrawals? Contact the owner through the official
            support channel given to you with your account credentials.
          </span>
        </div>

        <div style={{ textAlign: 'center', marginTop: 28 }}>
          <Link to="/login" className="btn btn-gold">Back to Login</Link>
        </div>
      </div>
    </div>
  );
}
