import React from 'react';
import classNames from 'classnames';
import {
    isLockedBot,
    MEMBERSHIP_ACTIONS,
    MEMBERSHIP_THEMES,
    TMembershipAction,
    TMembershipCard,
    TMembershipTheme,
    TStoredBot,
} from '@/services/vindolar/free-bots-schema';
import { localize } from '@deriv-com/translations';

/** Bots published before membership cards existed open in the Bot Builder, as they always did. */
export const membershipAction = (bot: TStoredBot): TMembershipAction =>
    bot.membership?.action ?? (bot.xml || bot.xml_url || bot.config ? 'view' : 'display');

const hasBotFile = (bot: TStoredBot) => Boolean(bot.xml || bot.xml_url || bot.config);

export const ACTION_NAMES: Record<TMembershipAction, string> = {
    purchase: 'Purchase: the button opens your purchase link',
    view: 'View: users can open the bot for free',
    display: 'Display only: no button',
};

export const THEME_NAMES: Record<TMembershipTheme, string> = {
    blue: 'Blue',
    teal: 'Teal',
    purple: 'Purple',
    green: 'Green',
    orange: 'Orange',
    red: 'Red',
    dark: 'Dark',
};

const CheckIcon = () => (
    <svg viewBox='0 0 16 16' width='16' height='16' aria-hidden='true'>
        <path d='M3 8.5 6.4 12 13 4.5' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' />
    </svg>
);

const StarIcon = () => (
    <svg viewBox='0 0 16 16' width='15' height='15' aria-hidden='true'>
        <path
            d='m8 1.8 1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6Z'
            fill='none'
            stroke='currentColor'
            strokeWidth='1.4'
            strokeLinejoin='round'
        />
    </svg>
);

const BotIcon = () => (
    <svg viewBox='0 0 24 24' width='18' height='18' aria-hidden='true'>
        <rect x='4' y='7' width='16' height='12' rx='3' fill='none' stroke='currentColor' strokeWidth='1.6' />
        <path d='M12 3v4M9 12h.01M15 12h.01M9 16h6' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' />
    </svg>
);

type TMembershipCardProps = {
    bot: TStoredBot;
    /** The owner: can open every bot that has a file, including ones users can only look at. */
    can_use: boolean;
    /** Admin tab: also show "Hidden from users" and "Blocked" on the card. */
    show_status?: boolean;
    loading: boolean;
    onView: () => void;
    onPurchaseWithoutLink: () => void;
    /** Owner buttons (Edit, Hide, …), drawn under the card. */
    children?: React.ReactNode;
};

