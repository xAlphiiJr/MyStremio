// MyStremio: "Download" in a stream's right-click menu, or why this stream cannot be downloaded.

import React, { useCallback } from 'react';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import useToast from 'stremio/common/Toast/useToast';
import { useCore } from 'stremio/core';
import { usePlatform } from 'stremio/common';
import { useMsT } from 'stremio/common/mystremioI18n';
import { formatSize, getBlockReason, getPercent, getVideoSize, startDownload, useDownloads } from 'stremio/common/mystremioDownloads';
import styles from './Stream.less';

type Props = {
    stream: Stream,
    closeMenu: () => void,
};

const DownloadOption = ({ stream, closeMenu }: Props) => {
    const msT = useMsT();
    const core = useCore();
    const toast = useToast();
    const { shell } = usePlatform();
    const downloads = useDownloads(shell.capabilities.downloads);
    const blocked = getBlockReason(stream);
    const download = downloads?.items.find(({ url }) => url === stream.url);
    const size = getVideoSize(stream);

    const onClick = useCallback(async () => {
        closeMenu();
        if (!download) {
            const details = await core.transport.getState('meta_details');
            toast.show({ ...await startDownload(stream, details), timeout: 4000 });
        }
    }, [closeMenu, download, core, stream, toast]);

    if (!shell.capabilities.downloads) {
        return null;
    }

    const label = blocked ??
        (!download ? msT('Download') + (size > 0 ? ` · ${formatSize(size)}` : '') :
            download.state === 'done' ? msT('Downloaded · Show in Downloads') :
                download.state === 'failed' ? msT('Download failed · Show in Downloads') :
                    msT('Downloading · {percent}% · Show in Downloads', { percent: getPercent(download) }));

    return (
        <Button className={styles['menu-option']} title={label} disabled={blocked !== null} href={download ? '#/downloads' : undefined} onClick={onClick}>
            <Icon className={styles['menu-icon']} name={download?.state === 'done' ? 'checkmark' : 'download'} />
            <div className={styles['menu-label']}>{label}</div>
        </Button>
    );
};

export default DownloadOption;
