import React from 'react';
import classNames from 'classnames';
import { observer } from 'mobx-react-lite';
import ReactDOM from 'react-dom';
import { botNotification } from '@/components/bot-notification/bot-notification';
import { DBOT_TABS } from '@/constants/bot-contents';
import { load } from '@/external/bot-skeleton';
import { save_types } from '@/external/bot-skeleton/constants/save-type';
import { useStore } from '@/hooks/useStore';
import { getPayoutRatio } from '@/services/vindolar/trading';
import { Localize, localize } from '@deriv-com/translations';
import {
    buildBotXml,
    MAX_RECOVERY,
    MIN_RECOVERY,
    nominalRatio,
    PAIRS,
    pickBest,
    recoveryFactor,
    scanAllMarkets,
    TCandidate,
    TPair,
    tradeLabel,
} from './scanner-engine';
import './ai-modes.scss';

// AI Scanner: Entry Scanner and Pro AI. Both scan the 1-second volatility
// indices for an Over/Under trade and build a recovery bot for it. Entry
// Scanner shows the market first, then loads the bot into the Bot Builder and
// starts it; Pro AI scans, starts it and shows the session until it stops. Opened from the floating
// Scanner panel with openAiModes().

const OPEN_AI_MODES_EVENT = 'vd:open-ai-modes';

export const openAiModes = () => document.dispatchEvent(new Event(OPEN_AI_MODES_EVENT));

type TView = 'menu' | 'entry' | 'pro';
type TMode = Exclude<TView, 'menu'>;
type TSettings = { stake: string; recovery: string; take_profit: string; stop_loss: string };
type TProgress = { done: number; total: number } | null;
type TSession = {
    candidate: TCandidate;
    stake: number;
    take_profit: number;
    stop_loss: number;
    /** Run panel totals when the session started; the session shows the change since then. */
    base: { won: number; lost: number; profit: number };
};

const AUTO_TICKS = 1000;
const DEFAULTS: Record<TMode, TSettings> = {
    entry: { stake: '0.5', recovery: '100', take_profit: '5', stop_loss: '10' },
    pro: { stake: '0.5', recovery: '100', take_profit: '5', stop_loss: '10' },
};

const isValid = (settings: TSettings) =>
    Number(settings.stake) > 0 &&
    Number(settings.recovery) >= MIN_RECOVERY &&
    Number(settings.recovery) <= MAX_RECOVERY &&
    Number(settings.take_profit) > 0 &&
    Number(settings.stop_loss) > 0;

const svg_props = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
};

const ScanIcon = () => (
    <svg {...svg_props}>
        <path d='M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2' />
        <circle cx='11.5' cy='11.5' r='3' />
        <path d='m14 14 2.5 2.5' />
    </svg>
);

const BrainIcon = () => (
    <svg {...svg_props}>
        <path d='M10 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 3 3V4Z' />
        <path d='M10 8h4l2-2h3M10 12h9M10 16h4l2 2h3' />
    </svg>
);

const BotIcon = () => (
    <svg {...svg_props}>
        <rect x='5' y='9' width='14' height='10' rx='2.5' />
        <path d='M12 9V6M9.5 13.5v1.5M14.5 13.5v1.5M3 13v3M21 13v3' />
        <circle cx='12' cy='5' r='1' />
    </svg>
);

const SparkIcon = () => (
    <svg {...svg_props}>
        <path d='M11 4l1.6 4.4L17 10l-4.4 1.6L11 16l-1.6-4.4L5 10l4.4-1.6L11 4ZM18 15l.7 1.8 1.8.7-1.8.7L18 20l-.7-1.8-1.8-.7 1.8-.7L18 15Z' />
    </svg>
);

const CloseIcon = () => (
    <svg {...svg_props}>
        <path d='M6 6l12 12M18 6 6 18' />
    </svg>
);