/** One Membership Bots card: name, highlight figure, price, features and Purchase / View. */
export const MembershipCard = ({
    bot,
    can_use,
    show_status = false,
    loading,
    onView,
    onPurchaseWithoutLink,
    children,
}: TMembershipCardProps) => {
    const card = bot.membership ?? {};
    const action = membershipAction(bot);
    const blocked = Boolean(bot.blocked && !can_use);
    const show_blocked = Boolean(bot.blocked && (show_status || !can_use));
    const show_hidden = Boolean(bot.hidden && show_status);
    const show_price = action === 'purchase' || Boolean(card.price);
    const features = card.features ?? [];

    let button: React.ReactNode = null;
    if (can_use && !show_status && hasBotFile(bot) && isLockedBot(bot)) {
        // The owner on the public page: users see Purchase / Blocked here, the owner just opens the bot.
        button = (
            <button type='button' className='vd-member__button' disabled={loading} onClick={onView}>
                {loading ? localize('Loading…') : localize('Open bot')}
            </button>
        );
    } else if (action === 'purchase') {
        const text = card.button_text || localize('Purchase');
        button =
            card.purchase_url && !blocked ? (
                <a className='vd-member__button' href={card.purchase_url} target='_blank' rel='noopener noreferrer'>
                    <StarIcon />
                    {text}
                </a>
            ) : (
                <button type='button' className='vd-member__button' disabled={blocked} onClick={onPurchaseWithoutLink}>
                    <StarIcon />
                    {blocked ? localize('Blocked') : text}
                </button>
            );
    } else if (action === 'view' && (hasBotFile(bot) || bot.locked)) {
        button = (
            <button type='button' className='vd-member__button' disabled={loading || blocked} onClick={onView}>
                {loading
                    ? localize('Loading…')
                    : blocked
                      ? localize('Blocked')
                      : card.button_text || localize('View bot')}
            </button>
        );
    }

    return (
        <article
            className={classNames('vd-member', `vd-member--${card.theme ?? 'blue'}`, {
                'vd-member--featured': card.featured,
                'vd-preset--hidden': show_hidden,
                'vd-preset--blocked': show_blocked,
            })}
        >
            <header className='vd-member__head'>
                <span className='vd-member__icon'>
                    <BotIcon />
                </span>
                <div className='vd-member__names'>
                    {(card.tag || show_hidden || show_blocked) && (
                        <span className='vd-member__tag'>
                            {show_hidden ? localize('Hidden from users') : card.tag}
                            {show_blocked && <em className='vd-preset__blocked'>{localize('Blocked')}</em>}
                        </span>
                    )}
                    <h3 className='vd-member__name'>{bot.name}</h3>
                </div>
                {card.highlight && (
                    <div className='vd-member__highlight'>
                        <strong>{card.highlight}</strong>
                        {card.highlight_label && <span>{card.highlight_label}</span>}
                    </div>
                )}
            </header>

            {bot.description && <p className='vd-member__description'>{bot.description}</p>}

            {show_price && (
                <div className='vd-member__price'>
                    <div className='vd-member__price-top'>
                        <span>{localize('Pricing')}</span>
                        <span>{card.currency ?? 'USD'}</span>
                    </div>
                    <div className='vd-member__price-row'>
                        <span>{card.price_label || localize('Purchase')}</span>
                        <strong>{card.price || localize('On request')}</strong>
                    </div>
                </div>
            )}

            {features.length > 0 && (
                <ul className='vd-member__features'>
                    {features.map((feature, index) => (
                        // eslint-disable-next-line react/no-array-index-key
                        <li key={`${feature}-${index}`}>
                            <CheckIcon />
                            <span>{feature}</span>
                        </li>
                    ))}
                </ul>
            )}

            {button && <div className='vd-member__footer'>{button}</div>}
            {children}
        </article>
    );
};

export type TMembershipDraft = Omit<TMembershipCard, 'features'> & { features_text: string };

export const toMembershipDraft = (card?: TMembershipCard, is_new = false): TMembershipDraft => ({
    ...card,
    action: card?.action ?? (is_new ? 'purchase' : undefined),
    features_text: (card?.features ?? []).join('\n'),
});

export const fromMembershipDraft = ({ features_text, ...rest }: TMembershipDraft): TMembershipCard => {
    const card: TMembershipCard = {};
    (Object.keys(rest) as (keyof typeof rest)[]).forEach(key => {
        const value = rest[key];
        if (typeof value === 'string') {
            if (value.trim()) (card as Record<string, unknown>)[key] = value.trim();
        } else if (value !== undefined && value !== false) {
            (card as Record<string, unknown>)[key] = value;
        }
    });
    const features = features_text
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean);
    if (features.length) card.features = features;
    return card;
};

