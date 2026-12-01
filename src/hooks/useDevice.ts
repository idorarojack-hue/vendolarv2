import { useSyncExternalStore } from 'react';
import { VIEW_MODE_CHANGE_EVENT } from '@/utils/view-mode';

/**
 * One phone / desktop rule for the whole app, matching the styles: phone up to 767 px, desktop from 768 px.
 *
 * The UI library's own useDevice only counts 1280 px and wider as desktop. That made phones in
 * "Desktop site" mode (about 980 px wide) and tablets render phone components inside desktop-styled
 * pages. Same return shape as the library hook, so components keep working unchanged.
 */
export const MOBILE_MAX_WIDTH = 767;
const MOBILE_QUERY = `(max-width: ${MOBILE_MAX_WIDTH}px)`;
const LANDSCAPE_QUERY = '(orientation: landscape)';

const matches = (query: string) =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;

const subscribe = (query: string) => (onChange: () => void) => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
    const list = window.matchMedia(query);
    // Older Safari only has addListener.
    if (list.addEventListener) list.addEventListener('change', onChange);
    else list.addListener(onChange);
    // Some browsers don't report a media change when the page's viewport setting changes (the
    // Desktop view / Mobile view switch), so check again on resize and on the switch itself.
    window.addEventListener('resize', onChange);
    window.addEventListener(VIEW_MODE_CHANGE_EVENT, onChange);
    return () => {
        if (list.removeEventListener) list.removeEventListener('change', onChange);
        else list.removeListener(onChange);
        window.removeEventListener('resize', onChange);
        window.removeEventListener(VIEW_MODE_CHANGE_EVENT, onChange);
    };
};

const subscribeMobile = subscribe(MOBILE_QUERY);
const subscribeLandscape = subscribe(LANDSCAPE_QUERY);
const getMobile = () => matches(MOBILE_QUERY);
const getLandscape = () => matches(LANDSCAPE_QUERY);

export const useDevice = () => {
    const isMobile = useSyncExternalStore(subscribeMobile, getMobile, () => false);
    const isLandscape = useSyncExternalStore(subscribeLandscape, getLandscape, () => false);
    return {
        /** 768 px and wider (desktops, laptops, tablets, phones in "Desktop site" mode). */
        isDesktop: !isMobile,
        /** Up to 767 px. */
        isMobile,
        /** There is no separate tablet layout: tablets get the desktop layout. */
        isTablet: false,
        isTabletPortrait: false,
        /** Phones turned sideways. */
        isMobileOrTabletLandscape: isMobile && isLandscape,
    };
};
