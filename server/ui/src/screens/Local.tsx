import { useMemo, useState } from 'react';
import { Badge, Card, CardBody, Chip, Code, Heading, Text } from '@develma/ui';
import { BlockName } from '../Frame.tsx';
import { useT } from '../i18n.tsx';
import { Check, Toggle } from '../live.tsx';
import { createLocal, type Local, type LocalData, type LocalRow, type LocalState } from '../pick-local.ts';
import type { Step } from '../pick-state.ts';
import { PickShell, type FormPage } from './PickShell.tsx';

function Row({ row: r, title, onTurn }: { row: LocalRow; title: string; onTurn: (on: boolean) => void }) {
  const t = useT();
  return (
    <li className="local-row" data-depth={Math.min(r.depth, 5)}>
      <div className="local-main">
        <div className="chips">
          <BlockName name={r.name} label={r.label} />
          {r.cats.length > 0 && <Text size="sm" color="muted">[{r.cats.join(', ')}]</Text>}
          {r.recommended && <Badge color="primary">{t('web.client.recommended')}</Badge>}
        </div>
        {r.when && <Text as="p" size="sm" color="muted">{t('web.client.when', { when: r.when })}</Text>}
        {r.warns.map((w, i) => <Text key={i} as="p" size="sm" color="warn">{w}</Text>)}
      </div>
      <div className="chips">
        {r.locked ? <Badge>{r.locked}</Badge> : (
          <>
            {r.basis && <Badge>{r.basis}</Badge>}
            {r.change && <Badge color={r.change === 'add' ? 'success' : 'danger'}>{t(r.change === 'add' ? 'web.client.personal.turnedOn' : 'web.client.personal.turnedOff')}</Badge>}
            <Toggle isSelected={r.on} onChange={onTurn}><span className="visually-hidden">{title}</span><span aria-hidden="true">{t(r.on ? 'web.client.personal.on' : 'web.client.personal.off')}</span></Toggle>
          </>
        )}
      </div>
    </li>
  );
}

function LocalConfirm({ local, state, onSaveDefault }: { local: Local; state: LocalState; onSaveDefault: (on: boolean) => void }) {
  const t = useT();
  const sel = local.result(state);
  const got = [...local.received(sel)];
  const list = (key: string, units: string[]) => units.length > 0 && (
    <section className="confirm">
      <Heading level={2} size="title">{t(key, { n: units.length })}</Heading>
      <ul>{units.map(u => <li key={u}>{local.unitName(u)} <Code size="sm">{u}</Code></li>)}</ul>
    </section>
  );
  return (
    <>
      <section className="confirm">
        <Heading level={2} size="title">{t('web.client.personal.confirm.received', { n: got.length })}</Heading>
        <Text as="p" color="muted">
          {t('web.client.personal.confirm.receivedDetail', { fixed: got.filter(u => local.guarded.has(u)).length, default: got.filter(u => local.inProject.has(u) && !local.guarded.has(u)).length, on: sel.add.length })}
        </Text>
      </section>
      {list('web.client.personal.confirm.on', sel.add)}
      {list('web.client.personal.confirm.off', sel.remove)}
      {sel.add.length + sel.remove.length === 0 && <Text as="p" color="muted">{t('web.client.personal.confirmEmpty')}</Text>}
      <section className="confirm">
        <Check isSelected={state.saveDefault} onChange={onSaveDefault}>{t('web.client.personal.saveDefault')}</Check>
        <Text as="p" size="sm" color="muted">{t('web.client.personal.saveDefaultHint')}</Text>
      </section>
    </>
  );
}

/** 이 프로젝트에서 나만 더하고 뺄 블록을 고른다(pick --local). */
export function LocalForm({ page, data, onDone }: { page: FormPage; data: LocalData; onDone: (message: string) => void }) {
  const t = useT();
  const local = useMemo(() => createLocal(data, t), [data, t]);
  const [state, setState] = useState(local.initial);
  const [cat, setCat] = useState<string | null>(null);
  const sel = local.result(state);
  const got = local.received(sel);
  const changed = sel.add.length + sel.remove.length;

  const list = (step: Step) => {
    const { fixed, toggles, hidden } = local.rows(state, step, cat);
    const cats = local.categories(step);
    if (cat && !cats.includes(cat)) cats.unshift(cat);
    const group = (title: string, hint: string, rows: LocalRow[]) => rows.length > 0 && (
      <section className="section">
        <div><Heading level={2} size="title">{t(title)}</Heading><Text as="p" size="sm" color="muted">{t(hint)}</Text></div>
        <Card><CardBody><ul className="local-list">{rows.map(r => <Row key={r.unit} row={r} title={local.unitName(r.unit)} onTurn={on => setState(s => local.turn(s, r.unit, on))} />)}</ul></CardBody></Card>
      </section>
    );
    return (
      <>
        <div className="chips">
          <Text size="sm" color="muted">{t('web.form.byCategory')}</Text>
          {cats.length === 0 && <Text size="sm" color="muted">{t('web.client.noCategories')}</Text>}
          {cats.length > 0 && <Chip onPress={() => setCat(null)} isSelected={!cat}>{t('web.client.allCategories')}</Chip>}
          {cats.map(c => <Chip key={c} onPress={() => setCat(c)} isSelected={c === cat}>{c}</Chip>)}
        </div>
        {group('web.client.personal.fixedGroup', 'web.client.personal.fixedGroupHint', fixed)}
        {group('web.client.personal.toggleGroup', 'web.client.personal.toggleGroupHint', toggles)}
        {cat && hidden > 0 && <Text as="p" size="sm" color="muted">{t('web.client.hiddenByCategory', { cat, n: hidden })}</Text>}
      </>
    );
  };

  const { preset } = data.personal;
  return (
    <PickShell
      page={page} onDone={onDone} onReset={() => setState(local.initial)} hasStep={local.hasStep} notes={state.notes}
      describe={s => (s !== 'confirm' ? t('web.client.personal.stepReceived', { n: local.countIn(got, s) }) : changed ? t('web.client.personal.stepCount', { n: changed }) : undefined)}
      summary={t('web.client.personal.summary', { add: sel.add.length, remove: sel.remove.length })}
      submit={{ label: t('web.client.personal.submit'), body: () => ({ personalChoices: state.choices, saveDefault: state.saveDefault }) }}
      head={(
        <div>
          <Text as="p">{t('web.client.personal.intro')}</Text>
          {(preset === 'local' || preset === 'defaults') && <Text as="p" size="sm" color="muted">{t(`web.client.personal.preset.${preset}`)}</Text>}
        </div>
      )}
    >
      {step => (step === 'confirm' ? <LocalConfirm local={local} state={state} onSaveDefault={on => setState(s => ({ ...s, saveDefault: on }))} /> : list(step))}
    </PickShell>
  );
}
