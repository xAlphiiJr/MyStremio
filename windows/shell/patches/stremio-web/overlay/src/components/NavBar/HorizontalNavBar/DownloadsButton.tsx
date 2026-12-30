// MyStremio: opens the Downloads page; a dot shows that something is downloading.

import React, { useCallback } from 'react';
import classNames from 'classnames';
import { useNavigate } from 'react-router';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import { usePlatform } from 'stremio/common/Platform';
import { useMsT } from 'stremio/common/mystremioI18n';
import { isLoading, useDownloads } from 'stremio/common/mystremioDownloads';
import styles from './DownloadsButton.less';

type Props = {
    className: string,
    iconClassName: string,
    active: boolean,
};

const DownloadsButton = ({ className, iconClassName, active }: Props) => {
    const msT = useMsT();
    const navigate = useNavigate();
    const { shell } = usePlatform();
    const busy = useDownloads(shell.capabilities.downloads)?.items.some(isLoading);
    const onClick = useCallback(() => navigate('/downloads'), [navigate]);

    if (!shell.capabilities.downloads) {
        return null;
    }

    // A div like its neighbours (no href): the theme styles the buttons up here by that.
    return (
        <Button className={classNames(className, styles['downloads'])} title={msT('Downloads')} aria-current={active ? 'page' : undefined} tabIndex={-1} onClick={onClick}>
            <Icon className={iconClassName} name={'download'} />
            {busy ? <div className={styles['dot']} /> : null}
        </Button>
    );
};

export default DownloadsButton;