const AiModes = observer(() => {
    const { dashboard, run_panel, client, transactions } = useStore();
    const [is_open, setIsOpen] = React.useState(false);
    const [view, setView] = React.useState<TView>('menu');
    const [help, setHelp] = React.useState<TMode | null>(null);
    const [settings, setSettings] = React.useState(DEFAULTS);
    const [progress, setProgress] = React.useState<TProgress>(null);
    const [is_busy, setIsBusy] = React.useState(false);
    const [status, setStatus] = React.useState<{ text: string; is_error?: boolean } | null>(null);
    const [real_ack, setRealAck] = React.useState(false);
    const [session, setSession] = React.useState<TSession | null>(null);

    // Entry Scanner
    const [pair, setPair] = React.useState<TPair>(1);
    const [entry_ticks, setEntryTicks] = React.useState('3000');
    const [found, setFound] = React.useState<TCandidate | null>(null);

    const is_logged_in = !!client?.is_logged_in;
    const is_real = is_logged_in && !client?.is_virtual;
    const currency = client?.currency || 'USD';
    const is_bot_running = !!run_panel.is_running;

    React.useEffect(() => {
        const onOpen = () => setIsOpen(true);
        document.addEventListener(OPEN_AI_MODES_EVENT, onOpen);
        return () => document.removeEventListener(OPEN_AI_MODES_EVENT, onOpen);
    }, []);

    const openView = (next: TView) => {
        setView(next);
        setStatus(null);
        setProgress(null);
        setHelp(null);
    };
    const close = () => {
        if (is_busy) return;
        setIsOpen(false);
        // A running Pro AI session is still there when the dialog is opened again.
        if (!(session && is_bot_running)) {
            setSession(null);
            openView('menu');
        }
    };

    const scan = async (pairs: TPair[], tick_count: number) => {
        setProgress({ done: 0, total: 0 });
        const markets = await scanAllMarkets(tick_count, (done, total) => setProgress({ done, total }));
        return pickBest(markets, pairs);
    };

    const loadBot = async (candidate: TCandidate, mode: TMode) => {
        const workspace = window.Blockly?.derivWorkspace;
        if (!workspace) throw new Error('workspace');
        const values = settings[mode];
        const stake = Number(values.stake);
        // Recovery is sized from the payout Deriv quotes for this trade right now.
        let ratio = nominalRatio(candidate);
        try {
            const quoted = await getPayoutRatio({
                contract_type: candidate.contract_type,
                symbol: candidate.symbol,
                amount: stake,
                currency,
                duration: 1,
                digit: candidate.barrier,
            });
            if (quoted > 1) ratio = quoted;
        } catch {
            // No price: keep the usual payout for this trade.
        }
        const result = await load({
            block_string: buildBotXml({
                symbol: candidate.symbol,
                contract_type: candidate.contract_type,
                barrier: candidate.barrier,
                stake,
                recovery_factor: Number(recoveryFactor(Number(values.recovery), ratio).toFixed(4)),
                take_profit: Number(values.take_profit),
                stop_loss: Number(values.stop_loss),
                currency,
            }),
            file_name: `AI Scanner ${tradeLabel(candidate)}`,
            strategy_id: window.Blockly.utils.idGenerator.genUid(),
            from: save_types.UNSAVED,
            workspace,
            drop_event: {},
            showIncompatibleStrategyDialog: false,
        });
        if (result?.error) throw new Error(result.error);
        dashboard.setActiveTab(DBOT_TABS.BOT_BUILDER);
    };

    const describe = (candidate: TCandidate) => {
        const values = {
            market: candidate.name,
            trade: tradeLabel(candidate),
            share: candidate.win_share.toFixed(1),
        };
        return candidate.is_setup
            ? localize('{{market}}: {{trade}} setup found ({{share}}% of scanned ticks)', values)
            : localize('{{market}}: {{trade}} ({{share}}% of scanned ticks)', values);
    };
    const no_data = { text: localize('No market data arrived. Check your connection and try again.'), is_error: true };
    const load_failed = { text: localize('The bot could not be loaded. Please try again.'), is_error: true };
    const stop_first = { text: localize('Stop the running bot first.'), is_error: true };

    /** Says why trading cannot start yet; true when it can. */
    const canTrade = () => {
        if (!is_logged_in) {
            setStatus({ text: localize('Log in to scan and trade.'), is_error: true });
            return false;
        }
        if (is_bot_running) {
            setStatus(stop_first);
            return false;
        }
        if (is_real && !real_ack) {
            setRealAck(true);
            setStatus({
                text: localize(
                    'You are on a real account. The bot will trade real money straight away, and raises the stake after each loss. Press the button again to go ahead.'
                ),
                is_error: true,
            });
            return false;
        }
        return true;
    };

    /**
     * Pro AI: scan, load the bot, run it and show the session. A market showing
     * the full Under 7 / Over 2 setup comes first; without one it takes the most
     * lopsided Over 1-3 / Under 6-8 trade.
     */
    const scanAndStart = async () => {
        if (!canTrade()) return;
        setIsBusy(true);
        setStatus(null);
        try {
            const best = await scan(PAIRS, AUTO_TICKS);
            if (!best) {
                setStatus(no_data);
                return;
            }
            await loadBot(best, 'pro');
            const { won_contracts, lost_contracts, total_profit } = transactions.statistics;
            run_panel.toggleDrawer(true);
            run_panel.onRunButtonClick();
            if (!run_panel.is_running) {
                setStatus({
                    text: localize('The bot is loaded but did not start. Press Run in the Bot Builder.'),
                    is_error: true,
                });
                return;
            }
            setSession({
                candidate: best,
                stake: Number(settings.pro.stake),
                take_profit: Number(settings.pro.take_profit),
                stop_loss: Number(settings.pro.stop_loss),
                base: { won: won_contracts, lost: lost_contracts, profit: total_profit },
            });
            botNotification(localize('Market found. {{details}}. The bot is running.', { details: describe(best) }));
        } catch {
            setStatus(load_failed);
        } finally {
            setIsBusy(false);
            setProgress(null);
        }
    };

    const entryScan = async () => {
        setIsBusy(true);
        setFound(null);
        setStatus(null);
        const tick_count = Math.min(5000, Math.max(100, Math.round(Number(entry_ticks)) || 3000));
        setEntryTicks(String(tick_count));
        const best = await scan([pair], tick_count);
        setFound(best);
        setStatus(best ? { text: localize('Best match: {{details}}.', { details: describe(best) }) } : no_data);
        setProgress(null);
        setIsBusy(false);
    };

    /** Entry Scanner: puts the bot for the found market in the Bot Builder and starts it at once. */
    const entryLoad = async () => {
        if (!found || !canTrade()) return;
        setIsBusy(true);
        try {
            await loadBot(found, 'entry');
            run_panel.toggleDrawer(true);
            run_panel.onRunButtonClick();
            setIsOpen(false);
            openView('menu');
            botNotification(
                localize('{{market}}: {{trade}} bot loaded and running.', {
                    market: found.name,
                    trade: tradeLabel(found),
                })
            );
        } catch {
            setStatus(load_failed);
        } finally {
            setIsBusy(false);
        }
    };

    const progress_text = progress
        ? localize('Scanning ({{done}}/{{total}})…', { done: progress.done, total: progress.total || '…' })
        : '';

    const renderStatus = () =>
        status && (
            <p className={classNames('vd-ai-modes__status', { 'vd-ai-modes__status--error': status.is_error })}>
                {status.text}
            </p>
        );

    const renderMenu = () => {
        const cards: Array<{
            mode: TMode;
            icon: React.ReactNode;
            title: string;
            text: string;
            tags: string[];
            help: string;
        }> = [
            {
                mode: 'entry',
                icon: <ScanIcon />,
                title: localize('Entry Scanner'),
                text: localize('Find a market and load its settings into your bot.'),
                tags: [localize('Market scan'), localize('Bot setup')],
                help: localize(
                    'Scans the 1-second volatility markets for the Over/Under pair you choose and shows where it has won most often. Load Scanner Bot puts a recovery bot for that market in the Bot Builder and starts it at once, raising the stake after each loss. Scores describe past ticks and do not predict the next one.'
                ),
            },
            {
                mode: 'pro',
                icon: <BrainIcon />,
                title: localize('Pro AI'),
                text: localize('Scan eligible markets and execute trades with automatic recovery selection.'),
                tags: [localize('Auto trade'), localize('Session limits')],
                help: localize(
                    'Scans the 1-second volatility markets for the Under 7 / Over 2 setup (7, 8, 9 weak and fading with the three most frequent digits in 0–3, or its mirror). If no market shows it, it takes the most lopsided Over or Under trade (Over 1–3, Under 6–8). A recovery bot starts on that trade at once. After a loss the next stake is sized to win back what was lost, so stakes grow quickly in a losing run; they are held to what is left before your stop loss. Scores describe past ticks and do not predict the next one. Try it on a demo account first.'
                ),
            },
        ];
        return (
            <>
                <div className='vd-ai-modes__menu-head'>
                    <h3>
                        <Localize i18n_default_text='AI Scanner' />
                    </h3>
                    <button type='button' className='vd-ai-modes__x' aria-label={localize('Close')} onClick={close}>
                        <CloseIcon />
                    </button>
                </div>
                <div className='vd-ai-modes__choices'>
                    {cards.map((card, index) => (
                        <div
                            key={card.mode}
                            role='button'
                            tabIndex={0}
                            className={classNames('vd-ai-modes__choice', `vd-ai-modes__choice--${card.mode}`)}
                            onClick={() => openView(card.mode)}
                            onKeyDown={e => {
                                if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
                                e.preventDefault();
                                openView(card.mode);
                            }}
                        >
                            <span className='vd-ai-modes__art' aria-hidden='true' />
                            <button
                                type='button'
                                className='vd-ai-modes__help'
                                aria-label={localize('About {{name}}', { name: card.title })}
                                aria-expanded={help === card.mode}
                                onClick={e => {
                                    e.stopPropagation();
                                    setHelp(help === card.mode ? null : card.mode);
                                }}
                            >
                                ?
                            </button>
                            <span className='vd-ai-modes__badge'>
                                {card.icon}
                                <b>{`0${index + 1}`}</b>
                            </span>
                            <strong>{card.title}</strong>
                            <p>{help === card.mode ? card.help : card.text}</p>
                            {help !== card.mode && (
                                <span className='vd-ai-modes__tags'>
                                    {card.tags.map(tag => (
                                        <em key={tag}>{tag}</em>
                                    ))}
                                </span>
                            )}
                        </div>
                    ))}
                </div>
            </>
        );
    };

    const renderEntry = () => (
        <>
            <div className='vd-ai-modes__entry-head'>
                <h3>
                    <Localize i18n_default_text='Entry Scanner' />
                </h3>
                <button
                    type='button'
                    className='vd-ai-modes__x'
                    aria-label={localize('Close')}
                    disabled={is_busy}
                    onClick={close}
                >
                    <CloseIcon />
                </button>
            </div>
            <div className='vd-ai-modes__entry-body'>
                <button
                    type='button'
                    className='vd-ai-modes__back-link'
                    disabled={is_busy}
                    onClick={() => openView('menu')}
                >
                    <Localize i18n_default_text='Back to scanner options' />
                </button>
                <div className='vd-ai-modes__hero'>
                    <span className='vd-ai-modes__chip'>
                        <SparkIcon />
                        <Localize i18n_default_text='Recovery engine' />
                    </span>
                    <strong>
                        <Localize
                            i18n_default_text='Over {{over}} / Under {{under}} Scanner'
                            values={{ over: pair, under: 9 - pair }}
                        />
                    </strong>
                    <p>
                        <Localize
                            i18n_default_text='Scans Over {{over}} and Under {{under}} on the 1-second volatility markets.'
                            values={{ over: pair, under: 9 - pair }}
                        />
                    </p>
                    <i aria-hidden='true'>
                        <ScanIcon />
                    </i>
                </div>
                <div className='vd-ai-modes__pairs' role='tablist'>
                    {PAIRS.map(item => (
                        <button
                            key={item}
                            type='button'
                            role='tab'
                            aria-selected={pair === item}
                            className={classNames('vd-ai-modes__pair', { 'vd-ai-modes__pair--active': pair === item })}
                            disabled={is_busy}
                            onClick={() => {
                                setPair(item);
                                setFound(null);
                                setStatus(null);
                            }}
                        >
                            {`Over${item} / Under${9 - item}`}
                        </button>
                    ))}
                </div>
                <div className='vd-ai-modes__panel vd-ai-modes__panel--depth'>
                    <div className='vd-ai-modes__cell'>
                        <span>
                            <Localize i18n_default_text='Scan depth' />
                        </span>
                        <output>{entry_ticks || '—'}</output>
                    </div>
                    <div className='vd-ai-modes__cell'>
                        <span>
                            <Localize i18n_default_text='Mode' />
                        </span>
                        <output>{`O${pair} / U${9 - pair}`}</output>
                    </div>
                    <label className='vd-ai-modes__ticks'>
                        <span>
                            <Localize i18n_default_text='Ticks' />
                        </span>
                        <input
                            type='number'
                            min={100}
                            max={5000}
                            value={entry_ticks}
                            disabled={is_busy}
                            onChange={e => setEntryTicks(e.target.value)}
                        />
                    </label>
                </div>
                <div className='vd-ai-modes__panel vd-ai-modes__panel--result'>
                    <div className='vd-ai-modes__labelled'>
                        <span>
                            <Localize i18n_default_text='Selected market' />
                        </span>
                        <output>{found ? found.name : localize('Scan to find the best market')}</output>
                    </div>
                    <div className='vd-ai-modes__labelled'>
                        <span>
                            <Localize i18n_default_text='Trade type' />
                        </span>
                        <output>
                            {found
                                ? `${tradeLabel(found)} · ${found.win_share.toFixed(1)}%`
                                : localize('Waiting for scan')}
                        </output>
                    </div>
                </div>
                <div
                    className={classNames('vd-ai-modes__note', { 'vd-ai-modes__note--error': status?.is_error })}
                    role='status'
                >
                    <BotIcon />
                    <span>{(is_busy && progress_text) || status?.text || localize('Not scanned yet')}</span>
                    {progress && (
                        <i style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
                    )}
                </div>
                <div className='vd-ai-modes__actions'>
                    <button type='button' className='vd-ai-modes__scan' disabled={is_busy} onClick={entryScan}>
                        <ScanIcon />
                        {is_busy && progress ? (
                            <Localize i18n_default_text='Scanning…' />
                        ) : (
                            <Localize i18n_default_text='Scan Markets' />
                        )}
                    </button>
                    <button
                        type='button'
                        className='vd-ai-modes__load'
                        disabled={is_busy || !found}
                        onClick={entryLoad}
                    >
                        <BotIcon />
                        <Localize i18n_default_text='Load Scanner Bot' />
                    </button>
                </div>
            </div>
        </>
    );

    const renderOrb = (title: string, text: string, is_live: boolean) => (
        <div className={classNames('vd-ai-modes__orb-wrap', { 'vd-ai-modes__orb-wrap--live': is_live })}>
            <div className='vd-ai-modes__orb'>
                <strong>{title}</strong>
                <small>{text}</small>
            </div>
        </div>
    );

    const renderProSetup = () => {
        const labels: Array<[keyof TSettings, string]> = [
            ['stake', localize('Stake ({{currency}})', { currency })],
            ['recovery', localize('Recovery % ({{min}}–{{max}})', { min: MIN_RECOVERY, max: MAX_RECOVERY })],
            ['take_profit', localize('Take profit ({{currency}})', { currency })],
            ['stop_loss', localize('Stop loss ({{currency}})', { currency })],
        ];
        return (
            <>
                <fieldset className='vd-ai-modes__fieldset' disabled={is_busy}>
                    <legend>
                        <Localize i18n_default_text='Session settings' />
                    </legend>
                    {labels.map(([key, label]) => (
                        <label key={key} className='vd-ai-modes__input'>
                            <span>{label}</span>
                            <input
                                type='number'
                                min={key === 'recovery' ? MIN_RECOVERY : 0}
                                max={key === 'recovery' ? MAX_RECOVERY : undefined}
                                step={key === 'stake' ? 0.1 : 1}
                                value={settings.pro[key]}
                                onChange={e =>
                                    setSettings(previous => ({
                                        ...previous,
                                        pro: { ...previous.pro, [key]: e.target.value },
                                    }))
                                }
                            />
                        </label>
                    ))}
                </fieldset>
                {is_busy
                    ? renderOrb(localize('Scanning'), progress_text, true)
                    : renderOrb(localize('Pro AI'), localize('1-second Volatility indices'), false)}
                <p className='vd-ai-modes__caption'>
                    <Localize i18n_default_text='Under 7 / Over 2 setup first' />
                </p>
                {renderStatus()}
                <button
                    type='button'
                    className='vd-ai-modes__go'
                    disabled={is_busy || !isValid(settings.pro)}
                    onClick={scanAndStart}
                >
                    {is_busy ? (
                        <Localize i18n_default_text='Scanning markets…' />
                    ) : (
                        <Localize i18n_default_text='Scan & start' />
                    )}
                </button>
            </>
        );
    };

    const renderProSession = (active: TSession) => {
        const { won_contracts, lost_contracts, total_profit } = transactions.statistics;
        const wins = Math.max(0, won_contracts - active.base.won);
        const losses = Math.max(0, lost_contracts - active.base.lost);
        const profit = total_profit - active.base.profit;
        const tp_share = Math.min(100, Math.max(0, (profit / active.take_profit) * 100));
        const sl_share = Math.min(100, Math.max(0, (-profit / active.stop_loss) * 100));
        const trade = tradeLabel(active.candidate);
        return (
            <>
                {renderOrb(
                    is_bot_running ? localize('Trading') : localize('Stopped'),
                    localize('Primary: {{trade}} · {{stake}} {{currency}}', {
                        trade,
                        stake: active.stake.toFixed(2),
                        currency,
                    }),
                    is_bot_running
                )}
                <p className='vd-ai-modes__caption'>
                    {`${active.candidate.name} / ${trade}`}
                    {active.candidate.is_setup && ` · ${localize('setup found')}`}
                </p>
                <div className='vd-ai-modes__stats'>
                    <div>
                        <span>
                            <Localize i18n_default_text='Wins' />
                        </span>
                        <strong>{wins}</strong>
                    </div>
                    <div>
                        <span>
                            <Localize i18n_default_text='Losses' />
                        </span>
                        <strong className='vd-ai-modes__bad'>{losses}</strong>
                    </div>
                    <div>
                        <span>
                            <Localize i18n_default_text='Profit / Loss' />
                        </span>
                        <strong className={classNames({ 'vd-ai-modes__bad': profit < 0 })}>
                            {`${profit.toFixed(2)} ${currency}`}
                        </strong>
                    </div>
                    <div className='vd-ai-modes__limit'>
                        <span>{`TP ${active.take_profit} ${currency}`}</span>
                        <b>{`${Math.round(tp_share)}%`}</b>
                        <i>
                            <u style={{ width: `${tp_share}%` }} />
                        </i>
                    </div>
                    <div className='vd-ai-modes__limit vd-ai-modes__limit--loss'>
                        <span>{`SL ${active.stop_loss} ${currency}`}</span>
                        <b>{`${Math.round(sl_share)}%`}</b>
                        <i>
                            <u style={{ width: `${sl_share}%` }} />
                        </i>
                    </div>
                </div>
                {is_bot_running ? (
                    <button type='button' className='vd-ai-modes__stop' onClick={() => run_panel.onStopButtonClick()}>
                        <i aria-hidden='true' />
                        <Localize i18n_default_text='Stop Pro AI' />
                    </button>
                ) : (
                    <button
                        type='button'
                        className='vd-ai-modes__go'
                        onClick={() => {
                            setSession(null);
                            setStatus(null);
                        }}
                    >
                        <Localize i18n_default_text='New session' />
                    </button>
                )}
            </>
        );
    };

    const renderPro = () => (
        <div className='vd-ai-modes__pro'>
            <div className='vd-ai-modes__pro-head'>
                <span className='vd-ai-modes__pro-icon'>
                    <BrainIcon />
                </span>
                <h3>
                    Pro <b>AI</b>
                </h3>
                <button
                    type='button'
                    className='vd-ai-modes__back'
                    disabled={is_busy || (!!session && is_bot_running)}
                    onClick={() => {
                        setSession(null);
                        openView('menu');
                    }}
                >
                    <Localize i18n_default_text='Back' />
                </button>
                <button
                    type='button'
                    className='vd-ai-modes__x'
                    aria-label={localize('Close')}
                    disabled={is_busy}
                    onClick={close}
                >
                    <CloseIcon />
                </button>
            </div>
            {session ? renderProSession(session) : renderProSetup()}
        </div>
    );

    const titles: Record<TView, string> = {
        menu: localize('AI Scanner'),
        entry: localize('Entry Scanner'),
        pro: localize('Pro AI'),
    };

    return (
        <>
            {is_open &&
                ReactDOM.createPortal(
                    <div className='vd-ai-modes__overlay' onClick={close}>
                        <div
                            className={classNames('vd-ai-modes__dialog', `vd-ai-modes__dialog--${view}`)}
                            role='dialog'
                            aria-label={titles[view]}
                            onClick={e => e.stopPropagation()}
                        >
                            {view === 'menu' && renderMenu()}
                            {view === 'entry' && renderEntry()}
                            {view === 'pro' && renderPro()}
                        </div>
                    </div>,
                    document.body
                )}
        </>
    );
});

export default AiModes;
