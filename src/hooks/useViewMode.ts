import { useCallback, useEffect, useState } from 'react';
import {
    getViewMode,
    isPhoneDevice,
    isPhoneShowingDesktop,
    onViewModeChange,
    setViewMode,
    TViewMode,
} from '@/utils/view-mode';

const BROWSER_CHECK_MS = 600;

/**
 * Phone view switch state. `is_phone` is false on computers and tablets (they never see the switch).
 * `browser_desktop_site` is set when switching to mobile view didn't take because the browser's own
 * "Desktop site" setting is on; only the user can turn that off, from the browser menu.
 */
export const useViewMode = () => {
    const read = () => ({
        is_phone: isPhoneDevice(),
        mode: getViewMode(),
        is_desktop_on_phone: isPhoneShowingDesktop(),
    });
    const [state, setState] = useState(read);
    const [browser_desktop_site, setBrowserDesktopSite] = useState(false);

    useEffect(() => onViewModeChange(() => setState(read())), []);

    const switchTo = useCallback((mode: TViewMode) => {
        setBrowserDesktopSite(false);
        setViewMode(mode);
        if (mode === 'mobile') {
            window.setTimeout(() => {
                setState(read());
                setBrowserDesktopSite(isPhoneShowingDesktop());
            }, BROWSER_CHECK_MS);
        }
    }, []);

    return { ...state, browser_desktop_site, switchTo, dismissBrowserHint: () => setBrowserDesktopSite(false) };
};
