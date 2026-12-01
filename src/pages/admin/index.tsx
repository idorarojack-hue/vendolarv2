import classNames from 'classnames';
import { observer } from 'mobx-react-lite';
import BotLibrary, { COLLECTION_NAMES } from '@/components/vindolar/bot-library/bot-library';
import ToolHero, { PageBackdrop } from '@/components/vindolar/tool-hero';
import { usePersistentState } from '@/hooks/usePersistentState';
import { useStore } from '@/hooks/useStore';
import { useOwner } from '@/services/vindolar/free-bots-api';
import { TBotCollection } from '@/services/vindolar/free-bots-schema';
import { localize } from '@deriv-com/translations';
import { PresetList } from '../pattern-bots';
import './admin.scss';

type TSection = Exclude<TBotCollection, 'premium-ai-presets'> | 'presets';

const SECTIONS: { id: TSection; label: string; hint: string }[] = [
    {
        id: 'premium-ai',
        label: COLLECTION_NAMES['premium-ai'],
        hint: 'Sales cards on the Membership Bots page. Purchase and Display-only cards: users see the card, only you can open the bot.',
    },
    {
        id: 'presets',
        label: 'Membership presets',
        hint: 'The digit strategy bots under the cards on the Membership Bots page.',
    },
    { id: 'premium', label: COLLECTION_NAMES.premium, hint: 'The bot library on the Premium Bots page.' },
    { id: 'free', label: COLLECTION_NAMES.free, hint: 'The Free Bots page.' },
];

/**
 * Owner-only tab: every add / upload / edit / hide / block / delete / reorder control for the bot
 * lists lives here, so the public pages look the same for everyone. The tab isn't shown to anyone
 * else, and the server checks the owner's Deriv login on every change.
 */
const Admin = observer(() => {
    const { client } = useStore();
    const owner = useOwner(client?.loginid);
    const [section, setSection] = usePersistentState<TSection>('vd_admin_section', 'premium-ai');
    const current = SECTIONS.find(s => s.id === section) ?? SECTIONS[0];

    if (!owner.is_admin) return null;

    return (
        <div className='vd-page vd-page--dark vd-admin'>
            <PageBackdrop />
            <ToolHero
                eyebrow={localize('Vindolar · Owner')}
                title={localize('Admin')}
                subtitle={localize(
                    'Manage the bots users see. Only you can see this tab; changes go live for everyone.'
                )}
            />
            <div className='vd-admin__sections' role='tablist' aria-label={localize('Bot lists')}>
                {SECTIONS.map(s => (
                    <button
                        key={s.id}
                        type='button'
                        role='tab'
                        aria-selected={s.id === current.id}
                        className={classNames('vd-admin__section', { 'is-active': s.id === current.id })}
                        onClick={() => setSection(s.id)}
                    >
                        {localize(s.label)}
                    </button>
                ))}
            </div>
            <p className='vd-page__note vd-admin__hint'>{localize(current.hint)}</p>
            {current.id === 'presets' ? (
                <PresetList manage />
            ) : (
                <BotLibrary
                    key={current.id}
                    collection={current.id}
                    manage
                    card_label={localize(COLLECTION_NAMES[current.id])}
                />
            )}
        </div>
    );
});

export default Admin;
