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

// AI Scanner modes: Auto Printer, Smart Scanner and Pro AI. Each one scans
// the 1-second volatility indices, picks an Over/Under trade, loads a bot for
// it into the Bot Builder and starts it. Auto Printer and Pro AI do that in one
// press; Smart Scanner shows the market first. Opened from the floating
// Scanner panel with openAiModes().

const OPEN_AI_MODES_EVENT = 'vd:open-ai-modes';

export const openAiModes = () => document.dispatchEvent(new Event(OPEN_AI_MODES_EVENT));

type TView = 'menu' | 'printer' | 'smart' | 'pro';
type TMode = Exclude<TView, 'menu'>;
type TSettings = { stake: string; recovery: string; take_profit: string; stop_loss: string };
type TProgress = { done: number; total: number } | null;

const AUTO_TICKS = 1000;
const DEFAULTS: Record<TMode, TSettings> = {
    printer: { stake: '0.5', recovery: '100', take_profit: '5', stop_loss: '10' },
    smart: { stake: '0.5', recovery: '100', take_profit: '5', stop_loss: '10' },
    pro: { stake: '0.7', recovery: '100', take_profit: '5', stop_loss: '30' },
};

const isValid = (settings: TSettings) =>
    Number(settings.stake) > 0 &&
    Number(settings.recovery) >= MIN_RECOVERY &&
    Number(settings.recovery) <= MAX_RECOVERY &&
    Number(settings.take_profit) > 0 &&
    Number(settings.stop_loss) > 0;

