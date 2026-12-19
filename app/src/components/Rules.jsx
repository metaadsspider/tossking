import React from 'react';
import { Icon } from './ui';

// Strict platform rules — shown during first-login setup, on the Terms page and in the
// deposit / withdrawal screens. Bump RULES_VERSION (store/db.js AND server/src/index.js)
// when you change them so every player has to accept them again.

const GROUPS = [
  {
    icon: 'user',
    title: 'One person, one account',
    items: [
      'Each person may have ONE account only. Account sharing, selling, renting or running accounts for other people is strictly prohibited.',
      'Multiple IDs, collusion with other players or using bonuses/loopholes with several IDs leads to a ban of every linked ID.',
    ],
  },
  {
    icon: 'wallet',
    title: 'Deposit and withdrawal from the SAME account',
    items: [
      'Pay every deposit from YOUR OWN bank / UPI account and enter that account when you submit the deposit.',
      'Withdrawals are paid ONLY to that same account in your own name. Your payout account is locked to the first one you use — it cannot be changed without the owner.',
      'One payout account can belong to one player only. If two IDs use the same account, both IDs are banned.',
    ],
  },
  {
    icon: 'alert',
    title: 'No third-party payments',
    items: [
      'Never pay from, or ask for a payout to, another person’s UPI, wallet or bank account (friend, relative, agent or shop).',
      'Third-party payments are treated as fraud: the deposit is rejected and the ID may be banned.',
    ],
  },
  {
    icon: 'image',
    title: 'No fake screenshots',
    items: [
      'Every payment screenshot and UTR must be real, unedited and used only once. Fake, edited, old or recycled proofs lead to an immediate permanent ban.',
      'Banned IDs forfeit their balance. The owner’s decision is final.',
    ],
  },
  {
    icon: 'withdraw',
    title: 'One withdrawal at a time',
    items: [
      'If a withdrawal request is still pending (not approved or rejected), you CANNOT place another one. Wait for the owner to approve or reject it first.',
      'Requested coins are held from your wallet until the owner processes the request.',
    ],
  },
  {
    icon: 'lock',
    title: 'Passwords & security',
    items: [
      'You must change the temporary password at your first login and set a separate WITHDRAWAL password. Every withdrawal needs it.',
      'Never share either password with anyone — the owner or support will never ask for them. You are responsible for everything done with your ID.',
      '5 wrong withdrawal-password attempts lock withdrawals for 30 minutes. 8 wrong login attempts lock the ID for 10 minutes.',
    ],
  },
  {
    icon: 'shield',
    title: 'Age & country',
    items: [
      'You must be 18 or older (or the legal age in your country, whichever is higher).',
      'You may use this platform only from a country and region where online betting is legal. You must not use a VPN, proxy or any trick to hide or change your location.',
      'Access can be blocked for restricted countries. If you are found playing from a restricted or illegal location, your ID is banned and the balance can be frozen.',
    ],
  },
  {
    icon: 'dice',
    title: 'Fair play',
    items: [
      'No bots, scripts, bug exploitation, result manipulation or abuse of the deposit / withdrawal flow.',
      'Any breach of these rules means the ID is banned without notice and winnings can be voided.',
    ],
  },
];

export function RulesList({ settings }) {
  const blocked = String(settings?.blockedCountries || '').split(',').filter(Boolean);
  const allowed = String(settings?.allowedCountries || '').split(',').filter(Boolean);
  return (
    <div className="rules-list">
      {GROUPS.map((g) => (
        <div className="rule-group" key={g.title}>
          <div className="rule-h">
            <Icon name={g.icon} size={15} /> {g.title}
          </div>
          <ul>
            {g.items.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      ))}
      {(blocked.length > 0 || allowed.length > 0) && (
        <div className="rule-group">
          <div className="rule-h">
            <Icon name="shield" size={15} /> Country restrictions in force
          </div>
          <ul>
            {allowed.length > 0 && <li>Available only in: <b>{allowed.join(', ')}</b></li>}
            {blocked.length > 0 && <li>Blocked countries: <b>{blocked.join(', ')}</b></li>}
          </ul>
        </div>
      )}
    </div>
  );
}
