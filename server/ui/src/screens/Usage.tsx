import { Button, CopyButton } from '@develma/ui';
import { Frame, PageHead, type FrameData } from '../Frame.tsx';
import { useT } from '../i18n.tsx';
import { Slot } from '../slots.tsx';

/** llms.txt 를 사람이 읽는 화면. */
export function Usage({ frame, url }: { frame: FrameData; url: string }) {
  const t = useT();
  return (
    <Frame frame={frame}>
      <PageHead
        title={t('web.usage.title')}
        actions={(
          <div className="actions">
            <CopyButton value={url} label={t('web.usage.copy')} copiedLabel={t('web.client.copied')} failedLabel={t('web.client.copyFailed')} />
            <Button href="/llms.txt" color="neutral">{t('web.usage.raw')}</Button>
          </div>
        )}
      />
      <Slot name="doc" className="doc" />
    </Frame>
  );
}