const AiModes = observer(() => {
    const { dashboard, run_panel, client } = useStore();
    const [is_open, setIsOpen] = React.useState(false);
    const [view, setView] = React.useState<TView>('menu');
    const [settings, setSettings] = React.useState(DEFAULTS);
    const [progress, setProgress] = React.useState<TProgress>(null);
    const [is_busy, setIsBusy] = React.useState(false);
    const [status, setStatus] = React.useState<{ text: string; is_error?: boolean } | null>(null);
    const [real_ack, setRealAck] = React.useState(false);

    // Smart Scanner
    const [pair, setPair] = React.useState<TPair>(1);
    const [smart_ticks, setSmartTicks] = React.useState('3000');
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
    };
    const close = () => {
        if (is_busy) return;
        setIsOpen(false);
        openView('menu');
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

    /** Says why trading cannot start yet; true when it can. */
    const canTrade = () => {
        if (!is_logged_in) {
            setStatus({ text: localize('Log in to scan and trade.'), is_error: true });
            return false;
        }
        if (is_bot_running) {
            setStatus({ text: localize('Stop the running bot first.'), is_error: true });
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

    /** Loads the bot for this trade, closes the dialog and presses Run. */
    const loadAndRun = async (candidate: TCandidate, mode: TMode) => {
        await loadBot(candidate, mode);
        setIsOpen(false);
        openView('menu');
        run_panel.toggleDrawer(true);
        run_panel.onRunButtonClick();
        botNotification(
            localize('{{market}}: {{trade}} bot loaded and running.', {
                market: candidate.name,
                trade: tradeLabel(candidate),
            })
        );
    };

    /** Auto Printer and Pro AI: scan, load the bot and run it. */
    const scanAndStart = async (mode: 'printer' | 'pro') => {
        if (!canTrade()) return;
        setIsBusy(true);
        setStatus(null);
        try {
            const best = await scan(mode === 'pro' ? [1] : PAIRS, AUTO_TICKS);
            if (!best) {
                setStatus(no_data);
                return;
            }
            botNotification(localize('Market found. {{details}}. Loading the bot…', { details: describe(best) }));
            await loadAndRun(best, mode);
        } catch {
            setStatus(load_failed);
        } finally {
            setIsBusy(false);
            setProgress(null);
        }
    };

    const smartScan = async () => {
        setIsBusy(true);
        setFound(null);
        setStatus(null);
        const tick_count = Math.min(5000, Math.max(100, Math.round(Number(smart_ticks)) || 3000));
        setSmartTicks(String(tick_count));
        const best = await scan([pair], tick_count);
        setFound(best);
        setStatus(best ? { text: localize('Best match: {{details}}.', { details: describe(best) }) } : no_data);
        setProgress(null);
        setIsBusy(false);
    };

    const smartLoad = async () => {
        if (!found || !canTrade()) return;
        setIsBusy(true);
        try {
            await loadAndRun(found, 'smart');
        } catch {
            setStatus(load_failed);
        } finally {
            setIsBusy(false);
        }
    };

    const renderSettings = (mode: TMode) => {
        const labels: Array<[keyof TSettings, string]> = [
            ['stake', localize('Base stake ({{currency}})', { currency })],
            ['recovery', localize('Recovery (% of loss, {{min}}–{{max}})', { min: MIN_RECOVERY, max: MAX_RECOVERY })],
            ['take_profit', localize('Take profit ({{currency}})', { currency })],
            ['stop_loss', localize('Stop loss ({{currency}})', { currency })],
        ];
        return (
            <>
                <h4 className='vd-ai-modes__section'>
                    <Localize i18n_default_text='Session settings' />
                </h4>
                <div className='vd-ai-modes__grid'>
                    {labels.map(([key, label]) => (
                        <label key={key} className='vd-ai-modes__field'>
                            <span>{label}</span>
                            <input
                                type='number'
                                min={key === 'recovery' ? MIN_RECOVERY : 0}
                                max={key === 'recovery' ? MAX_RECOVERY : undefined}
                                step={key === 'stake' ? 0.1 : 1}
                                value={settings[mode][key]}
                                disabled={is_busy}
                                onChange={e =>
                                    setSettings(previous => ({
                                        ...previous,
                                        [mode]: { ...previous[mode], [key]: e.target.value },
                                    }))
                                }
                            />
                        </label>
                    ))}
                </div>
            </>
        );
    };

    const renderStatus = () =>
        status && (
            <p className={classNames('vd-ai-modes__status', { 'vd-ai-modes__status--error': status.is_error })}>
                {status.text}
            </p>
        );

    const progress_text = progress
        ? localize('Scanning ({{done}}/{{total}})…', { done: progress.done, total: progress.total || '…' })
        : '';

    const renderAuto = (mode: 'printer' | 'pro') => (
        <>
            <p className='vd-ai-modes__intro'>
                {mode === 'printer' ? (
                    <Localize i18n_default_text='Scans the 1-second volatility markets for the Under 7 / Over 2 setup, or failing that the most lopsided Over or Under trade (Over 1–3, Under 6–8), loads a recovery bot for it and starts trading.' />
                ) : (
                    <Localize i18n_default_text='Deep scan of the 1-second volatility markets. The strongest Over 1 / Under 8 market loads a recovery bot and starts trading.' />
                )}
            </p>
            {renderSettings(mode)}
            <button
                type='button'
                className='vd-ai-modes__start'
                disabled={is_busy || !isValid(settings[mode])}
                onClick={() => scanAndStart(mode)}
            >
                <i className={classNames('vd-ai-modes__play', { 'vd-ai-modes__play--busy': is_busy })} />
                <span>
                    <strong>
                        {is_busy ? (
                            <Localize i18n_default_text='Scanning markets' />
                        ) : (
                            <Localize i18n_default_text='Scan & start' />
                        )}
                    </strong>
                    <small>
                        {is_busy && progress_text}
                        {!is_busy && mode === 'printer' && localize('Best Over or Under trade, with stake recovery')}
                        {!is_busy && mode === 'pro' && localize('Strongest Over 1 / Under 8 market, with recovery')}
                    </small>
                </span>
            </button>
            {renderStatus()}
            <p className='vd-ai-modes__warning'>
                <Localize i18n_default_text='Trading starts as soon as a market is found. After a loss the next stake is sized so that one win takes back the recovery share of everything lost since the last win, so stakes grow quickly in a losing run; they are held to what is left before your stop loss. Scores describe past ticks and do not predict the next one. Try it on a demo account first.' />
            </p>
        </>
    );

    const renderSmart = () => (
        <>
            <div className='vd-ai-modes__card vd-ai-modes__card--row'>
                <div>
                    <strong>
                        <Localize
                            i18n_default_text='Over {{over}} / Under {{under}} scanner'
                            values={{ over: pair, under: 9 - pair }}
                        />
                    </strong>
                    <p>
                        <Localize i18n_default_text='Finds the 1-second market where this pair has won most often. Load & run then starts a recovery bot on it straight away.' />
                    </p>
                </div>
                <label className='vd-ai-modes__field vd-ai-modes__field--small'>
                    <span>
                        <Localize i18n_default_text='Ticks' />
                    </span>
                    <input
                        type='number'
                        min={100}
                        max={5000}
                        value={smart_ticks}
                        disabled={is_busy}
                        onChange={e => setSmartTicks(e.target.value)}
                    />
                </label>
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
                        <strong>{`Over${item} / Under${9 - item}`}</strong>
                        <small>{`O${item} / U${9 - item}`}</small>
                    </button>
                ))}
            </div>
            <div className='vd-ai-modes__card vd-ai-modes__grid'>
                <div className='vd-ai-modes__field'>
                    <span>
                        <Localize i18n_default_text='Selected market' />
                    </span>
                    <output>{found ? found.name : localize('Scan to find the best market')}</output>
                </div>
                <div className='vd-ai-modes__field'>
                    <span>
                        <Localize i18n_default_text='Trade type' />
                    </span>
                    <output>
                        {found ? `${tradeLabel(found)} · ${found.win_share.toFixed(1)}%` : localize('Waiting for scan')}
                    </output>
                </div>
            </div>
            {progress && (
                <div className='vd-ai-modes__card'>
                    <div className='vd-ai-modes__progress-head'>
                        <span>
                            <Localize i18n_default_text='Scanning markets…' />
                        </span>
                        <strong>{`${progress.done}/${progress.total || '…'}`}</strong>
                    </div>
                    <div className='vd-ai-modes__progress'>
                        <i style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
                    </div>
                </div>
            )}
            {found && renderSettings('smart')}
            {renderStatus() || (
                <p className='vd-ai-modes__status'>
                    <Localize
                        i18n_default_text='Ready to scan Over{{over}} / Under{{under}}.'
                        values={{ over: pair, under: 9 - pair }}
                    />
                </p>
            )}
            <div className='vd-ai-modes__actions'>
                <button type='button' className='vd-ai-modes__primary' disabled={is_busy} onClick={smartScan}>
                    {is_busy && progress ? (
                        <Localize i18n_default_text='Scanning markets…' />
                    ) : (
                        <Localize i18n_default_text='Scan markets' />
                    )}
                </button>
                <button
                    type='button'
                    className='vd-ai-modes__secondary'
                    disabled={is_busy || !found || !isValid(settings.smart)}
                    onClick={smartLoad}
                >
                    <Localize i18n_default_text='Load & run' />
                </button>
            </div>
        </>
    );

    const modes: Array<{ view: TMode; title: string; text: string }> = [
        {
            view: 'printer',
            title: localize('Auto Printer'),
            text: localize('Scan markets for the best Over or Under trade and start a recovery bot on it.'),
        },
        {
            view: 'smart',
            title: localize('Smart Scanner'),
            text: localize('Find the best market for an Over/Under pair, then load and run its bot in one click.'),
        },
        {
            view: 'pro',
            title: localize('Pro AI'),
            text: localize('Deep scan that picks the strongest Over 1 / Under 8 market and trades it for you.'),
        },
    ];
    const titles: Record<TView, string> = {
        menu: localize('AI Scanner'),
        printer: localize('Auto Printer'),
        smart: localize('Smart Scanner'),
        pro: localize('Pro AI'),
    };

    return (
        <>
            {is_open &&
                ReactDOM.createPortal(
                    <div className='vd-ai-modes__overlay' onClick={close}>
                        <div
                            className='vd-ai-modes__dialog'
                            role='dialog'
                            aria-label={titles[view]}
                            onClick={e => e.stopPropagation()}
                        >
                            <div className='vd-ai-modes__header'>
                                {view !== 'menu' && (
                                    <button
                                        type='button'
                                        aria-label={localize('Back')}
                                        disabled={is_busy}
                                        onClick={() => openView('menu')}
                                    >
                                        ‹
                                    </button>
                                )}
                                <h3>{titles[view]}</h3>
                                <button type='button' aria-label={localize('Close')} disabled={is_busy} onClick={close}>
                                    ×
                                </button>
                            </div>
                            <div className='vd-ai-modes__body'>
                                {view === 'menu' && (
                                    <>
                                        <p className='vd-ai-modes__intro vd-ai-modes__intro--center'>
                                            <Localize i18n_default_text='Choose how you want to scan and trade.' />
                                        </p>
                                        <div className='vd-ai-modes__modes'>
                                            {modes.map((mode, index) => (
                                                <button
                                                    key={mode.view}
                                                    type='button'
                                                    className='vd-ai-modes__mode'
                                                    onClick={() => openView(mode.view)}
                                                >
                                                    <i>{index + 1}</i>
                                                    <span>
                                                        <strong>{mode.title}</strong>
                                                        <small>{mode.text}</small>
                                                    </span>
                                                    <b aria-hidden='true'>→</b>
                                                </button>
                                            ))}
                                        </div>
                                    </>
                                )}
                                {view === 'printer' && renderAuto('printer')}
                                {view === 'pro' && renderAuto('pro')}
                                {view === 'smart' && renderSmart()}
                            </div>
                        </div>
                    </div>,
                    document.body
                )}
        </>
    );
});

export default AiModes;
