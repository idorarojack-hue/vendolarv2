/**
 * Desktop view / mobile view switch for phones.
 *
 * Phones get the phone layout. A user who wants the full desktop layout used to have to find the
 * browser's "Desktop site" option (hidden, different in every browser). The site now switches itself
 * by changing the viewport width, without reloading the page (running bots keep running), and
 * remembers the choice on this device.
 */

export type TViewMode = 'mobile' | 'desktop';

const STORAGE_KEY = 'vd_view_mode';
export const VIEW_MODE_CHANGE_EVENT = 'vd-view-mode-change';
const CHANGE_EVENT = VIEW_MODE_CHANGE_EVENT;
/** Width the page is laid out at in desktop view (the phone zooms out to fit it). */
export const DESKTOP_VIEW_WIDTH = 1024;
const MOBILE_VIEWPORT = 'width=device-width, initial-scale=1.0, viewport-fit=cover';
const PHONE_MAX_WIDTH = 767;

const readStored = (): TViewMode => {
    try {
        return window.localStorage.getItem(STORAGE_KEY) === 'desktop' ? 'desktop' : 'mobile';
    } catch {
        return 'mobile';
    }
};

const store = (mode: TViewMode) => {
    try {
        if (mode === 'desktop') window.localStorage.setItem(STORAGE_KEY, 'desktop');
        else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
        // Private mode or blocked storage: the switch still works for this visit.
    }
};

/**
 * A phone (small touch screen), whichever view it is showing. The screen size doesn't change with the
 * viewport, so this stays true in desktop view and in the browser's own "Desktop site" mode.
 */
export const isPhoneDevice = () => {
    if (typeof window === 'undefined' || !window.screen) return false;
    const shortest_side = Math.min(window.screen.width, window.screen.height);
    const is_touch =
        (typeof window.matchMedia === 'function' && Boolean(window.matchMedia('(pointer: coarse)')?.matches)) ||
        navigator.maxTouchPoints > 0;
    return is_touch && shortest_side <= PHONE_MAX_WIDTH;
};

let current: TViewMode = 'mobile';

const viewportTag = () => {
    let tag = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (!tag) {
        tag = document.createElement('meta');
        tag.name = 'viewport';
        document.head.appendChild(tag);
    }
    return tag;
};

const applyViewport = (mode: TViewMode) => {
    const tag = viewportTag();
    if (mode === 'desktop') {
        // Zoom out so the whole desktop width fits the phone screen; the user can still pinch to zoom.
        const scale = Math.min(1, window.screen.width / DESKTOP_VIEW_WIDTH).toFixed(3);
        tag.content = `width=${DESKTOP_VIEW_WIDTH}, initial-scale=${scale}, viewport-fit=cover`;
        return;
    }
    // Briefly lock the zoom so iPhones snap back to 100% instead of staying zoomed out.
    tag.content = `${MOBILE_VIEWPORT}, maximum-scale=1.0`;
    window.setTimeout(() => {
        if (current === 'mobile') tag.content = MOBILE_VIEWPORT;
    }, 300);
};

export const getViewMode = () => current;

/** Desktop view is on, or the browser itself is showing a phone the desktop layout ("Desktop site"). */
export const isPhoneShowingDesktop = () => isPhoneDevice() && window.innerWidth > PHONE_MAX_WIDTH;

export const setViewMode = (mode: TViewMode) => {
    current = mode;
    store(mode);
    applyViewport(mode);
    window.scrollTo(0, 0);
    window.dispatchEvent(new Event(CHANGE_EVENT));
    // The new width is only known after the browser lays the page out again; tell listeners twice.
    window.requestAnimationFrame(() => window.dispatchEvent(new Event(CHANGE_EVENT)));
    window.setTimeout(() => window.dispatchEvent(new Event(CHANGE_EVENT)), 350);
};

export const onViewModeChange = (listener: () => void) => {
    window.addEventListener(CHANGE_EVENT, listener);
    window.addEventListener('resize', listener);
    return () => {
        window.removeEventListener(CHANGE_EVENT, listener);
        window.removeEventListener('resize', listener);
    };
};

/** Call once at start-up, before the first render, so a saved desktop view shows without a flash. */
export const initViewMode = () => {
    if (typeof window === 'undefined') return;
    current = isPhoneDevice() ? readStored() : 'mobile';
    if (current === 'desktop') applyViewport('desktop');
};
