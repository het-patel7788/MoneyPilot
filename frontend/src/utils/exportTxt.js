import { formatDate, formatDateTime } from './formatDate';
import { formatMoney, formatExitText, getCurrencyConfig } from './currency';
import { roundMoney } from './ledgerHelpers';

const formatMonthYear = (dateValue) => {
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return 'Unknown Month';
  return d.toLocaleString('en-IN', { month: 'long', year: 'numeric' });
};

const computeWalletMetrics = (txs) => {
  let cashBalance = 0;
  let assetValue = 0;

  txs.forEach((tx) => {
    if (tx.type === 'investment') {
      if (tx.status !== 'closed') {
        assetValue += Math.abs(tx.amount);
      }
    } else {
      cashBalance += Number(tx.amount) || 0;
    }
  });

  cashBalance = roundMoney(cashBalance);
  assetValue = roundMoney(assetValue);

  return {
    cashBalance,
    assetValue,
    netWorth: roundMoney(cashBalance + assetValue)
  };
};

export const generateLedgerTxt = ({
  transactions = [],
  wallets = [],
  currencyCode = 'INR',
  scopeLabel = 'All Wallets'
}) => {
  const cfg = getCurrencyConfig(currencyCode);
  const fmt = (val, opts) => formatMoney(val, currencyCode, opts);

  // Build wallet label map
  const labelMap = new Map();
  wallets.forEach((w) => {
    const key = w.id === 'home' ? 'personal' : w.id.toLowerCase();
    labelMap.set(key, w.label || key.toUpperCase());
  });
  if (!labelMap.has('personal')) labelMap.set('personal', 'Personal');

  // Group transactions by wallet
  const byWallet = new Map();
  transactions.forEach((tx) => {
    const wKey = (tx.wallet || 'personal').toLowerCase();
    if (!byWallet.has(wKey)) byWallet.set(wKey, []);
    byWallet.get(wKey).push(tx);
  });

  const overall = computeWalletMetrics(transactions);
  const lines = [];

  lines.push('================================================================');
  lines.push('MONEYPILOT LEDGER STATEMENT');
  lines.push(`Exported On : ${formatDateTime(new Date())}`);
  lines.push(`Currency    : ${cfg.code} (${cfg.shortSymbol})`);
  lines.push(`Scope       : ${scopeLabel}`);
  lines.push('================================================================');
  lines.push('');
  lines.push('OVERALL SUMMARY');
  lines.push(`  Total Net Worth   : ${fmt(overall.netWorth)}`);
  lines.push(`  Cash Available    : ${fmt(overall.cashBalance)}`);
  lines.push(`  Invested Assets   : ${fmt(overall.assetValue)}`);
  lines.push(`  Total Records     : ${transactions.length}`);
  lines.push('');

  if (transactions.length === 0) {
    lines.push('No transactions recorded yet.');
    return lines.join('\n');
  }

  // Sort wallets so personal comes first, then alphabetically
  const walletKeys = Array.from(byWallet.keys()).sort((a, b) => {
    if (a === 'personal') return -1;
    if (b === 'personal') return 1;
    return a.localeCompare(b);
  });

  walletKeys.forEach((wKey) => {
    const walletTxs = byWallet.get(wKey) || [];
    const walletName = (labelMap.get(wKey) || wKey).toUpperCase();
    const metrics = computeWalletMetrics(walletTxs);

    lines.push('----------------------------------------------------------------');
    lines.push(`WALLET: ${walletName}`);
    lines.push(
      `  Net Worth: ${fmt(metrics.netWorth)} | Cash: ${fmt(metrics.cashBalance)} | Invested: ${fmt(metrics.assetValue)}`
    );
    lines.push('----------------------------------------------------------------');
    lines.push('');

    // 1. CASH LEDGER — MONTH WISE (regular income & expense rows)
    const cashRows = walletTxs
      .filter((tx) => tx.type !== 'investment' && tx.category !== 'Transfer' && tx.category !== 'Trade')
      .sort((a, b) => new Date(b.date || b.createdAt) - new Date(a.date || a.createdAt));

    lines.push('[CASH LEDGER — MONTH WISE]');
    lines.push('');

    if (cashRows.length === 0) {
      lines.push('  No regular cash transactions in this wallet.');
      lines.push('');
    } else {
      const monthGroups = new Map();
      cashRows.forEach((tx) => {
        const mKey = formatMonthYear(tx.date || tx.createdAt);
        if (!monthGroups.has(mKey)) monthGroups.set(mKey, []);
        monthGroups.get(mKey).push(tx);
      });

      monthGroups.forEach((rows, monthLabel) => {
        const totalIn = roundMoney(
          rows.filter((r) => r.amount >= 0).reduce((s, r) => s + Math.abs(r.amount), 0)
        );
        const totalOut = roundMoney(
          rows.filter((r) => r.amount < 0).reduce((s, r) => s + Math.abs(r.amount), 0)
        );
        const net = roundMoney(totalIn - totalOut);

        lines.push(
          `  ${monthLabel}  (In: +${fmt(totalIn)} | Out: -${fmt(totalOut)} | Net: ${fmt(net, { showPlus: true })})`
        );
        lines.push('  --------------------------------------------------------------');

        rows.forEach((tx) => {
          const dir = tx.amount >= 0 ? 'IN ' : 'OUT';
          const amtStr = fmt(tx.amount, { showPlus: true }).padEnd(12, ' ');
          const catStr = (tx.category || 'General').slice(0, 14).padEnd(14, ' ');
          const receiptStr = tx.imageUrl ? ` [Receipt: ${tx.imageUrl}]` : '';
          lines.push(`  ${formatDate(tx.date || tx.createdAt)} | ${dir} | ${amtStr} | ${catStr} | ${tx.text}${receiptStr}`);
        });

        lines.push('');
      });
    }

    // 2. INVESTMENTS — LIFECYCLE VIEW
    const invItems = walletTxs.filter(
      (tx) => tx.type === 'investment' || tx.category === 'Transfer' || tx.category === 'Trade'
    );

    lines.push('[INVESTMENTS — LIFECYCLE VIEW]');
    lines.push('');

    if (invItems.length === 0) {
      lines.push('  No investments in this wallet.');
      lines.push('');
    } else {
      const familyMap = new Map();
      invItems.forEach((tx) => {
        const key = tx.rootId || tx._id;
        if (!familyMap.has(key)) familyMap.set(key, []);
        familyMap.get(key).push(tx);
      });

      const families = [];
      familyMap.forEach((group, rootId) => {
        const sortedAsc = [...group].sort((a, b) => (a._id < b._id ? -1 : 1));
        const rootTx =
          sortedAsc.find((t) => t.type === 'investment' && !t.parentId) ||
          sortedAsc.find((t) => t._id === rootId) ||
          sortedAsc[0];
        if (!rootTx) return;

        const hasTransfer = group.some((t) => t.category === 'Transfer');
        const exits = sortedAsc.filter((t) => t.category === 'Trade' || t.type === 'income');
        const activeItem = sortedAsc.find((t) => t.type === 'investment' && t.status !== 'closed');
        const principal = Math.abs(rootTx.amount);
        const returned = roundMoney(exits.reduce((s, t) => s + Math.abs(t.amount), 0));
        const activeVal = activeItem ? Math.abs(activeItem.amount) : 0;
        const netPnL = roundMoney(returned + activeVal - principal);
        const isClosed = !activeItem;

        families.push({
          rootTx,
          hasTransfer,
          exits,
          activeItem,
          principal,
          returned,
          activeVal,
          netPnL,
          isClosed
        });
      });

      // Active investments first, then Closed
      families.sort((a, b) => Number(a.isClosed) - Number(b.isClosed));

      families.forEach((fam, idx) => {
        const statusTag = fam.isClosed ? 'CLOSED' : 'ACTIVE';
        const fundingTag = fam.hasTransfer ? 'Inside Money' : 'Outside Money';
        const pct = fam.principal > 0 ? ((fam.netPnL / fam.principal) * 100).toFixed(1) : '0.0';

        lines.push(`  ${idx + 1}. ${fam.rootTx.text} [${statusTag} | ${fundingTag}]`);
        lines.push(
          `     Principal: ${fmt(fam.principal)} | Cash Out: ${fmt(fam.returned)} | Active: ${fmt(fam.activeVal)} | Net P/L: ${fmt(fam.netPnL, { showPlus: true })} (${fam.netPnL >= 0 ? '+' : ''}${pct}%)`
        );
        if (fam.rootTx.imageUrl) {
          lines.push(`     Receipt  : ${fam.rootTx.imageUrl}`);
        }
        lines.push('     Timeline :');
        lines.push(`       - ${formatDate(fam.rootTx.date || fam.rootTx.createdAt)} | INITIAL ENTRY  | ${fmt(fam.principal)}`);

        fam.exits.forEach((exitTx) => {
          lines.push(
            `       - ${formatDate(exitTx.date || exitTx.createdAt)} | EXIT EVENT     | +${fmt(Math.abs(exitTx.amount))} | ${formatExitText(exitTx, currencyCode)}`
          );
        });

        if (fam.activeItem && fam.activeItem._id !== fam.rootTx._id) {
          lines.push(
            `       - ${formatDate(fam.activeItem.date || fam.activeItem.createdAt)} | ACTIVE HOLDING | ${fmt(fam.activeVal)}`
          );
        }

        lines.push('');
      });
    }
  });

  return lines.join('\n');
};

export const downloadTxtFile = (content, filename) => {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};