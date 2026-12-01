import { useViewMode } from '@/hooks/useViewMode';
import { Localize } from '@deriv-com/translations';
import './view-switch.scss';

export const PhoneIcon = ({ className }: { className?: string }) => (
    <svg className={className} viewBox='0 0 24 24' width='16' height='16' aria-hidden='true'>
        <rect x='6.5' y='2.5' width='11' height='19' rx='2.5' fill='none' stroke='currentColor' strokeWidth='1.8' />
        <line x1='10.5' y1='18' x2='13.5' y2='18' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' />
    </svg>
);

export const MonitorIcon = ({ className }: { className?: string }) => (
    <svg className={className} viewBox='0 0 24 24' width='16' height='16' aria-hidden='true'>
        <rect x='2.5' y='3.5' width='19' height='13' rx='2' fill='none' stroke='currentColor' strokeWidth='1.8' />
        <path d='M9 20.5h6M12 16.5v4' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' />
    </svg>
);

/**
 * Header button shown on a phone that is showing the desktop layout (our desktop view, or the
 * browser's "Desktop site"): one tap back to the mobile view. Also explains what to do when the
 * browser's own setting keeps the desktop layout.
 */
const ViewSwitch = () => {
    const { is_desktop_on_phone, browser_desktop_site, switchTo, dismissBrowserHint } = useViewMode();

    return (
        <>
            {is_desktop_on_phone && (
                <button type='button' className='vd-view-switch' onClick={() => switchTo('mobile')}>
                    <PhoneIcon className='vd-view-switch__icon' />
                    <Localize i18n_default_text='Mobile view' />
                </button>
            )}
            {browser_desktop_site && (
                <div className='vd-view-hint' role='alert'>
                    <p>
                        <Localize i18n_default_text='Your browser is set to show the desktop site. To get the mobile view, open the browser menu (⋮ or aA) and turn off "Desktop site".' />
                    </p>
                    <button type='button' className='vd-view-hint__close' onClick={dismissBrowserHint}>
                        <Localize i18n_default_text='OK' />
                    </button>
                </div>
            )}
        </>
    );
};

export default ViewSwitch;
