import { useState } from 'react';
import { Alert, Button } from '@develma/ui';
import { useT } from '../i18n.tsx';

const FILE = 'guideline-recovery-codes.txt';

/** 새로 만든 복구 코드. 지금만 볼 수 있어, 누르지 않고 지나가지 않게 부르는 쪽이 「완료」 를 둔다. */
export function RecoveryCodes({ codes }: { codes: readonly string[] }) {
  const t = useT();
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      setCopied('yes');
    } catch {
      setCopied('failed');
    }
  };
  const save = () => {
    const url = URL.createObjectURL(new Blob([`${window.location.host}\n\n${codes.join('\n')}\n`], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = FILE;
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <>
      <Alert color="warn" title={t('web.auth.codes.now')}>{t('web.auth.codes.body')}</Alert>
      <ul aria-label={t('web.auth.codes.title')} className="codes mono">{codes.map(code => <li key={code}>{code}</li>)}</ul>
      {copied === 'failed' && <Alert color="danger" live="assertive">{t('web.auth.codes.copyFailed')}</Alert>}
      <div className="halves">
        <Button color="neutral" onClick={() => void copy()}><span aria-live="polite">{t(copied === 'yes' ? 'web.client.copied' : 'web.tokens.copy')}</span></Button>
        <Button color="neutral" onClick={save}>{t('web.auth.codes.save')}</Button>
      </div>
    </>
  );
}
