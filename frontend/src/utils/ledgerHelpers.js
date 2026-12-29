export const roundMoney = (val) => Math.round((Number(val) || 0) * 100) / 100;

// Format a Date or ISO string into local YYYY-MM-DD (avoids UTC off-by-one shifts in IST)
export const toLocalDateInput = (value) => {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }
  const d = value ? new Date(value) : new Date();
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

// Convert a local YYYY-MM-DD string to a noon-local ISO string so its calendar date never shifts across timezones
export const localDateInputToISO = (dateStr) => {
  const parts = String(dateStr || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    return new Date().toISOString();
  }
  const [year, month, day] = parts;
  return new Date(year, month - 1, day, 12, 0, 0).toISOString();
};

export const formatMonthLabel = (dateValue) => {
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('default', { month: 'short', year: 'numeric' });
};

// Traverse all descendant documents below startNodeId in a loaded investment family
export const getDescendants = (family, startNodeId) => {
  const childrenMap = new Map();
  family.forEach((doc) => {
    if (!doc.parentId) return;
    if (!childrenMap.has(doc.parentId)) {
      childrenMap.set(doc.parentId, []);
    }
    childrenMap.get(doc.parentId).push(doc);
  });

  const result = [];
  const queue = [startNodeId];
  const seen = new Set([startNodeId]);

  while (queue.length > 0) {
    const current = queue.shift();
    const children = childrenMap.get(current) || [];
    for (const child of children) {
      if (!seen.has(child._id)) {
        seen.add(child._id);
        result.push(child);
        queue.push(child._id);
      }
    }
  }
  return result;
};

// Collapse each investment family into 1 clickable summary row alongside regular cash transactions
export const buildCombinedLedger = (transactions) => {
  const regularRows = [];
  const familyMap = new Map();

  transactions.forEach((tx) => {
    const isInvestmentFamilyItem =
      tx.type === 'investment' || tx.category === 'Transfer' || tx.category === 'Trade';

    if (!isInvestmentFamilyItem) {
      regularRows.push(tx);
      return;
    }

    const familyKey = tx.rootId || tx._id;
    if (!familyMap.has(familyKey)) {
      familyMap.set(familyKey, []);
    }
    familyMap.get(familyKey).push(tx);
  });

  const investmentSummaries = [];

  familyMap.forEach((group, familyRootId) => {
    const sortedAsc = [...group].sort((a, b) => (a._id < b._id ? -1 : 1));
    const rootTx =
      sortedAsc.find((t) => t.type === 'investment' && !t.parentId) ||
      sortedAsc.find((t) => t._id === familyRootId) ||
      sortedAsc[0];

    if (!rootTx) return;

    const invested = Math.abs(rootTx.amount);
    const hasTransfer = group.some((t) => t.category === 'Transfer');
    const trades = group.filter((t) => t.category === 'Trade' || t.type === 'income');
    const returned = roundMoney(trades.reduce((acc, t) => acc + Math.abs(t.amount), 0));
    const activeItem = group.find((t) => t.type === 'investment' && t.status !== 'closed');
    const activeVal = activeItem ? Math.abs(activeItem.amount) : 0;
    const netPnL = roundMoney(returned + activeVal - invested);
    const isClosed = !activeItem;

    // Fresh outside-money investment with zero exits stays in View Investments until first exit
    if (netPnL === 0 && !hasTransfer && trades.length === 0) {
      return;
    }

    let latestDateMs = 0;
    let latestCreatedMs = 0;
    const monthSet = new Set();
    const textParts = [];

    group.forEach((item) => {
      const dMs = new Date(item.date || item.createdAt).getTime();
      const cMs = new Date(item.createdAt || item.date).getTime();
      if (dMs > latestDateMs) latestDateMs = dMs;
      if (cMs > latestCreatedMs) latestCreatedMs = cMs;
      const mLabel = formatMonthLabel(item.date || item.createdAt);
      if (mLabel) monthSet.add(mLabel);
      if (item.text) textParts.push(item.text.toLowerCase());
    });

    const ledgerColumn =
      netPnL > 0 ? 'in' : netPnL < 0 ? 'out' : (hasTransfer ? 'out' : 'in');

    investmentSummaries.push({
      _id: `inv-summary-${familyRootId}`,
      rootId: familyRootId,
      isInvestmentSummary: true,
      type: 'investment',
      category: 'Investment',
      text: rootTx.text,
      date: new Date(latestDateMs || Date.now()).toISOString(),
      createdAt: new Date(latestCreatedMs || Date.now()).toISOString(),
      imageUrl: rootTx.imageUrl || null,
      invested,
      returned,
      activeVal,
      netPnL,
      isClosed,
      hasTransfer,
      exitCount: trades.length,
      months: Array.from(monthSet),
      searchText: textParts.join(' '),
      ledgerColumn,
      amount: netPnL !== 0 ? netPnL : (hasTransfer ? -invested : 0)
    });
  });

  const combined = [...regularRows, ...investmentSummaries].sort((a, b) => {
    const dateA = new Date(a.date).getTime();
    const dateB = new Date(b.date).getTime();
    if (dateA !== dateB) return dateB - dateA;
    const timeA = new Date(a.createdAt || a.date).getTime();
    const timeB = new Date(b.createdAt || b.date).getTime();
    return timeB - timeA;
  });

  const monthList = [];
  const seenMonths = new Set();
  combined.forEach((item) => {
    const itemMonths = item.isInvestmentSummary ? item.months : [formatMonthLabel(item.date)];
    itemMonths.forEach((m) => {
      if (m && !seenMonths.has(m)) {
        seenMonths.add(m);
        monthList.push(m);
      }
    });
  });

  return { combinedLedger: combined, uniqueMonths: monthList };
};