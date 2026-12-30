import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Activity, BarChart3, TrendingUp, ArrowLeftRight } from 'lucide-react';
import { useCurrency } from '../../context/CurrencyContext';
import { roundMoney } from '../../utils/ledgerHelpers';

const WALLET_HEX_MAP = {
  personal: '#2dd4bf', // teal-400
  business: '#60a5fa', // blue-400
  travel: '#c084fc'    // purple-400
};

const getWalletHex = (wallet, fallbackHex = '#facc15') => {
  if (!wallet) return fallbackHex;
  if (WALLET_HEX_MAP[wallet.id]) return WALLET_HEX_MAP[wallet.id];
  if (wallet.color?.includes('emerald')) return '#34d399';
  if (wallet.color?.includes('teal')) return '#2dd4bf';
  if (wallet.color?.includes('blue')) return '#60a5fa';
  if (wallet.color?.includes('purple')) return '#c084fc';
  return fallbackHex;
};

const toLocalDayKey = (dateVal) => {
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const formatBucketLabel = (key, isMonthly) => {
  if (key === 'start') return 'Start';
  if (isMonthly) {
    const [y, m] = key.split('-');
    const d = new Date(Number(y), Number(m) - 1, 1);
    return d.toLocaleString('en-IN', { month: 'short', year: '2-digit' });
  }
  const [y, m, day] = key.split('-');
  const d = new Date(Number(y), Number(m) - 1, Number(day));
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short' });
};

const formatCompactAxis = (val, currencyCode, symbol) => {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs === 0) return `${symbol}0`;

  if (currencyCode === 'INR') {
    if (abs >= 1e7) return `${sign}${symbol}${(abs / 1e7).toFixed(1).replace(/\.0$/, '')}Cr`;
    if (abs >= 1e5) return `${sign}${symbol}${(abs / 1e5).toFixed(1).replace(/\.0$/, '')}L`;
    if (abs >= 1e3) return `${sign}${symbol}${(abs / 1e3).toFixed(1).replace(/\.0$/, '')}k`;
  } else {
    if (abs >= 1e6) return `${sign}${symbol}${(abs / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
    if (abs >= 1e3) return `${sign}${symbol}${(abs / 1e3).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return `${sign}${symbol}${Math.round(abs)}`;
};

const normalizeTxWallet = (tx) => {
  const raw = (tx.wallet || 'personal').toLowerCase();
  return raw === 'home' ? 'personal' : raw;
};

const WalletAnalyticsCard = ({ transactions = [], walletBreakdowns = [], isSignedIn = false }) => {
  const { currency, currencyConfig, formatMoney } = useCurrency();

  const [tab, setTab] = useState('flow'); // 'flow' | 'compare'
  const [chartType, setChartType] = useState('line'); // 'line' | 'bar'
  const [selectedScope, setSelectedScope] = useState('all');
  const [walletAId, setWalletAId] = useState('personal');
  const [walletBId, setWalletBId] = useState('business');
  const [activeIdx, setActiveIdx] = useState(null);

  // Track real pixel width so SVG text renders at true 1:1 CSS size on mobile & desktop
  const chartContainerRef = useRef(null);
  const [chartWidth, setChartWidth] = useState(320);

  useEffect(() => {
    const el = chartContainerRef.current;
    if (!el) return;

    const updateWidth = () => {
      const next = Math.floor(el.getBoundingClientRect().width);
      if (next > 0) setChartWidth(next);
    };

    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const walletA = useMemo(
    () => walletBreakdowns.find((w) => w.id === walletAId) || walletBreakdowns[0] || null,
    [walletBreakdowns, walletAId]
  );

  const walletB = useMemo(() => {
    const matched = walletBreakdowns.find((w) => w.id === walletBId);
    if (matched) return matched;
    return walletBreakdowns.find((w) => w.id !== walletA?.id) || walletBreakdowns[0] || null;
  }, [walletBreakdowns, walletBId, walletA]);

  const colorA = getWalletHex(walletA, '#2dd4bf');
  const rawColorB = getWalletHex(walletB, '#60a5fa');
  const colorB = rawColorB === colorA ? '#f472b6' : rawColorB;

  // --- TAB 1 DATA: IN VS OUT (Excludes internal Transfer & raw Investment rows) ---
  const flowData = useMemo(() => {
    const relevant = transactions.filter((tx) => {
      if (tx.type === 'investment' || tx.category === 'Transfer') return false;
      if (selectedScope !== 'all' && normalizeTxWallet(tx) !== selectedScope) return false;
      return tx.type === 'income' || tx.type === 'expense';
    });

    const daySet = new Set();
    relevant.forEach((tx) => {
      const k = toLocalDayKey(tx.date || tx.createdAt);
      if (k) daySet.add(k);
    });

    const isMonthly = daySet.size > 10;
    const buckets = new Map();
    let totalIn = 0;
    let totalOut = 0;

    relevant.forEach((tx) => {
      const dayKey = toLocalDayKey(tx.date || tx.createdAt);
      if (!dayKey) return;
      const key = isMonthly ? dayKey.slice(0, 7) : dayKey;

      if (!buckets.has(key)) {
        buckets.set(key, { key, label: formatBucketLabel(key, isMonthly), valA: 0, valB: 0, hasTxA: false, hasTxB: false });
      }
      const entry = buckets.get(key);
      const amt = Math.abs(Number(tx.amount) || 0);

      if (tx.type === 'income') {
        entry.valA = roundMoney(entry.valA + amt);
        entry.hasTxA = true;
        totalIn += amt;
      } else if (tx.type === 'expense') {
        entry.valB = roundMoney(entry.valB + amt);
        entry.hasTxB = true;
        totalOut += amt;
      }
    });

    const sorted = Array.from(buckets.values()).sort((a, b) => a.key.localeCompare(b.key));
    const linePoints =
      sorted.length === 1
        ? [{ key: 'start', label: 'Start', valA: 0, valB: 0, hasTxA: false, hasTxB: false, isBaseline: true }, ...sorted]
        : sorted;

    return {
      barPoints: sorted,
      linePoints,
      totalIn: roundMoney(totalIn),
      totalOut: roundMoney(totalOut),
      net: roundMoney(totalIn - totalOut)
    };
  }, [transactions, selectedScope]);

  // --- TAB 2 DATA: COMPARE TWO WALLETS ---
  const compareData = useMemo(() => {
    if (!walletA || !walletB) {
      return { linePoints: [], barPoints: [] };
    }

    const barPoints = [
      { key: 'netWorth', label: 'Net Worth', valA: walletA.netWorth, valB: walletB.netWorth },
      { key: 'cash', label: 'Cash', valA: walletA.cashBalance, valB: walletB.cashBalance },
      { key: 'assets', label: 'Assets', valA: walletA.assetValue, valB: walletB.assetValue }
    ];

    const relevant = transactions.filter((tx) => {
      if (tx.type === 'investment' || tx.category === 'Transfer') return false;
      const w = normalizeTxWallet(tx);
      return (w === walletA.id || w === walletB.id) && (tx.type === 'income' || tx.type === 'expense');
    });

    const daySet = new Set();
    relevant.forEach((tx) => {
      const k = toLocalDayKey(tx.date || tx.createdAt);
      if (k) daySet.add(k);
    });

    const isMonthly = daySet.size > 10;
    const buckets = new Map();

    relevant.forEach((tx) => {
      const dayKey = toLocalDayKey(tx.date || tx.createdAt);
      if (!dayKey) return;
      const key = isMonthly ? dayKey.slice(0, 7) : dayKey;

      if (!buckets.has(key)) {
        buckets.set(key, { key, label: formatBucketLabel(key, isMonthly), deltaA: 0, deltaB: 0, hasTxA: false, hasTxB: false });
      }
      const entry = buckets.get(key);
      const w = normalizeTxWallet(tx);
      const signed = tx.type === 'income' ? Math.abs(Number(tx.amount) || 0) : -Math.abs(Number(tx.amount) || 0);

      if (w === walletA.id) {
        entry.deltaA = roundMoney(entry.deltaA + signed);
        entry.hasTxA = true;
      }
      if (w === walletB.id) {
        entry.deltaB = roundMoney(entry.deltaB + signed);
        entry.hasTxB = true;
      }
    });

    const sortedKeys = Array.from(buckets.values()).sort((a, b) => a.key.localeCompare(b.key));
    const cumulative = sortedKeys.reduce((acc, b) => {
      const prev = acc[acc.length - 1];
      const nextA = roundMoney((prev ? prev.valA : 0) + b.deltaA);
      const nextB = roundMoney((prev ? prev.valB : 0) + b.deltaB);
      acc.push({
        key: b.key,
        label: b.label,
        valA: nextA,
        valB: nextB,
        hasTxA: b.hasTxA,
        hasTxB: b.hasTxB
      });
      return acc;
    }, []);

    const linePoints =
      cumulative.length === 1
        ? [{ key: 'start', label: 'Start', valA: 0, valB: 0, hasTxA: false, hasTxB: false, isBaseline: true }, ...cumulative]
        : cumulative;

    return { linePoints, barPoints };
  }, [transactions, walletA, walletB]);

  const seriesAName = tab === 'flow' ? 'In' : (walletA?.label || 'Wallet A');
  const seriesBName = tab === 'flow' ? 'Out' : (walletB?.label || 'Wallet B');
  const seriesAColor = tab === 'flow' ? '#34d399' : colorA;
  const seriesBColor = tab === 'flow' ? '#fb7185' : colorB;

  const activePoints =
    tab === 'flow'
      ? (chartType === 'line' ? flowData.linePoints : flowData.barPoints)
      : (chartType === 'line' ? compareData.linePoints : compareData.barPoints);

  const hasChartData =
    tab === 'compare' && chartType === 'bar'
      ? isSignedIn && activePoints.some((p) => p.valA !== 0 || p.valB !== 0)
      : activePoints.length > 0;

  // --- 1:1 RESPONSIVE SVG GEOMETRY ---
  const W = Math.max(240, chartWidth);
  const H = 136;
  const isNarrow = W < 360;
  const pad = {
    top: 10,
    right: 12,
    bottom: 24,
    left: currency === 'AED' ? 62 : 50
  };
  const plotW = Math.max(120, W - pad.left - pad.right);
  const plotH = H - pad.top - pad.bottom;

  const { minVal, maxVal } = useMemo(() => {
    if (activePoints.length === 0) return { minVal: 0, maxVal: 100 };
    const allVals = activePoints.flatMap((p) => [p.valA, p.valB]);
    const rawMin = Math.min(0, ...allVals);
    const rawMax = Math.max(0, ...allVals);
    if (rawMin === rawMax) return { minVal: 0, maxVal: 100 };
    const spread = rawMax - rawMin;
    return {
      minVal: rawMin < 0 ? rawMin - spread * 0.12 : 0,
      maxVal: rawMax > 0 ? rawMax + spread * 0.12 : 0
    };
  }, [activePoints]);

  const toY = (val) => {
    const range = maxVal - minVal || 1;
    return pad.top + ((maxVal - val) / range) * plotH;
  };

  const toLineX = (idx, total) => {
    if (total <= 1) return pad.left + plotW / 2;
    return pad.left + (idx / (total - 1)) * plotW;
  };

  const zeroY = toY(0);
  const yTicks = [maxVal, (maxVal + minVal) / 2, minVal];

  const safeActiveIdx = activeIdx !== null && activeIdx < activePoints.length ? activeIdx : null;
  const hoveredPoint = safeActiveIdx !== null ? activePoints[safeActiveIdx] : null;

  const switchTab = (nextTab) => {
    setTab(nextTab);
    setActiveIdx(null);
  };

  const switchChartType = (nextType) => {
    setChartType(nextType);
    setActiveIdx(null);
  };

  const maxVisibleLabels = isNarrow ? 3 : 5;
  const labelStep = activePoints.length > maxVisibleLabels
    ? Math.ceil(activePoints.length / maxVisibleLabels)
    : 1;

  return (
    <div className="p-4 md:p-5 rounded-2xl bg-[#1e293b] border border-white/5 shadow-xl flex flex-col justify-between gap-3 min-w-0">
      {/* CONTROLS: 2 CLEAN ROWS ON MOBILE, 1 CLEAN ROW ON WIDE DESKTOP */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        {/* ROW 1: Tabs (left) + Line/Bar toggle (right on mobile) */}
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex p-0.5 rounded-lg bg-slate-900/80 border border-white/5">
            <button
              type="button"
              onClick={() => switchTab('flow')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-bold transition-all ${
                tab === 'flow'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <TrendingUp size={13} /> In vs Out
            </button>
            <button
              type="button"
              onClick={() => switchTab('compare')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-bold transition-all ${
                tab === 'compare'
                  ? 'bg-indigo-500/20 text-indigo-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <ArrowLeftRight size={13} /> Compare
            </button>
          </div>

          {/* Mobile Line/Bar Toggle */}
          <div className="inline-flex sm:hidden p-0.5 rounded-lg bg-slate-900/80 border border-white/5 shrink-0">
            <button
              type="button"
              onClick={() => switchChartType('line')}
              title="Line chart"
              aria-label="Line chart"
              className={`p-1.5 rounded-md transition-all ${
                chartType === 'line' ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Activity size={14} />
            </button>
            <button
              type="button"
              onClick={() => switchChartType('bar')}
              title="Bar chart"
              aria-label="Bar chart"
              className={`p-1.5 rounded-md transition-all ${
                chartType === 'bar' ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <BarChart3 size={14} />
            </button>
          </div>
        </div>

        {/* ROW 2 ON MOBILE / RIGHT SIDE ON DESKTOP: Wallet Selector + Desktop Line/Bar Toggle */}
        <div className="flex items-center justify-between sm:justify-end gap-2">
          {tab === 'flow' ? (
            <select
              aria-label="Filter analytics by wallet"
              value={selectedScope}
              onChange={(e) => { setSelectedScope(e.target.value); setActiveIdx(null); }}
              className="w-full sm:w-auto bg-slate-900/80 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-200 outline-none focus:border-emerald-500/50 cursor-pointer sm:max-w-[145px] [&>option]:bg-slate-900"
            >
              <option value="all">All Wallets</option>
              {walletBreakdowns.map((w) => (
                <option key={w.id} value={w.id}>{w.label}</option>
              ))}
            </select>
          ) : (
            <div className="flex items-center gap-1.5 w-full sm:w-auto">
              <select
                aria-label="First wallet to compare"
                value={walletA?.id || ''}
                onChange={(e) => { setWalletAId(e.target.value); setActiveIdx(null); }}
                className="flex-1 sm:flex-none bg-slate-900/80 border border-white/10 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-200 outline-none focus:border-indigo-500/50 cursor-pointer sm:max-w-[110px] [&>option]:bg-slate-900"
              >
                {walletBreakdowns.map((w) => (
                  <option key={w.id} value={w.id}>{w.label}</option>
                ))}
              </select>
              <span className="text-[11px] text-slate-400 font-bold shrink-0">vs</span>
              <select
                aria-label="Second wallet to compare"
                value={walletB?.id || ''}
                onChange={(e) => { setWalletBId(e.target.value); setActiveIdx(null); }}
                className="flex-1 sm:flex-none bg-slate-900/80 border border-white/10 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-200 outline-none focus:border-indigo-500/50 cursor-pointer sm:max-w-[110px] [&>option]:bg-slate-900"
              >
                {walletBreakdowns.map((w) => (
                  <option key={w.id} value={w.id}>{w.label}</option>
                ))}
              </select>
            </div>
          )}

          {/* Desktop Line/Bar Toggle */}
          <div className="hidden sm:inline-flex p-0.5 rounded-lg bg-slate-900/80 border border-white/5 shrink-0">
            <button
              type="button"
              onClick={() => switchChartType('line')}
              title="Line chart (transaction timeline)"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold transition-all ${
                chartType === 'line' ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Activity size={12} /> Line
            </button>
            <button
              type="button"
              onClick={() => switchChartType('bar')}
              title="Bar chart"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold transition-all ${
                chartType === 'bar' ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <BarChart3 size={12} /> Bar
            </button>
          </div>
        </div>
      </div>

      {/* 1:1 RESPONSIVE CHART CANVAS */}
      <div
        ref={chartContainerRef}
        className="w-full relative select-none"
        onMouseLeave={() => setActiveIdx(null)}
      >
        {!hasChartData ? (
          <div className="h-[136px] rounded-xl bg-slate-900/40 border border-dashed border-white/10 flex flex-col items-center justify-center text-center px-4">
            <Activity size={20} className="text-slate-600 mb-1.5" />
            <p className="text-xs font-semibold text-slate-400">
              {!isSignedIn
                ? 'Sign in and log transactions to unlock live charts'
                : 'No cash flow data yet for this view'}
            </p>
          </div>
        ) : (
          <svg
            width={W}
            height={H}
            viewBox={`0 0 ${W} ${H}`}
            className="block w-full h-[136px] overflow-visible"
            role="img"
            aria-label="Wallet analytics chart"
          >
            {/* Gridlines + Crisp 11px Y-axis labels */}
            {yTicks.map((tick, idx) => {
              const y = toY(tick);
              return (
                <g key={idx}>
                  <line
                    x1={pad.left}
                    x2={W - pad.right}
                    y1={y}
                    y2={y}
                    stroke="rgba(148,163,184,0.14)"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={pad.left - 8}
                    y={y + 4}
                    textAnchor="end"
                    fill="#94a3b8"
                    fontSize="11"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {formatCompactAxis(tick, currency, currencyConfig.shortSymbol)}
                  </text>
                </g>
              );
            })}

            {/* Zero baseline */}
            {minVal < 0 && (
              <line
                x1={pad.left}
                x2={W - pad.right}
                y1={zeroY}
                y2={zeroY}
                stroke="rgba(226,232,240,0.3)"
                strokeWidth="1"
              />
            )}

            {chartType === 'line' ? (
              <>
                <polyline
                  fill="none"
                  stroke={seriesAColor}
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={activePoints
                    .map((p, i) => `${toLineX(i, activePoints.length)},${toY(p.valA)}`)
                    .join(' ')}
                />
                <polyline
                  fill="none"
                  stroke={seriesBColor}
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={activePoints
                    .map((p, i) => `${toLineX(i, activePoints.length)},${toY(p.valB)}`)
                    .join(' ')}
                />

                {safeActiveIdx !== null && (
                  <line
                    x1={toLineX(safeActiveIdx, activePoints.length)}
                    x2={toLineX(safeActiveIdx, activePoints.length)}
                    y1={pad.top}
                    y2={H - pad.bottom}
                    stroke="rgba(255,255,255,0.22)"
                    strokeDasharray="3 3"
                  />
                )}

                {activePoints.map((p, i) => {
                  const x = toLineX(i, activePoints.length);
                  const yA = toY(p.valA);
                  const yB = toY(p.valB);
                  const isHovered = safeActiveIdx === i;
                  const hitW = activePoints.length > 1 ? plotW / activePoints.length : plotW;
                  const anchor =
                    activePoints.length === 1
                      ? 'middle'
                      : i === 0
                        ? 'start'
                        : i === activePoints.length - 1
                          ? 'end'
                          : 'middle';

                  return (
                    <g
                      key={p.key}
                      onMouseEnter={() => setActiveIdx(i)}
                      onClick={() => setActiveIdx(isHovered ? null : i)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={x - hitW / 2}
                        y={pad.top}
                        width={hitW}
                        height={plotH}
                        fill="transparent"
                      />

                      {(p.hasTxA || isHovered) && !p.isBaseline && (
                        <circle
                          cx={x}
                          cy={yA}
                          r={isHovered ? 5 : 3.8}
                          fill={seriesAColor}
                          stroke="#0f172a"
                          strokeWidth="1.8"
                        />
                      )}

                      {(p.hasTxB || isHovered) && !p.isBaseline && (
                        <circle
                          cx={x}
                          cy={yB}
                          r={isHovered ? 5 : 3.8}
                          fill={seriesBColor}
                          stroke="#0f172a"
                          strokeWidth="1.8"
                        />
                      )}

                      {(i % labelStep === 0 || i === activePoints.length - 1) && (
                        <text
                          x={x}
                          y={H - 5}
                          textAnchor={anchor}
                          fill={isHovered ? '#f8fafc' : '#94a3b8'}
                          fontSize="11"
                        >
                          {p.label}
                        </text>
                      )}
                    </g>
                  );
                })}
              </>
            ) : (
              activePoints.map((p, i) => {
                const groupW = plotW / activePoints.length;
                const centerX = pad.left + groupW * i + groupW / 2;
                const barW = Math.min(26, Math.max(10, groupW * 0.28));
                const gap = 4;
                const isHovered = safeActiveIdx === i;

                const yA = toY(p.valA);
                const barAY = Math.min(yA, zeroY);
                const barAH = Math.max(3, Math.abs(zeroY - yA));

                const yB = toY(p.valB);
                const barBY = Math.min(yB, zeroY);
                const barBH = Math.max(3, Math.abs(zeroY - yB));

                return (
                  <g
                    key={p.key}
                    onMouseEnter={() => setActiveIdx(i)}
                    onClick={() => setActiveIdx(isHovered ? null : i)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={pad.left + groupW * i}
                      y={pad.top}
                      width={groupW}
                      height={plotH}
                      fill={isHovered ? 'rgba(255,255,255,0.03)' : 'transparent'}
                      rx="4"
                    />
                    <rect
                      x={centerX - barW - gap / 2}
                      y={barAY}
                      width={barW}
                      height={barAH}
                      rx="3"
                      fill={seriesAColor}
                      opacity={isHovered ? 1 : 0.88}
                    />
                    <rect
                      x={centerX + gap / 2}
                      y={barBY}
                      width={barW}
                      height={barBH}
                      rx="3"
                      fill={seriesBColor}
                      opacity={isHovered ? 1 : 0.88}
                    />
                    {(i % labelStep === 0 || i === activePoints.length - 1) && (
                      <text
                        x={centerX}
                        y={H - 5}
                        textAnchor="middle"
                        fill={isHovered ? '#f8fafc' : '#94a3b8'}
                        fontSize="11"
                      >
                        {p.label}
                      </text>
                    )}
                  </g>
                );
              })
            )}
          </svg>
        )}
      </div>

      {/* UNIFIED LEGEND + SUMMARY / HOVER INSPECTOR STRIP */}
      <div className="pt-2.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
        {hoveredPoint ? (
          <>
            <span className="text-slate-200 font-sans font-semibold">{hoveredPoint.label}</span>
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 text-slate-400">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: seriesAColor }} />
                {seriesAName}:{' '}
                <strong style={{ color: seriesAColor }}>{formatMoney(hoveredPoint.valA)}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-400">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: seriesBColor }} />
                {seriesBName}:{' '}
                <strong style={{ color: seriesBColor }}>{formatMoney(hoveredPoint.valB)}</strong>
              </span>
            </div>
          </>
        ) : tab === 'flow' ? (
          <>
            <span className="inline-flex items-center gap-1.5 text-slate-400">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              In: <strong className="text-emerald-400">{formatMoney(flowData.totalIn)}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-400">
              <span className="w-2 h-2 rounded-full bg-rose-400" />
              Out: <strong className="text-rose-400">{formatMoney(flowData.totalOut)}</strong>
            </span>
            <span className="text-slate-400">
              Net:{' '}
              <strong className={flowData.net >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                {formatMoney(flowData.net, { showPlus: true })}
              </strong>
            </span>
          </>
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5 text-slate-400">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: seriesAColor }} />
              {walletA?.label || 'Wallet A'}:{' '}
              <strong style={{ color: seriesAColor }}>{formatMoney(walletA?.netWorth || 0)}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-400">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: seriesBColor }} />
              {walletB?.label || 'Wallet B'}:{' '}
              <strong style={{ color: seriesBColor }}>{formatMoney(walletB?.netWorth || 0)}</strong>
            </span>
          </>
        )}
      </div>
    </div>
  );
};

export default WalletAnalyticsCard;