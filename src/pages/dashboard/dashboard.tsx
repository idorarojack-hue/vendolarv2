import classNames from 'classnames';
import { observer } from 'mobx-react-lite';
import { useDevice } from '@/hooks/useDevice';
import { useStore } from '@/hooks/useStore';
import { localize } from '@deriv-com/translations';
import Cards from './cards';
import '@/components/vindolar/vindolar.scss';

type TMobileIconGuide = {
    handleTabChange: (active_number: number) => void;
};

/*
 * Vindolar dashboard. The template's Announcements button, onboarding tour (and its
 * "Welcome — take a quick tour" pop-up) and the welcome info panel are removed on purpose:
 * nothing pops up when the page loads.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const DashboardComponent = observer((_props: TMobileIconGuide) => {
    const { load_modal, dashboard } = useStore();
    const { dashboard_strategies } = load_modal;
    const { active_tour } = dashboard;
    const has_dashboard_strategies = !!dashboard_strategies?.length;
    const { isDesktop } = useDevice();

    return (
        <div
            className={classNames('tab__dashboard', {
                'tab__dashboard--tour-active': active_tour,
            })}
        >
            {/* The same start screen for everyone; the owner manages the bot lists from the Admin tab. */}
            <div className='tab__dashboard__content vd-start'>
                    <div className='vd-start__intro'>
                        <h2 className='vd-start__title'>{localize('Load or build your bot')}</h2>
                        <p className='vd-start__text'>
                            {localize(
                                'Import a bot from your computer or Google Drive, build it from scratch, or start with a quick strategy.'
                            )}
                        </p>
                    </div>
                    <Cards has_dashboard_strategies={has_dashboard_strategies} is_mobile={!isDesktop} />
                </div>
        </div>
    );
});

export default DashboardComponent;