/** The card fields in the owner's add / edit form. Nothing here is required. */
export const MembershipFields = ({
    draft,
    onChange,
}: {
    draft: TMembershipDraft;
    onChange: (patch: Partial<TMembershipDraft>) => void;
}) => {
    const text =
        (key: 'tag' | 'highlight' | 'highlight_label' | 'price' | 'currency' | 'price_label' | 'button_text') =>
        (e: React.ChangeEvent<HTMLInputElement>) =>
            onChange({ [key]: e.target.value });

    return (
        <fieldset className='vd-fb-admin__card-fields'>
            <legend>{localize('Membership card (everything is optional)')}</legend>
            <div className='vd-fb-admin__row'>
                <label>
                    <span>{localize('Small title above the name')}</span>
                    <input
                        value={draft.tag ?? ''}
                        maxLength={200}
                        placeholder={localize('e.g. AI Version Two')}
                        onChange={text('tag')}
                    />
                </label>
                <label>
                    <span>{localize('Colour')}</span>
                    <select
                        value={draft.theme ?? 'blue'}
                        onChange={e => onChange({ theme: e.target.value as TMembershipTheme })}
                    >
                        {MEMBERSHIP_THEMES.map(theme => (
                            <option key={theme} value={theme}>
                                {localize(THEME_NAMES[theme])}
                            </option>
                        ))}
                    </select>
                </label>
            </div>
            <div className='vd-fb-admin__row'>
                <label>
                    <span>{localize('Highlight figure (right corner)')}</span>
                    <input
                        value={draft.highlight ?? ''}
                        maxLength={200}
                        placeholder={localize('e.g. 96%')}
                        onChange={text('highlight')}
                    />
                </label>
                <label>
                    <span>{localize('Caption under it')}</span>
                    <input
                        value={draft.highlight_label ?? ''}
                        maxLength={200}
                        placeholder={localize('e.g. Accuracy')}
                        onChange={text('highlight_label')}
                    />
                </label>
            </div>
            <div className='vd-fb-admin__row vd-fb-admin__row--three'>
                <label>
                    <span>{localize('Price (empty = On request)')}</span>
                    <input value={draft.price ?? ''} maxLength={200} placeholder='50' onChange={text('price')} />
                </label>
                <label>
                    <span>{localize('Currency')}</span>
                    <input value={draft.currency ?? ''} maxLength={200} placeholder='USD' onChange={text('currency')} />
                </label>
                <label>
                    <span>{localize('Price label')}</span>
                    <input
                        value={draft.price_label ?? ''}
                        maxLength={200}
                        placeholder={localize('Purchase')}
                        onChange={text('price_label')}
                    />
                </label>
            </div>
            <label>
                <span>{localize('Features (one per line)')}</span>
                <textarea
                    rows={5}
                    value={draft.features_text}
                    placeholder={localize('Over/Under Digit Strategy\nAuto Stake / TP / SL\nPremium Tier Performance')}
                    onChange={e => onChange({ features_text: e.target.value })}
                />
            </label>
            <label>
                <span>{localize('What users can do')}</span>
                <select
                    value={draft.action ?? 'view'}
                    onChange={e => onChange({ action: e.target.value as TMembershipAction })}
                >
                    {MEMBERSHIP_ACTIONS.map(action => (
                        <option key={action} value={action}>
                            {localize(ACTION_NAMES[action])}
                        </option>
                    ))}
                </select>
            </label>
            {draft.action === 'purchase' && (
                <label>
                    <span>{localize('Purchase link (optional)')}</span>
                    <input
                        type='text'
                        inputMode='url'
                        value={draft.purchase_url ?? ''}
                        maxLength={1000}
                        placeholder='https://wa.me/your-number'
                        onChange={e => onChange({ purchase_url: e.target.value })}
                    />
                    <small className='vd-fb-admin__hint'>
                        {localize(
                            'A WhatsApp, Telegram or payment page link, or mailto: / tel:. Without a link, the button tells users to contact you.'
                        )}
                    </small>
                </label>
            )}
            <div className='vd-fb-admin__row'>
                {draft.action !== 'display' && (
                    <label>
                        <span>{localize('Button text')}</span>
                        <input
                            value={draft.button_text ?? ''}
                            maxLength={200}
                            placeholder={draft.action === 'purchase' ? localize('Purchase') : localize('View bot')}
                            onChange={text('button_text')}
                        />
                    </label>
                )}
                <label className='vd-fb-admin__check'>
                    <input
                        type='checkbox'
                        checked={Boolean(draft.featured)}
                        onChange={e => onChange({ featured: e.target.checked })}
                    />
                    <span>{localize('Featured (gold border)')}</span>
                </label>
            </div>
        </fieldset>
    );
};
