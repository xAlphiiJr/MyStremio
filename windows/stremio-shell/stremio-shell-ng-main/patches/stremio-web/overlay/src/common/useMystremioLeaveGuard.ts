// MyStremio: lets a shell plugin hold back a page change (the addon manager asks about unsynced changes).
// window.__mystremioLeaveGuard(hash, proceed) returns true when it took over; it calls proceed() to go on.
// Back and Forward do not pass here, the plugin handles their popstate itself.

import { useContext, useEffect } from 'react';
import { createPath, UNSAFE_NavigationContext as NavigationContext } from 'react-router';
import type { To } from 'react-router';

const useMystremioLeaveGuard = () => {
    const { navigator } = useContext(NavigationContext);

    useEffect(() => {
        const { push, replace } = navigator;
        const guarded = (original: typeof push): typeof push => (to: To, ...rest) => {
            const proceed = () => original.call(navigator, to, ...rest);
            const hash = `#${typeof to === 'string' ? to : createPath(to)}`;
            if (!(window as any).__mystremioLeaveGuard?.(hash, proceed)) proceed();
        };
        navigator.push = guarded(push);
        navigator.replace = guarded(replace);
        return () => {
            navigator.push = push;
            navigator.replace = replace;
        };
    }, [navigator]);
};

export default useMystremioLeaveGuard;
