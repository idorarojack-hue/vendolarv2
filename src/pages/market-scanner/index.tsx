import React from 'react';
import classNames from 'classnames';
import AutoSession from '@/components/vindolar/auto-session';
import ToolHero, { PageBackdrop } from '@/components/vindolar/tool-hero';
import { useAutoTrader } from '@/hooks/useAutoTrader';
import { useMarketDataStatus, useTicks, useVolatilitySymbols } from '@/hooks/useMarketData';
import { usePersistentState } from '@/hooks/usePersistentState';
import { createDigitStrategy } from '@/services/vindolar/digit-strategies';
import { TMarketSymbol } from '@/services/vindolar/market-data';
import {
    ALL_SCANNER_RULES,
    SCANNER_HISTORY,
    SCANNER_RULES,
    scannerRule,
    scannerSignals,
    scannerStats,
    STATS_WINDOW,
    topThreeDigits,
    TREND_LAG,
    TScannerRuleId,
} from '@/services/vindolar/scanner-rules';
import { localize } from '@deriv-com/translations';

const ID = 'market-scanner';

const tradeLabel = (contract_type: string, digit?: number) => {
    if (contract_type === 'DIGITOVER') return `${localize('Over')} ${digit}`;
    if (contract_type === 'DIGITUNDER') return `${localize('Under')} ${digit}`;
    return contract_type === 'DIGITEVEN' ? localize('Even') : localize('Odd');
};

const ScannerRow = ({ market, enabled }: { market: TMarketSymbol; enabled: TScannerRuleId[] }) => {
    const ticks = useTicks(market.symbol, SCANNER_HISTORY);
    const digits = React.useMemo(() => ticks.map(t => t.digit), [ticks]);
    const stats = React.useMemo(() => scannerStats(digits), [digits]);
    const signals = React.useMemo(() => scannerSignals(digits, enabled), [digits, enabled]);
    const latest = ticks[ticks.length - 1];
    const top = stats ? topThreeDigits(stats.now) : [];

    return (
        <tr className={classNames({ 'is-ready': signals.length > 0 })}>
            <td>
                <strong>{market.name}</strong>
                <small className='vd-scanner__live'>
                    {stats ? localize('Live') : `${localize('Loading…')} ${ticks.length}/${SCANNER_HISTORY}`}
                </small>
            </td>
            <td className='vd-scanner__num'>{latest ? latest.quote.toFixed(market.pip_size) : '—'}</td>
            <td className='vd-scanner__num'>{digits.slice(-3).join(', ') || '—'}</td>
            <td>
                <span className='vd-scanner__pill'>
                    {stats ? top.map(d => `${d} (${stats.now[d].toFixed(1)}%)`).join(' · ') : '—'}
                </span>
            </td>
            <td>
                {signals.length ? (
                    signals.map(({ id, trade }) => (
                        <span key={id} className='vd-scanner__flag is-on' title={trade.reason}>
                            {SCANNER_RULES.find(rule => rule.id === id)?.name} →{' '}
                            {tradeLabel(trade.contract_type, trade.digit)}
                        </span>
                    ))
                ) : (
                    <span className='vd-scanner__flag'>{localize('No setup')}</span>
                )}
            </td>
        </tr>
    );
};

const MarketScanner = () => {
    const { symbols } = useVolatilitySymbols();
    const is_connected = useMarketDataStatus();
    const { state } = useAutoTrader(ID);
    const is_running = !['idle', 'stopped'].includes(state.status);
    const [saved, setEnabled] = usePersistentState<TScannerRuleId[]>('vd_scanner_rules', ALL_SCANNER_RULES);
    // Only setups that still exist, in the scanner's order.
    const enabled = React.useMemo(() => ALL_SCANNER_RULES.filter(id => saved.includes(id)), [saved]);
    const [filter, setFilter] = React.useState('');
    const toggle = (id: TScannerRuleId, on: boolean) =>
        setEnabled(previous => (on ? [...previous.filter(x => x !== id), id] : previous.filter(x => x !== id)));

    const shown = symbols.filter(
        s =>
            !filter ||
            s.name.toLowerCase().includes(filter.toLowerCase()) ||
            s.symbol.toLowerCase().includes(filter.toLowerCase())
    );

    const buildStrategy = () =>
        createDigitStrategy({
            name: 'Market Scanner',
            markets: symbols.map(s => s.symbol),
            rule: scannerRule(enabled),
            history: SCANNER_HISTORY,
        });

    return (
        <div className='vd-page vd-page--dark'>
            <PageBackdrop />
            <ToolHero
                eyebrow={localize('Vindolar · Automation')}
                title={localize('Pulse AI Scanner')}
                subtitle={localize('Watches every volatility market and trades the first one whose setup matches.')}
            />

            <div className='vd-page__columns'>
                <section className='vd-card'>
                    <div className='vd-scanner__toolbar'>
                        <h3 className='vd-card__title'>
                            {localize('Active markets')} ({symbols.length})
                        </h3>
                        <span className={classNames('vd-live', { 'vd-live--off': !is_connected })}>
                            {is_connected ? localize('Live') : localize('Connecting…')}
                        </span>
                        <input
                            className='vd-select vd-scanner__filter'
                            placeholder={localize('Filter by market or symbol')}
                            value={filter}
                            onChange={e => setFilter(e.target.value)}
                            aria-label={localize('Filter markets')}
                        />
                    </div>
                    <div className='vd-trade-log vd-scanner'>
                        <table>
                            <thead>
                                <tr>
                                    <th>{localize('Market')}</th>
                                    <th>{localize('Price')}</th>
                                    <th>{localize('Last digits')}</th>
                                    <th>{localize('Top three digits ({{n}} ticks)', { n: STATS_WINDOW })}</th>
                                    <th>{localize('Setup')}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {shown.map(market => (
                                    <ScannerRow key={market.symbol} market={market} enabled={enabled} />
                                ))}
                            </tbody>
                        </table>
                    </div>
                </section>

                <div className='vd-card'>
                    <AutoSession
                        id={ID}
                        buildStrategy={buildStrategy}
                        defaults={{ stake: 1, take_profit: 10, stop_loss: 30, martingale: false, max_stake: 8 }}
                        start_label={localize('Start scanner bot')}
                    >
                        <p className='vd-card__text'>
                            {localize(
                                'The bot trades the first market that shows one of the setups switched on below. Percentages are counted over the last {{w}} ticks; "losing strength" means lower than {{l}} ticks ago.',
                                { w: STATS_WINDOW, l: TREND_LAG }
                            )}
                        </p>
                        {SCANNER_RULES.map(rule => (
                            <label className='vd-switch' key={rule.id}>
                                <input
                                    type='checkbox'
                                    checked={enabled.includes(rule.id)}
                                    disabled={is_running || (enabled.length === 1 && enabled[0] === rule.id)}
                                    onChange={e => toggle(rule.id, e.target.checked)}
                                />
                                <span className='vd-switch__track' aria-hidden='true' />
                                <span>
                                    <strong>{localize(rule.name)}</strong>: {localize(rule.description)}
                                </span>
                            </label>
                        ))}
                        <p className='vd-card__text'>
                            {localize(
                                'Each digit is random: a setup decides when the bot trades, not whether the trade wins.'
                            )}
                        </p>
                    </AutoSession>
                </div>
            </div>
        </div>
    );
};

export default MarketScanner;
